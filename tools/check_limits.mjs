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
import { FIRE_QUIET, newFireTone, fireArea } from "../static/js/codeplug/firetones.js";
import { emptySets, scanSetsBytes, zoneHash } from "../static/js/codeplug/scansets.js";
import { pagersBytes, parsePagers } from "../static/js/codeplug/pagers.js";
import { decodeLearned, learnedBytes, learnedToTable, nearestStandard } from "../static/js/codeplug/learnedtones.js";
import { LOCAL, codesText, decodeLocalCodes, decodeTenCodes, localCodesBytes, parseLines, readSheet, sheetRows, tenCodesBytes, undate } from "../static/js/codeplug/tencodes.js";
import { isXlsx, readXlsx, writeXlsx } from "../static/js/codeplug/xlsx.js";
import { parse as parseCsv } from "../static/js/codeplug/csv.js";
import { countiesOf, decodeWeatherPlaces, placeCode, placeName, states, suggestedName, weatherPlacesBytes } from "../static/js/codeplug/weatherplaces.js";
import { alertSoundsBytes, decodeAlertSounds, soundSteps, BUILT_IN } from "../static/js/codeplug/alertsounds.js";
import { areaForWrite, decodeArea, getValue, putArea, setValue } from "../static/js/codeplug/kv.js";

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

// --- A codeplug that wasn't read from the radio keeps the stations saved on its FM radio screen ---
{
	const image = () => encode(empty()).bytes.slice();
	const put = (bytes, key, ...v) => putArea(bytes, setValue(decodeArea(bytes).entries, key, new Uint8Array(v)));
	const get = (bytes, key) => { const v = getValue(decodeArea(bytes).entries, key); return v ? [...v].join() : null; };
	const radio = image(), file = image();
	put(radio, 0x804c, 0x52, 0x26); put(radio, 0x804d, 0x52, 0x26); put(radio, 0x8010, 1);
	put(file, 0x8011, 50);
	areaForWrite(file, radio);
	check("the FM presets stay on the radio", get(file, 0x804c) === "82,38" && get(file, 0x804d) === "82,38");
	check("the rest is the file's", get(file, 0x8011) === "50" && get(file, 0x8010) === null);
	const own = image();
	put(own, 0x804c, 1, 2);
	areaForWrite(own, radio);
	check("the file's own presets win", get(own, 0x804c) === "1,2");
}

// --- Two-tone pages: which channels listen, and which of them are quiet until paged ---
{
	const m = make({ ...small, channels: 12, systems: 1 });
	m.fireTones = [newFireTone("ENGINE 1"), newFireTone("MEDIC 2")];
	m.fireTones[1].b = 0;
	const [fm, p25, other, am] = m.channels;
	setKind(m, fm, 0, "fm");
	setKind(m, p25, 3);
	setKind(m, am, 5);
	am.fire = [m.fireTones[0]];
	setKind(m, other, 0, "dmr");
	fm.fire = [m.fireTones[0]];
	p25.fire = [m.fireTones[1]];
	other.fire = [m.fireTones[0]];
	const at = (r, c) => r.channels[m.channels.indexOf(c)];
	let r = decode(encode(m));
	check("a channel that listens for a page is heard as any other until quiet is chosen", at(r, fm).fire.length === 1 && at(r, fm).fireQuiet === 0 && at(r, p25).fireQuiet === 0);
	check("a P25 and a DMR channel keep their departments, an AM one has none", at(r, p25).fire[0]?.name === "MEDIC 2" && at(r, other).fire[0]?.name === "ENGINE 1" && at(r, am).fire.length === 0);
	for (const q of FIRE_QUIET) {
		fm.fireQuiet = q; p25.fireQuiet = 2 - q; other.fireQuiet = q;
		r = decode(encode(m));
		check(`quiet ${q} comes back, on FM, P25 and DMR`, at(r, fm).fireQuiet === q && at(r, other).fireQuiet === q && at(r, p25).fireQuiet === 2 - q);
	}
	// Pages sent as touch tones, beside two-tone ones
	for (const code of ["1", "1234", "A*#D0987"]) {
		m.fireTones[1] = { ...newFireTone("STATION 4"), dtmf: code };
		fm.fire = [...m.fireTones]; p25.fire = [m.fireTones[0]];
		r = decode(encode(m));
		check(`touch tones ${code} come back, the two-tone department beside them too`, at(r, fm).fire.length === 2 && r.fireTones[1].dtmf === code && r.fireTones[1].name === "STATION 4" &&
			r.fireTones[0].dtmf === "" && r.fireTones[0].a === 349 && r.fireTones[0].b === 600.9);
	}
	// What can't be heard on a channel is said: two-tone pages in DMR and NXDN, touch tones in P25 Phase 1
	const said = (kind, mode, d) => { setKind(m, other, kind, mode); other.fire = [m.fireTones[d]]; p25.fire = []; am.fire = [];
		return validate(m).filter((p) => /^fire_(dtmf_p25|tones_digital)$/.test(p.code ?? p.key ?? "")).map((p) => p.code ?? p.key).join(); };
	check("two-tone pages on DMR and NXDN are said, touch tones there aren't; the other way round on P25",
		said(0, "dmr", 0) === "fire_tones_digital" && said(1, "dmr", 0) === "fire_tones_digital" && said(4, "dmr", 0) === "fire_tones_digital" && said(2, "dmr", 1) === "fire_dtmf_p25" &&
		[said(0, "dmr", 1), said(1, "dmr", 1), said(4, "dmr", 1), said(2, "dmr", 0), said(0, "fm", 0), said(0, "fm", 1)].every((x) => x === ""));
	setKind(m, other, 0, "dmr"); other.fire = [];
	const area = fireArea(m);	// as the radio reads them (core/mdc/firetone.h)
	check("the bytes of touch tones", [...area.subarray(32, 38)].join() === [8, 0xFF, 14 << 4 | 10, 13 << 4 | 15, 9 << 4 | 0, 7 << 4 | 8].join());
}

// --- The owner's own alert sounds (alertsounds.js) ---
{
	const m = make({ ...small, channels: 12 });
	check("no own alert sounds until one is made", decode(encode(m)).general.alertSounds === null);
	const mine = [[], [[1050, 2550], [0, 10], [200, 100]], Array.from({ length: 10 }, (_, i) => [3400 - i, 500])];
	m.general = { ...m.general, alertSounds: mine, radioSettings: { 12: 9, 13: 1, 15: 1 } };
	const image = encode(m), r = decode(image);
	check("own alert sounds and the choice of them come back", isDeepStrictEqual(r.general.alertSounds, mine) && r.general.radioSettings[12] === 9 && r.general.radioSettings[13] === 1);
	const b = alertSoundsBytes(mine);
	check("as the radio reads them", b.length === 93 && b[0] === 0 && b[31] === 3 && b[32] === (1050 & 255) && b[33] === 1050 >> 8 && b[34] === 255 && b[62] === 10);
	check("only pauses is no sound", alertSoundsBytes([[[0, 100]], [], []]) === null);
	check("a damaged record is read as far as it goes", decodeAlertSounds(b.slice(0, 40)) === null && decodeAlertSounds(new Uint8Array(93).fill(255)) === null);
	check("a sound not made is the standard one", soundSteps(13, 8, mine) === BUILT_IN[3] && soundSteps(12, 9, mine) === mine[1] && soundSteps(12, 1, mine).length === 0 && soundSteps(12, 0, null) === BUILT_IN[2]);
	r.general = { ...r.general, alertSounds: null };
	check("cleared, they are gone", decode(encode(r)).general.alertSounds === null);
}

// --- The places of weather alerts (weatherplaces.js) ---
{
	const m = make({ ...small, channels: 12 });
	check("no weather places until one is chosen", decode(encode(m)).general.weatherPlaces === null);
	const mine = [{ code: 1001, name: "Autauga, AL" }, { code: 999999, name: "" }, { code: 0, name: "SIXTEEN LETTERS." }];
	m.general = { ...m.general, weatherPlaces: mine, radioSettings: { 14: 8, 16: 2 } };
	const r = decode(encode(m));
	check("weather places come back", isDeepStrictEqual(r.general.weatherPlaces, mine) && r.general.radioSettings[16] === 2);
	const b = weatherPlacesBytes(mine);
	check("... as the radio reads them", b.length === 60 && b[0] === (1001 & 255) && b[1] === 1001 >> 8 && b[4] === 65 && b[22] === 0x0F);
	check("a damaged list is read as far as it goes", decodeWeatherPlaces(new Uint8Array(60).fill(255)) === null && decodeWeatherPlaces(b.slice(0, 39)).length === 1);
	check("at most 10", weatherPlacesBytes(Array(12).fill(mine[0])).length === 200);
	check("codes of 6 digits, names the radio can show", placeCode("056021") === 56021 && placeCode("56021") === null && placeCode("05602A") === null && placeName("Do\u00F1a Ana, New Mexico") === "Dona Ana, New Me");
	const all = states.flatMap((s) => countiesOf(s.number).map((c) => [s, c]));
	check(`every county has a number and a name (${all.length})`, all.length > 3200 && all.every(([s, c]) => /^\d{3}$/.test(c.number) && c.name && suggestedName(s.letters, c.number)));
	r.general = { ...r.general, weatherPlaces: null };
	check("cleared, none is left", decode(encode(r)).general.weatherPlaces === null);
}

// --- The sets of zones a scan covers (scansets.js) ---
{
	const m = make({ ...small, channels: 12 });
	while (m.zones.length < 40) m.zones.push({ name: `Extra ${m.zones.length}`, channels: [m.channels[0]] });
	check("no scan sets at first", decode(encode(m)).general.scanSets === null);
	check("a zone's hash is the radio's", [["Cedar", 424847580], ["Pine  ", 2109205891], ["Caf\u00E9 0123456789", 1921452823]].every(([n, h]) => zoneHash(n) === h));
	const v = emptySets(), z = m.zones;
	v.used = 2;
	v.sets[1] = { name: "Weekend 1234", zones: [z[3], z[0], z[7]] };
	v.sets[4] = { name: "", zones: [z[1]] };
	v.sets[6] = { name: "Empty", zones: [] };
	m.general = { ...m.general, scanSets: v };
	const names = (g) => g.scanSets.sets.map((s) => `${s.name}:${s.zones.map((x) => x.name)}`).join("|");
	let back = decode(encode(m));
	check("the sets come back, their zones in the codeplug's order", back.general.scanSets.used === 2 && names(back.general) ===
		[":", `Weekend 1234:${[z[0], z[3], z[7]].map((x) => x.name)}`, ":", ":", `:${z[1].name}`, ":", "Empty:", ":"].join("|"));
	z[3].name = "Another";	// renamed, moved and one gone
	z.unshift(z.pop());
	z.splice(z.findIndex((x) => x === v.sets[1].zones[2]), 1);
	back = decode(encode(m));
	check("a renamed zone stays, a deleted one goes", back.general.scanSets.sets[1].zones.map((x) => x.name).sort().join() === [v.sets[1].zones[1].name, "Another"].sort().join());
	v.sets[2] = { name: "", zones: z.slice() };
	check("32 zones at most", scanSetsBytes(v, z).find(([k]) => k === 0x8112)[1].length === 12 + 4 * 32);
	m.general = { ...m.general, scanSets: null };
	check("and they can go", decode(encode(m)).general.scanSets === null);
}

// --- The owner's pagers (pagers.js) ---
{
	const m = make({ ...small, channels: 12 });
	check("no pagers at first", decode(encode(m)).general.pagers === null);
	const p = parsePagers("1234567 = Station 4\n98764 Pine Office\n0\n\nHarbor\n2097152 = Too far\n98764 = Again\n5\tA name that is too long");
	check("typed lines", isDeepStrictEqual(p.list, [{ number: 1234567, name: "Station 4" }, { number: 98764, name: "Pine Office" }, { number: 0, name: "" }, { number: 5, name: "A name that" }]) && p.cut === 1 &&
		p.problems.map((x) => x.line + x.kind).join() === "5form,6range,7twice");
	for (const only of [true, false]) {
		m.general = { ...m.general, pagers: { only, list: p.list } };
		check(`pagers come back, theirs alone ${only}`, isDeepStrictEqual(decode(encode(m)).general.pagers, { only, list: p.list }));
	}
	const b = pagersBytes({ only: true, list: p.list });	// as the radio reads them
	check("their bytes", b.length === 65 && [...b.subarray(0, 8)].join() === "1,135,214,18,0,83,116,97");
	const many = parsePagers(Array.from({ length: 40 }, (_, i) => `${i + 1} = P${i}`).join("\n"));
	check("32 at most, the rest told", many.list.length === 32 && many.problems.length === 8 && many.problems.every((x) => x.kind === "many"));
	m.general = { ...m.general, pagers: null };
	check("and they can go", decode(encode(m)).general.pagers === null);
}

// --- The pager tones the radio learned (learnedtones.js) ---
{
	const m = make({ ...small, channels: 12 });
	check("no learned tones at first", decode(encode(m)).learnedTones.length === 0);
	const two = { name: "", a: 1006.9, b: 1251.4, aS: 1, bS: 3, dtmf: "", voice: false, count: 1, channel: m.channels[2], group: 0 };
	const long = { name: "Cedar Fire", a: 1084, b: 0, aS: 8, bS: 0, dtmf: "", voice: true, count: 200, channel: m.channels[4], group: 0x123456 };
	const keys = { name: "Pine", a: 0, b: 0, aS: 0, bS: 0, dtmf: "9A#*D05B", voice: false, count: 3, channel: null, group: 0 };
	m.learnedTones = [two, long, keys];
	const raw = learnedBytes(m);	// as the radio reads them (toneLearnTest)
	check("their bytes", raw.length === 72 && [...raw.subarray(0, 14)].join() === "85,39,226,48,10,30,0,1,3,0,0,0,0,0" && [...raw.subarray(24, 40)].join() === "88,42,0,0,80,0,1,200,5,0,86,52,18,0,67,101" &&
		[...raw.subarray(48, 54)].join() === "8,255,169,239,13,181");
	const back = decode(encode(m)), flat = (l) => l.map((x) => ({ ...x, channel: x.channel?.name ?? null }));
	check("learned tones come back", isDeepStrictEqual(flat(back.learnedTones), flat(m.learnedTones)) && back.channels.includes(back.learnedTones[0].channel));
	const same = encode(back);
	check("read and saved, the same bytes", Buffer.compare(encode(decode(same.clone())).bytes, same.bytes) === 0);
	// Channels moved and deleted: the record goes with its channel, or has none
	back.channels.forEach((c) => { c.number = 13 - c.number; });
	back.channels.sort((x, y) => x.number - y.number);
	remove(back, "channels", [back.learnedTones[1].channel]);
	const moved = decode(encode(back));
	check("a moved channel keeps its learned tones, a deleted one loses them", moved.learnedTones[0].channel.name === m.channels[2].name && moved.learnedTones[0].channel.number === 10 && moved.learnedTones[1].channel === null);
	// The standard ones closest: an exact one, digital voice's, too far, touch tones
	check("the closest standard tones", isDeepStrictEqual(nearestStandard(two), { a: 1006.9, b: 1251.4 }) && isDeepStrictEqual(nearestStandard({ ...two, voice: true, a: 1000.1, b: 1263 }), { a: 1006.9, b: 1251.4 }) &&
		nearestStandard({ ...two, a: 1000.1 }) === null && nearestStandard(keys) === null && nearestStandard({ ...two, a: 2000 }) === null);
	// Into the table
	check("not without a name", learnedToTable(m, two, 255) === "name" && learnedToTable(m, long, 0) === "table");
	two.name = "Mesa 1";
	check("into the table and its channel", learnedToTable(m, two, 255) === null && m.learnedTones.length === 2 && m.fireTones.at(-1).name === "MESA 1" && m.channels[2].fire.includes(m.fireTones.at(-1)));
	check("one without a channel only into the table", learnedToTable(m, keys, 255) === null && m.fireTones.at(-1).dtmf === "9A#*D05B" && !m.channels.some((c) => c.fire?.includes(m.fireTones.at(-1))));
	const t = decode(encode(m));
	check("and it is saved so", t.fireTones.at(-2).a === 1006.9 && t.channels[2].fire[0] === t.fireTones.at(-2) && t.learnedTones.length === 1);
	// Written to a radio that went on learning: one it learned, one named and one forgotten there; one named, one removed here
	const rec = (n, name = "", count = 1) => ({ ...two, a: 300 + 50 * n, name, count, channel: null });
	const area = (l) => { const x = make({ ...small, channels: 12 }); x.learnedTones = l; return encode(x).bytes; };
	const base = area([rec(1), rec(2), rec(3), rec(4)]), radio = area([rec(1, "", 9), rec(2, "Radio", 5), rec(4), rec(5)]), file = area([rec(1, "Here"), rec(2), rec(3)]);
	areaForWrite(file, radio, base);
	const got = {}; got.channels = []; decodeLearned(got, file);
	check("the radio's own newer ones stay", got.learnedTones.map((x) => `${x.a}${x.name}${x.count}`).join() === "350Here1,400Radio5,550" + "1");
	const plain = area([rec(1), rec(2), rec(3), rec(4)]);
	areaForWrite(plain, radio, base); decodeLearned(got, plain);
	check("an edit elsewhere leaves the radio's list", got.learnedTones.map((x) => x.a).join() === "350,400,500,550");
	m.learnedTones = Array.from({ length: 20 }, (_, i) => rec(i));
	check("16 at most", learnedBytes(m).length === 16 * 24);
	m.learnedTones = [];
	check("and they can go", decode(encode(m)).learnedTones.length === 0);
}

// --- The owner's own 10-codes (tencodes.js) ---
{
	const m = make({ ...small, channels: 12 });
	check("no own 10-codes at first", decode(encode(m)).general.tenCodes === null);
	const p = parseLines("10-50 Accident\n\n10-9 = Say it again: slowly\nSignal 5\tFire\nCode 3 - lights and siren\n10-04: OK\n10\u201350 again\nnothing\nSignal 12345 = x\n10-33 - Emergency traffic only, all units\n11-99 Officer needs help", "ten");
	check("a pasted list", p.ten.map((c) => `${c.code}|${c.name}`).join() === "Signal 5|Fire,Code 3|lights and siren,11-99|Officer needs help,10-4|OK,10-9|Say it again: slowly,10-33|Emergency traffic only,10-50|Accident"
		, JSON.stringify(p.ten));
	check("... what was left out is told", p.problems.map((x) => x.line + x.kind).join() === "7twice,8form,9long" && p.cut === 1, JSON.stringify(p));
	check("the text shown reads back the same", isDeepStrictEqual(parseLines(codesText(p.ten), "ten"), { ten: p.ten, local: [], problems: [], cut: 0 }));
	m.general = { ...m.general, tenCodes: p.ten };
	const r = decode(encode(m));
	check("own 10-codes come back", isDeepStrictEqual(r.general.tenCodes, p.ten));
	const b = tenCodesBytes(p.ten);
	check("... as the radio reads them", b.length === 7 * 32 && String.fromCharCode(...b.slice(0, 10)) === "Signal 5\0\0" && b[10] === 70 && b[31] === 0);
	const many = parseLines(Array.from({ length: 65 }, (_, i) => `10-${i} code`).join("\n"), "ten");
	check("at most 60", many.ten.length === 60 && many.problems.length === 5 && many.problems[0].kind === "many" && tenCodesBytes(many.ten).length === 1920);
	check("damaged bytes are read as far as they go", decodeTenCodes(b.slice(0, 40)).length === 1 && decodeTenCodes(new Uint8Array(64)) === null);
	r.general = { ...r.general, tenCodes: null };
	check("cleared, none is left ", decode(encode(r)).general.tenCodes === null);

	// "Code 1, 2, 3": places, response codes, or none
	const places = parseLines("12 Mesa High School\nCode 3 = Harbor Hospital\nLoc 1: Station One", "local");
	check("places, in the order of their numbers", places.local.map((c) => `${c.code}|${c.name}`).join() === "Loc 1|Station One,Code 3|Harbor Hospital,Code 12|Mesa High School", JSON.stringify(places));
	check("none at first", decode(encode(m)).general.localCodes === null && localCodesBytes(null) === null && localCodesBytes({ kind: 0, list: [] }) === null);
	for (const l of [{ kind: LOCAL.places, list: places.local }, { kind: LOCAL.response, list: places.local }, { kind: LOCAL.none, list: [] }, { kind: LOCAL.places, list: [] }]) {
		m.general = { ...m.general, localCodes: l };
		check(`they come back, kind ${l.kind}, ${l.list.length}`, isDeepStrictEqual(decode(encode(m)).general.localCodes, l));
	}
	const lb = localCodesBytes({ kind: LOCAL.places, list: places.local });
	check("... as the radio reads them", lb.length === 1 + 3 * 32 && lb[0] === 1 && String.fromCharCode(...lb.slice(1, 6)) === "Loc 1" && lb[11] === 83 && decodeLocalCodes(new Uint8Array([9])).kind === 0);

	// The spreadsheet: saved and opened again, as other programs write it, and what a spreadsheet makes of "10-4"
	const book = await writeXlsx([{ name: "Codes", rows: sheetRows(p.ten, { kind: LOCAL.places, list: places.local }), widths: [16, 14, 34], choices: { 0: ["a", "b"] } }, { name: "How to", rows: [["x"]], widths: [9] }]);
	const again = readSheet(await readXlsx(book));
	check("a spreadsheet saved and opened", isXlsx(book) && isDeepStrictEqual([again.ten, again.local, again.kind, again.problems, again.cut], [p.ten, places.local, LOCAL.places, [], 0]), JSON.stringify(again));
	check("an empty template gives nothing", isDeepStrictEqual(readSheet(sheetRows(null, null)), { ten: [], local: [], problems: [], cut: 0, kind: null }));
	const serial = (y, mo, d) => String(Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(1899, 11, 30)) / 86400000));
	check("dates are 10-codes again", ["4-Oct", "04-Oct", "Oct-50", serial(2026, 10, 4), serial(2027, 10, 31), serial(1950, 10, 1), serial(1999, 10, 1), serial(2026, 10, 1), "10-4", "Code 3"].map(undate).join() === "10-4,10-4,10-50,10-4,10-31,10-50,10-99,10-1,10-4,Code 3");
	const csv = readSheet(parseCsv("Meaning;Code;Type\nAccident;Oct-50;10-code\nStation One;1;Location\nLights;Code 3;Response\n;;Location\n"));
	check("a CSV file, its columns in another order", csv.ten[0].code === "10-50" && csv.local[0].code === "Code 1" && csv.kind === LOCAL.places && csv.problems.length === 1 && csv.problems[0].kind === "mixed" && csv.problems[0].line === 4, JSON.stringify(csv));
	const bare = readSheet(parseCsv("10-4,OK\nCode 2,Fire hall\nSignal 9,Prowler\n"));
	check("two columns without a first row", bare.ten.length === 2 && bare.local[0].name === "Fire hall" && bare.kind === null && !bare.problems.length, JSON.stringify(bare));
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
