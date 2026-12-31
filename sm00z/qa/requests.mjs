// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The requests the pages' radio code sends, for testing the Android app's lock (sm00z/android, RadioGuardTest):
//   reads   everything sent while a radio is identified, its codeplug and calls are read, it is backed up and compared
//   store   a codeplug written to a radio's codeplug store
//   firmware  sectors written to the firmware's part of the program memory
//   calls   a recorded call locked, unlocked and deleted, and the call log cleared
//   pictures  the SSTV pictures listed, read and deleted
//   restore whole restores in order, with the radio's answers to its reads: "# normal" or "# repair", then "> request" and "< answer"
//   writes  the others that change a simulated radio's memory: a restore's data memory, a codeplug written the older ways. (DATA, END and COMMIT of the fast protocol are the same bytes in both and are left out here: they
//           do nothing without the BEGIN and BLOCK that are listed.)
// The codeplug and calls come from the firmware's own transfer code. Requests that differ only in an address are kept a
// few times each. phone.mjs's frames.json and phoneflash.mjs's flash-frames.json, when given, are added.
//   make -C ../firmware/tests/host cpsSimStore cpsSimCalls
//   node sm00z/qa/requests.mjs <codeplug.bin> <out folder> [frames.json...]
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import * as R from "../../rescue/app/rescue.js";
import { radioWith, connect, sim, change } from "../../rescue/test/radio.mjs";
import { CpsSerial } from "../../static/js/codeplug/transport.js";
import { decode, encode } from "../../static/js/codeplug/model.js";
import { Calls } from "../../static/js/codeplug/calls.js";
import { Pics } from "../../static/js/codeplug/sstvpics.js";
import { concat } from "../../static/js/flasher/bytes.js";

const [codeplug, folder, ...more] = process.argv.slice(2);
const reads = new Map(), writes = new Map(), store = new Map(), firmware = new Map(), recordings = new Map(), pictures = new Map();
const hex = (b) => Buffer.from(b).toString("hex");
// what kind of request it is: its first bytes and length, and for the debug link its command and operation
const kind = (b) => (b[0] === 0xA5 ? `link ${b[2]} ${b[6]} ${b[2] === 28 && b[6] === 37 ? b[7] : ""} ${b.length}` : b[0] === 2 ? `loader ${b[1]} ${b[1] === 5 ? b[16] : ""} ${b.length > 4} ${b[1] === 3 ? hex(b) : b.length}` : `${b[0]} ${b[1]}`);
// the loader's sector write (op 0x0E) on the program memory's bus
const isFirmware = (b) => b[0] === 2 && b[1] === 0x0E && b.length > 9 && b[6] === 4 && b[7] === 0;
const add = (to, b) => {
	const k = kind(b), list = to.get(k) || [];
	if (list.length < 4) to.set(k, [...list, hex(b)]);
};

// ---- the loader: a backup and a comparison, then a restore, watching the radio's memory
{
	const f = radioWith(), make = f.makeStream.bind(f);
	let watching = false;
	f.makeStream = () => {
		const s = make(), write = s.write;
		s.write = async (d) => {
			if (!watching) add(reads, d);
			const before = watching && [Buffer.from(f.progmem), Buffer.from(f.q128)];
			await write(d);
			if (watching && !(before[0].equals(Buffer.from(f.progmem)) && before[1].equals(Buffer.from(f.q128)))) add(isFirmware(d) ? firmware : writes, d);
		};
		return s;
	};
	f.stream = f.makeStream();
	const s = await connect(f), radio = await R.identify(s);
	const before = [Buffer.from(f.progmem), Buffer.from(f.q128)];
	const { backup } = await R.backUp(s, radio, sim.c);
	await s.setupLed(33, 32);
	assert.deepEqual(await R.compare(s, backup), { prog: [], data: [] });
	assert.ok(before[0].equals(Buffer.from(f.progmem)) && before[1].equals(Buffer.from(f.q128)), "a backup changes nothing");
	change(f.progmem, 0x50000); change(f.q128, 0x800000); change(f.q128, 0x900000);
	const diff = await R.compare(s, backup);
	watching = true;
	await R.restore(s, radio, backup, R.restorePlan(radio, backup, diff), { conf: sim.c });
	watching = false;
	await s.resetChip();
	assert.ok(writes.size > 0, "the restore wrote");
}

// ---- whole restores: the lock learns from the radio's answers where the calibration is (RestoreLock.kt)
const restores = [];
for (const kind of ["normal", "repair"]) {
	const f = radioWith(), s = await connect(f), { backup } = await R.backUp(s, await R.identify(s), sim.c);
	change(f.progmem, 0x50000); change(f.q128, 0x800000); change(f.q128, 0x7D010);	// 0x7D000: the channel area, not the calibration
	if (kind === "repair") change(f.q128, 0x7C010);
	restores.push(`# ${kind}`);
	const write = f.stream.write, request = s.request.bind(s);
	f.stream.write = (d) => { restores.push(`> ${hex(d)}`); return write.call(f.stream, d); };
	s.request = async (op, p, o) => {
		const r = await request(op, p, o);
		if (op === 5) restores.push(`< ${hex(concat(new Uint8Array([2, 0, r.length >> 8, r.length & 255, r.reduce((a, b) => (a + b) & 255, 0), 3]), r))}`);
		return r;
	};
	const radio = await R.identify(s), plan = R.restorePlan(radio, backup, await R.compare(s, backup), { repair: kind === "repair" });
	await s.spi("q128", new Uint8Array([3, R.COPY_AT >> 16, 0, 0]), R.COPY_MAGIC.length);	// as ui.js write() in the app
	restores.push("# confirmed");
	await R.restore(s, radio, backup, plan, { conf: sim.c });
}

// ---- the running firmware
const HOST = new URL("../../../firmware/tests/host/", import.meta.url).pathname;
const radios = [{ id: "sim", name: "sim", codeplug: { names: ["sim"], base: 0, end: 0xB00000 } }];
let to = reads;
async function radio(program, args, use) {
	const p = spawn(HOST + program, args, { stdio: ["pipe", "pipe", "inherit"] });
	const s = { buf: new Uint8Array(0), clear() { s.buf = new Uint8Array(0); }, take(n) { const o = s.buf.slice(0, n); s.buf = s.buf.slice(n); return o; },
		write: (d) => {
			// a write's own requests: codeplug write (X), and the fast protocol's begin, block, data, end, commit
			const changes = d[0] === 0x58 || (d[0] === 0xA5 && d[2] === 28 && ((d[6] >= 3 && d[6] <= 7) || d[6] === 37));
			assert.ok(!(changes && to === reads), "a read sends no write");
			const same = d[0] === 0xA5 && d[2] === 28 && d[6] >= 5 && d[6] <= 7;
			if (to === pictures || to === reads || (changes && !(to === writes && same))) add(to, d);
			return new Promise((r) => p.stdin.write(d, r));
		}, close() { p.stdin.end(); } };
	p.stdout.on("data", (d) => { s.buf = concat(s.buf, d); });
	const ended = new Promise((r) => p.on("close", r)), tr = new CpsSerial(s, {});
	try {
		await tr.identify(radios);
		await use(tr);
	} finally {
		await tr.close();
		await ended;
	}
}
const dir = mkdtempSync(join(tmpdir(), "sm00z-requests-")), flash = new Uint8Array(0x1000000).fill(0xFF);
flash.set(readFileSync(codeplug));
flash.fill(0xFF, 0x10000, 0x20000);
writeFileSync(join(dir, "chip.bin"), flash);
for (const [noFast, stored] of [[false, true], [false, false], [true, false]]) await radio("cpsSimStore", ["--image", join(dir, "chip.bin"), ...(stored ? ["--store"] : []), "--dump", join(dir, "after.bin")], async (tr) => {
	tr.noFast = noFast;
	if (noFast) await tr.identify(radios);
	to = reads;
	await tr.who(radios);
	const have = await tr.read({ iddb: false }), model = decode(have);
	model.channels[0].name = "TEST";
	const want = encode(model);
	to = stored ? store : writes;
	await tr.write(want, have);
	to = reads;
});
await radio("cpsSimCalls", ["--populate", "--calls", "20"], async (tr) => {
	const c = new Calls(tr.fl);
	await c.info();
	const { calls } = await c.list();
	await c.log({ max: 5 });
	for (const codec of [1, 2]) await c.sound(calls.find((x) => x.codec === codec));
	to = recordings;
	await c.set(calls[5], "lock");
	await c.set(calls[5], "unlock");
	await c.set(calls[5], "delete");
	await c.clearLog();
	to = reads;
});
await radio("cpsSimStore", ["--pics", "3"], async (tr) => {
	to = pictures;
	const p = new Pics(tr), { pics } = await p.list();
	for (const x of pics) await p.read(x);
	await p.remove(pics[0]);
	to = reads;
});
for (const file of more) for (const f of JSON.parse(readFileSync(file, "utf8"))) {
	const b = Buffer.from(f, "hex");
	add(isFirmware(b) ? firmware : reads, b);
}
const text = (m) => `${[...m.values()].flat().join("\n")}\n`;
writeFileSync(join(folder, "reads.txt"), text(reads));
writeFileSync(join(folder, "writes.txt"), text(writes));
writeFileSync(join(folder, "store.txt"), text(store));
writeFileSync(join(folder, "firmware.txt"), text(firmware));
writeFileSync(join(folder, "calls.txt"), text(recordings));
writeFileSync(join(folder, "pictures.txt"), text(pictures));
writeFileSync(join(folder, "restore.txt"), `${restores.join("\n")}\n`);
console.log(`reads: ${reads.size} kinds; writes: ${writes.size} kinds; store: ${store.size} kinds; firmware: ${[...firmware.values()].flat().length} sectors`);
console.log([...writes.keys()].join(" | "));
process.exit(0);
