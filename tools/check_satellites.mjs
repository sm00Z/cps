// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The Satellites page's code (satellites.js) against the firmware's: orbit data in every format it takes, the codeplug's records
// there and back, what the radio reads in them, its passes, what celestrak.org is asked, and a write that keeps the radio's own.
//
//     make -C ../firmware/tests/host satelliteTest
//     node tools/check_satellites.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import * as sat from "../static/js/codeplug/satellites.js";
import { decode, encode } from "../static/js/codeplug/model.js";
import { CodeplugImage } from "../static/js/codeplug/image.js";
import { areaForWrite, decodeArea, getValue, putArea, setValue } from "../static/js/codeplug/kv.js";
import { missingParts, withoutMissing } from "../static/js/codeplug/missing.js";
import { SM00Z_FEATURES } from "../static/js/editor/firmwarefeatures.js";

const TEST = new URL("../../firmware/tests/host/satelliteTest", import.meta.url).pathname;
let failed = 0, checks = 0;
const check = (name, ok, more = "") => {
	checks++;
	if (!ok) failed++, console.log(`FAIL ${name} ${typeof more === "string" ? more : JSON.stringify(more)}`);
};
let seed = 11;
const rnd = (a, b) => a + (b - a) * ((seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF) / 0x7FFFFFFF);

// --- Made-up satellites, written in each format ---
const DAY = 86400, NOW = 1798600000;	// 2026-12-30
const made = Array.from({ length: 60 }, (_, i) => ({ catalog: i < 50 ? 90000 + i : 100000 + 777 * i, name: i % 7 ? `MESA-SAT ${i}` : `MESA "A", ${i}`, epoch: NOW - Math.floor(rnd(0, 20 * DAY)) + Math.floor(rnd(0, 1e6)) / 1e6,
	inclination: rnd(0, 180), node: rnd(0, 360), perigee: rnd(0, 360), anomaly: rnd(0, 360), eccentricity: rnd(0, .02), motion: rnd(12, 16), dot: rnd(-1e-3, 1e-3) }));
const time = (t) => { const w = Math.floor(t), us = Math.round((t - w) * 1e6); return `${new Date(w * 1000).toISOString().slice(0, 19)}.${String(us).padStart(6, "0")}`; };
const omm = (x) => ({ OBJECT_NAME: x.name, OBJECT_ID: "2026-001A", EPOCH: time(x.epoch), MEAN_MOTION: x.motion.toFixed(8), ECCENTRICITY: x.eccentricity.toFixed(8).replace(/^0/, ""), INCLINATION: x.inclination.toFixed(4),
	RA_OF_ASC_NODE: x.node.toFixed(4), ARG_OF_PERICENTER: x.perigee.toFixed(4), MEAN_ANOMALY: x.anomaly.toFixed(4), NORAD_CAT_ID: x.catalog, MEAN_MOTION_DOT: x.dot.toExponential(5).toUpperCase() });
const rows = made.map(omm), quoted = (v) => (/[",]/.test(v) ? `"${String(v).replaceAll('"', '""')}"` : v);
const csv = [Object.keys(rows[0]).join(","), ...rows.map((r) => Object.values(r).map(quoted).join(","))].join("\r\n") + "\r\n";
const sum = (l) => l + [...l].reduce((n, c) => n + (/\d/.test(c) ? Number(c) : c === "-" ? 1 : 0), 0) % 10;
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ", id = (n) => (n < 100000 ? String(n).padStart(5, "0") : LETTERS[Math.floor(n / 10000) - 10] + String(n % 10000).padStart(4, "0"));
const tle = made.map((x) => {
	const y = new Date(x.epoch * 1000).getUTCFullYear(), day = (x.epoch - Date.UTC(y, 0, 1) / 1000) / DAY + 1, dot = `${x.dot < 0 ? "-" : " "}${Math.abs(x.dot).toFixed(8).slice(1)}`, deg = (v) => v.toFixed(4).padStart(8);
	return [x.name, sum(`1 ${id(x.catalog)}U 26001A   ${String(y % 100).padStart(2, "0")}${day.toFixed(8).padStart(12, "0")} ${dot}  00000+0  00000+0 0  999`),
		sum(`2 ${id(x.catalog)} ${deg(x.inclination)} ${deg(x.node)} ${x.eccentricity.toFixed(7).slice(2)} ${deg(x.perigee)} ${deg(x.anomaly)} ${x.motion.toFixed(8).padStart(11)}    1`)].join("\n");
}).join("\n") + "\n";
const near = (a, x, few) => a && Math.abs(a.epoch + a.fraction / 65536 - x.epoch) < (few ? 1e-3 : 3e-5) && Math.abs(a.inclination / 1e6 - x.inclination) < 6e-5 && Math.abs(a.node / 1e6 - x.node) < 6e-5 &&
	Math.abs(a.perigee / 1e6 - x.perigee) < 6e-5 && Math.abs(a.anomaly / 1e6 - x.anomaly) < 6e-5 && Math.abs(a.eccentricity / 1e7 - x.eccentricity) < 2e-7 && Math.abs(a.motion / 1e8 - x.motion) < 2e-8 && Math.abs(a.dot / 1e8 - x.dot) < 2e-8;
for (const [what, text, few] of [["CSV", csv], ["CSV with a mark before it", `\uFEFF${csv.replaceAll("\r", "")}`], ["JSON", JSON.stringify(rows)], ["one satellite as JSON", JSON.stringify(rows[0])], ["two lines with names", tle, true],
	["two lines, \"0 \" before the name", tle.replace(/^(MESA)/gm, "0 $1").replaceAll("\n", "\r\n"), true], ["two lines alone", tle.replace(/^MESA.*\n/gm, ""), true]]) {
	const got = new Map(sat.parseOrbits(text).map((x) => [x.catalog, x])), n = what.startsWith("one") ? 1 : made.length;
	check(`${what}: all read`, got.size === n, got.size);
	for (const x of made.slice(0, n)) check(`${what}: ${x.catalog}`, near(got.get(x.catalog)?.orbit, x, few) && (what.endsWith("alone") || got.get(x.catalog).name === x.name), [got.get(x.catalog), x]);
}
const two = csv.split("\r\n"), older = two[1].replace(rows[0].EPOCH, "2026-01-01T00:00:00.000000");
check("the newest data of a satellite counts", sat.parseOrbits([two[0], two[1], older].join("\n"))[0].orbit.epoch === sat.parseOrbits([two[0], older, two[1]].join("\n"))[0].orbit.epoch);
for (const [what, text] of [["nothing", ""], ["a web page", "<!DOCTYPE html><title>403</title>"], ["celestrak's refusal", "GP data has not updated since your last successful download"], ["broken JSON", "[{"], ["JSON of something else", '{"a":[1,null]}'],
	["the head alone", two[0]], ["a wrong checksum", tle.replace(/(\d)$/gm, (d) => (Number(d) + 1) % 10)], ["cut off lines", tle.replace(/^(.{40}).*$/gm, "$1")],
	...["EPOCH", "INCLINATION", "MEAN_ANOMALY", "ECCENTRICITY", "MEAN_MOTION", "NORAD_CAT_ID"].flatMap((k) => ["", "x", "-5"].map((v) => [`${k} "${v}"`, JSON.stringify({ ...rows[0], [k]: v })]))])
	check(`refused: ${what}`, sat.parseOrbits(text).length === 0 || (what === 'MEAN_ANOMALY "-5"' && sat.parseOrbits(text)[0].orbit.anomaly === 355e6), sat.parseOrbits(text));

// --- The codeplug's records, and what the radio reads in them ---
const dir = mkdtempSync(join(tmpdir(), "sm00z-sat-")), blob = join(dir, "records");
const read = (bytes, la = 390000000, lo = -950000000, t = NOW) => {
	writeFileSync(blob, bytes);
	const l = execFileSync(TEST, ["read", blob, String(la), String(lo), String(t)]).toString().trim().split("\n");
	return { sats: l.filter((x) => x[0] === "S").map((x) => x.slice(2).split("|")), passes: l.filter((x) => x[0] === "P").map((x) => x.slice(2).split(" ").map(Number)) };
};
const orbits = sat.parseOrbits(csv), fresh = () => encode(decode(CodeplugImage.blank()));
const value = (img, key = sat.SATELLITES_KEY) => getValue(decodeArea(img.bytes).entries, key);
{
	const m = decode(fresh());
	check("none at first", m.satellites.length === 0 && value(encode(m)) == null);
	m.satellites = Array.from({ length: 10 }, (_, i) => ({ name: ["ISS", "Twelve chars", "\u00d1and\u00fa"][i] ?? `Mesa ${i}`, catalog: i === 9 ? 4294967295 : orbits[i].catalog, freqs: Array.from({ length: 1 + (i % 4) }, (_, k) => [145800000 + 25000 * i * k, (i + k) % 3]),
		orbit: i === 4 ? null : { ...orbits[i].orbit } }));
	const img = encode(m), back = decode(img);
	check("ten there and back", isDeepStrictEqual(back.satellites, m.satellites), back.satellites);
	check("written again: the same bytes", isDeepStrictEqual(value(encode(back)), value(img)) && value(img).length === 720);
	const r = read(value(img));
	check("the radio reads all", r.sats.length === 10);
	r.sats.forEach(([name, catalog, freqs, orbit, ok], i) => {
		const s = m.satellites[i], x = s.orbit, latin = Buffer.from(s.name, "latin1").toString("latin1");
		check(`the radio: ${s.name}`, (i === 2 || name === latin) && Number(catalog) === s.catalog && freqs.trim() === Array.from({ length: 4 }, (_, k) => (s.freqs[k] ?? [0, 0]).join(":")).join(" ") &&
			orbit === (x ? [x.epoch, x.inclination, x.node, x.perigee, x.anomaly, x.eccentricity, x.motion, x.dot, x.fraction].join(" ") : "0 0 0 0 0 0 0 0 0") && Number(ok) === (x ? 1 : 0), [name, catalog, freqs, orbit, ok]);
	});
	check("and works out passes, none for the one without data", r.passes.length > 20 && !r.passes.some((p) => p[0] === 4) && r.passes.every((p) => p[1] < p[3] && p[3] < p[2]), r.passes.length);
	const less = decode(img);
	less.satellites = [];
	check("the last one gone: no record left", value(encode(less)) == null);
	const gone = SM00Z_FEATURES.split(",").filter((f) => f !== "SATELLITES");
	check("a radio without satellites says so", isDeepStrictEqual(missingParts(back, gone).map((p) => [p.id, p.n]), [["satellites", 10]]) && !decode(withoutMissing(img, gone)).satellites.length && !missingParts(back, [...gone, "SATELLITES"]).length);
	// A write: the reminder's list the radio keeps (0x810D) stays, a satellite edited goes there
	const radio = img.bytes.slice(), QUIET = 0x810D;
	putArea(radio, setValue(decodeArea(radio).entries, QUIET, Uint8Array.of(1, 2, 3, 4)));
	const edited = decode(img);
	edited.satellites[0].name = "Pine 1";
	const file = encode(edited).bytes;
	areaForWrite(file, radio, img.bytes);
	check("a write keeps which passes the radio tells", isDeepStrictEqual([...getValue(decodeArea(file).entries, QUIET)], [1, 2, 3, 4]) && decode(new CodeplugImage(file)).satellites[0].name === "Pine 1");
}

// --- What celestrak.org is asked ---
{
	const real = Date.now, ask = [];
	let at = NOW * 1000, reply = { ok: true, text: async () => csv };
	Date.now = () => at;
	const get = async (url) => { ask.push(url); if (reply instanceof Error) throw reply; return reply; };
	const key = (p) => p.then(() => "ok", (e) => e.key);
	check("may be asked at first", sat.mayAsk(sat.AMATEUR) === null);
	check("asked: all kept", (await sat.askOrbits(sat.AMATEUR, { get })).length === made.length && ask[0] === "https://celestrak.org/NORAD/elements/gp.php?GROUP=amateur&FORMAT=csv" && isDeepStrictEqual(sat.keptOrbit(90003), orbits.find((x) => x.catalog === 90003).orbit));
	check("not again for two hours", sat.mayAsk(sat.AMATEUR)?.getTime() === at + 72e5 && sat.mayAsk(90001) === null);
	check("nor with the clock set back a little", sat.mayAsk(sat.AMATEUR, at - 5000)?.getTime() === at + 72e5);
	const m = decode(fresh());
	m.satellites = [{ name: "A", catalog: 90003, freqs: [[145800000, 0]], orbit: null }, { name: "B", catalog: 5, freqs: [[145800000, 0]], orbit: null }];
	check("the model takes its own, once", sat.useOrbits(m) === 1 && m.satellites[0].orbit && !m.satellites[1].orbit && sat.useOrbits(m) === 0);
	const newest = m.satellites[0].orbit;
	sat.keepOrbits([{ catalog: 90003, orbit: { ...newest, epoch: newest.epoch - 5 } }]);
	check("older data doesn't replace newer", sat.useOrbits(m) === 0 && isDeepStrictEqual(sat.keptOrbit(90003), newest));
	at += 72e5;
	check("two hours later again", sat.mayAsk(sat.AMATEUR) === null);
	reply = { ok: false, text: async () => "403" };
	check("refused", await key(sat.askOrbits(sat.AMATEUR, { get })) === "refused" && sat.mayAsk(sat.AMATEUR) === null);
	reply = { ok: true, text: async () => "No GP data found" };
	check("one it doesn't have", await key(sat.askOrbits(5, { get })) === "empty" && ask.at(-1).includes("CATNR=5&") && sat.mayAsk(5) !== null);
	reply = new TypeError("offline");
	check("no internet", await key(sat.askOrbits(6, { get })) === "offline" && sat.mayAsk(6) === null);
	at += 31 * DAY * 1000;
	check("data of a month ago isn't kept", sat.keptOrbit(90003) === null);
	at -= 60 * DAY * 1000;
	check("a clock set back doesn't lock it", sat.mayAsk(5) === null);
	Date.now = real;
}
check("the ones offered fit the radio", sat.KNOWN.length <= sat.SATELLITES_MAX && sat.KNOWN.every((k) => k.name.length <= sat.SAT_NAME && k.freqs.length && k.freqs.length <= sat.SAT_FREQS && k.freqs.every(([hz, use]) => hz % 5000 === 0 && sat.SAT_USES[use])) &&
	new Set(sat.KNOWN.map((k) => k.catalog)).size === sat.KNOWN.length);
console.log(failed ? `${failed} of ${checks} failed` : `all passed: ${checks} checks of the satellites`);
process.exit(failed ? 1 : 0);
