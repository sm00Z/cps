// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The larger limits (records.js LIMITS): a codeplug with every table full through the editor's image, its file, the
// radio's store and back; one past each limit is a problem; one past each open-firmware limit needs the store, and back
// under it is again what every firmware reads. Run from the repository root:
//
//     node tools/check_limits.mjs [--out full.bin]
import { writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { decode, empty, encode, encodeOld, needsStore, newChannel, newContact, numberAll, remove, validate } from "../static/js/codeplug/model.js";
import { LIMITS, OLD_LIMITS } from "../static/js/codeplug/records.js";
import { isWide } from "../static/js/codeplug/image.js";
import { MODE_LIMITS, newSystem, setKind } from "../static/js/codeplug/channelmodes.js";
import { LISTS_MAX, OLD_LISTS_MAX, newScanList } from "../static/js/codeplug/scanlists.js";
import { imageToStore, isStore, overLimits, storeToImage } from "../static/js/codeplug/cpstore.js";
import { openFile, saveBytes, tftpBytes } from "../static/js/editor/files.js";
import { setFollowed, followedContacts } from "../static/js/editor/scannerpart.js";
import { areaForWrite, decodeArea } from "../static/js/codeplug/kv.js";

const out = process.argv.indexOf("--out") > 0 ? process.argv[process.argv.indexOf("--out") + 1] : null;
let failed = 0;
const check = (name, ok, more = "") => {
	console.log(`${ok ? "ok   " : "FAIL "}${name}${ok ? "" : ` ${more}`}`);
	if (!ok) failed++;
};
const times = [];
const timed = (name, f) => {
	const t = performance.now(), r = f();
	times.push(`${name} ${Math.round(performance.now() - t)} ms`);
	return r;
};
// What the model holds as text, a reference to another record as its table and place: linked records compare in one pass
const model = (img) => {
	const { base, ...m } = decode(img), at = new Map();
	for (const [t, list] of Object.entries(m)) if (Array.isArray(list)) list.forEach((x, i) => x && typeof x === "object" && at.set(x, `${t} ${i}`));
	return JSON.stringify(Object.entries(m).map(([t, v]) => [t, Array.isArray(v) ? v.map((x) => (x && typeof x === "object" && !ArrayBuffer.isView(x) ? { ...x } : x)) : v]),
		(k, v) => (ArrayBuffer.isView(v) ? Buffer.from(v).toString("hex") : at.get(v) ?? v));
};
const same = (a, b) => a === b;
const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const errors = (m) => validate(m).filter((p) => p.level === "error");

// n of each, a trunked system's worth of everything
function make(n) {
	const m = empty();
	for (let s = 0; s < n.systems; s++) {
		const y = newSystem(m, 3, `County ${s + 1}`);
		y.fields = { ...y.fields, wacn: 0xBEE07, sysid: 0x2B5 };
		const per = Math.floor(n.entries / n.systems) + (s < n.entries % n.systems ? 1 : 0);
		y.entries = seq(per, (i) => ({ cls: 0, group: 0xFF, control: true, flags: 0, iden: 0, chanNo: 0, rxHz: 150000000 + (s * 40 + i) * 5000, txHz: 0, raw: null }));
		m.systems.push(y);
	}
	for (let i = 0; i < n.contacts; i++) m.contacts.push(newContact({ name: `TG ${i + 1}`, id: i + 1, type: "group", ...(n.systems ? { mode: "p25", trunk: m.systems[i % n.systems] } : {}) }));
	for (let i = 0; i < n.rxLists; i++) m.rxLists.push({ number: null, name: `List ${i + 1}`, contacts: seq(n.members, (k) => m.contacts[(i * 7 + k) % n.contacts]) });
	for (let i = 0; i < n.channels; i++) {
		const c = newChannel({ name: `Channel ${i + 1}`, rxHz: 150000000 + i * 5000, txHz: 150000000 + i * 5000, rxOnly: true });
		m.channels.push(c);
		if (n.systems) {
			setKind(m, c, 3);
			c.system = m.systems[i % n.systems];
		}
		if (n.rxLists) c.rxList = m.rxLists[i % n.rxLists];
	}
	for (let i = 0; i < n.zones; i++) m.zones.push({ name: `Zone ${i + 1}`, channels: seq(80, (k) => m.channels[(i * 80 + k) % n.channels]) });
	for (let i = 0; i < n.scanLists; i++) m.scanLists.push(newScanList({ name: `Scan ${i + 1}`, channels: seq(80, (k) => m.channels[(i * 31 + k) % n.channels]) }));
	numberAll(m);
	return m;
}
const FULL = { channels: LIMITS.channels, zones: LIMITS.zones, contacts: LIMITS.contacts, rxLists: LIMITS.rxLists, members: LIMITS.rxListContacts,
	systems: MODE_LIMITS.systems, entries: MODE_LIMITS.entries, scanLists: LISTS_MAX };

// --- Full ---
const full = timed("making it", () => make(FULL));
check("full: no errors", errors(full).length === 0, JSON.stringify(errors(full).slice(0, 3).map((p) => [p.table, p.code, p.params])));
timed("problems", () => validate(full));
const img = timed("encode", () => encode(full));
const back = timed("decode", () => decode(img));
check("full: it needs the store", isWide(img.bytes) && needsStore(full) && needsStore(back));
const count = (m) => [m.channels.length, m.zones.length, m.contacts.length, m.rxLists.length, m.systems.length, m.systems.reduce((n, s) => n + s.entries.length, 0), m.scanLists.length];
check("full: everything is there", isDeepStrictEqual(count(back), [4000, 500, 10000, 250, 128, 4000, 100]), count(back).join());
check("full: every reference the same", back.channels.every((c, i) => c.kind === 3 && c.system.name === full.channels[i].system.name && c.rxList.name === full.channels[i].rxList.name) &&
	back.zones.every((z, i) => z.channels.every((c, k) => c.name === full.zones[i].channels[k].name)) &&
	back.rxLists.every((l, i) => l.contacts.length === 256 && l.contacts.every((c, k) => c.id === full.rxLists[i].contacts[k].id)) &&
	back.contacts.every((c, i) => c.trunk?.name === full.contacts[i].trunk.name && c.mode === "p25") &&
	back.scanLists.every((l, i) => l.channels.length === 80 && l.channels.every((c, k) => c.name === full.scanLists[i].channels[k].name)));
const store = timed("to the store", () => imageToStore(img));
const from = timed("from the store", () => storeToImage(store));
check("full: the same through the radio's store", same(model(from), model(img)));
check("full: saved again unchanged", Buffer.compare(imageToStore(encode(back)), store) === 0);
const file = saveBytes(img), opened = await openFile("full.bin", file);
check("full: the same from its file", isStore(file) && file.length === 0x200000 && opened.kind === "image" && same(model(opened.image), model(img)));
const hurt = file.slice();
hurt[5000 * 7] ^= 1;
check("full: a damaged file is refused", await openFile("x.bin", hurt).then(() => null, (e) => e.code) === "store_damaged");
let why = null;
try { tftpBytes(img); } catch (e) { why = e.code; }
check("full: not as the USB network file", why === "tftp_too_big");
const limits = { channels: 4000, zones: 500, contacts: 10000, rxLists: 250, rxListContacts: 256, systems: 255, entries: 4096, scanLists: 256 };
check("full: a radio with the limits takes it, older firmware doesn't", overLimits(img, limits) === null && overLimits(img, null)?.what === "format" &&
	overLimits(img, { ...limits, zones: 499 })?.what === "zones");
if (out) writeFileSync(out, file);

// --- One past each limit is an error; one past each open-firmware limit needs the store, and back it doesn't ---
const small = { channels: 100, zones: 2, contacts: 100, rxLists: 2, members: 32, systems: 2, entries: 20, scanLists: 1 };
for (const [table, max] of [["channels", LIMITS.channels], ["zones", LIMITS.zones], ["contacts", LIMITS.contacts], ["rxLists", LIMITS.rxLists]]) {
	const m = make({ ...small, [table]: max + 1 });
	check(`${max + 1} ${table}: an error`, errors(m).some((p) => p.table === table && p.code === "too_many"));
}
for (const [table, max] of [["channels", OLD_LIMITS.channels], ["contacts", OLD_LIMITS.contacts], ["zones", OLD_LIMITS.zones], ["rxLists", OLD_LIMITS.rxLists], ["scanLists", OLD_LISTS_MAX], ["entries", 256]]) {
	const at = make({ ...small, systems: table === "entries" ? 2 : 0, entries: 0, [table]: max });
	const m = make({ ...small, systems: table === "entries" ? 2 : 0, entries: 0, [table]: max + 1 });
	const w = encode(m);
	const shown = validate(m, { large: false }).some((p) => p.code === "needs_store") && !validate(m).some((p) => p.code === "needs_store");
	check(`${max} ${table} fit older firmware (or only its 4 KB of settings don't), ${max + 1} don't`,
		isWide(encode(at).bytes) === needsStore(at) && isWide(w.bytes) && needsStore(m) && shown, `${isWide(encode(at).bytes)} ${needsStore(at)} ${shown}`);
	const r = decode(w);
	if (table === "entries") r.systems[0].entries.pop();
	else if (table === "zones") r.zones.pop();
	else remove(r, table, [r[table].at(-1)]);
	if (table === "rxLists") r.channels.forEach((c, i) => (c.rxList = r.rxLists[i % max]));	// (as in at)
	const n = encode(r);
	if (needsStore(at)) continue;
	check(`... and without the last one it is the older format again`, !isWide(n.bytes) && n.bytes.length === at.base.bytes.length &&
		same(model(n), model(encode(at))));
	check("... which the flasher's conversions take", encodeOld(r) && (() => { try { encodeOld(m); } catch (e) { return e instanceof RangeError; } })());
}

// --- Settings past 4 KB with few of everything ---
{
	const m = make({ ...small, channels: 600, systems: 2 });
	const w = encode(m);
	check("tags past the 4 KB settings area need the store", isWide(w.bytes) && needsStore(m) && same(model(w), model(storeToImage(imageToStore(w)))));
	const r = decode(w);
	remove(r, "channels", r.channels.slice(100));
	check("... and with fewer channels they fit again", !isWide(encode(r).bytes) && !needsStore(r));
}

// --- What a trunked channel follows ---
{
	const m = make({ ...small, contacts: 700, channels: 10 });
	const c = m.channels[0];
	setFollowed(m, c, m.contacts.slice(0, 128));
	check("128 talk groups fit older firmware", !isWide(encode(m).bytes) && followedContacts(decode(encode(m)).channels[0]).length === 128);
	for (const name of ["Valley 1", "Sixteen letters."]) {	// a name that ends in a number, and one cut to make room for the part's
		c.rxList.name = name;
		const y = decode(encode(m));
		check(`${name}: its parts come back into it`, y.channels[0].rxList.contacts.length === 128 && y.channels[0].rxList.name === name && y.rxLists.length === m.rxLists.length);
	}
	setFollowed(m, c, m.contacts.slice(0, 512));
	const r = decode(encode(m));
	check("512 are two lists in the radio and one here", isWide(encode(m).bytes) && c.rxList.contacts.length === 512 && r.channels[0].rxList.contacts.length === 512 && r.rxLists.length === m.rxLists.length,
		`${c.rxList.contacts.length} ${r.channels[0].rxList.contacts.length} ${r.rxLists.map((l) => `${l.name}:${l.contacts.length}`)}`);
}

// --- Writing over a radio's own settings (kv.js areaForWrite) ---
{
	const base = encode(make({ ...small, channels: 1100 })), file2 = decode(base), radio = base.clone();
	file2.channels[1050].name = "Renamed";
	const want = encode(file2);
	areaForWrite(want.bytes, radio.bytes, base.bytes);
	check("an edit goes onto the radio's own settings", same(model(want), model(encode(file2))));
	const kept = base.clone();
	areaForWrite(kept.bytes, want.bytes, base.bytes);
	check("no edit leaves the radio's", isDeepStrictEqual(decodeArea(kept.bytes).entries, decodeArea(want.bytes).entries));
}

console.log(`     with every table full: ${times.join(", ")}`);
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
