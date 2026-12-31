// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The SSTV pictures page's code (sstvpics.js) against the firmware's simulated radio: listed, read point for point, deleted, under
// the codeplug password, and a radio without them. Run from the repository root:
//
//     make -C ../firmware/tests/host cpsSimCalls cpsSimStore
//     node tools/check_pics.mjs
import { spawn } from "node:child_process";
import { CpsSerial } from "../static/js/codeplug/transport.js";
import { Pics, percent, picId, picName, pixels, PAIR } from "../static/js/codeplug/sstvpics.js";
import { concat } from "../static/js/flasher/bytes.js";

const HOST = new URL("../../firmware/tests/host/", import.meta.url).pathname;
let failed = 0;
const check = (name, ok, more = "") => {
	console.log(`${ok ? "ok   " : "FAIL "}${name}${ok ? "" : ` ${typeof more === "string" ? more : JSON.stringify(more)}`}`);
	if (!ok) failed++;
};
const radios = [{ id: "sim", name: "sim", codeplug: { names: ["sim"], base: 0, end: 0xB00000 } }];
async function radio(sim, args, use) {
	const p = spawn(HOST + sim, args, { stdio: ["pipe", "pipe", "inherit"] });
	const s = {
		buf: new Uint8Array(0),
		clear() { s.buf = new Uint8Array(0); },
		take(n) {
			const o = s.buf.slice(0, n);
			s.buf = s.buf.slice(n);
			return o;
		},
		write: (d) => new Promise((r) => p.stdin.write(d, r)),
		close() { p.stdin.end(); },
	};
	p.stdout.on("data", (d) => { s.buf = concat(s.buf, d); });
	const ended = new Promise((r) => p.on("close", r)), tr = new CpsSerial(s, {});
	try {
		await tr.identify(radios);
		await use(new Pics(tr), tr);
	} finally {
		await tr.close();
		await ended;
	}
}
const refused = (fn) => fn().then(() => "went through", (e) => e.key ?? e.status ?? e.message);
const same = (raw, k) => raw.length % PAIR === 0 && raw.every((b, i) => b === ((7 * k + 3 * Math.floor(i / PAIR) + (i % PAIR)) & 255));	// (tests/host/sim/pics_sim.h)

await radio("cpsSimStore", ["--pics", "10"], async (pics, tr) => {
	check("the radio says it has pictures", tr.probe.features.includes("SSTV"));
	const { room, pics: list } = await pics.list(), num = (p) => Number(p.from.slice(4));
	check("ten, the newest first, how many it keeps", room === 10 && list.length === 10 && list.every((p, i) => i === 0 || (p.number < list[i - 1].number && p.time < list[i - 1].time)), list);
	check("what is told of each", list.every((p) => p.hz === 145800000 && p.tz === -420 && p.time === 1798036200 + num(p) * 600 && p.quality === num(p) && p.format && p.height >= 240 && p.height <= 256), list[0]);
	const cut = list.filter((p) => p.cut);
	check("the ones cut short", cut.length >= 3 && cut.every((p) => p.rows === 100 && percent(p) === Math.floor(10000 / p.height)) && list.filter((p) => !p.cut).every((p) => p.rows === p.height), cut);
	check("their files", new Set(list.map(picName)).size === 10 && list.every((p) => /^SSTV 2026-12-2\d \d\d\.\d\d\.\d\d [A-Za-z0-9 ]+\.png$/.test(picName(p))), list.map(picName));
	let last = 0;
	for (const p of list) {
		const raw = await pics.read(p, { progress: (n) => { last = n; } });
		check(`${p.format}, ${p.rows} rows: byte for byte`, raw.length === Math.ceil(p.rows / 2) * PAIR && last === Math.ceil(p.rows / 2) && same(raw, num(p)), raw.length);
	}
	const stop = new AbortController();
	check("stopped half way", await pics.read(list[0], { signal: stop.signal, progress: (n) => { if (n === 20) stop.abort(); } }).then(() => false, (e) => e.name === "AbortError"));
	check("and another after it", same(await pics.read(list[1]), num(list[1])));
	await pics.remove(list[4]);
	const after = (await pics.list()).pics;
	check("deleted: the others stay", after.length === 9 && !after.some((p) => picId(p) === picId(list[4])) && same(await pics.read(after[4]), num(list[5])));
	check("a picture that is gone says so, deleting it again doesn't mind", await refused(() => pics.read(list[4])) === "gone" && await refused(() => pics.remove(list[4])) === "went through");
	for (const p of after) await pics.remove(p);
	check("all deleted", (await pics.list()).pics.length === 0);
});
await radio("cpsSimStore", ["--pics", "0"], async (pics) => check("a radio without a picture yet", (await pics.list())?.pics.length === 0));
await radio("cpsSimCalls", ["--populate", "--calls", "3"], async (pics) => check("a radio without the feature", await pics.list() === null));

// The codeplug password: 1 covers reading, 2 writing, 3 both
for (const [what, covers, reads, deletes] of [["reading", 1, false, true], ["writing", 2, true, false], ["both", 3, false, false]])
	await radio("cpsSimStore", ["--pics", "3", "--password", "123456", String(covers)], async (pics, tr) => {
		const list = await pics.list().catch(() => null);
		check(`a password for ${what}: the list ${reads ? "is given" : "is refused"}`, reads ? list?.pics.length === 3 : list === null, list);
		const p = { number: 1, rows: 100, height: 240 };
		check("... a picture as well", (await refused(() => pics.read(p)) === "went through") === reads);
		check(`... deleting ${deletes ? "goes" : "is refused"}`, (await refused(() => pics.remove(p)) === "went through") === deletes);
		await tr.unlock(new TextEncoder().encode("123456"));
		const now = await pics.list();
		check("... with it everything", now.pics.length === (deletes ? 2 : 3) && (await pics.read(now.pics[0])).length > 0 && await refused(() => pics.remove(now.pics[0])) === "went through");
	});

// The colors, as the radio's screen has them (core/ui/ui_sstv.c), and where a picture is that isn't whole
{
	const raw = new Uint8Array(2 * PAIR), put = (pair, row, y, cb, cr) => { raw.fill(y, pair * PAIR + row * 320, pair * PAIR + row * 320 + 320); if (!row) raw.fill(cb, pair * PAIR + 640, pair * PAIR + 800), raw.fill(cr, pair * PAIR + 800, (pair + 1) * PAIR); };
	put(0, 0, 235, 128, 128); put(0, 1, 16, 128, 128); put(1, 0, 81, 90, 240); put(1, 1, 81, 90, 240);
	const p = { rows: 4, height: 8, late: false }, at = (d, y, x = 7) => [...d.subarray((y * 320 + x) * 4, (y * 320 + x) * 4 + 4)].join();
	const d = pixels(p, raw), l = pixels({ ...p, late: true }, raw);
	check("white, black and red", at(d, 0) === "255,255,255,255" && at(d, 1) === "0,0,0,255" && at(d, 2) === "255,0,0,255" && at(d, 3) === at(d, 2), [at(d, 0), at(d, 1), at(d, 2)]);
	check("what is missing is dark: below, or above when its start was missed", at(d, 4) === "20,20,20,255" && at(d, 7) === at(d, 4) && at(l, 0) === at(d, 4) && at(l, 4) === at(d, 0) && at(l, 7) === at(d, 3));
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
