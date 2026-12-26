// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// Back up, and which radio a backup is of (radio.mjs: how to run)
import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../app/rescue.js";
import { sim, WINBOND, makeBundle, radioWith, connect, full, same, change } from "./radio.mjs";

test("another radio's backup is refused, by unique ID, chip or calibration", async () => {
	const a = await full(radioWith({ chip: WINBOND }));
	const fb2 = radioWith({ chip: { ...WINBOND, uid: "ffeeddccbbaa0099" }, cal: 7 });
	const s = await connect(fb2), radio = await R.identify(s);
	assert.deepEqual(R.sameRadio(radio, a.backup), { same: false, by: "uid" });
	const old = { ...a.backup, uid: null };
	assert.deepEqual(R.sameRadio(radio, old), { same: false, by: "calibration" });
	assert.deepEqual(R.sameRadio({ ...radio, jedec: { ...radio.jedec, q128: "852018" } }, old), { same: false, by: "chip" });
	change(fb2.q128, 0x700000);
	const plan = R.restorePlan(radio, a.backup, await R.compare(s, a.backup));
	await assert.rejects(R.restore(s, radio, a.backup, plan, { conf: sim.c }), /isn't this radio's/);
	assert.equal(fb2.writes, 0);
});

test("an older backup without a unique ID is told by its calibration, and later by the remembered one", async () => {
	const f = radioWith(), { s, radio, backup } = await full(f);
	const old = { ...backup, uid: null }, known = {};
	assert.deepEqual(R.sameRadio(radio, old), { same: true, by: "calibration" });
	assert.equal(R.remember(known, radio), true);
	assert.equal(R.remember(known, radio), false);
	assert.equal(R.remember(known, { ...radio, cal: { at: 0x9000, sha: "another radio's" } }), false, "only the first calibration counts");
	f.q128.fill(0xFF, 0x7C000, 0x7D000);	// the calibration is lost
	const hurt = await R.identify(s);
	assert.equal(hurt.cal.at, null);
	assert.deepEqual(R.sameRadio(hurt, old), { same: null, by: null });
	assert.deepEqual(R.sameRadio(hurt, old, known), { same: true, by: "known" });
	assert.equal(R.repairAllowed(hurt, old).ok, false, "a radio that can't be told gets no calibration");
	assert.equal(R.repairAllowed(hurt, old, known).ok, true);
});

test("a noisy cable: the backup is still exact", async () => {
	const f = radioWith({ faults: { flip: 0.01 } });
	const { backup } = await full(f);
	assert.ok(same(backup.data, f.q128) && same(backup.progmem, f.progmem));
});

test("damaged, partial and foreign files are refused", async () => {
	const { bytes, backup } = await full(radioWith());
	const bad = bytes.slice();
	bad[bad.length >> 1] ^= 1;
	await assert.rejects(R.openBackup(bad), (e) => e.code === "file");
	await assert.rejects(R.openBackup(bytes.subarray(0, bytes.length - 100)), (e) => e.code === "file");
	await assert.rejects(R.openBackup(new Uint8Array(5000)), (e) => e.code === "file");
	const part = (file, what, data, complete = true) => ({ file, what, addr: 0, data, complete });
	const prog = part("program-memory.bin", "c7000-progmem", backup.progmem), data = part("data-memory.bin", "c7000-data", backup.data);
	const make = (board, parts) => makeBundle({ radio: { board, name: board }, firmware_now: null }, parts);
	await assert.rejects(make("dm32", [prog]).then(R.openBackup), (e) => e.code === "partial");
	await assert.rejects(make("dm32", [prog, { ...data, complete: false }]).then(R.openBackup), (e) => e.code === "partial");
	await assert.rejects(make("dm1701", [prog, data]).then(R.openBackup), (e) => e.code === "model");
});

test("a chip that gives no unique ID still backs up, and its calibration tells it", async () => {
	const { radio, name, backup } = await full(radioWith({ chip: { jedec: "ef4018", uid: null } }));
	assert.equal(radio.uid, null);
	assert.equal(R.sameRadio(radio, backup).by, "calibration");
	assert.match(name, /^DM32UV_Full_[0-9a-f]{6}_\d{4}-\d\d-\d\d_\d{4}\.zip$/);
});

test("ranges reads as the page shows it", () => {
	assert.deepEqual(R.ranges([0x2000, 0x1000, 0x700000]), ["0x001000-0x002FFF", "0x700000-0x700FFF"]);
});
