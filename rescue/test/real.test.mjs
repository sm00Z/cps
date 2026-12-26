// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// Real backups, when RESCUE_BACKUPS names their folder (radio.mjs: how to run)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import * as R from "../app/rescue.js";
import { fb, WINBOND, PUYA, radioWith, connect, same, change } from "./radio.mjs";

const DIR = process.env.RESCUE_BACKUPS;
const zips = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? zips(p) : /\.zip$/i.test(n) ? [p] : []; });

test("real backups: read, told apart, and stock restored over a changed radio and back", { skip: !DIR && "RESCUE_BACKUPS not given" }, async () => {
	const all = [];
	for (const p of zips(DIR)) {
		try { all.push({ p, b: await R.openBackup(readFileSync(p)) }); } catch (e) { console.log(`# ${p.split("/").pop()}: ${e.code}`); }
	}
	assert.ok(all.length >= 2);
	for (const { p, b } of all) {
		console.log(`# ${p.split("/").slice(-2).join("/")}: ${b.firmware.kind}, chip ${b.jedec.q128}, calibration at 0x${b.cal.at.toString(16)}`);
		const uid = b.jedec.q128 === "852018" ? PUYA.uid : WINBOND.uid;
		const f = radioWith({ progmem: b.progmem.slice(), q128: b.data.slice(), chip: { jedec: b.jedec.q128, uid } });
		const s = await connect(f), radio = await R.identify(s);
		for (const o of all) assert.equal(R.sameRadio(radio, o.b).same, o.b.cal.sha === b.cal.sha);
		for (const o of all.filter((x) => x.b.cal.sha === b.cal.sha && x !== all.find((y) => y.p === p))) {
			const plan = R.restorePlan(radio, o.b, await R.compare(s, o.b));
			await R.restore(s, radio, o.b, plan, { conf: fb.c7000 });
			assert.ok(same(f.q128, o.b.data) && same(f.progmem.subarray(0xC000), o.b.progmem.subarray(0xC000)));
			assert.deepEqual(plan.kept.area.concat(plan.kept.cal), []);
		}
		// stock ran meanwhile: its own pages moved on, the calibration page didn't
		for (const a of [0x1000, 0x2000, 0x150000]) change(f.q128, a);
		await R.restore(s, radio, b, R.restorePlan(radio, b, await R.compare(s, b)), { conf: fb.c7000 });
		assert.ok(same(f.q128, b.data) && same(f.progmem.subarray(0xC000), b.progmem.subarray(0xC000)));
	}
});
