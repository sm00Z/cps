// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The Recordings page's code (calls.js, imbe.js) against the firmware's: the P25 decoder sample for sample, and recorded calls
// listed, read, decoded, locked and deleted on the firmware's simulated radio. Run from the repository root:
//
//     make -C ../firmware/tests/host cpsSimCalls cpsSimStore imbeDump
//     node tools/check_calls.mjs
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CpsSerial } from "../static/js/codeplug/transport.js";
import { Calls, CallsError, adpcm, fileName, kind, namer, taken, wav, when, P25, DMR } from "../static/js/codeplug/calls.js";
import { traceText } from "../static/js/codeplug/tracelog.js";
import { ImbeDecoder } from "../static/js/codeplug/imbe.js";
import { concat } from "../static/js/flasher/bytes.js";

const HOST = new URL("../../firmware/tests/host/", import.meta.url).pathname;
let failed = 0;
const check = (name, ok, more = "") => {
	console.log(`${ok ? "ok   " : "FAIL "}${name}${ok ? "" : ` ${more}`}`);
	if (!ok) failed++;
};

// --- The decoder ---
const dir = mkdtempSync(join(tmpdir(), "sm00z-calls-")), at = (n) => join(dir, n);
execFileSync(`${HOST}imbeDump`, [at("frames"), at("pcm"), "make"]);
const frames = readFileSync(at("frames")), ref = readFileSync(at("pcm")), dec = new ImbeDecoder();
let wrong = 0;
for (let i = 0; i < frames.length / 12; i++) {
	const pcm = dec.frame(frames[i * 12] ? null : frames.subarray(i * 12 + 1, i * 12 + 12));
	for (let n = 0; n < 160; n++) if (pcm[n] !== ref.readInt16LE((i * 160 + n) * 2)) wrong++;
}
check(`P25: ${frames.length / 12} frames give the radio's samples`, frames.length === 48000 && !wrong, `${wrong} differ`);

// --- The radio ---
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
	const ended = new Promise((r) => p.on("close", r));
	const tr = new CpsSerial(s, {});
	try {
		await tr.identify(radios);
		await use(new Calls(tr), tr);
	} finally {
		await tr.close();
		await ended;
	}
}
const N = 60;
await radio("cpsSimCalls", ["--populate", "--calls", String(N)], async (calls, tr) => {
	check("the radio says it records calls", tr.probe.features.includes("CALL_RECORD"));
	const info = await calls.info();
	check("its storage", info.ready && info.codec && info.bytes === 0xD0000 && info.log === N && info.logMax === 512 && !info.locked, JSON.stringify(info));
	check("what a write would take", taken(info, 0xE00000, 0xE14000) === 0x4000 && taken(info, 0, 0xE10000) === 0 && taken(info, 0, 0xFFFFFF) === 0xD0000);
	const { calls: list, more } = await calls.list();
	check("all listed, newest first", !more && list.length === N && list.every((c, i) => c.src === 9000 + N - i && c.dst === 200 + ((N - i) % 5) && c.frames === 40 + 3 * (N - i)));
	const a = await calls.list({ max: 25 }), b = await calls.list({ max: 100, after: a.calls.at(-1) });
	check("in two parts", a.more && a.calls.length === 25 && !b.more && a.calls.concat(b.calls).every((c, i) => c.id === list[i].id) && b.calls.length === N - 25);
	const names = namer([{ type: "group", id: 200, name: "Fire: North/1" }, { type: "private", id: 9000 + N, name: "Car 1" }]);
	check("its time, names and file", when(list[0]) === "2026-12-23 08:30:00" && names.from(list[0]) === "Car 1" && fileName(list[0], names) === "2026-12-23 08.30.00 Fire North 1.wav", `${when(list[0])} ${fileName(list[0], names)}`);
	let same = true;
	for (const c of list.slice(0, 9)) {
		const k = c.src - 9000, f = await calls.frames(c), size = c.codec === P25 ? 11 : 7;
		same &&= f.length === c.frames && f.every((x, j) => (j % 50 === 49 ? x === null : x?.length === size && x.every((v, i) => v === ((k + j + i) & 0x7F))));
	}
	check("the voice as it was recorded, lost frames too", same);
	const p25 = list.find((c) => c.codec === P25), dmr = list.find((c) => c.codec === DMR);
	const w = wav(await calls.sound(p25));
	check("a WAV file", w.length === 44 + p25.frames * 320 && new TextDecoder().decode(w.subarray(0, 4)) === "RIFF" && new DataView(w.buffer).getUint32(24, true) === 8000);
	const pcm = await calls.sound(dmr);
	const err = pcm.slice(320).reduce((n, x) => n + (Math.abs(Math.abs(x) - 6000) > 2500 ? 1 : 0), 0) / pcm.length;
	check("a DMR call decoded by the radio, whole", pcm.length === dmr.frames * 160 && err < 0.2, `${pcm.length} of ${dmr.frames * 160}, ${err}`);
	const stop = new AbortController();
	const stopped = await calls.sound(dmr, { signal: stop.signal, progress: () => stop.abort() }).then(() => false, (e) => e.name === "AbortError");
	check("stopped half way, and another one after it", stopped && (await calls.sound(dmr)).length === dmr.frames * 160);
	await calls.set(list[5], "lock");
	check("locked", (await calls.list({ max: 6 })).calls[5].locked && (await calls.info()).locked > 0);
	await calls.set(list[5], "unlock");
	await calls.set(list[5], "delete");
	const left = await calls.list();
	check("deleted", left.calls.length === N - 1 && !left.calls.some((c) => c.id === list[5].id));
	check("a deleted one is refused", await calls.set(list[5], "lock").then(() => false, (e) => e instanceof CallsError) );
	const trace = await calls.trace(), text = traceText(trace, { zone: -420, about: ["about"] }).split("\r\n");
	check("the debugging log, whole", trace.length === 201 && trace.every((e, i) => e.entry === 201 - i), `${trace.length}`);
	check("  as text", text[0] === "about" && text[1].startsWith("201 entries. Times: UTC-07:00,") && text[4] === "2026-12-23 07:30:00.000 - log on" &&
		text[5] === "2026-12-23 07:30:00.000 -100 block 00 00 800000000703E90003E8 nac 293 call group 1001 from 1000 on 0-7" && text[204].startsWith("2026-12-23 07:33:19.000 -100 ") && text[204].endsWith("from 1199 on 0-7"), text.slice(0, 6).join("|"));
	await calls.clearTrace();
	await new Promise((r) => setTimeout(r, 200));
	check("  cleared", !(await calls.trace()).length && traceText([]).includes("0 entries"));
	const log = await calls.log();
	check("the call log", log.length === N && log.every((c, i) => c.src === 9000 + N - i && c.entry === N - i) && log.at(-3).emergency);
	await calls.clearLog();
	await new Promise((r) => setTimeout(r, 100));
	check("the log cleared, the recordings kept", !(await calls.log()).length && (await calls.list()).calls.length === N - 1);
});
await radio("cpsSimStore", ["--populate"], async (calls) => check("a radio that records none", await calls.info() === null));
{	// FM and AM calls: no IDs, a channel and a frequency instead
	const fm = { analog: true, am: false, codec: P25, dst: 0, src: 154310000, channel: 7 }, chans = [{ number: 3, name: "Pine Old", rxHz: 154310000, mode: "fm", kind: 0 }, { number: 7, name: "Pine Fire", rxHz: 154310000, mode: "fm", kind: 0 }];
	const to = (c, l) => namer([{ type: "private", id: c.src, name: "Wrong" }], l).to(c);
	check("an FM call is its channel's", to(fm, chans) === "Pine Fire" && kind(fm) === "FM" && kind({ ...fm, am: true }) === "AM" && kind({ codec: DMR }) === "DMR");
	check("  that channel changed: another with the frequency, else the frequency", to(fm, [{ ...chans[1], rxHz: 1 }, chans[0]]) === "Pine Old" && /^154\.31\d* MHz$/.test(to(fm, [])) && /^154\.31\d* MHz$/.test(namer().from(fm)));
}
check("a block of silence", adpcm(new Uint8Array(84)).every((x) => x === 0));
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
