// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// What a restore does with the factory calibration (radio.mjs: how to run)
import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../app/rescue.js";
import { sim, radioWith, full, same, change } from "./radio.mjs";

test("a normal restore keeps a changed calibration; the repair puts it back, last", async () => {
	const f = radioWith(), d0 = f.q128.slice(), { s, backup } = await full(f);
	change(f.q128, 0x7C010);
	change(f.q128, 0x6000);
	change(f.q128, 0x900000);
	const page = f.q128.slice(0x7C000, 0x7D000);
	const radio = await R.identify(s), diff = await R.compare(s, backup), plan = R.restorePlan(radio, backup, diff);
	assert.deepEqual([plan.data, plan.kept.cal, plan.kept.area], [[0x900000], [0x7C000], [0x6000]]);
	await R.restore(s, radio, backup, plan, { conf: sim.c });
	assert.ok(same(f.q128.subarray(0x7C000, 0x7D000), page), "the calibration was not touched");
	const fix = R.restorePlan(radio, backup, await R.compare(s, backup), { repair: true });
	assert.deepEqual(fix.data, [0x6000, 0x7C000]);
	await R.restore(s, radio, backup, fix, { conf: sim.c });
	assert.ok(same(f.q128, d0));
	assert.equal(R.repairAllowed(await R.identify(s), backup).why, "same");
	await assert.rejects(R.restore(s, await R.identify(s), backup, { ...fix, data: [0x7C000] }, { conf: sim.c }), /can't be repaired/);
});

test("two pages tagged as calibration, or one that moved: stock's whole area is kept", async () => {
	const f = radioWith(), { s, backup } = await full(f);
	f.q128[0x9FFF] = 2;
	let radio = await R.identify(s);
	assert.equal(radio.cal.at, null);
	let plan = R.restorePlan(radio, backup, await R.compare(s, backup));
	assert.deepEqual([plan.data, plan.kept.area], [[], [0x9000]]);
	f.q128.set(f.q128.slice(0x7C000, 0x7D000), 0x9000);
	f.q128.fill(0xFF, 0x7C000, 0x7D000);
	radio = await R.identify(s);
	assert.equal(radio.cal.at, 0x9000);
	assert.equal(R.sameRadio(radio, { ...backup, uid: null }).same, true, "the same calibration elsewhere is the same radio");
	plan = R.restorePlan(radio, backup, await R.compare(s, backup));
	assert.deepEqual([plan.data, plan.kept.cal.slice().sort((a, b) => a - b)], [[], [0x9000, 0x7C000]]);
});

test("a decoded calibration copy is kept, an ordinary page there is restored", async () => {
	const f = radioWith(), { s, radio, backup } = await full(f);
	change(f.q128, R.COPY_AT + 0x800);
	assert.deepEqual(R.restorePlan(radio, backup, await R.compare(s, backup)).data, [R.COPY_AT]);
	f.q128.set(R.COPY_MAGIC, R.COPY_AT);
	const now = await R.identify(s);
	assert.deepEqual(R.restorePlan(now, backup, await R.compare(s, backup)).kept.cal, [R.COPY_AT]);
});
