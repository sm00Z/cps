// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// Small rules that were once wrong: DCS codes of a Baofeng codeplug, the same country chosen twice, why a radio
// refused a write, and channels this firmware can't receive.
//     node tools/check_fixes.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dm32Tone } from "../static/js/codeplug/stock_baofeng.js";
import { addRegion } from "../static/js/codeplug/sources/radioid.js";
import { CpsSerial, writeError } from "../static/js/codeplug/transport.js";
import { empty, newChannel, validate } from "../static/js/codeplug/model.js";
import { KINDS } from "../static/js/codeplug/modes.js";
import { setKind } from "../static/js/codeplug/channelmodes.js";
import { SM00Z_FEATURES, SM00Z_RX_BANDS } from "../static/js/editor/firmwarefeatures.js";

// the same copy transport.js has: its address carries a version stamp
const stamp = readFileSync(new URL("../static/js/codeplug/transport.js", import.meta.url), "utf8").match(/fastlink\.js\?v=\w+/)[0];
const { FastError, REASON } = await import(`../static/js/codeplug/${stamp}`);

const word = (v) => dm32Tone(new Uint8Array([v & 0xFF, v >> 8]), 0);
assert.equal(word(0x8023), "D023N");
assert.equal(word(0x8114), "D114N");
assert.equal(word(0x8734), "D734N");
assert.equal(word(0x8080), null);
assert.equal(word(0x1035), "103.5");
assert.equal(word(0xFFFF), "");

const one = addRegion([], "Canada", []);
assert.deepEqual(addRegion(one, "Canada", []), [{ country: "Canada" }]);
assert.deepEqual(addRegion(one, "canada", ["Ontario"]), one);
assert.deepEqual(addRegion([{ country: "Canada", state: "Ontario" }], "Canada", []), one);

const code = (e, addr) => writeError(e, addr).code;
assert.equal(code(new FastError("begin", 3), null), "write_busy");
assert.equal(code(new FastError("begin", 7, REASON.STORAGE), null), "storage_foreign");
assert.equal(code(new FastError("block", 7, REASON.RANGE), 0x9000), "write_range");
assert.equal(code(new FastError("end", 7, REASON.FLASH), 0x9000), "write_flash");
assert.equal(code(new FastError("commit", 7, REASON.STATE), null), "write_refused_start");
assert.equal(writeError(new FastError("end", 7, REASON.CRC), 0x9000).params.addr, 0x9000);
// a refusal in the middle of a write names its block, and the session is ended
let aborted = 0;
const radio = Object.create(CpsSerial.prototype);
radio.fl = { begin: async () => {}, commit: async () => {}, abort: async () => { aborted++; },
	write: async (a) => { if (a === 0x3000) throw new FastError("end", 7, REASON.CRC); } };
await assert.rejects(radio.fastSession(false, [[0x2000, 0], [0x3000, 0], [0x4000, 0]], { step: () => {}, refused: null }),
	(e) => e.code === "write_refused" && e.params.addr === 0x3000);
assert.equal(aborted, 1);

const told = (hz, kind = 0, bands = SM00Z_RX_BANDS, features = SM00Z_FEATURES) => {
	const m = empty(), c = newChannel(m);
	Object.assign(c, { name: "Test", rxHz: hz, txHz: hz, rxOnly: true, mode: "fm" });
	if (kind) setKind(m, c, kind, "fm");
	m.channels = [c];
	return validate(m, { bands, features }).map((p) => p.code);
};
for (const mhz of [40, 75, 120, 155, 222.5, 460, 600, 770, 855]) assert(!told(mhz * 1e6).includes("out_of_band"), `${mhz} MHz`);
for (const mhz of [700, 835, 880, 935]) assert(told(mhz * 1e6).includes("out_of_band"), `${mhz} MHz`);
// M17, D-STAR and System Fusion: heard by this firmware; a firmware built without them says so
const without = SM00Z_FEATURES.split(",").filter((f) => !["M17", "DSTAR", "YSF"].includes(f)).join(",");
for (const k of KINDS) if (["M17", "D-STAR", "YSF"].includes(k.short)) {
	assert(!told(155e6, k.id).includes("mode_not_in_radio"), k.short);
	assert(told(155e6, k.id, SM00Z_RX_BANDS, without).includes("mode_not_in_radio"), `${k.short}, without it`);
}
// System Fusion: the vectors of the firmware's tests/vectors/channel-modes.txt; what only a transmitter uses stays; a channel through
// the image, the store and a table and back; a codeplug from when the mode was gone opens with it
{
	const { decodeChan, encodeChan, YSF_KIND } = await import("../static/js/codeplug/mode_ysf.js");
	for (const [b, rx] of [["", 0], ["0000", 0], ["0C", 0], ["0C0C", 12], ["0700", 0], ["6363", 99], ["FF05", 5], ["0102AABBCC", 2], ["0164", 0]])
		assert.equal(decodeChan(Uint8Array.from(Buffer.from(b, "hex"))).rxDgid, rx, b);
	assert.equal(Buffer.from(encodeChan({ rxDgid: 44 }, Uint8Array.of(7, 0, 1, 9))).toString("hex"), "072c0109");
	assert.equal(Buffer.from(encodeChan({ rxDgid: 44 })).toString("hex"), "002c00");
	const { encode, decode, numberAll } = await import("../static/js/codeplug/model.js");
	const { imageToStore, storeToImage } = await import("../static/js/codeplug/cpstore.js");
	const { exportTable, importTable } = await import("../static/js/codeplug/csv.js");
	const m = empty();
	for (const [name, rx] of [["Fusion all", 0], ["Fusion 12", 12], ["Fusion 99", 99]]) {
		const c = newChannel({ name, rxHz: 446.525e6, txHz: 446.525e6 });
		setKind(m, c, YSF_KIND);
		c.params.rxDgid = rx;
		m.channels.push(c);
	}
	numberAll(m);
	const dgids = (x) => x.channels.map((c) => `${c.kind}:${c.params?.rxDgid}`).join(" "), want = "6:0 6:12 6:99", image = encode(m);
	assert.equal(dgids(decode(image)), want);
	assert.equal(dgids(decode(storeToImage(imageToStore(image)))), want);
	const sheet = exportTable(m, "channels");
	const back = empty();
	importTable(back, sheet);
	assert.equal(dgids(back), want);
	importTable(back, sheet.replace(/(Fusion 12,.*)$/m, (l) => l.replace(/\bYSF\b/, "System Fusion")));
	assert.equal(dgids(back).startsWith(want), true);
}
console.log("all passed");
