// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The firmware builder (electron/builder) when things go wrong: files taken from the compiler or cut short, an unpacking
// left half done, a full disk, folders that can't be written, a page that leaves, a stop, damaged firmware kept from
// before. Each has to be told for what it is, and the next build has to work and give the same firmware.
//     node tools/check_builder_faults.mjs <kit.json.gz> <compiler.br> <new folder>
// A full disk needs a small one: unshare -rm sh -c 'mount -t tmpfs -o size=60m none <dir> && node ... --disk <dir>'
import { createServer, request } from "node:http";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Choices, buildKey } from "../static/js/flasher/choices.js";
const { createBuilderServer } = createRequire(import.meta.url)("../electron/builder/server.js");
const [kit, compilerFile, dir] = process.argv.slice(2), disk = process.argv.indexOf("--disk") > 0 ? process.argv[process.argv.indexOf("--disk") + 1] : null;
const table = JSON.parse(readFileSync(join(kit, "../picker.json"), "utf8"));
const c = new Choices(table.table); c.preset("small");
const on = [...c.switches()], key = await buildKey(table.id, on);
let failed = 0;
const check = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${more}`}`); };
async function serve(data, more = {}) {
	const handle = createBuilderServer({ kit, compilerFile, data, ...more });
	const s = createServer((q, r) => { if (!handle(q, r)) r.writeHead(404).end(); });
	await new Promise((r) => s.listen(0, "127.0.0.1", r));
	const at = (path, method = "GET", body = null, then = () => {}) => new Promise((ok, no) => {
		const q = request({ port: s.address().port, path: `/sm00z-builder/${path}`, method, headers: { "sec-fetch-site": "same-origin" } }, (r) => {
			const parts = []; r.on("data", (d) => { parts.push(d); then(String(d), q); }); r.on("end", () => ok({ code: r.statusCode, body: Buffer.concat(parts) })); r.on("error", () => ok(null));
		});
		q.on("error", (e) => (q.destroyed ? ok(null) : no(e))); q.end(body ?? undefined);
	});
	return { at, close: () => s.close(), build: async (then) => { const r = await at(`build?key=${key}`, "POST", JSON.stringify({ on }), then); return r && JSON.parse(r.body.toString().trim().split("\n").at(-1)); } };
}
const files = (d) => readdirSync(d, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath ?? f.path, f.name));

if (disk) {	// the small disk alone
	const s = await serve(join(disk, "b")), r = await s.build();
	check("a full disk is told as one", r.error === "disk_full", JSON.stringify(r).slice(0, 300)); s.close();
	process.exit(failed ? 1 : 0);
}
if (existsSync(dir)) throw new Error("a new folder, please");
mkdirSync(dir, { recursive: true });
const data = join(dir, "b"), made = join(data, "made"), tool = join(data, "compiler");
let s = await serve(data), r = await s.build();
check("a first build", r.done?.from === "built", JSON.stringify(r).slice(0, 300));
const want = r.done?.sha256, again = async (what) => {
	// (the firmware kept is put aside, so it is built)
	if (existsSync(join(made, `${key}.json`))) renameSync(join(made, `${key}.json`), join(made, `aside-${Date.now()}`));
	const x = await s.build(); check(`${what}: the next build works and is the same`, x.done?.from === "built" && x.done.sha256 === want, JSON.stringify(x).slice(0, 300)); return x;
};
r = await s.build(); check("the same choices again: kept, not built", r.done?.from === "kept" && r.done.sha256 === want);
const img = await s.at(`image?key=${key}`); check("its image is the one told", createHash("sha256").update(img.body).digest("hex") === want);
// Kept firmware damaged: not given out, built again
const bin = join(made, `${key}.bin`), b = readFileSync(bin); b[1000] ^= 1; writeFileSync(bin, b);
check("damaged kept firmware isn't given out", (await s.at(`image?key=${key}`)).code === 404);
r = await s.build(); check("... and is built again", r.done?.from === "built" && r.done.sha256 === want);
truncateSync(join(made, `${key}.json`), 20); r = await s.build(); check("a cut description: built again", r.done?.from === "built" && r.done.sha256 === want);
// The compiler loses a file while the program runs
const cc1 = files(tool).find((f) => /cc1(\.exe)?$/.test(f)), size = statSync(cc1).size;
renameSync(cc1, join(dir, "cc1-taken")); await again("the compiler's own part taken away"); check("... put back", statSync(cc1).size === size);
truncateSync(cc1, 1000); await again("a part cut short");
const h = files(tool).find((f) => f.endsWith("stdint.h")); renameSync(h, join(dir, "stdint-taken")); await again("a header taken away");
// An unpacking left half done
writeFileSync(join(tool, "ready"), ""); renameSync(files(tool).find((f) => /csky-elf-gcc(\.exe)?$/.test(f)), join(dir, "gcc-taken"));
s.close(); s = await serve(data); await again("an unpacking left half done, the program started anew");
// Stop, and a page that leaves
if (existsSync(join(made, `${key}.json`))) renameSync(join(made, `${key}.json`), join(made, "aside-stop"));
let told = 0;
r = await s.build((d) => { if (d.includes('"compile"') && !told++) s.at("stop", "POST"); }); check("stopped: told so", r.error === "stopped", JSON.stringify(r).slice(0, 200));
check("... and nothing is kept", !existsSync(join(made, `${key}.json`)));
told = 0; await s.build((d, q) => { if (d.includes('"compile"') && !told++) q.destroy(); }).catch(() => {});
await new Promise((x) => setTimeout(x, 1500)); await again("the page left in the middle");
// Two at once
if (existsSync(join(made, `${key}.json`))) renameSync(join(made, `${key}.json`), join(made, "aside-two"));
let second = null;
r = await s.build((d) => { second ??= s.at(`build?key=${key}`, "POST", JSON.stringify({ on })); }); check("two at once: the second is refused", (await second).code === 409); check("... the first is finished", r.done?.sha256 === want);
// A folder it may not write (nothing to see for root)
if (process.getuid?.() !== 0) {
	const shut = join(dir, "shut"); mkdirSync(shut); chmodSync(shut, 0o555);
	const n = await serve(join(shut, "b")), x = await n.build(); check("a folder that can't be written", x.error === "no_access", JSON.stringify(x).slice(0, 300)); n.close();
}
// The compiler's file itself damaged or missing
const bad = join(dir, "bad.br"), all = readFileSync(compilerFile); all[all.length >> 1] ^= 0x55; writeFileSync(bad, all); writeFileSync(`${bad}.id`, readFileSync(`${compilerFile}.id`));
{ const n = await serve(join(dir, "c"), { compilerFile: bad }), x = await n.build(); check("the compiler's file damaged", x.error === "no_compiler", JSON.stringify(x).slice(0, 300)); n.close(); }
{ const n = await serve(join(dir, "d"), { compilerFile: join(dir, "none.br") }); check("no compiler here: the page is told", JSON.parse((await n.at("about")).body).can === false); n.close(); }
// Asked by another page, or wrongly
check("a wrong key", (await s.at("build?key=../../x", "POST", JSON.stringify({ on }))).code === 400);
check("wrong switches", (await s.at(`build?key=${key}`, "POST", JSON.stringify({ on: ["FM;rm"] }))).code === 400);
s.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
