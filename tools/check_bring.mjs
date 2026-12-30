// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The original firmware's channels brought over at an installation (static/js/flasher/migrate.js): a made-up stock codeplug past
// the open-firmware layout's limits, converted and written to the firmware's own transfer code with a codeplug store, and the
// same with the old limits for a radio without one. Run from the repository root, with the firmware beside this repository:
//
//     make -C ../sm00Z-firmware/tests/host cpsSimStore
//     node tools/check_bring.mjs [folder of another version, to see it fail]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
const from = (f) => import(pathToFileURL(resolve(process.argv[2] || ".", "static/js", f)));
const { convertPagedStock, writeConverted } = await from("flasher/migrate.js"), { CpsSerial } = await from("codeplug/transport.js"), { concat } = await from("flasher/bytes.js");
const { decode } = await from("codeplug/model.js");

const SIM = ["firmware", "sm00Z-firmware"].map((d) => new URL(`../../${d}/tests/host/cpsSimStore`, import.meta.url).pathname).find((f) => existsSync(f));
const N = { channels: 1300, zones: 120, contacts: 1200 };
// The stock layout: 4 KB pages, the last byte their block's number (stock_baofeng.js)
function stock() {
	const b = new Uint8Array(0xC9000).fill(0xFF), pages = new Map();
	const page = (id) => {
		if (!pages.has(id)) {
			const at = 0x1000 * (pages.size + 1);
			pages.set(id, b.subarray(at, at + 0x1000));
			pages.get(id)[0xFFF] = id;
		}
		return pages.get(id);
	};
	const name = (r, at, s) => { r.fill(0, at, at + 16); r.set(new TextEncoder().encode(s), at); };
	const freq = (r, at, hz) => { const d = String(Math.round(hz / 10)).padStart(8, "0"); for (let i = 0; i < 4; i++) r[at + i] = (Number(d[6 - 2 * i]) << 4) | Number(d[7 - 2 * i]); };
	const head = page(0x12);
	[head[0], head[1]] = [N.channels & 255, N.channels >> 8];
	for (let i = 0; i < N.channels; i++) {
		const first = i < 84, k = first ? i : (i - 84) % 85, p = page(first ? 0x12 : 0x13 + Math.floor((i - 84) / 85)), at = (first ? 0x10 : 0) + k * 0x30;
		p.fill(0, at, at + 0x30);
		name(p, at, `Cedar ${i + 1}`);
		freq(p, at + 0x10, 150e6 + i * 10e3);
		freq(p, at + 0x14, 150e6 + i * 10e3);
	}
	for (let i = 0; i < N.contacts; i++) {
		const p = page(0x44 + Math.floor(i / 170)), at = (i % 170) * 24;
		name(p, at + 2, `Mesa ${i + 1}`);
		[p[at + 0x13], p[at + 0x14], p[at + 0x15], p[at + 0x16]] = [(i + 1) & 255, (i + 1) >> 8, 0, 4];
	}
	page(0x5C)[0] = N.zones;
	for (let i = 0; i < N.zones; i++) {
		const p = page(0x5C + Math.floor(i / 28)), at = (i < 28 ? 0x10 : 0) + (i % 28) * 0x91;
		name(p, at, `Zone ${i + 1}`);
		p[at + 0x10] = 1;
		[p[at + 0x11], p[at + 0x12]] = [(i * 10 + 1) & 255, (i * 10 + 1) >> 8];
	}
	return b;
}

const radios = [{ id: "sim", name: "sim", codeplug: { names: ["sim"], base: 0, end: 0xB00000 } }], dir = mkdtempSync(join(tmpdir(), "sm00z-bring-"));
async function radio(args, use) {
	const p = spawn(SIM, args, { stdio: ["pipe", "pipe", "inherit"] });
	const s = { buf: new Uint8Array(0), clear() { s.buf = new Uint8Array(0); }, take(n) { const o = s.buf.slice(0, n); s.buf = s.buf.slice(n); return o; },
		write: (d) => new Promise((r) => p.stdin.write(d, r)), close() { p.stdin.end(); } };
	p.stdout.on("data", (d) => { s.buf = concat(s.buf, d); });
	const ended = new Promise((r) => p.on("close", r)), tr = new CpsSerial(s, {});
	try { await use(tr); } finally { await tr.close(); await ended; }
}
const blank = join(dir, "blank.bin");
writeFileSync(blank, new Uint8Array(0x1000000).fill(0xFF));
const counts = (c) => ({ channels: c.channels, zones: c.zones, contacts: c.contacts });
let failed = 0;
const test = async (name, fn) => { try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message.split("\n").slice(0, 10).join(" | ")}`); } };

await test("a radio with a codeplug store gets every channel, zone and contact", async () => {
	const conv = convertPagedStock(stock(), { large: true });
	assert.deepEqual([counts(conv.counts), conv.notes.filter((n) => /too_many/.test(n.code))], [N, []]);
	await radio(["--image", blank, "--store"], async (tr) => {
		const r = await writeConverted(tr, radios, conv);
		assert.deepEqual([r.written, r.ok, counts(r.have)], [true, true, N]);
		const m = decode(await tr.read({ iddb: false }));
		assert.equal(m.channels[1299].name, "Cedar 1300");
		assert.equal(m.zones[119].channels[0].name, "Cedar 1191");
	});
});
await test("a radio without one gets what fits, and it is said", async () => {
	const conv = convertPagedStock(stock());
	assert.deepEqual([counts(conv.counts), conv.notes.filter((n) => /too_many/.test(n.code)).length], [{ channels: 1024, zones: 68, contacts: 1024 }, 3]);
	await radio(["--image", blank], async (tr) => assert.equal((await writeConverted(tr, radios, conv)).ok, true));
});
if (failed) process.exitCode = 1;
else console.log("all passed");
