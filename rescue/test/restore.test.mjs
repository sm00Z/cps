// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// Check and restore (radio.mjs: how to run)
import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../app/rescue.js";
import { sim, WINBOND, PUYA, Stub, SECTOR, quiet, radioWith, full, same, change } from "./radio.mjs";

for (const [name, chip] of [["Winbond", WINBOND], ["Puya", PUYA]]) {
	test(`${name}: back up, change both chips, check, restore, nothing differs`, async () => {
		const f = radioWith({ chip });
		const p0 = f.progmem.slice(), d0 = f.q128.slice();
		const { s, radio, bytes, backup } = await full(f);
		assert.equal(radio.uid, chip.uid);
		assert.equal(radio.cal.at, 0x7C000);
		assert.ok(same(backup.progmem, p0) && same(backup.data, d0));
		assert.equal((await R.openBackup(bytes)).uid, chip.uid);
		assert.equal(f.writes, 0, "a backup writes nothing");

		for (const a of [0xC000, 0x40000, 0xE8010]) change(f.progmem, a);
		for (const a of [0x5000, 0x200000, 0x700010, 0xFFF004]) change(f.q128, a);
		f.q128.fill(0x11, 0x860000, 0x862000);
		const diff = await R.compare(s, backup);
		assert.deepEqual(diff, { prog: [0xC000, 0x40000, 0xE8000], data: [0x5000, 0x200000, 0x700000, 0x860000, 0x861000, 0xFFF000] });
		assert.equal(f.writes, 0, "a check writes nothing");
		const plan = R.restorePlan(radio, backup, diff);
		assert.deepEqual(plan.kept, { boot: [], cal: [], area: [] });
		const res = await R.restore(s, radio, backup, plan, { conf: sim.c });
		assert.equal(res.written, 9);
		assert.ok(same(f.progmem, p0) && same(f.q128, d0));
		assert.deepEqual(await R.compare(s, backup), { prog: [], data: [] });
	});
}

test("another radio plugged in after the check gets nothing", async () => {
	const f = radioWith(), { s, radio, backup } = await full(f);
	change(f.q128, 0x300000);
	const plan = R.restorePlan(radio, backup, await R.compare(s, backup));
	f.ids.q128 = { ...WINBOND, uid: "0102030405060708" };
	await assert.rejects(R.restore(s, radio, backup, plan, { conf: sim.c }), /another radio answered/);
	assert.equal(f.writes, 0);
});

test("a sector that reads back wrong is written again; one that never holds stops the restore", async () => {
	const f = radioWith(), d0 = f.q128.slice(), { s, radio, backup } = await full(f);
	change(f.q128, 0x300000);
	const plan = R.restorePlan(radio, backup, await R.compare(s, backup));
	f.faults.badWrite = 3;
	await assert.rejects(R.restore(s, radio, backup, plan, { conf: sim.c }), /reads back wrong after 3 writes/);
	f.faults.badWrite = 1;
	await R.restore(s, radio, backup, plan, { conf: sim.c });
	assert.ok(same(f.q128, d0));
});

test("the data memory write refuses protected, odd and unasked-for sectors before writing any", async () => {
	const f = radioWith(), { s, backup } = await full(f);
	const keep = [{ mem: "data", start: 0x7C000, end: 0x7D000, what: "calibration" }];
	await assert.rejects(s.writeData(backup.data, [0x900000, 0x7C000], { protect: keep }), /protected region/);
	await assert.rejects(s.writeData(backup.data, [0x900001], { protect: keep }), /not a data memory sector/);
	await assert.rejects(s.writeData(backup.data, [0x1000000], { protect: keep }), /not a data memory sector/);
	await assert.rejects(s.writeData(backup.data, [0x900000]), /needs its protected regions/);
	await assert.rejects(s.writeData(backup.data.subarray(1), [0x900000], { protect: keep }), /image is/);
	const editor = new Stub(f.stream, { log: quiet });	// the editor's flasher
	await editor.attach();
	await editor.configure({ ...sim.c.boards.dm32.stub_board, protect: sim.c.boards.dm32.protect });
	await assert.rejects(editor.writeData(backup.data, [0x900000], { protect: keep }), /only read here/);
	await assert.rejects(editor.writeSector(0x900000, backup.data.subarray(0, SECTOR), "q128"), /only read here/);
	assert.equal(f.writes, 0);
});

test("the bootloader is never written, and a difference in it is told", async () => {
	const f = radioWith(), { s, radio, backup } = await full(f);
	change(f.progmem, 0xB0CC);
	const plan = R.restorePlan(radio, backup, await R.compare(s, backup));
	assert.deepEqual([plan.kept.boot, plan.prog], [[0xB000], []]);
	const res = await R.restore(s, radio, backup, plan, { conf: sim.c });
	assert.equal(res.written, 0);
	await assert.rejects(s.writeProgram(backup.progmem.subarray(0xB000, 0xC000), 0xB000, { appStart: 0xC000, appEnd: 0x100000 }), /outside the application/);
});
