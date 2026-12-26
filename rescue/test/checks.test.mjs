// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The list of checks shown before a check or a restore starts (radio.mjs: how to run)
import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../app/rescue.js";
import { sim, radioWith, full, change } from "./radio.mjs";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const last = { date: "2026-12-22T10:00:00Z", file: "x.zip", opens: true };
const states = (radio, backup, more) => Object.fromEntries(R.checks(radio, backup, { conf: sim.c, boot: true, last, now: NOW, ...more }).map((c) => [c.id, c.state]));
const good = { file: "pass", model: "pass", radio: "pass", firmware: "pass", cal: "pass", boot: "pass", last: "pass" };

test("each check passes on the radio's own backup, and says when it doesn't", async () => {
	const { radio, backup } = await full(radioWith());
	const only = (got, id, state) => assert.deepEqual(got, { ...good, [id]: state }, id);
	assert.deepEqual(states(radio, backup), good);
	only(states(radio, { ...backup, uid: "00" }), "radio", "fail");
	only(states(radio, backup, { boot: false }), "boot", "warn");
	only(states(radio, backup, { last: null }), "last", "warn");
	only(states(radio, backup, { last: { ...last, opens: false } }), "last", "warn");
	only(states(radio, backup, { last: { ...last, date: "2026-12-14T10:00:00Z" } }), "last", "warn");
	only(states(radio, backup, { last: { ...last, date: "not a date" } }), "last", "warn");
	only(states(radio, { ...backup, firmware: { kind: "empty" } }), "firmware", "warn");
	only(states({ ...radio, cal: { at: 0x9000, sha: radio.cal.sha } }, backup), "cal", "warn");
	only(states({ ...radio, cal: { at: null, sha: null } }, backup), "cal", "warn");
	only(states(radio, { ...backup, cal: { at: null, sha: null } }), "cal", "warn");
	const blank = backup.progmem.slice(), other = backup.progmem.slice();
	blank.fill(0xFF, R.APP_START);
	other.fill(0, 0, R.APP_START);
	only(states(radio, { ...backup, progmem: blank }), "firmware", "fail");
	only(states(radio, { ...backup, progmem: other }), "model", "fail");
	const old = states({ ...radio, cal: { at: null, sha: null } }, { ...backup, uid: null });
	assert.deepEqual([old.radio, old.cal], ["fail", "warn"], "an older backup and no calibration: not matched");
});

test("the bootloader is compared by the radio's checksums", async () => {
	const f = radioWith(), { s, backup } = await full(f);
	assert.equal(await R.sameBoot(s, backup), true);
	change(f.progmem, 0xB0CC);
	assert.equal(await R.sameBoot(s, backup), false);
});
