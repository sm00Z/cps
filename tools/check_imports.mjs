// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// node tools/check_imports.mjs: the imports without a browser: RadioReference's pages (P25 and DMR trunked systems, a county's table;
// made-up ones laid out as the site's, sm00z/qa/pages) and CHIRP's files, into a codeplug, encoded and read back
import { readFileSync } from "node:fs";
import * as RR from "../static/js/codeplug/rr.js";
import { importChirp, exportChirp, isChirp } from "../static/js/codeplug/chirp.js";
import { importChirpImg, isChirpImg } from "../static/js/codeplug/chirp_img.js";
import { empty, encode, decode, validate } from "../static/js/codeplug/model.js";
import { NAC_ANY } from "../static/js/codeplug/mode_p25.js";
import { openFile } from "../static/js/editor/files.js";

let failed = 0;
const eq = (what, got, want) => {
	const a = JSON.stringify(got), b = JSON.stringify(want);
	console.log(`${a === b ? "ok  " : "FAIL"} ${what}${a === b ? "" : `\n     got  ${a}\n     want ${b}`}`);
	failed += a !== b;
};
const page = (n) => readFileSync(new URL(`../sm00z/qa/pages/${n}`, import.meta.url), "utf8");
const back = (m) => decode(encode(m));
const throws = (fn) => { try { fn(); return "nothing"; } catch (e) { return e.code ?? String(e); } };
const errors = (m) => validate(m).filter((p) => p.level === "error" || p.severity === "error").map((p) => `${p.table} ${p.field} ${p.code}`);
const entries = (s) => s.entries.map((e) => [e.rxHz, e.chan, e.control, e.cc ?? null]);

// P25: the older table and today's cards say the same
const a = RR.parseRrSystem(page("p25-table.txt")), b = RR.parseRrSystem(page("p25-cards.txt"));
for (const [n, p] of [["table", a], ["cards", b]]) {
	eq(`P25 ${n}: identity`, [p.proto, p.wacn, p.sysid, p.ccNac, p.phase2], ["p25", 0xBEE07, 0x1A2, 0x1A1, true]);
	eq(`P25 ${n}: sites`, p.sites.map((s) => [s.rfss, s.site, s.control]), [[1, 1, [851012500, 852112500]], [1, 2, [851212500]]]);
}
let m = empty();
let r = RR.importRrSystem(m, { ...a, talkgroups: { ...a.talkgroups, sections: a.talkgroups.sections.slice(0, 1) } });
eq("P25, one category of three", [r.counts.channels, r.counts.zones, back(m).zones.map((z) => z.name)], [2, 1, ["Cedar Fire"]]);

// What DMR pages are
for (const [n, v] of [["linked.txt", "linked"], ["xpt.txt", "xpt"]]) {
	const p = RR.parseRrSystem(page(n)); m = empty();
	eq(`${v}: recognized, never a trunked system`, [p.proto, p.variant, throws(() => RR.importDmrSite(m, p)), m.systems.length], ["dmr", v, `dmr_${v}`, 0]);
}
{	// plain channels: every call, then the page's talk groups; twice; one site; what is refused
	const p = RR.parseRrSystem(page("linked.txt")), plain = (m) => back(m).channels.map((c) => [c.name, c.rxHz, c.colorCode, c.timeslot, c.hearAll, c.rxOnly, c.rxList?.name ?? null]);
	eq("linked: its sites", p.sites.map((s) => [s.site, s.name, s.freqs.map((f) => f.hz)]), [[1, "", [461487500, 464587500]], [2, "", [452012500]]]);
	m = empty(); let r = RR.importDmrPlain(m, p);
	eq("  every call: a channel for each frequency", plain(m), [["Mesa 461.4875", 461487500, 1, 1, true, true, null], ["Mesa 464.5875", 464587500, 1, 1, true, true, null], ["Mesa 452.0125", 452012500, 1, 1, true, true, null]]
		.map((x) => [x[0].replace("Mesa ", "Mesa Li ").slice(0, 16), ...x.slice(1)]));
	eq("  a zone for each site, the talk groups as contacts, no trunked system", [back(m).zones.map((z) => [z.name, z.channels.length]), m.contacts.map((c) => c.id), m.systems.length, r.counts.channels, r.notes],
		[[["Mesa Linked S1", 2], ["Mesa Linked S2", 1]], [101, 102, 240], 0, 3, [{ code: "encrypted_skipped", n: 1 }]]);
	eq("  no errors", errors(back(m)), []);
	r = RR.importDmrPlain(m, p);
	eq("  again: not doubled", [m.channels.length, m.zones.length, m.contacts.length, r.counts.channels, r.notes.at(-1)], [3, 2, 3, 0, { code: "channel_updated", n: 3 }]);
	m = empty();
	eq("  only the page's talk groups: needs the color code", [throws(() => RR.importDmrPlain(m, p, { hearAll: false })), m.channels.length, m.rxLists.length, m.contacts.length], ["dmr_cc_needed", 0, 0, 0]);
	RR.importDmrPlain(m, p, { hearAll: false, colorCode: 5, site: 1 });
	eq("  one site: two channels, one a timeslot", plain(m), [["Mes 452.0125 TS1", 452012500, 5, 1, false, true, "Mesa Linked"], ["Mes 452.0125 TS2", 452012500, 5, 2, false, true, "Mesa Linked"]]);
	eq("  the list", back(m).rxLists.map((l) => l.contacts.map((c) => c.id)), [[101, 102, 240]]);
	eq("  no errors", errors(back(m)), []);
	RR.importDmrPlain(m, p, { hearAll: false, colorCode: 5, site: 0 });
	eq("  the other site: the same list", [m.rxLists.length, m.channels.length, m.contacts.length], [1, 6, 3]);
	const bare = { ...p, talkgroups: null }; m = empty();
	eq("  no talk groups on the page", [RR.plainProblem(bare, { hearAll: false, colorCode: 1 }), RR.importDmrPlain(m, bare).counts.channels], ["dmr_tg_needed", 3]);
	eq("  a followed kind isn't made plain", throws(() => RR.importDmrPlain(empty(), RR.parseRrSystem(page("capplus.txt")))), "trunk_other");
	// the stored byte: the option and the color code, one leaves the other alone; an FM channel has none
	const c = (f) => { const x = empty(); RR.importDmrPlain(x, p, { site: 1 }); Object.assign(x.channels[0], f); return (({ hearAll, colorCode }) => [hearAll, colorCode])(back(x).channels[0]); };
	eq("  stored", [c({ colorCode: 15 }), c({ hearAll: false, colorCode: 9 }), c({ mode: "fm", colorCode: 3 })], [[true, 15], [false, 9], [false, 3]]);
}
for (const [t, v] of [["DMR Motorola Capacity Max", "t3"], ["DMR Tier 3 Non-Standard", "dmr"], ["Linked Capacity Plus", "linked"], ["DMR Motorola Connect Plus (TRBO)", "conplus"],
	["Project 25 Phase I", null], ["Motorola Type II", null], ["NXDN Icom IDAS Type D", null]]) eq(`"${t}"`, RR.trunkVariant(t), v);

// Capacity Plus: the numbers run into the frequencies
let p = RR.parseRrSystem(page("capplus.txt")); m = empty();
eq("Capacity Plus: frequencies and numbers", p.sites.map((s) => s.freqs.map((f) => [f.lcn, f.hz])), [[[1, 461487500], [2, 464587500], [3, 452012500]]]);
r = RR.importDmrSite(m, p, { colorCode: 3 });
let d = back(m), s = d.systems[0];
eq("  stored and read back", [s.name, s.type, s.tx, s.fields.capacityPlus, s.fields.connectPlus, s.fields.colorCode, entries(s)],
	["Harbor Mall", 1, false, true, false, 3, [[461487500, 1, true, 3], [464587500, 2, true, 3], [452012500, 3, true, 3]]]);
eq("  talk groups: encrypted and above 255 left out", [d.channels.map((c) => [c.kind, c.contact.id, c.system === s, c.tagTx]), r.notes],
	[[[1, 10, true, false], [1, 11, true, false], [1, 100, true, false]], [{ code: "encrypted_skipped", n: 1 }, { code: "tg_range", n: 1 }]]);
eq("  no errors", errors(d), []);
RR.importDmrSite(m, p);
eq("  again: updated, not doubled", [m.systems.length, m.channels.length, m.zones.length], [1, 3, 2]);

// Tier III: two sites, each a system
p = RR.parseRrSystem(page("t3.txt")); m = empty();
eq("Tier III: sites", p.sites.map((x) => [x.site, x.name, x.freqs.map((f) => [f.hz, f.ctl])]),
	[[1, "East", [[461225000, true], [461575000, true], [461825000, true]]], [2, "Central", [[461050000, false], [461425000, true], [461875000, false]]]]);
RR.importDmrSite(m, p, { site: 0 }); RR.importDmrSite(m, p, { site: 1 });
d = back(m);
eq("  two systems", d.systems.map((x) => [x.name, x.fields.learnSystem, x.fields.capacityPlus, entries(x)]),
	[["Cedar Public 1", true, false, [[461225000, 0, true, null], [461575000, 0, true, null], [461825000, 0, true, null]]], ["Cedar Public 2", true, false, [[461425000, 0, true, null]]]]);
eq("  zones and channels", [d.zones.map((z) => [z.name, z.channels.length]), d.channels.length], [[["Works S1", 2], ["Works S2", 2]], 4]);
eq("  no errors", errors(d), []);
p = RR.parseRrSystem(page("t3-unmarked.txt"));
eq("Tier III, nothing marked: nine frequencies, the first four tried", RR.dmrRows(p, p.sites[0]).rows.map((x) => [x.hz / 1e6, x.lcn, x.ctl]),
	[856.3375, 857.2875, 857.3375, 858.2875, 858.3375, 859.2875, 859.3375, 860.2875, 860.3375].map((f, i) => [f, null, i < 4]));
m = empty();
r = RR.importDmrSite(m, p, { rows: RR.dmrRows(p, p.sites[0]).rows.map((x, i) => ({ ...x, lcn: i + 11, ctl: i === 8 })) });
eq("  numbers and control channel typed in: eight kept, the control channel first", [entries(m.systems[0]).map((e) => e[1]), r.notes], [[19, 11, 12, 13, 14, 15, 16, 17], [{ code: "dmr_chans", n: 1 }]]);

p = RR.parseRrSystem(page("conplus.txt")); m = empty();
RR.importDmrSite(m, p);
eq("Connect Plus", [m.systems[0].fields.connectPlus, m.systems[0].fields.learnSystem, entries(m.systems[0])], [true, false, [[451112500, 1, true, null], [452212500, 2, false, null]]]);
const cap = { variant: "capplus" }, t3 = { variant: "t3" }, con = { variant: "conplus" }, row = (lcn, ctl = true) => ({ hz: 1, lcn, ctl });
eq("what can't be a system", [RR.dmrProblem(cap, [row(9)]), RR.dmrProblem(cap, [row(1), row(1)]), RR.dmrProblem(con, [row(null)]), RR.dmrProblem(t3, [row(5, false)]), RR.dmrProblem(t3, [1, 2, 3, 4, 5].map((n) => row(n))), RR.dmrProblem(t3, []), RR.dmrProblem(t3, [row(null)]), RR.dmrProblem(cap, [row(1, false)])],
	["dmr_numbers_8", "dmr_numbers_8", "dmr_numbers_all", "dmr_no_control", "dmr_control_4", "dmr_no_freqs", null, null]);
m = empty();
for (let i = 0; i < 8; i++) RR.importDmrSite(m, { ...p, name: `Mesa ${i}` });
eq("a ninth system is refused, nothing changed", [throws(() => RR.importDmrSite(m, { ...p, name: "Mesa 9" })), m.systems.length, m.w2systems.length], ["dmr_systems", 8, 8]);

// CHIRP
const csv = page("chirp.csv");
eq("CHIRP: known by its columns", [isChirp(csv), isChirp("Name,Frequency\nx,1\n"), (await openFile("a.csv", new TextEncoder().encode(csv))).kind], [true, false, "chirp"]);
m = empty();
RR.importRr(m, RR.parseRr(page("county.txt")));
r = importChirp(m, csv, "My CHIRP list of 2026");
eq("  added after what was there", [m.channels.length, r.counts, r.notes, m.zones.at(-1).name], [8, { channels: 5, zones: 1 }, [{ code: "shortened", n: 1 }, { code: "mode", n: 1 }], "My CHIRP list of"]);
d = back(m);
eq("  read back", d.channels.slice(3).map((c) => [c.name, c.rxHz, c.txHz, c.rxTone, c.bw, c.rxOnly, c.allSkip]),
	[["Cedar Rpt", 147060000, 147660000, "100.0", 25, true, false], ["Mesa Fire", 154130000, 154130000, "D047I", 12.5, true, true], ["Pine Tower", 123450000, 123450000, "", 25, true, false], ["Harbor DV", 146940000, 146940000, "", 12.5, true, false], ["A very long chan", 155100000, 155100000, "", 12.5, true, false]]);
eq("  again: nothing twice, nothing changed", [throws(() => importChirp(m, csv, "x")), m.channels.length], ["empty", 8]);
const out = exportChirp(m), m2 = empty();
eq("  saved: the digital one left out, all with transmitting off", [out.notes, out.text.trim().split("\r\n").slice(1).every((l) => l.split(",")[3] === "off")], [[{ code: "dmr", n: 2 }], true]);
importChirp(m2, out.text);
eq("  and opened again", m2.channels.map((c) => [c.name, c.rxHz, c.rxTone, c.bw]), m.channels.filter((c) => c.mode === "fm").map((c) => [c.name, c.rxHz, c.rxTone, c.bw]));

{	// every mode the radio receives, by RadioReference's names and by CHIRP's; the rest is counted, never guessed
	const what = (m) => back(m).channels.map((c) => [c.name, c.mode === "fm" ? "fm" : c.kind, c.hearAll, c.rxTone, c.params?.rxNac ?? null]);
	const rows = ["AM 122.8", "AM 155.25", "YSF 146.64", "C4FM 146.66", "Fusion 146.68", "D-STAR 145.13", "DSTAR 145.14", "M17 145.67", "P25 155.1", "NXDN48 155.2", "DMRE 453.2", "SSB 144.2", "Telm 154.6"].map((x) => x.split(" "));
	const text = `Pine Mix\nFrequency\tLicense\tType\tTone\tAlpha Tag\tDescription\tMode\tTag\n${rows.map(([mode, f], i) => `${Number(f).toFixed(5)}\t\tRM\t${i < 2 ? "100.0 PL" : "CSQ"}\tPine ${i}\tTest\t${mode}\tHam`).join("\n")}\n`;
	const m = empty(), r = RR.importRr(m, RR.parseRr(text));
	eq("RadioReference: every mode the radio receives", what(m).map((x) => x.slice(0, 2)), [["Pine 0", "fm"], ["Pine 1", 5], ["Pine 2", 6], ["Pine 3", 6], ["Pine 4", 6], ["Pine 5", 9], ["Pine 6", 9], ["Pine 7", 7], ["Pine 8", 2], ["Pine 9", 4], ["Pine 10", 0]]);
	eq("  AM has no tone", what(m).slice(0, 2).map((x) => x[3]), ["", ""]);
	eq("  the others counted", r.notes.filter((n) => n.code === "mode_unsupported"), [{ code: "mode_unsupported", n: 2 }]);
	eq("  no errors", errors(back(m)), []);
	const names = ["FM", "NFM", "AM", "NAM", "DV", "DN", "DMR", "P25", "M17", "WFM", "USB", "CW", "Auto"];
	const list = `Location,Name,Frequency,Duplex,Offset,Tone,Mode\n${names.map((x, i) => `${i},Cedar ${x},${x === "WFM" ? "99.500000" : "146.5" + String(i).padStart(2, "0") + "000"},,0,,${x}`).join("\n")}\n8,Cedar wide,146.700000,,0,,WFM\n`;
	const c = empty(), k = importChirp(c, list, "Cedar");
	eq("CHIRP: every mode the radio receives", what(c).map((x) => [x[0], x[1], x[2]]), [["Cedar FM", "fm", false], ["Cedar NFM", "fm", false], ["Cedar AM", 5, false], ["Cedar NAM", 5, false], ["Cedar DV", 9, false], ["Cedar DN", 6, false], ["Cedar DMR", 0, true], ["Cedar P25", 2, false], ["Cedar M17", 7, false], ["Cedar WFM", "fm", false]]);
	eq("  P25 with any NAC, all receive only", [what(c)[7][4], c.channels.every((x) => x.rxOnly || !x.tagTx)], [NAC_ANY, true]);
	eq("  the others counted", k.notes, [{ code: "mode", n: 4 }]);
	eq("  no errors", errors(back(c)), []);
	eq("  again: nothing twice", throws(() => importChirp(c, list, "Cedar")), "empty");
}

// A made-up UV-5R image: two channels, and another radio's
const image = (model, size = 0x194A) => {
	const x = new Uint8Array(0x194A).fill(0xFF), bcd = (o, hz) => { let v = hz / 10; for (let i = 0; i < 4; i++) { x[o + i] = ((Math.floor(v / 10) % 10) << 4) | v % 10; v = Math.floor(v / 100); } };
	bcd(8, 154130000); bcd(12, 154130000); x.set([0xE8, 3, 0, 0, 0, 0, 0, 0x44], 16); x.set(new TextEncoder().encode("Cedar"), 0x1008);
	bcd(24, 453200000); bcd(28, 458200000); x.set([65, 0, 0, 0, 0, 0, 0, 0x04], 32); x.set(new TextEncoder().encode("Harbor"), 0x1018);
	const tail = [0x63, 0x68, 0x69, 0x72, 0x70, 0xEE, 0x69, 0x6D, 0x67, 0, 1, ...new TextEncoder().encode(btoa(JSON.stringify({ vendor: "Baofeng", model, rclass: "BaofengUV5RGeneric" })))];
	return Uint8Array.from([...x.subarray(0, size), ...tail]);
};
m = empty();
eq("CHIRP image: known", [isChirpImg(image("UV-5R")), isChirpImg(new Uint8Array(100)), (await openFile("a.img", image("UV-5R"))).kind], [true, false, "chirp-img"]);
importChirpImg(m, image("UV-5R"), "UV-5R");
eq("  its channels", m.channels.map((c) => [c.name, c.rxHz, c.rxTone, c.bw, c.rxOnly]), [["Cedar", 154130000, "100.0", 25, true], ["Harbor", 453200000, "D411N", 12.5, true]]);
eq("  others refused", [throws(() => importChirpImg(empty(), image("UV-82"))), throws(() => importChirpImg(empty(), image("UV-5R", 0x1000)))], ["img_model", "img_size"]);

console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
