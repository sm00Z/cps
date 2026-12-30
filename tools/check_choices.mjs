// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The firmware builder's choices (static/js/flasher/choices.js): whatever is clicked, in any order, the set can be built.
// From the repository root: node tools/check_choices.mjs [the firmware's config/picker.json]
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { Choices, buildKey } from "../static/js/flasher/choices.js";
const { Choices: Builder } = createRequire(import.meta.url)("../electron/builder/build.js");
const FW = new URL("../../firmware/", import.meta.url).pathname, from = process.argv[2];
const file = JSON.parse(readFileSync(from || new URL("../data/picker.json", import.meta.url), "utf8"));
const table = file.table ?? file;
table.sizes ??= { base: [150000, 100000], error: [10000, 3000], sizes: Object.fromEntries(table.groups.flatMap((g) => g.items).flatMap((i) => [...i.main, ...i.parts]).map((s, n) => [s, [2000 + n * 100, 500 + n * 20]])) };
table.size ??= { flash: 901120, ram: 211456 };
let tests = 0, failed = 0, x = 12345;
const rnd = (n) => (x = (x * 1103515245 + 12345) % 2147483648) % n;
const ok = (good, what) => { tests++; if (!good) { failed++; if (failed < 20) console.log("FAIL", what); } };
const b = new Builder(table);
const sound = (c, what) => {
	const sw = c.switches(), fault = b.fault(sw);
	ok(!fault, `${what}: ${fault}`);
	for (const id of c.on) ok(c.byId.get(id).main.every((s) => sw.has(s)), `${what}: ${id} is checked but not in the build`);
	for (const s of sw) ok(c.on.has(c.owner.get(s).id), `${what}: ${s} is in the build, its choice isn't checked`);
};
for (const p of table.presets) {
	const c = new Choices(table);
	c.preset(p);
	sound(c, p);
	ok(c.presetNow() === p, `${p} is known as ${c.presetNow()}`);
	const theirs = execFileSync("python3", ["tools/picker.py", "preset", p], { cwd: FW, encoding: "utf8" }).trim().split(/\s+/).filter((w) => w.endsWith("=y")).map((w) => w.slice(7, -2));
	const ours = [...b.switches(c.switches())];
	ok(theirs.sort().join() === ours.sort().join(), `${p} isn't the firmware project's: ${theirs.filter((s) => !ours.includes(s))} | ${ours.filter((s) => !theirs.includes(s))}`);
}
{	// what is no choice: in every build, or with its system, and never asked about
	const c = new Choices(table), has = (code) => { c.read(code); return new Set(c.whole()); }, none = has("none"), dmr = has("dmr"), all = has("p25t nxdn dmrt sms fire callpos");
	for (const s of ["SCAN", "SCAN_THOROUGH", "SCAN_ZONES", "LATCH_KEYS", "SUBTONE", "TONE_SCAN", "RSSI_GRAPH", "UNITS", "SIG_TONES", "KEY_SOUND", "RX_EXT", "WEAK_UHF", "CHANNEL_LIST", "CHANNEL_EDIT", "ZONE_EDIT", "FONT_AA"])
		ok(none.has(s) && !c.owner.has(s), `${s} is in every build`);
	for (const s of ["W2_AUDIO", "DIGITAL_RX_TRIM", "DIGITAL_RX_AUTO", "VFO_DMR", "VFO_AUTO", "CHANNEL_HEAR_ALL", "CONTACT_EDIT", "DMR_TALKER_ALIAS", "DMR_EMERGENCY"]) ok(dmr.has(s) && !none.has(s) && !c.owner.has(s), `${s} comes with DMR`);
	for (const s of ["P25_ALIAS", "P25_GPS", "P25_SITES", "P25_ZONE_FOLLOW", "SCAN_P25T", "NXDN_RX_FILTER", "DMR_CAPPLUS", "DMR_TMS", "DTMF_PAGES", "TONE_LEARN", "FIRE_VOICE", "DTMF_VOICE"]) ok(all.has(s) && !dmr.has(s) && !c.owner.has(s), `${s} comes with its system`);
	ok(!has("p25").has("P25_GPS") && !has("fire").has("FIRE_VOICE") && !has("fire").has("DTMF_VOICE") && has("fire").has("DTMF_PAGES"), "parts of two choices come with both");
}
for (const i of b.items) {
	const c = new Choices(table);
	const told = c.set(i.id, true);
	sound(c, `${i.id} alone`);
	ok(c.on.has(i.id) && told.on.includes(i.id) && !told.off.length, `${i.id} comes on`);
	c.preset("all");
	const was = new Set(c.on), t2 = c.set(i.id, false);
	sound(c, `all but ${i.id}`);
	ok(!c.on.has(i.id) && t2.off.length === was.size - c.on.size, `${i.id} goes off, and what goes with it is told`);
}
for (const s of b.placed) {
	const c = new Choices(table);
	c.setSwitch(s, true);
	sound(c, `${s} alone`);
	ok(c.switches().has(s), `${s} comes on by itself`);
	c.preset("all");
	c.setSwitch(s, true);
	ok(c.switches().has(s), `${s} comes on with everything`);
	c.setSwitch(s, false);
	sound(c, `all but ${s}`);
	ok(!c.switches().has(s), `${s} goes off`);
	c.setSwitch(s, true);
	ok(c.switches().has(s), `${s} comes on again`);
}
const codes = [], sets = [];
for (let n = 0; n < 400; n++) {
	const c = new Choices(table);
	for (let k = 0; k < 25; k++) {
		const before = c.copy();
		if (rnd(3)) c.set(b.items[rnd(b.items.length)].id, !!rnd(2)); else c.setSwitch(b.placed[rnd(b.placed.length)], !!rnd(2));
		sound(c, `clicks ${n}.${k}`);
		const again = new Choices(table);
		ok(again.read(c.code())?.length === 0 && [...again.switches()].sort().join() === [...c.switches()].sort().join(), `the code of ${n}.${k}: ${c.code()}`);
		if (!rnd(20)) c.take(before);
	}
	codes.push(c.code());
	sets.push([...c.switches()].sort().join());
}
{	// the firmware project reads the codes the same way (its GitHub build)
	const theirs = execFileSync("python3", ["tools/picker.py", "codes"], { cwd: FW, encoding: "utf8", input: codes.join("\n") }).replace(/\n$/, "").split("\n");
	for (const [n, s] of sets.entries()) ok(theirs[n] === s, `${codes[n]} is ${theirs[n]} there, ${s} here`);
}
{	// room: with less of it, choices are refused, and turning off what is offered lets them in
	for (const [k, m] of [[0, "flash"], [1, "ram"]]) {
		const small = structuredClone(table), c0 = new Choices(small);
		c0.preset("safety");
		small.size[m] = c0.size()[k] + small.room[m] - table.sizes.error[k];
		const c = new Choices(small);
		c.preset("safety");
		const no = c.items.map((i) => i.id).filter((id) => c.tooBig(id));
		ok(no.every((id) => c.mayNotFit(id)), `what is too big for ${m} may not fit either`);
		for (const { id } of c.items) {	// the warning: the guess with it is over a limit, on or alone
			const d = c.copy(), had = d.size();
			d.set(id, true);
			const now = d.exact() ?? d.size(), over = !c.on.has(id) && [0, 1].some((x) => now[x] > d.most()[x] && d.size()[x] > had[x]);
			ok(c.mayNotFit(id) === over, `the warning for ${id} in ${m}`);
		}
		ok(no.length > 0 && no.every((id) => !c.on.has(id)), `too big for ${m}: ${no}`);
		for (const id of no) {
			ok(c.tooBig(id).memory === m, `${id} doesn't fit ${m}`);
			const d = c.copy(), had = d.on.size;
			for (let left = 40; d.tooBig(id) && left; left--) { const r = d.roomFrom(m, id); if (!r.length) break; d.set(r[0].id, false); }
			ok(!d.tooBig(id) && d.on.size < had, `room for ${id} in ${m}`);
			d.set(id, true);
			sound(d, `${id} after making room`);
			ok(d.on.has(id), `${id} came on after making room`);
		}
	}
}
{	// a build that came out too big: what is offered to be turned off frees enough, of both memories
	const c = new Choices(table);
	c.preset("all");
	const was = c.size(), without = (ids) => { const d = c.copy(); for (const id of ids) d.set(id, false); const n = d.size(); return [was[0] - n[0], was[1] - n[1]]; };
	for (const need of [[1, 0], [3000, 0], [0, 500], [20000, 900], [60000, 0], [150000, 8000], [0, 20000]]) {
		const { one, all } = c.enough({ flash: need[0], ram: need[1] }), fits = (ids) => without(ids).every((x, k) => x >= need[k]);
		ok(one.length || all.length > 1, `something to turn off for ${need}`);
		ok(one.every((id) => fits([id])) && (!all.length || fits(all)), `${need}: ${one} | ${all} frees enough`);
		ok(!one.length || [...c.on].every((id) => one.includes(id) === fits([id])), `${need}: every choice that is enough alone is offered`);
	}
	ok(JSON.stringify(c.enough({ flash: 9e6 })) === '{"one":[],"all":[]}', "nothing is offered when nothing is enough");
}
{	// codes: from another version, by hand, not one at all
	const c = new Choices(table);
	ok(JSON.stringify(c.read("dmr p25 laser")) === '["laser"]' && c.on.has("p25"), "a word from a newer version is told, the rest used");
	ok(c.read("p25t") && c.on.has("dmr") && c.on.has("p25"), "what a choice needs comes along");
	for (const bad of ["", "   ", "hello there!", "<b>", "laser"]) ok(c.read(bad) === null, `not a code: "${bad}"`);
	c.read("none");
	ok(c.switches().size === 0 && c.code() === "none", "nothing chosen has a code too");
	ok(await buildKey("k", new Set(["A", "B"])) === await buildKey("k", new Set(["B", "A"])) && await buildKey("k", new Set(["A"])) !== await buildKey("j", new Set(["A"])), "the key of a build");
}
console.log(failed ? `${failed} of ${tests} failed` : `${tests} checks, all passed`);
process.exit(failed ? 1 : 0);
