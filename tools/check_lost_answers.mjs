// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// Answers of the radio that are lost or late: the simulated radio (the firmware's own transfer code) gets every request, but one
// of its answers never arrives, for each kind of request in turn; the codeplug must be written whole all the same. And a late answer
// to a codeplug read must never be taken for the next read's. Only copies in a temporary folder are touched.
//
//     make -C ../firmware/tests/host cpsSimStore
//     node tools/check_lost_answers.mjs codeplug.bin
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CpsSerial } from "../static/js/codeplug/transport.js";
import { decode, encode } from "../static/js/codeplug/model.js";
import { parseFrames, Link } from "../static/js/flasher/link.js";
import { concat } from "../static/js/flasher/bytes.js";

const SIM = ["firmware", "sm00Z-firmware"].map((d) => new URL(`../../${d}/tests/host/cpsSimStore`, import.meta.url).pathname).find((f) => existsSync(f));
const dir = mkdtempSync(join(tmpdir(), "sm00z-lost-")), radios = [{ id: "sim", name: "sim", codeplug: { names: ["sim"], base: 0, end: 0xB00000 } }];
let failed = 0;
console.info = console.debug = () => {};
const check = (name, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok   " : "FAIL "}${name}${ok ? "" : ` ${more}`}`); };

async function radio(image, store, use) {
	const p = spawn(SIM, ["--image", image, ...(store ? ["--store"] : [])], { stdio: ["pipe", "pipe", "inherit"] });
	const lose = { op: -1, at: 0, seqs: new Set(), lost: 0 };
	let raw = new Uint8Array(0);
	const s = {
		buf: new Uint8Array(0), lost: false,
		clear() { s.buf = new Uint8Array(0); },
		take(n) { const o = s.buf.slice(0, n); s.buf = s.buf.slice(n); return o; },
		async write(d) {
			for (const f of d[0] === 0xA5 ? parseFrames(d) : [])
				if (f.cmd === 0x1C && f.payload[0] === lose.op && lose.at-- === 0) lose.seqs.add(f.seq);
			return new Promise((r) => p.stdin.write(d, r));
		},
		close() { p.stdin.end(); },
	};
	p.stdout.on("data", (d) => {
		raw = concat(raw, d);
		if (!lose.seqs.size || raw[0] !== 0xA5) { s.buf = concat(s.buf, raw); raw = new Uint8Array(0); return; }
		const fs = parseFrames(raw);	// whole frames only, the lost ones left out
		let from = 0;
		for (const f of fs) {
			if (lose.seqs.delete(f.seq)) lose.lost++;
			else s.buf = concat(s.buf, raw.slice(from, f.end));
			from = f.end;
		}
		raw = raw.slice(from);
	});
	const ended = new Promise((r) => p.on("close", r)), tr = new CpsSerial(s, {});
	try {
		await tr.identify(radios);
		return await use(tr, lose);
	} finally {
		await tr.close();
		await ended;
	}
}
const NAMES = { 1: "SUMS", 2: "READ", 3: "BEGIN", 4: "BLOCK", 5: "DATA", 6: "END", 7: "COMMIT", 8: "STATUS" };
for (const store of [false, true]) {
	for (const op of (process.argv[3] || "1,2,3,4,5,6,7,8").split(",").map(Number)) {	// a list of requests: only those
		for (const at of op === 3 || op >= 7 ? [0] : [0, 3]) {
			const f = join(dir, `${store}-${op}-${at}.bin`);
			copyFileSync(process.argv[2], f);
			await radio(f, store, async (tr, lose) => {
				const what = `${store ? "store" : "plain"}: the answer to ${NAMES[op]} number ${at + 1} is lost`;
				try {
					Object.assign(lose, op <= 2 ? { op, at } : {});
					const have = await tr.read({ iddb: false }), m = decode(have);
					for (let i = 0; i < m.channels.length; i += 5) m.channels[i].name = `Lost ${op} ${i}`.slice(0, 15);
					const want = encode(m);
					if (op > 2) Object.assign(lose, { op, at });
					const r = await tr.write(want, have);
					const lost = lose.lost;
					lose.op = -1;
					await tr.verify(want, r.plan);
					const now = decode(await tr.read({ iddb: false }));
					check(what + (lost ? "" : " (never asked here)"), now.channels.every((c, i) => c.name === m.channels[i].name));
				} catch (e) { check(what, false, e.stack.split("\n").slice(0, 4).join(" | ")); }
			});
		}
	}
}
{	// A busy radio answers a read only after it was asked again, and then answers the second one too
	let first = true;
	const s = { buf: new Uint8Array(0), clear() { s.buf = new Uint8Array(0); }, async write(q) {
		const a = (q[4] << 8) | q[5], n = (q[6] << 8) | q[7];
		let late = 5;
		if (q[4] === 0x20) { late = first ? 700 : 200; first = false; }	// asked again after 550 ms
		setTimeout(() => { s.buf = concat(s.buf, new Uint8Array([0x52, n >> 8, n & 0xFF]), new Uint8Array(n).fill(a >> 8)); }, late);
	} };
	const link = new Link(s, { timeout: 250 }), got = [];
	for (const a of [0x1000, 0x2000, 0x3000, 0x4000]) {
		got.push(...new Set(await link.cpsRead(1, a, 64)));
		if (a === 0x2000) await new Promise((r) => setTimeout(r, 40));
	}
	check("late answers: every read has its own bytes", got.join() === "16,32,48,64", got.join());
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
