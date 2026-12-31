// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// What files other programs read and write hold: a qdmr YAML file has only channels and talk groups qdmr knows, and a
// CSV table with fewer rows takes entries away or keeps them, as asked. node tools/check_files.mjs
import "./nodom.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { exportQdmr, importQdmr } from "../static/js/codeplug/qdmr.js";
import { exportTable, exportAll, importTable, importAll } from "../static/js/codeplug/csv.js";
import { empty, newChannel, newContact } from "../static/js/codeplug/model.js";
import { setKind } from "../static/js/codeplug/channelmodes.js";
import { KINDS } from "../static/js/codeplug/modes.js";

function made() {
	const m = empty(), ch = (name, mode, kind = 0, x = {}) => { const c = newChannel({ number: m.channels.length + 1, name, mode, rxHz: 154100000 + 12500 * m.channels.length, txHz: 154100000, ...x }); if (kind) setKind(m, c, kind); m.channels.push(c); return c; };
	const g = (name, id, mode) => { const c = newContact({ number: m.contacts.length + 1, name, id, ...(mode ? { mode } : {}) }); m.contacts.push(c); return c; };
	const any = g("Any", 1), dmr = g("DMR group", 2, "dmr"), p25 = g("P25 group", 3, "p25"), nx = g("NXDN group", 4, "nxdn");
	m.rxLists.push({ number: 1, name: "Mixed", contacts: [p25, dmr, any] }, { number: 2, name: "P25 only", contacts: [p25] }, { number: 3, name: "Empty", contacts: [] });
	const special = KINDS.map((k) => ch(k.short, "dmr", k.id));
	const fm = ch("FM", "fm"), d = ch("DMR", "dmr", 0, { contact: dmr, rxList: m.rxLists[0] });
	m.zones.push({ name: "Digital only", channels: [...special] }, { name: "Mixed zone", channels: [special[0], fm, special[1], d] }, { name: "Nothing yet", channels: [] });
	return { m, special, fm, d };
}

{	// qdmr: every other mode is left out, and said
	const { m, special } = made(), { text, notes } = exportQdmr(m), n = Object.fromEntries(notes.map((x) => [x.code, x.n]));
	assert.equal(n.channel_type, special.length); assert.equal(n.contact_type, 2);
	const back = empty(); importQdmr(back, text);
	assert.deepEqual(back.channels.map((c) => [c.name, c.mode, c.kind || 0]), [["FM", "fm", 0], ["DMR", "dmr", 0]]);
	assert.deepEqual(back.contacts.map((c) => c.name), ["Any", "DMR group"]);
	assert.deepEqual(back.zones.map((z) => [z.name, z.channels.map((c) => c.name)]), [["Mixed zone", ["FM", "DMR"]], ["Nothing yet", []]]);
	assert.deepEqual(back.rxLists.map((l) => [l.name, l.contacts.map((c) => c.name)]), [["Mixed", ["DMR group", "Any"]], ["Empty", []]]);
	assert.equal(back.channels[1].contact.name, "DMR group"); assert.equal(back.channels[1].rxList.name, "Mixed");
	console.log("ok   qdmr: only FM and DMR channels and their talk groups, the rest counted");
	const plain = empty(); plain.channels.push(newChannel({ number: 1, name: "A", mode: "fm", rxHz: 154100000, txHz: 154100000 }));
	assert.ok(!exportQdmr(plain).notes.some((x) => /_type$/.test(x.code)));
	console.log("ok   qdmr: nothing said where nothing is left out");
	const before = JSON.stringify([m.channels.length, m.contacts.length, m.rxLists.length, m.zones.map((z) => z.channels.length)]);
	exportQdmr(m); assert.equal(JSON.stringify([m.channels.length, m.contacts.length, m.rxLists.length, m.zones.map((z) => z.channels.length)]), before);
	console.log("ok   qdmr: saving leaves the codeplug alone");
}
{	// CSV: rows that aren't in the file
	const cut = (m) => exportTable(m, "channels").split(/\r?\n/).filter((l) => !/^\d+,(FM|DMR),/.test(l)).join("\n");
	let { m, fm, d } = made(), was = m.channels.length, r = importTable(m, cut(m), "channels");
	assert.equal(r.removed, 2); assert.equal(m.channels.length, was - 2); assert.ok(m.zones.every((z) => !z.channels.includes(fm)));
	({ m, fm, d } = made()); r = importTable(m, cut(m), "channels", { keep: true });
	assert.equal(r.removed, 0); assert.equal(m.channels.length, was); assert.ok(m.channels.includes(fm) && m.zones[1].channels.includes(d) && fm.number === was - 1);
	const numbers = m.channels.map((c) => c.number); assert.equal(new Set(numbers).size, numbers.length);
	console.log("ok   CSV: entries that aren't in the file go, or stay with their zones and numbers");
	({ m } = made()); const files = exportAll(m).map((f) => ({ name: f.name, text: f.data })); files.find((f) => /channels/i.test(f.name)).text = cut(m);
	assert.equal(importAll(m, files, { keep: true }).results.reduce((n, x) => n + x.removed, 0), 0); assert.equal(m.channels.length, was);
	console.log("ok   CSV: the same for a zip of tables");
}
console.log("all passed");
