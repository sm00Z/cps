// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The codeplug store (static/js/codeplug/cpstore.js): today's image to a store and back with nothing lost, a store with
// every table full, damage found, and what doesn't fit refused. Run from the repository root:
//
//     node tools/check_cpstore.mjs [codeplug.bin ...] [--out folder]
//
// Codeplugs named are converted and compared too. --out keeps the stores, for the firmware's tests/host/cpstoreTest
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { empty, encode, decode, newChannel, newContact, numberAll } from "../static/js/codeplug/model.js";
import { CodeplugImage } from "../static/js/codeplug/image.js";
import { crc32 } from "../static/js/flasher/bytes.js";
import { decodeArea, KV_ADDR, KV_SIZE, setValue, encodeArea } from "../static/js/codeplug/kv.js";
import { setKind, newSystem } from "../static/js/codeplug/channelmodes.js";
import { newScanList } from "../static/js/codeplug/scanlists.js";
import { imageToParts, imageToStore, partsToImage, partsToStore, readStore, storeToImage, storeToParts, SECTOR, STORE_LIMITS, TYPE }
	from "../static/js/codeplug/cpstore.js";

const args = process.argv.slice(2), o = args.indexOf("--out"), out = o >= 0 ? args.splice(o, 2)[1] : null;
let failed = 0;
const check = (name, ok, more = "") => {
	console.log(`${ok ? "ok   " : "FAIL "}${name}${ok ? "" : ` ${more}`}`);
	if (!ok) failed++;
};
const refuses = (name, f, what) => {
	let got = "nothing";
	try { f(); } catch (e) { got = e.what ?? String(e); }
	check(name, got === what, got);
};
const hex = (v) => Buffer.from(v).toString("hex");
const keep = (name, b) => out && writeFileSync(join(out, name), b);

// The settings area as key = value, system entries by content: their key numbers mean nothing (channel-modes.md 7.2)
function settings(b) {
	const area = decodeArea(b);
	return area.entries.map((e) => (e.key >= 0x200 && e.key < 0x300 ? `entry ${hex(e.value)}` : `${e.key.toString(16)} ${hex(e.value)}`)).sort();
}
// What the model holds, the image it came from left out
const model = (img) => {
	const { base, ...m } = decode(img);
	return m;
};

function roundTrip(name, img) {
	const store = imageToStore(img), back = storeToImage(store);
	check(`${name}: the same codeplug after the round trip`, isDeepStrictEqual(model(img), model(back)));
	check(`${name}: every setting the same`, isDeepStrictEqual(settings(img.bytes), settings(back.bytes)));
	const diff = [];
	for (let i = 0; i < img.bytes.length; i++)
		if (img.bytes[i] !== back.bytes[i] && !(i >= KV_ADDR && i < KV_ADDR + KV_SIZE)) diff.push(i);
	check(`${name}: every other byte the same`, diff.length === 0, `${diff.length} differ, first at 0x${diff[0]?.toString(16)}`);
	check(`${name}: the same store again from it`, Buffer.compare(imageToStore(back), store) === 0);
	keep(`${name}.store`, store);
	return store;
}

// --- A made codeplug with some of everything ---
const m = empty();
for (let s = 0; s < 3; s++) {
	const y = newSystem(m, 3, `Net ${s + 1}`);
	y.fields = { ...y.fields, wacn: 0xBEE07, sysid: 0x2B5 + s };
	m.systems.push(y);
}
for (let i = 1; i <= 200; i++) m.contacts.push(newContact({ name: `TG ${i}`, id: (i * 7919) % 60000 + 1, type: i % 9 ? "group" : "private" }));
m.contacts.push(newContact({ name: "All", id: 0xFFFFFF, type: "all" }));
m.contacts.push(newContact({ name: "Twin", id: m.contacts[4].id, type: "group" }));
for (let i = 1; i <= 300; i++) m.channels.push(newChannel({ name: `Ch ${i}`, rxHz: 150000000 + i * 12500, txHz: 150000000 + i * 12500 }));
numberAll(m);
for (let i = 0; i < 40; i++) {
	setKind(m, m.channels[i * 7], 3);
	m.channels[i * 7].system = m.systems[i % 3];
}
for (let i = 0; i < 5; i++) {
	setKind(m, m.channels[i * 7 + 1], 6);	// System Fusion
	m.channels[i * 7 + 1].params.rxDgid = i * 24;
}
m.rxLists.push({ name: "One", contacts: m.contacts.slice(0, 32) }, { name: "Empty", contacts: [] });
m.zones.push({ name: "A", channels: m.channels.slice(0, 80) }, { name: "B", channels: m.channels.slice(80, 90) });
m.scanLists.push(newScanList({ name: "Scan", channels: m.channels.slice(0, 20) }));
const made = encode(m);
// What the editor's helpers don't make here: entries, a secret, per-contact settings, a long value
let kv = decodeArea(made.bytes).entries;
for (let i = 0; i < 12; i++) kv = setValue(kv, 0x200 + i, [2 - (i % 3), 129, 0xFF, 1, ...new Array(8 + i).fill(i)]);
kv = setValue(kv, 0x301, [1, 2, 3, 4]);
kv = setValue(kv, 0x8025, [0, 0x40, 3]);
kv = setValue(kv, 0x8028, [0, 1, 2, 3]);
kv = setValue(kv, 0x8035, [5]);
kv = setValue(kv, 0x8036, [0, 0, 7]);
kv = setValue(kv, 0x8037, [0, 0x81]);
kv = setValue(kv, 0x7E77, new Array(700).fill(9));
made.bytes.set(encodeArea(kv), KV_ADDR);
const store = roundTrip("made", made);

for (const f of args) roundTrip(basename(f).replace(/\.[^.]*$/, ""), CodeplugImage.from(readFileSync(f)));

// --- Full ---
const L = STORE_LIMITS, seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const base = imageToParts(made), ch = base.channels.get(1), contact = base.contacts.get(1).record;
const bcd = (r, id) => {
	const s = String(id).padStart(8, "0");
	for (let i = 0; i < 4; i++) r[16 + i] = parseInt(s.slice(2 * i, 2 * i + 2), 16);
	return r;
};
const nm = (s) => Uint8Array.from(s.padEnd(16, "\0"), (c) => c.charCodeAt(0));
const full = {
	...base, notes: [],
	used: new Set(seq(L.channels, (i) => i + 1)),
	channels: new Map(seq(L.channels, (i) => [i + 1, { ...ch, record: ch.record.slice(), tag: new Uint8Array(L.tag).fill(i & 0x7F | 1), clist: i & 0xFF, list: i % 251, system: i % 128 }])),
	zones: new Map(seq(L.zones, (i) => [i, { name: nm(`Zone ${i}`), channels: seq(80, (k) => (i * 80 + k) % L.channels + 1) }])),
	contacts: new Map(seq(L.contacts, (i) => [i + 1, { record: bcd(contact.slice(), (i * 7919) % 65000 + 1), mode: i & 3, folder: i & 0x7F, system: i % 129, zone: i % 501, rec: i % 3 ? 0 : 1 }])),
	lists: new Map(seq(L.rxLists, (i) => [i + 1, { name: nm(`List ${i}`), members: seq(256, (k) => (i * 256 + k) % L.contacts + 1) }])),
	systems: new Map(seq(L.systems, (i) => [i, { value: new Uint8Array(L.system - 16).fill(3), secret: new Uint8Array(16).fill(i), entries: seq(31, (k) => Uint8Array.from([i, 129, k, ...new Array(65).fill(k)])) }])),
	scanLists: new Map(seq(L.scanLists, (i) => [i, new Uint8Array(L.scanList).fill(i)])),
	settings: seq(8, (i) => ({ key: 0x7000 + i, value: new Uint8Array(i < 7 ? 4076 : 4052).fill(i) })),	// (the last with room for the keys kept in records)
};
const big = partsToStore(full), info = readStore(big);
console.log(`     every table full: ${info.used} of 512 sectors, ${(info.used * SECTOR / 1048576).toFixed(2)} MB`);
check("full: read back the same", isDeepStrictEqual(storeToParts(big), full));
keep("full.store", big);
const flip = (p, change) => {
	const q = { ...p };
	change(q);
	return () => partsToStore(q);
};
refuses("full of made-up values: no image holds a zone past 255 for a contact", () => partsToImage(full), "too_many");
refuses("a channel past the last", flip(full, (q) => { q.channels = new Map([[L.channels + 1, ch]]); q.used = new Set(); }), "too_many");
refuses("a system past the last", flip(full, (q) => { q.systems = new Map([[L.systems, { value: Uint8Array.of(3), secret: null, entries: [] }]]); }), "too_many");
refuses("a tag too long", flip(base, (q) => { q.channels = new Map([[1, { ...ch, tag: new Uint8Array(65) }]]); q.used = new Set([1]); }), "too_long");
refuses("a ninth settings area", flip(full, (q) => { q.settings = [...full.settings, { key: 1, value: Uint8Array.of(1) }]; }), "too_many");

// --- Damage, and edits the radio made ---
for (const [name, at] of [["the header", 40], ["a channel", info.dir.get(TYPE.channels).first * SECTOR + 77], ["the sums", info.dir.get(TYPE.sums).first * SECTOR + 9]]) {
	const b = big.slice();
	b[at] ^= 1;
	refuses(`damage in ${name} is found`, () => readStore(b), "damaged");
}
const ed = store.slice(), dir = readStore(store).dir, log = dir.get(TYPE.log).first * SECTOR, sec = dir.get(TYPE.channels).first;
const put32 = (b, a, v) => new DataView(b.buffer).setUint32(a, v >>> 0, true);
const put16 = (b, a, v) => new DataView(b.buffer).setUint16(a, v & 0xFFFF, true);
const logged = (i, crc) => {
	put16(ed, log + 8 + 8 * i, sec);
	put16(ed, log + 10 + 8 * i, ~(sec ^ crc ^ (crc >>> 16)));
	put32(ed, log + 12 + 8 * i, crc);
};
ed[sec * SECTOR] = 0x5A;
put32(ed, log, 1);
put32(ed, log + 4, ~1);
logged(0, crc32(ed.subarray(sec * SECTOR, (sec + 1) * SECTOR)));
check("an edit made on the radio is read", storeToParts(ed).channels.get(1).record[0] === 0x5A);
logged(1, 0x12345678);
check("and so is one that was cut short", storeToParts(ed).channels.get(1).record[0] === 0x5A);
logged(2, 0x12345679);
refuses("but not a sector two CRCs behind", () => readStore(ed), "damaged");

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
