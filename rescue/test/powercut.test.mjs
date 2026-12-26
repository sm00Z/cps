// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// Power lost in the middle of a restore (radio.mjs: how to run)
import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../app/rescue.js";
import { sim, radioWith, connect, full, same, change } from "./radio.mjs";

for (const cut of [0, 3, 6]) {
	test(`power lost at write ${cut + 1}: connect again, restore again, nothing differs`, { concurrency: true }, async () => {
		const f = radioWith(), p0 = f.progmem.slice(), d0 = f.q128.slice(), { s, radio, backup } = await full(f);
		for (const a of [0xC000, 0x20000, 0x30000]) change(f.progmem, a);
		for (const a of [0x4000, 0x300000, 0x710000, 0xF00000]) change(f.q128, a);
		f.cutAfter = cut;
		s.retries = 0;
		await assert.rejects(R.restore(s, radio, backup, R.restorePlan(radio, backup, await R.compare(s, backup)), { conf: sim.c }));
		const s2 = await connect(f), now = await R.identify(s2);
		assert.equal(R.sameRadio(now, backup).same, true);
		await R.restore(s2, now, backup, R.restorePlan(now, backup, await R.compare(s2, backup)), { conf: sim.c });
		assert.ok(same(f.progmem, p0) && same(f.q128, d0));
	});
}
