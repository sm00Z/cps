// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The editor offers what a radio with someone's own choice of features does, no more and no less: for each choice of the
// firmware's feature picker left out alone, and each preset, the settings, their values and the buttons' functions on the
// editor's pages compared with that firmware's own menus.
//     node tools/check_left_out.mjs [firmware source]
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { promisify } from "node:util";
import { cpus } from "node:os";
import { RADIO_SETTINGS } from "../static/js/codeplug/radiosettings.js";
import { LACKS, runs } from "../static/js/codeplug/radiofeatures.js";
import { KEY_FNS, KEY_FN_FEATURE, KEY_FN_RETIRED, KEY_FN_NOT_HERE } from "../static/js/codeplug/records.js";

const root = new URL("..", import.meta.url).pathname, fw = process.argv[2] ?? ["firmware", "sm00Z-firmware"].map((d) => `${root}../${d}`).find((d) => existsSync(`${d}/core`));
const run = async (...a) => (await promisify(execFile)("python3", a, { maxBuffer: 1 << 26 })).stdout;
const table = JSON.parse(readFileSync(`${fw}/config/picker.json`, "utf8"));
const told = new Set([...readFileSync(`${fw}/core/hostlink/build_info.c`, "utf8").matchAll(/"([A-Z0-9_,]+)"/g)].flatMap((m) => m[1].split(",")).filter(Boolean));
const items = table.groups.flatMap((g) => g.items), all = items.map((i) => i.id);
const sets = [["everything", all.join(" ")], ...all.map((id) => [`without ${id}`, null, id]), ["only plain FM", "none"],
	...items.flatMap((i) => i.parts.map((p) => [`without the part ${p}`, `${all.join(" ")} -${p}`]))];
// A choice left out takes what needs it along
const needs = (s) => (table.needs[s] ?? []);
const without = (id) => {
	const gone = new Set(items.find((i) => i.id === id).main), ids = new Set(all);
	for (let more = true; more;) {
		more = false;
		for (const i of items) if (ids.has(i.id) && i.main.some((s) => gone.has(s) || needs(s).some((n) => [].concat(n).every((x) => gone.has(x))))) { ids.delete(i.id); [...i.main, ...i.parts].forEach((s) => gone.add(s)); more = true; }
	}
	return [...ids].join(" ") || "none";
};
let failed = 0;
{	// the switches a radio tells by lacks=: the same order in both, and every choice told one way or the other
	const c = readFileSync(`${fw}/core/hostlink/build_info.c`, "utf8"), theirs = [...c.matchAll(/LACK\((\d+), CONFIG_(\w+)\)/g)].map((m) => [Number(m[1]), m[2]]);
	const bad = theirs.length !== LACKS.length || theirs.some(([n, f], i) => n !== i || LACKS[i] !== f);
	const silent = items.flatMap((i) => [...i.main, ...i.parts]).filter((s) => !told.has(s) && !LACKS.includes(s));
	if (bad || silent.length || LACKS.length > 32) { failed++; console.log("FAIL lacks=: the order differs, or no word of", silent.join(" ")); }
}
const lines = new Map();	// what is wrong -> the sets it is wrong in
const wrong = (what, set) => { failed++; lines.set(what, [...(lines.get(what) ?? []), set]); };
const one = async ([name, code, id]) => {
	const args = (await run(`${fw}/tools/picker.py`, "args", "code", ...(code ?? without(id)).split(" "))).trim().split(" ");
	const radio = JSON.parse(await run(`${fw}/sm00z/menu-settings.py`, ...args));
	// what is always there stays out all the same without the system it belongs to
	const on = new Set([...Object.keys(table.core).filter((c) => !args.includes(`CONFIG_${c}=n`)), ...args.filter((a) => a.endsWith("=y")).map((a) => a.slice(7, -2))]);
	// (told with a switch or two, without one of their own: build_info.c)
	if (on.has("KEY_SOUND")) on.add("KEY_QUIET");
	if (on.has("P25_TRUNK")) on.add("REPLY_WAIT");
	if (on.has("PAGERS") && on.has("ALERTS")) on.add("PAGER_SOUND");
	if (["FIRE_TONES", "DMR_EMERGENCY", "WEATHER", "PAGERS"].some((x) => on.has(x))) on.add("ALERT_SCREENS");
	const list = [...on].filter((f) => told.has(f) || LACKS.includes(f)).concat("TOLD"), has = (f) => runs(list, f);
	const menu = new Map(radio.settings.map((s) => [s.id, s]));
	const rows = new Map();	// (two rows of one code: only one is there at a time)
	for (const s of RADIO_SETTINGS) if (!s.tx && (!rows.has(s.code) || has(s.feature))) rows.set(s.code, s);
	for (const s of rows.values()) {
		const sid = everything.codes[s.code]?.id;
		if (!everything.settings.some((x) => x.id === sid)) continue;	// (on a page of its own: check_radio_settings.mjs)
		const there = menu.get(sid), shown = has(s.feature);
		if (shown && !there) wrong(`"${s.label}" is on the page, not in the radio`, name);
		if (!shown && there) wrong(`"${s.label}" is in the radio, not on the page`, name);
		if (shown && there && s.options && there.options) {
			const ours = s.options.filter(([, , f]) => has(f)).map(([v]) => v), theirs = there.options.map(([v]) => v);
			for (const v of ours) if (!theirs.includes(v)) wrong(`"${s.label}": its choice ${v} (${s.options.find(([x]) => x === v)[1]}) isn't in the radio`, name);
			for (const v of theirs) if (!ours.includes(v)) wrong(`"${s.label}": the radio's choice ${v} isn't on the page`, name);
		}
	}
	const keys = new Set(radio.keys.map((k) => k.fn));
	KEY_FNS.forEach((label, fn) => {
		if (!label || KEY_FN_RETIRED.includes?.(fn) || KEY_FN_NOT_HERE.includes?.(fn) || !everything.keys.some((k) => k.fn === fn)) return;
		if (has(KEY_FN_FEATURE[fn]) !== keys.has(fn)) wrong(`button function ${fn} (${label}) is ${keys.has(fn) ? "in the radio, not on the page" : "on the page, not in the radio"}`, name);
	});
};
let everything;
everything = JSON.parse(await run(`${fw}/sm00z/menu-settings.py`, ...(await run(`${fw}/tools/picker.py`, "args", "code", ...all)).trim().split(" ")));
const queue = [...sets];
await Promise.all(Array.from({ length: Math.min(12, cpus().length) }, async () => { for (let s; (s = queue.shift());) await one(s).catch((e) => wrong(`the check itself: ${String(e.stderr || e.message).slice(0, 200)}`, s[0])); }));
for (const [what, where] of [...lines].sort()) console.log(`FAIL ${what}: ${where.slice(0, 6).join(", ")}${where.length > 6 ? ` and ${where.length - 6} more` : ""}`);
console.log(failed ? `${lines.size} things wrong` : `${sets.length} sets of features, all passed`);
process.exit(failed ? 1 : 0);
