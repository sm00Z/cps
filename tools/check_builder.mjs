// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The program's firmware builder (electron/builder) against the firmware project's own build: random sets of choices, each
// built both ways, the images compared byte for byte and the stack check's figures number for number. From the repository root:
//
//     node tools/check_builder.mjs <kit.json.gz> <compiler folder> <new work folder> [sets, 6] [seed, 1] [set by name: all, small, all+TRACE_LOG, ham-YSF, ...]
//
// The kit is one made from the firmware's commit as it is now (sm00z/firmware sm00z/make-kit.py).
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
const { createBuilder, Choices } = createRequire(import.meta.url)("../electron/builder/build.js");
const [kitFile, compiler, dir, n = "6", seed = "1", ...named] = process.argv.slice(2);
const FW = new URL("../../firmware/", import.meta.url).pathname, work = resolve(dir, "cps");
let failed = 0, x = Number(seed) * 7919 + 13;
const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
const b = createBuilder({ kitFile, compiler, work }), about = b.about(), t = new Choices(about.table);
const trim = (on) => {
	for (let more = true; more; ) {
		more = false;
		for (const s of on) if (t.unmet(on, s).length || on.has(about.table.instead[s])) { on.delete(s); more = true; }
	}
	return on;
};
const sets = named.map((p) => {
	const [preset, ...more] = p.split(/(?=[+-])/), on = new Set(t.items.filter((i) => i.presets.includes(preset)).flatMap((i) => [...i.main, ...i.parts]));
	for (const m of more) if (!t.placed.includes(m.slice(1))) throw new Error(`no choice is called ${m.slice(1)}`); else if (m[0] === "+") on.add(m.slice(1)); else on.delete(m.slice(1));
	return [p, trim(on)];
});
for (let i = 0; i < Number(n); i++) {
	const share = [0.4, 0.7, 0.9, 0.97][i % 4];
	sets.push([`mix ${seed}-${i}`, trim(new Set(t.placed.filter(() => rnd() < share)))]);
}
const env = { ...process.env, PATH: `${compiler}/bin:${process.env.PATH}`, SOURCE_DATE_EPOCH: String(about.git_time) };
for (const [name, on] of sets) {
	const began = Date.now(), made = resolve(dir, `make-${name.replace(" ", "-")}`);	// a new one each: its stack check reads all it finds
	mkdirSync(made, { recursive: true });
	const r = await b.build(on).catch((e) => ({ error: e }));
	const took = ((Date.now() - began) / 1000).toFixed(1);
	if (r.error) { failed++; console.log(`FAIL ${name}: ${r.error.message.slice(0, 600)}`); continue; }
	const all = t.switches(on), args = ["-s", `-j8`, "BOARD=dm32", "VARIANT=scanner", `BUILD=${made}`, `RFOUNDRY_VERSION=${about.git}`, `RFOUNDRY_GIT_TIME=${about.git_time}`, `RFOUNDRY_RELEASE=${about.label}-custom`,
		...[...t.placed, ...Object.keys(about.table.follows)].map((s) => `CONFIG_${s}=${all.has(s) ? "y" : "n"}`), ...(r.stacks.length ? [`STACK_DEFS=${r.stacks.join(" ")}`] : [])];
	const m = spawnSync("make", args, { cwd: FW, env, encoding: "utf8" });
	if (m.status !== 0) { failed++; console.log(`FAIL ${name}: make: ${m.error?.message ?? m.stderr.slice(-400)}`); continue; }
	spawnSync("make", [...args, "stack-check", `STACK_CHECK_ARGS=--json ${made}/stacks.json`], { cwd: FW, env });
	const same = Buffer.compare(Buffer.from(r.image), readFileSync(`${made}/rfoundry_dm32.bin`)) === 0;
	const theirs = JSON.parse(readFileSync(`${made}/stacks.json`, "utf8")).tasks.map((q) => `${q.name} ${q.stack} ${q.free}`).join(), ours = r.tasks.map((q) => `${q.name} ${q.stack} ${q.free}`).join();
	if (!same || theirs !== ours) failed++;
	console.log(`${same && theirs === ours ? "ok  " : "FAIL"} ${name}: ${on.size} switches, ${r.image.length} bytes, ${took} s${r.stacks.length ? ", stacks enlarged" : ""}${same ? "" : ", the image differs"}${theirs === ours ? "" : `, the figures differ: ${ours} | ${theirs}`}`);
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
