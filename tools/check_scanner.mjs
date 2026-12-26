// SPDX-License-Identifier: MIT
// Scanner fork: the trunking settings round-trip: followed lists (p25-codeplug.md 3.4, 4), priorities, the priority
// timings (key 0x8102, "never" included) and the scan lists' P1/P2. Run from the repository root:
//
//     node tools/check_scanner.mjs
import { empty, encode, decode, needsStore, newChannel, newContact, numberAll, validate } from "../static/js/codeplug/model.js";
import { decodeArea } from "../static/js/codeplug/kv.js";
import { imageToParts, partsToImage, partsToStore, storeToParts } from "../static/js/codeplug/cpstore.js";
import { isDeepStrictEqual } from "node:util";
import { recordsUsed, listMax } from "../static/js/codeplug/longlists.js";
import { setKind, newSystem } from "../static/js/codeplug/channelmodes.js";
import { newScanList } from "../static/js/codeplug/scanlists.js";
import { policyOf, setFollowed, followedContacts, followedLists, convertLegacy, legacyFound } from "../static/js/editor/scannerpart.js";

let failed = 0;
const check = (name, ok) => {
	console.log((ok ? "ok   " : "FAIL ") + name);
	if (!ok) failed++;
};
const round = (m) => {
	numberAll(m);
	return decode(encode(m));
};

const m = empty();
const sys = newSystem(m, 3, "StateNet");
sys.fields = { ...sys.fields, wacn: 0xBEE07, sysid: 0x2B5, holdS: 0 };
m.systems.push(sys);
for (let i = 1; i <= 100; i++) m.contacts.push(newContact({ name: `TG ${i}`, id: 1000 + i, type: "group" }));
const ch = newChannel({ name: "Valley Local", rxHz: 150972500, txHz: 150972500 });
m.channels.push(ch);
numberAll(m);
setKind(m, ch, 3);
ch.system = sys;
m.zones.push({ name: "Z", channels: [ch] });

// 75 talk groups: one list in the editor; the radio gets three records, two named in the channel's tag
check("a trunked channel's list may grow past 32", listMax(m, ch.rxList ?? { contacts: [] }) >= 32);
setFollowed(m, ch, m.contacts.slice(0, 75));
check("75 talk groups in one list", followedLists(ch).length === 1 && followedContacts(ch).length === 75 && recordsUsed(m, 32) === 3 && recordsUsed(m) === 1);
let img = (numberAll(m), encode(m));
const tag = decodeArea(img.bytes).entries.find((e) => e.key === 0x0400 + ch.number - 1);
check("the tag names two more lists", tag && tag.value[5 + 1] === 2);
check("the model is as it was after the write", m.rxLists.length === 1 && ch.rxList.contacts.length === 75 && !ch.params.more.length);
let r = decode(img);
let c2 = r.channels.find((c) => c.name === "Valley Local");
check("read back: one list of 75", c2.kind === 3 && followedLists(c2).length === 1 && followedContacts(c2).length === 75 && r.rxLists.length === 1);
check("validates", validate(r).filter((p) => p.level === "error").length === 0);
// a conventional channel on a list past 32: only a radio with the larger limits hears all of it
const dmr = newChannel({ name: "DMR", rxHz: 446000000, txHz: 446000000 });
r.channels.push(dmr);
dmr.rxList = c2.rxList;
check("a long list on a plain channel needs the larger limits", validate(r).some((p) => p.code === "long_plain") === false && needsStore(r) && listMax(r, c2.rxList) === 256);
r.channels.pop();

// a shared list the channel also follows: kept once, named in the tag after the channel's own parts, read back as shared
{
	const sh = { number: null, name: "Common", contacts: m.contacts.slice(80, 90) };
	m.rxLists.push(sh);
	ch.params = { ...ch.params, also: [sh] };
	const r2 = decode((numberAll(m), encode(m)));
	const c3 = r2.channels.find((c) => c.name === "Valley Local");
	check("also-followed list kept once and read back", r2.rxLists.length === 2 && c3.params.also?.[0]?.name === "Common" && c3.rxList.contacts.length === 75 && followedContacts(c3).length === 85);
	m.rxLists = m.rxLists.filter((l) => l !== sh);
	ch.params = { ...ch.params, also: [] };
}

// shrink to 20: the extra lists go
setFollowed(r, c2, r.contacts.slice(0, 20));
r = round(r);
c2 = r.channels.find((c) => c.name === "Valley Local");
check("shrunk to one list, extras removed", followedLists(c2).length === 1 && followedContacts(c2).length === 20 && r.rxLists.length === 1);

// policy
const s2 = r.systems[0];
const map = new Map([[1001, 1], [1002, 3], [1003, 4], [1004, 5]]);
for (let i = 0; i < 30; i++) map.set(1050 + i, 2);
s2.entries = [...s2.entries.filter((e) => e.cls !== 128)];
const { policyEntries } = await import("../static/js/editor/scannerpart.js");
s2.entries.push(...policyEntries(s2, map));
r = round(r);
const back = policyOf(r.systems[0]);
check("policy round-trips (34 talk groups, 2 entries)", back.size === 34 && back.get(1001) === 1 && back.get(1003) === 4 && back.get(1004) === 5 &&
	r.systems[0].entries.filter((e) => e.cls === 128).length === 2);
check("system fields kept", r.systems[0].fields.wacn === 0xBEE07 && r.systems[0].fields.holdS === 0);

// sm00Z: the priority timings (key 0x8102): set, "never", and cleared back to the radio's defaults
{
	r.general = { ...r.general, prioTiming: { windowMs: 50, checkMs: 7000, lookMs: 300 } };
	let t = round(r).general.prioTiming;
	check("priority timings round-trip", t && t.windowMs === 50 && t.checkMs === 7000 && t.lookMs === 300);
	r.general = { ...r.general, prioTiming: { windowMs: 0, checkMs: 0xFFFF, lookMs: 0 } };
	t = round(r).general.prioTiming;
	check("priority timing 'never' round-trips", t && t.checkMs === 0xFFFF && t.windowMs === 0);
	r.general = { ...r.general, prioTiming: null };
	check("cleared timings are absent", !round(r).general.prioTiming);
}

// sm00Z: a scan list's P1 and P2 channels
{
	const S = empty();
	for (let i = 1; i <= 4; i++) S.channels.push(newChannel({ name: `CH ${i}`, rxHz: 155000000 + i * 12500, txHz: 155000000 + i * 12500 }));
	const l = newScanList({ name: "Scan", channels: S.channels.slice() });
	l.p1 = { kind: "channel", ch: S.channels[2] };
	l.p2 = { kind: "channel", ch: S.channels[0] };
	S.scanLists.push(l);
	const back = round(S).scanLists[0];
	check("scan list P1/P2 round-trip", back && back.p1?.kind === "channel" && back.p1.ch?.name === "CH 3" && back.p2?.kind === "channel" && back.p2.ch?.name === "CH 1");
}

// older naming converted
const L = empty();
const ls = newSystem(L, 3, "StateNet");
L.systems.push(ls);
for (let i = 1; i <= 70; i++) L.contacts.push(newContact({ name: `TG ${i}`, id: 2000 + i, type: "group" }));
const a = { number: null, name: "Local", contacts: L.contacts.slice(0, 32) };
const b = { number: null, name: "Local+", contacts: L.contacts.slice(32, 64) };
const cc = { number: null, name: "Local++", contacts: L.contacts.slice(64, 70) };
const p1 = { number: null, name: "Priority 1", contacts: [L.contacts[0], L.contacts[1]] };
const p2 = { number: null, name: "Priority 2", contacts: [L.contacts[1], L.contacts[2]] };
L.rxLists.push(a, b, cc, p1, p2);
const lc = newChannel({ name: "Local", rxHz: 150972500, txHz: 150972500 });
L.channels.push(lc);
numberAll(L);
setKind(L, lc, 3);
lc.system = ls;
lc.rxList = a;
L.zones.push({ name: "Z", channels: [lc] });
let R = round(L);
check("legacy found", legacyFound(R).cont.length === 1 && legacyFound(R).prio.length === 2);
const res = convertLegacy(R);
R = round(R);
const lc2 = R.channels.find((c) => c.name === "Local");
const pol = policyOf(R.systems[0]);
check("converted: 70 in one list", res.channels === 1 && followedContacts(lc2).length === 70 && R.rxLists.length === 1);
check("converted: no '+' names, priority lists gone", !R.rxLists.some((l) => /\+$/.test(l.name) || /^Priority/.test(l.name)));
check("converted: priorities (a talk group in two keeps the higher)", pol.get(2001) === 1 && pol.get(2002) === 1 && pol.get(2003) === 2);
check("nothing left to convert", legacyFound(R).cont.length === 0 && legacyFound(R).prio.length === 0);

// --- The talk groups recorded (Record calls: Manual), key 0x8104 ---
{
	const q = empty();
	for (let i = 1; i <= 300; i++) q.contacts.push(newContact({ name: `TG ${i}`, id: 1000 + i, type: i === 7 ? "private" : "group" }));
	for (const i of [0, 6, 41, 299]) q.contacts[i].rec = true;
	q.general = { ...q.general, radioSettings: { 48: 3 } };
	const b = round(q);
	check("the talk groups recorded are read back, a person's isn't kept", b.contacts.filter((c) => c.rec).map((c) => c.id).join() === "1001,1042,1300");
	check("Record calls: Manual", b.general.radioSettings[48] === 3);
	const parts = imageToParts(encode(q)), again = storeToParts(partsToStore(parts));
	check("and in the codeplug store", again.contacts.get(42).rec === 1 && again.contacts.get(43).rec === 0 && isDeepStrictEqual(parts.contacts, again.contacts));
	check("and from it", decode(partsToImage(again)).contacts.filter((c) => c.rec).length === 3);
	for (const c of b.contacts) delete c.rec;
	check("none chosen: no key", !decodeArea(encode(b).bytes).entries.some((e) => e.key === 0x8104));
}

if (failed) {
	console.log(`${failed} failed`);
	process.exit(1);
}
console.log("all passed");
