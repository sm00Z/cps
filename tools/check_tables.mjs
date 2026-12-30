// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// Tables from files and the systems' numbers: channels of one name in different zones of a spreadsheet, the system of a trunked
// channel in channels.csv, and DMR trunked systems on the numbers the radio runs. Run from the repository root:
//
//     node tools/check_tables.mjs [folder of another version, to see it fail]
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const from = (f) => import(pathToFileURL(resolve(process.argv[2] || ".", "static/js/codeplug", f)));
const { empty, encode, decode, newChannel, newContact, validate, remove } = await from("model.js"), { exportTable, importTable } = await from("csv.js");
const { setKind, newSystem, numberSystems } = await from("channelmodes.js"), { importSheet } = await from("rr.js");

let failed = 0;
const test = (name, fn) => { try { fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message.split("\n").slice(0, 12).join(" | ")}`); } };
const system = (m, type, name) => { const s = newSystem(m, type, name); m.systems.push(s); return s; };
const errors = (m) => validate(m).filter((p) => p.level === "error").map((p) => p.code);

test("a spreadsheet's channels of one name go to the zones of their own rows", () => {
	const m = empty();
	importSheet(m, { table: "channels", text: "Name,RX Frequency,TX Frequency,Zone\nFire,154.1,154.1,Cedar\nbad,x,y,Mesa\nPolice,154.2,154.2,Cedar\n,,,\nFire,154.3,154.3,Harbor\nFire,154.4,154.4,\n" });
	assert.deepEqual(m.zones.map((z) => [z.name, z.channels.map((c) => c.rxHz / 1e6)]), [["Cedar", [154.1, 154.2]], ["Harbor", [154.3]], ["Spreadsheet", [154.4]]]);
});

const two = () => {
	const m = empty();
	for (const s of ["Cedar", "Mesa"]) system(m, 3, s);
	system(m, 1, "Pine");
	for (const [i, s] of [1, 0, 1].entries()) {
		const c = newChannel({ name: `TG ${i + 1}`, number: i + 1 });
		m.channels.push(c);
		setKind(m, c, 3);
		c.system = m.systems[s];
	}
	return m;
};
const systems = (m) => m.channels.map((c) => c.system?.name ?? null);
test("channels.csv says a trunked channel's system, and takes it back", () => {
	const m = two(), text = exportTable(m, "channels");
	assert.match(text.split("\r\n")[0], /,System,/);
	const n = two();
	n.channels = [];
	const r = importTable(n, text, "channels");
	assert.deepEqual([systems(n), r.problems], [["Mesa", "Cedar", "Mesa"], []]);
	assert.deepEqual(systems(decode(encode(n))), ["Mesa", "Cedar", "Mesa"]);
});
test("a file without it says which system a channel got; one that isn't there is said and not replaced", () => {
	const row = (h, v) => `Name,Mode,RX Frequency (MHz),TX Frequency (MHz)${h}\nNew,P25T,154.1,154.1${v}\n`, take = (h, v) => { const m = two(); m.channels = []; return [importTable(m, row(h, v), "channels").problems.map((p) => [p.row, p.column, p.code]), systems(m)]; };
	assert.deepEqual(take("", ""), [[[2, "System", "system_unsaid"]], ["Cedar"]]);
	assert.deepEqual(take(",System", ","), [[[2, "System", "system_unsaid"]], ["Cedar"]]);
	assert.deepEqual(take(",System", ",mesa"), [[], ["Mesa"]]);
	assert.deepEqual(take(",System", ",Harbor"), [[[2, "System", "unknown_ref"]], [null]]);
	assert.deepEqual(take(",System", ",Pine"), [[[2, "System", "unknown_ref"]], [null]], "a DMR system doesn't fit P25");
	const m = two(), one = "Number,Name,Mode,RX Frequency (MHz),TX Frequency (MHz)\n1,TG 1,P25T,154.1,154.1\n";
	assert.deepEqual([importTable(m, one, "channels").problems, systems(m)], [[], ["Mesa"]], "a channel that is there keeps its own");
	const plain = empty();
	assert.deepEqual(importTable(plain, "Name,Mode,RX Frequency (MHz),TX Frequency (MHz),System\nA,FM,154.1,154.1,County\n", "channels").problems, [], "a plain channel's is no problem");
});

test("a DMR trunked system gets a number the radio runs, 1 to 8", () => {
	const m = empty();
	for (let i = 0; i < 7; i++) system(m, 3, `P25 ${i + 1}`);
	numberSystems?.(m.systems);
	for (let i = 7; i < 12; i++) system(m, 3, `P25 ${i + 1}`);
	const t3 = system(m, 1, "Pine");
	decode(encode(m));
	assert.equal(t3.number, 8);
	assert.equal(new Set(m.systems.map((s) => s.number)).size, 13);
	assert.ok(!errors(m).includes("dmr_system_number"));
	assert.equal(decode(encode(m)).systems.find((s) => s.type === 1).number, 8);
});
test("when all eight are taken it is said, nothing is lost, and one deleted makes room", () => {
	const m = empty();
	for (let i = 0; i < 9; i++) system(m, 3, `P25 ${i + 1}`);
	encode(m);
	const t3 = system(m, 1, "Pine"), c = newChannel({ name: "Pine", number: 1 });
	m.channels.push(c);
	setKind(m, c, 1);
	const back = decode(encode(m));
	assert.equal(back.systems.length, 10, "kept in the file");
	assert.ok(errors(m).includes("dmr_system_number"));
	remove(m, "systems", [m.systems[2]]);
	assert.ok(!errors(m).includes("dmr_system_number"));
	const again = decode(encode(m));
	assert.equal(t3.number, 3);
	assert.equal(again.channels[0].system.name, "Pine", "its channel goes along");
});
test("a contact whose zone is past the 255th: said before it is lost", () => {
	const m = empty();
	for (let i = 1; i <= 300; i++) m.zones.push({ name: `Zone ${i}`, channels: [], slot: null });
	for (const [i, z] of [254, 255].entries()) m.contacts.push({ ...newContact({ name: `Unit ${i + 1}`, id: 1000 + i, type: "private" }), zone: m.zones[z] });
	const back = decode(encode(m));
	assert.deepEqual(back.contacts.map((c) => c.zone?.name ?? null), ["Zone 255", null], "one byte");
	assert.deepEqual(validate(m).filter((p) => p.code === "contact_zone_far").map((p) => [p.level, p.item?.name, p.params]), [["warning", "Unit 2", { zone: "Zone 256", max: 255 }]]);
});
if (failed) process.exitCode = 1;
else console.log("all passed");
