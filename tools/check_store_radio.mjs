// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The editor's radio code (transport.js, fastlink.js, cpstore.js) against the firmware's own transfer code, in its
// simulated radio with a codeplug store: a codeplug read from the open-firmware layout, written as a store, read back
// the same, only written again when it changed; the radio reads the same channels, zones, contacts and lists from both;
// the open-firmware codeplug stays as it was. Run from the repository root, with the firmware beside this repository:
//
//     make -C ../firmware/tests/host cpsSimStore
//     node tools/check_store_radio.mjs codeplug.bin ... [--full full.bin]
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { CpsSerial } from "../static/js/codeplug/transport.js";
import { CodeplugImage, EDITOR_REGIONS } from "../static/js/codeplug/image.js";
import { decode, encode } from "../static/js/codeplug/model.js";
import { imageToParts } from "../static/js/codeplug/cpstore.js";
import { openFile } from "../static/js/editor/files.js";
import { concat } from "../static/js/flasher/bytes.js";

const SIM = new URL("../../firmware/tests/host/cpsSimStore", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "sm00z-store-"));
let failed = 0;
const check = (name, ok, more = "") => {
	console.log(`${ok ? "ok   " : "FAIL "}${name}${ok ? "" : ` ${more}`}`);
	if (!ok) failed++;
};
const radios = [{ id: "sim", name: "sim", codeplug: { names: ["sim"], base: 0, end: 0xB00000 } }];
const model = (img) => {
	const { base, ...m } = decode(img);
	return m;
};
const detail = (...a) => execFileSync(SIM, [...a, "--detail"], { encoding: "utf8", maxBuffer: 1 << 26 });

// A stream as SerialStream offers it, on the simulated radio's stdin and stdout
async function radio(args, use) {
	const p = spawn(SIM, args, { stdio: ["pipe", "pipe", "inherit"] });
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
		await use(tr);
	} finally {
		await tr.close();
		await ended;
	}
}

const args = process.argv.slice(2), f = args.indexOf("--full"), full = f >= 0 ? args.splice(f, 2)[1] : null;
for (const file of args) {
	const name = basename(file).replace(/\.[^.]*$/, ""), chip = join(dir, "chip.bin"), old = join(dir, "old.bin");
	const flash = new Uint8Array(0x1000000).fill(0xFF), bytes = readFileSync(file);
	flash.set(bytes);
	flash.fill(0xFF, 0x10000, 0x20000);	// (the radio's settings and journal)
	writeFileSync(old, flash);
	let read;
	await radio(["--image", old, "--store", "--dump", chip], async (tr) => {
		check(`${name}: a radio with an empty store`, tr.store?.active === false);
		read = await tr.read({ iddb: false });
		const want = encode(decode(read));
		check(`${name}: the first write is the whole codeplug`, (await tr.plan(want, read)).plan.first);
		const r = await tr.write(want, read);
		await tr.verify(want, r.plan);
		await tr.finish();
		check(`${name}: written (${r.sectors} sectors, ${Math.round(r.bytes / 1024)} KB sent)`, tr.store.active);
		check(`${name}: nothing to write again`, (await tr.plan(want, want)).plan.length === 0);
		const back = await tr.read({ iddb: false });
		check(`${name}: read back the same`, isDeepStrictEqual(model(back), model(want)));
		check(`${name}: and every byte the editor writes`, EDITOR_REGIONS.every(([a, b]) => (a <= 0xE000 && b > 0xE000)
			|| Buffer.compare(back.bytes.subarray(a, b), want.bytes.subarray(a, b)) === 0));
	});
	const now = readFileSync(chip);
	check(`${name}: the open-firmware codeplug as it was`, Buffer.compare(now.subarray(0, 0x10000), flash.subarray(0, 0x10000)) === 0
		&& Buffer.compare(now.subarray(0x20000, 0xC00000), flash.subarray(0x20000, 0xC00000)) === 0);
	const [was, is] = [detail("--image", old), detail("--image", chip, "--store")];
	check(`${name}: the radio reads the same from both (${is.split("\n").length} lines)`, was === is);

	// A fresh editor: reads the store, changes one channel's name, writes; the EEPROM bytes it doesn't know stay
	await radio(["--image", chip, "--store", "--dump", join(dir, "next.bin")], async (tr) => {
		const img = await tr.read({ iddb: false }), m = decode(img);
		m.channels[0].name = "Changed";
		const want = encode(m), r = await tr.write(want, img);
		await tr.verify(want, r.plan);
		await tr.finish();
		check(`${name}: a change written`, decode(await tr.read({ iddb: false })).channels[0].name === "Changed");
		check(`${name}: the other bytes of the EEPROM image kept`, Buffer.compare((await tr.storeImage()).bytes.subarray(0x604B, 0x6060), img.bytes.subarray(0x604B, 0x6060)) === 0);
	});
	const next = detail("--image", join(dir, "next.bin"), "--store").split("\n"), first = is.split("\n");
	check(`${name}: and only that line differs on the radio`, next.length === first.length && next.filter((l, i) => l !== first[i]).length === 1);
}
// --- A codeplug past the open-firmware limits (--full: a file tools/check_limits.mjs --out made) ---
if (full) {
	const { image: want } = await openFile("full.bin", readFileSync(full)), m = decode(want), chip = join(dir, "full.bin");
	const refused = (tr) => tr.plan(want.clone(), null).then(() => "taken", (e) => e.code);
	await radio(["--populate"], async (tr) => {
		check("full: a radio without a store refuses it", tr.store === null && await refused(tr) === "codeplug_too_big");
	});
	await radio(["--populate", "--store", "--dump", chip], async (tr) => {
		check("full: the radio says what it can use", isDeepStrictEqual(Object.values(tr.store.limits), [4000, 500, 10000, 250, 256, 255, 4096, 256]));
		const { limits } = tr.store, have = await tr.read({ iddb: false });
		tr.store.limits = null;
		check("full: firmware that doesn't say refuses it", await refused(tr) === "codeplug_too_big");
		tr.store.limits = { ...limits, contacts: m.contacts.length - 1 };
		check("full: and one with less room", await refused(tr) === "codeplug_over");
		tr.store.limits = limits;
		const t = Date.now(), r = await tr.write(want, have);
		await tr.verify(want, r.plan);
		await tr.finish();
		check(`full: written (${r.sectors} sectors, ${Math.round(r.bytes / 1024)} KB sent, ${Date.now() - t} ms here)`, tr.store.active);
		const back = await tr.read({ iddb: false });
		const [x, y] = [imageToParts(back), imageToParts(want)];
		check("full: read back the same", ["used", "channels", "zones", "contacts", "lists", "systems", "scanLists", "settings"].every((k) => isDeepStrictEqual(x[k], y[k])));
	});
	const lines = detail("--image", chip, "--store").split("\n"), of = (what) => lines.filter((l) => l.startsWith(`${what} `));
	const line = (what, x, rest) => `${what} "${x.name}"${rest}`;
	check("full: the radio reads every channel", isDeepStrictEqual(of("channel").map((l) => l.replace(/ tx .* list (\d+) .*/, " list $1")),
		m.channels.map((c) => line(`channel ${c.number}`, c, ` rx ${c.rxHz} list ${c.rxList?.number ?? 0}`))));
	check("full: every zone", isDeepStrictEqual(of("zone"), m.zones.map((z, i) => line(`zone ${i}`, z, `: ${z.channels.map((c) => c.number).join(" ")}`))));
	check("full: every contact", isDeepStrictEqual(of("contact").map((l) => l.replace(/ type .*/, "")), m.contacts.map((c) => line(`contact ${c.number}`, c, ` id ${c.id}`))));
	check("full: every receive list", isDeepStrictEqual(of("list"), m.rxLists.map((l) => line(`list ${l.number}`, l, `: ${l.contacts.map((c) => c.number).join(" ")}`))));
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
