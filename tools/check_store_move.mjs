// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The updater's codeplug move (static/js/flasher/storemove.js) against the firmware's own transfer code in its
// simulated radio: an open-firmware codeplug, alone or among a real chip's contents, moved to the codeplug store; the
// radio reads the same from both; a second time there is nothing to move; stopped at several places the old one stays
// in use and the move works afterwards; nothing outside the store, the settings and the journal changes.
//     make -C ../firmware/tests/host cpsSimStore
//     node tools/check_store_move.mjs codeplug.bin ... [--noise] [--chip data-memory.bin]
// --chip: each codeplug in the chip as another radio's backup has it, with the radio's own map of the chip
// --noise: the rest of the chip filled with random bytes first (what another firmware may have left there)
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { CpsSerial } from "../static/js/codeplug/transport.js";
import { moveCodeplug, countsText } from "../static/js/flasher/storemove.js";
import { openFile } from "../static/js/editor/files.js";
import { decode } from "../static/js/codeplug/model.js";
import { concat } from "../static/js/flasher/bytes.js";

const SIM = new URL("../../firmware/tests/host/cpsSimStore", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "sm00z-move-"));
const radiosAt = (base, end) => [{ id: "sim", name: "sim", codeplug: { names: ["sim"], base, end } }];
let failed = 0;
const check = (name, ok, more = "") => {
	console.log(`${ok ? "ok   " : "FAIL "}${name}${ok ? "" : ` ${more}`}`);
	if (!ok) failed++;
};
const detail = (...a) => execFileSync(SIM, [...a, "--detail"], { encoding: "utf8", maxBuffer: 1 << 26 });
const same = (a, b, x, y) => Buffer.compare(a.subarray(x, y), b.subarray(x, y)) === 0;

// die: the cable goes dead after so many writes to the radio
async function radio(args, use, die = Infinity) {
	const p = spawn(SIM, args, { stdio: ["pipe", "pipe", "inherit"] });
	const s = { n: 0, buf: new Uint8Array(0), clear() { s.buf = new Uint8Array(0); },
		take(n) { const o = s.buf.slice(0, n); s.buf = s.buf.slice(n); return o; },
		write: (d) => (++s.n > die ? Promise.reject(new Error("cable out")) : new Promise((r) => p.stdin.write(d, r))),
		close() { p.stdin.end(); } };
	p.stdout.on("data", (d) => { s.buf = concat(s.buf, d); });
	const ended = new Promise((r) => p.on("close", r));
	const tr = new CpsSerial(s, {});
	try {
		await tr.identify(radiosAt(...room));
		await use(tr, s);
	} finally {
		p.stdin.end();
		await ended;
	}
}

const args = process.argv.slice(2), at = args.indexOf("--chip"), other = at >= 0 ? readFileSync(args.splice(at, 2)[1]) : null;
const noise = args.includes("--noise"), store = other || noise ? "--moved" : "--store";
const base = other || noise ? 0x700000 : 0, room = [base, base ? 0xF00000 : 0xB00000];
const [first, last] = base ? [0x280000, 0x6A0000] : [0xC00000, 0x1000000];	// the store, the settings and the journal
for (const file of args.filter((a) => a !== "--noise")) {
	const name = basename(file) + (other ? " in a real chip" : noise ? " among noise" : ""), bytes = readFileSync(file);
	const flash = new Uint8Array(0x1000000).fill(0xFF);
	if (other) flash.set(other);
	flash.set(bytes.subarray(0, 0x10000), base);
	flash.set(bytes.subarray(0x20000), base + 0x20000);
	if (!base) flash.fill(0xFF, 0x10000, 0x20000);
	if (noise) {
		let x = 0x12345678;
		for (let i = 0x280000; i < 0x700000; i++) {
			x ^= x << 13, x ^= x >>> 17, x ^= x << 5;
			flash[i] = x;
		}
	}
	const old = join(dir, "old.bin"), chip = join(dir, "chip.bin"), cut = join(dir, "cut.bin");
	writeFileSync(old, flash);
	let copy = null, total = 0;
	await radio(["--image", old, store, "--dump", chip], async (tr, s) => {
		const r = await moveCodeplug(tr, { save: (b) => { copy = b; } });
		total = s.n;
		check(`${name}: moved (${r && countsText(r.counts)})`, r?.moved && tr.store.active);
		check(`${name}: the copy for the computer is the radio's codeplug`, copy && Buffer.compare(copy.subarray(0, 0x6000), flash.subarray(base, base + 0x6000)) === 0);
		check(`${name}: nothing to move a second time`, (await moveCodeplug(tr)) === null);
	});
	const opened = await openFile("copy.bin", copy);
	check(`${name}: and opens as a file`, opened.kind === "image" && decode(opened.image).channels.length > 0);
	const now = readFileSync(chip);
	check(`${name}: the old codeplug as it was`, same(now, flash, base, base + 0x10000) && same(now, flash, base + 0x20000, base + bytes.length));
	check(`${name}: nothing else on the chip changed`, base ? same(now, flash, 0, first) && same(now, flash, last, 0x711000) && same(now, flash, 0x721000, 0x1000000)
		: same(now, flash, 0x20000, first));
	const was = detail("--image", old, ...(base ? [store] : [])), is = detail("--image", chip, store);
	check(`${name}: the radio reads the same from both (${is.split("\n").length} lines)`, was === is);
	for (const part of [0.3, 0.6, 0.9]) {
		let said = null;
		await radio(["--image", old, store, "--dump", cut], async (tr) => { await moveCodeplug(tr).catch((e) => { said = e; }); }, Math.floor(total * part));
		const kept = detail("--image", cut, store);
		let again = null;
		await radio(["--image", cut, store, "--dump", chip], async (tr) => { again = await moveCodeplug(tr); });
		check(`${name}: the cable out at ${part * 100} %: the old one still in use, and moved the next time`,
			said && kept === was && (again?.moved || again === null) && detail("--image", chip, store) === was, String(said));
	}
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
