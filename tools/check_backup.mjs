// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// A full backup of a radio that runs sm00Z, opened in the editor: the codeplug store's copy the radio uses, the other one when it
// is damaged, a radio from before the store, and a backup without a codeplug. Run from the repository root:
//
//     node tools/check_backup.mjs [folder of another version, to see it fail]
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const from = (f) => import(pathToFileURL(resolve(process.argv[2] || ".", "static/js", f)));
const { empty, encode, decode, newChannel } = await from("codeplug/model.js"), { imageToStore } = await from("codeplug/cpstore.js");
const { openFile } = await from("editor/files.js"), { makeBundle } = await from("flasher/backup.js"), { crc32 } = await from("flasher/bytes.js");

const plug = (place, n = 3) => {
	const m = empty();
	for (let i = 0; i < n; i++) m.channels.push(newChannel({ name: `${place} ${i + 1}`, number: i + 1, rxHz: 154e6 + i * 12500, txHz: 154e6 + i * 12500, rxOnly: true }));
	return encode(m);
};
const store = (image, seq) => {	// numbered as the radio does when a write is complete
	const b = imageToStore(image), v = new DataView(b.buffer, b.byteOffset), len = v.getUint16(6, true);
	v.setUint32(8, seq, true);
	v.setUint32(len, crc32(b.subarray(0, len)), true);
	return b;
};
const backup = async (parts, kind = "rfoundry", chip = new Uint8Array(0x1000000).fill(0xFF)) => {
	for (const [at, bytes] of parts) chip.set(bytes, at);
	return makeBundle({ radio: { board: "dm32", name: "Baofeng DM-32UV", model: "DM-32UV", chip: null }, firmware_now: { kind }, contents: "c7000-progmem+c7000-data", notes: [] },
		[{ file: "program-memory.bin", what: "c7000-progmem", addr: 0x03000000, data: new Uint8Array(0x1000), complete: true }, { file: "data-memory.bin", what: "c7000-data", addr: 0, data: chip, complete: true }]);
};
const names = async (zip) => decode((await openFile("backup.zip", zip)).image).channels.map((c) => c.name);
const code = async (zip) => { try { await openFile("backup.zip", zip); return null; } catch (e) { return e.code; } };
const A = 0x280000, B = 0x480000, OLD = 0x700000, hurt = (b) => { b[0x6000] ^= 1; return b; };
let failed = 0;
const test = async (name, fn) => { try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message.split("\n").slice(0, 8).join(" | ")}`); } };

await test("the copy written last is the codeplug, in either place", async () => {
	assert.deepEqual(await names(await backup([[A, store(plug("Cedar"), 5)], [B, store(plug("Mesa"), 6)], [OLD, plug("Pine").bytes]])), ["Mesa 1", "Mesa 2", "Mesa 3"]);
	assert.deepEqual(await names(await backup([[A, store(plug("Cedar"), 7)], [B, store(plug("Mesa"), 6)]])), ["Cedar 1", "Cedar 2", "Cedar 3"]);
});
await test("a damaged copy leaves the other one, as in the radio", async () => {
	assert.deepEqual(await names(await backup([[A, store(plug("Cedar"), 5)], [B, hurt(store(plug("Mesa"), 6))]])), ["Cedar 1", "Cedar 2", "Cedar 3"]);
	assert.equal(await code(await backup([[A, hurt(store(plug("Cedar"), 5))], [OLD, plug("Pine").bytes]])), "store_damaged", "said, not an old codeplug instead");
});
await test("more channels than before the store", async () => assert.equal((await names(await backup([[A, store(plug("Harbor", 1500), 1)]]))).length, 1500));
await test("a radio whose codeplug was never moved", async () => assert.deepEqual(await names(await backup([[OLD, plug("Pine", 1).bytes]])), ["Pine 1"]));
await test("no codeplug at all", async () => assert.equal(await code(await backup([])), "backup_no_codeplug"));
if (failed) process.exitCode = 1;
else console.log("all passed");
