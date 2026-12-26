// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The example codeplug that comes with sm00Z, also in the manual's pictures: node sm00z/example/build.mjs <out.bin>
// Every name, identity and frequency is made up, except the NOAA weather channels. Everything is receive only.
import { readFileSync, writeFileSync } from "fs";
import { decode, empty, encode, newChannel, newContact, numberAll, validate } from "../../static/js/codeplug/model.js";
import { newSystem, setKind } from "../../static/js/codeplug/channelmodes.js";
import { openFile, saveBytes } from "../../static/js/editor/files.js";
import { policyEntries, setFollowed } from "../../static/js/editor/scannerpart.js";

const out = process.argv[2];
if (!out) throw new Error("node sm00z/example/build.mjs <out.bin>");
const NET = "ValleyNet", WACN = 0x12345, SYSID = 0x123, P25T = 3, P25 = 2;
const MHz = (x) => Math.round(x * 1e6);
const m = empty();
m.general.displayStyle = 3;	// WaveX
m.general.vfoAutoBoot = 0;

const contacts = new Map();
const group = (name, id, more = {}) => {
	if (contacts.has(name)) throw new Error(`the name ${name} twice`);
	const c = newContact({ name, id, ...more });
	contacts.set(name, c);
	m.contacts.push(c);
	return c;
};
const shared = [group("Mutual Aid 1", 101), group("Mutual Aid 2", 102), group("Mutual Aid 3", 103), group("Patrol North", 201), group("Patrol South", 202)];

const fm = (name, mhz, tone = "", more = {}) => {
	const c = newChannel({ name, rxHz: MHz(mhz), txHz: MHz(mhz), rxTone: tone, rxOnly: true, ...more });
	m.channels.push(c);
	return c;
};
const trunked = (name, s, followAll) => {
	const c = fm(name, 150);
	setKind(m, c, P25T);
	c.rxHz = c.txHz = s.entries.find((e) => e.cls === 0).rxHz;
	Object.assign(c, { system: s, tagTx: false, rxOnly: true, params: { followAll, more: [] } });
	return c;
};
const siteEntry = (x) => ({ cls: 1, group: x.rfss * 100 + x.site, control: false, flags: 0, rfss: x.rfss, site: x.site });
const control = (x) => x.mhz.map((f) => ({ cls: 0, group: x.rfss * 100 + x.site, control: true, flags: 0, chan: 0, rxHz: MHz(f), txHz: 0, iden: 0, chanNo: 0 }));
const system = (name, sites) => {
	const s = newSystem(m, P25T, name);
	s.fields = { ...s.fields, wacn: WACN, sysid: SYSID, skipEnc: true };
	s.entries = [...sites.map(siteEntry), ...sites.flatMap(control)];
	m.systems.push(s);
	return s;
};
const zone = (name, channels) => m.zones.push({ name, channels });

const COUNTIES = [
	{ name: "Cedar", no: 1, south: false, towns: ["Oakridge", "Fairview"], sites: [{ rfss: 1, site: 1, mhz: [151.0025, 151.2425] }, { rfss: 1, site: 2, mhz: [151.1375, 152.0075] }] },
	{ name: "Harbor", no: 2, south: false, towns: ["Bayside", "Lighthouse"], sites: [{ rfss: 1, site: 3, mhz: [151.3175, 152.2625] }, { rfss: 1, site: 4, mhz: [151.4525, 152.3975] }] },
	{ name: "Mesa", no: 3, south: true, towns: ["Redrock", "Sunfield"], sites: [{ rfss: 2, site: 1, mhz: [151.0475, 152.1125] }] },
	{ name: "Pine", no: 4, south: true, towns: ["Lakewood", "Millbrook"], sites: [{ rfss: 2, site: 2, mhz: [151.1825, 152.4425] }, { rfss: 2, site: 3, mhz: [151.3625, 152.5325] }] },
];
const conv = [];
for (const [k, c] of COUNTIES.entries()) {
	const id = (n) => 1000 * c.no + n, g = (n, name) => group(`${c.name} ${name}`, id(n));
	const main = [g(1, "Sheriff"), g(11, "Fire"), g(21, "EMS")];
	const others = [g(2, "Law 2"), g(3, "Law 3"), g(12, "Fire 2"), g(13, "Fire Tac"), g(22, "EMS 2")];
	const rest = [g(31, "Roads"), g(32, "Schools"), ...c.towns.flatMap((t, i) => [group(`${t} PD`, id(41 + 10 * i)), group(`${t} FD`, id(42 + 10 * i))])];
	const patrol = shared[c.south ? 4 : 3], s = system(`${NET} ${c.name}`, c.sites);
	const p = new Map([...[...main, patrol].map((x) => [x.id, 1]), ...others.map((x) => [x.id, 2]), ...shared.slice(0, 3).map((x) => [x.id, 3])]);
	s.entries.push(...policyEntries(s, p));
	const all = trunked(`${c.name} All`, s, true), local = trunked(`${c.name} Local`, s, false);
	local.contact = main[0];
	setFollowed(m, local, [...main, ...others, ...rest, patrol]);
	zone(c.name, [all, local]);
	const list = [
		fm(`${c.name} Fire Page`, 154.0325 + 0.09 * k, ["100.0", "123.0", "141.3", "156.7"][k]),
		fm(`${c.towns[0]} Works`, 155.0475 + 0.09 * k, "D023N"),
		fm(`${c.towns[1]} Ops`, 453.0125 + 0.1 * k, "", { mode: "dmr", colorCode: k + 1, contact: group(`${c.towns[1]} Ops`, 5000 + c.no, { mode: "dmr" }) }),
	];
	list[2].txHz = list[2].rxHz + 5e6;	// a repeater's channel: the radio takes the repeater's timing
	const p25 = fm(`${c.name} Backup`, 155.5625 + 0.09 * k);
	setKind(m, p25, P25);
	Object.assign(p25, { tagTx: false, rxOnly: true });
	p25.params = { ...p25.params, squelch: 1, rxNac: 0x123 + k };
	list.push(p25);
	conv.push(...list);
	zone(`${c.name} Conv`, list);
}
{
	const s = system(`${NET} Roam`, COUNTIES.flatMap((c) => c.sites));
	m.zones.splice(2, 0, { name: "Roaming", channels: [trunked("Roaming", s, true)] });
}
const wx = [162.4, 162.425, 162.45, 162.475, 162.5, 162.525, 162.55].map((f) => fm(`NOAA ${f.toFixed(3)}`, f, "", { bw: 25 }));
zone("NOAA Weather", wx);
m.scanLists.push({ number: null, name: "Conventional", channels: [...conv.slice(0, 8), wx[0]] });

numberAll(m);
writeFileSync(out, saveBytes(encode(m)));
const back = decode((await openFile(out, new Uint8Array(readFileSync(out)))).image), found = validate(back);
if (found.length) throw new Error(found.map((e) => `${e.level} ${e.table}:${e.code}:${e.item?.name ?? ""}`).join(" "));
if (back.channels.some((c) => !c.rxOnly || c.tagTx) || back.systems.some((s) => s.tx)) throw new Error("something may transmit");
for (const t of ["channels", "zones", "contacts", "systems", "rxLists"]) if (back[t].length !== m[t].length) throw new Error(`${t} not read back whole`);
console.log(`${back.systems.length} systems, ${back.channels.length} channels, ${back.zones.length} zones, ${back.contacts.length} contacts, ${back.rxLists.length} lists: ${back.zones.map((z) => z.name).join(", ")}`);
