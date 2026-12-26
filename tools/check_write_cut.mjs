// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// A codeplug write that stops: the simulated radio (the firmware's own transfer code) ends at many places in a write to
// the codeplug store, also in the middle of a request. Started again it must have the whole old codeplug or the whole new
// one, and take the write again. Only copies in a temporary folder are touched. Run from the repository root:
//
//     make -C ../firmware/tests/host cpsSimStore
//     node tools/check_write_cut.mjs codeplug.bin [cuts, 24 when not given]        (a codeplug of the v1.0 layout, only read)
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CpsSerial } from "../static/js/codeplug/transport.js";
import { decode, encode } from "../static/js/codeplug/model.js";
import { concat } from "../static/js/flasher/bytes.js";

const SIM = new URL("../../firmware/tests/host/cpsSimStore", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "sm00z-cut-")), radios = [{ id: "sim", name: "sim", codeplug: { names: ["sim"], base: 0, end: 0xB00000 } }];
const cuts = Number(process.argv[3] || 24);
let failed = 0;
console.info = console.debug = () => {};	// the transport's log
const check = (name, ok) => { if (!ok) failed++; console.log(`${ok ? "ok   " : "FAIL "}${name}`); };

async function radio(image, dump, use) {
	const p = spawn(SIM, ["--image", image, "--store", "--dump", dump], { stdio: ["pipe", "pipe", "inherit"] });
	let sent = 0;
	const s = {
		buf: new Uint8Array(0), lost: false,
		clear() { s.buf = new Uint8Array(0); },
		take(n) { const o = s.buf.slice(0, n); s.buf = s.buf.slice(n); return o; },
		async write(d) {
			if (s.lost) throw new DOMException("The device has been lost.", "NetworkError");
			sent++;
			return new Promise((r) => p.stdin.write(d, r));
		},
		close() { p.stdin.end(); },
	};
	p.stdout.on("data", (d) => { s.buf = concat(s.buf, d); });
	const ended = new Promise((r) => p.on("close", r)), tr = new CpsSerial(s, {});
	try {
		await tr.identify(radios);
		await use(tr, { start: () => { sent = 0; }, sent: () => sent });
	} finally {
		await tr.close();
		await ended;
	}
}
const detail = (f) => execFileSync(SIM, ["--image", f, "--store", "--detail"], { encoding: "utf8", maxBuffer: 1 << 26 });
const write = async (tr, count, name) => {
	const have = await tr.read({ iddb: false }), m = decode(have);
	m.channels[0].name = name;
	const want = encode(m);
	count.start();
	const r = await tr.write(want, have);
	const n = count.sent();
	await tr.verify(want, r.plan);
	await tr.finish();
	return n;
};

const chip = join(dir, "chip.bin"), old = join(dir, "old.bin"), done = join(dir, "new.bin");
const flash = new Uint8Array(0x1000000).fill(0xFF);
flash.set(readFileSync(process.argv[2]));
flash.fill(0xFF, 0x10000, 0x20000);
writeFileSync(chip, flash);
await radio(chip, old, (tr, c) => write(tr, c, "OLD"));
let requests = 0;
await radio(old, done, async (tr, c) => { requests = await write(tr, c, "NEW"); });
const [was, is] = [detail(old), detail(done)];
check(`a write of ${requests} requests changes the codeplug`, was !== is && was.includes("OLD") && is.includes("NEW"));
// evenly over the write, and every one of the last ones: the commit and the radio's own check are there
const at = [...new Set([1, 2, 3, ...Array.from({ length: cuts }, (_, i) => Math.round((requests * (i + 0.5)) / cuts)), ...Array.from({ length: 8 }, (_, i) => requests - i)])].filter((n) => n > 0);
const outcome = { old: 0, new: 0 };
const one = async (n) => {
	const part = n % 3 === 0 ? 0.5 : 1, after = join(dir, `cut${n}.bin`), again = join(dir, `again${n}.bin`);
	let stopped = false, start = 0;
	// (the cut counts from the write's first request, so the reading before it is let through)
	await radio(old, after, async (tr) => {
		const have = await tr.read({ iddb: false }), m = decode(have);
		m.channels[0].name = "NEW";
		const want = encode(m), real = tr.stream.write;
		tr.stream.write = async (d) => {
			if (++start < n) return real(d);
			stopped = true;
			await real(d.subarray(0, Math.floor(d.length * part)));
			tr.stream.lost = true;
			throw new DOMException("The device has been lost.", "NetworkError");
		};
		await tr.write(want, have).catch(() => {});
	});
	const now = detail(after), kind = now === was ? "old" : now === is ? "new" : null;
	if (kind) outcome[kind]++;
	await radio(after, again, (tr, c) => write(tr, c, "AGAIN"));
	// (how often the radio is asked at the end whether it's done varies: a write that was over before its stop has the new one)
	const ok = (stopped ? !!kind : kind === "new") && detail(again).includes("AGAIN");
	unlinkSync(after);
	unlinkSync(again);
	if (!ok) check(`stopped at request ${n} of ${requests} (${part === 1 ? "whole" : "half"}): ${kind || "a mix"}`, false);
};
const queue = [...at];
await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await one(queue.shift()); }));
check(`${at.length} stops: ${outcome.old} kept the old codeplug, ${outcome.new} had the new one, none a mix`, outcome.old + outcome.new === at.length && outcome.old > 0);
for (const f of [chip, old, done]) unlinkSync(f);
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
