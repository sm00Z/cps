// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// Record its calls (an FM or AM channel's) in the codeplug and in spreadsheets. Run from the repository root:
//
//     node tools/check_record.mjs
import { decode, empty, encode, newChannel } from "../static/js/codeplug/model.js";
import { setKind } from "../static/js/codeplug/channelmodes.js";
import { exportTable, importTable } from "../static/js/codeplug/csv.js";

let failed = 0;
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	console.log(`${ok ? "ok   " : "FAIL "}${name}${ok ? "" : ` ${JSON.stringify(got)}, not ${JSON.stringify(want)}`}`);
	if (!ok) failed++;
};
const m = empty(), names = ["T FM", "T FM off", "T AM", "T DMR", "T hears"];
const add = (name, fields) => {
	const c = newChannel({ number: Math.max(0, ...m.channels.map((x) => x.number)) + 1, name, rxHz: 154310000, txHz: 154310000, rxOnly: true, ...fields });
	m.channels.push(c);
	return c;
};
add(names[0], { mode: "fm", record: true });
add(names[1], { mode: "fm" });
setKind(m, add(names[2], { mode: "fm", rxHz: 118300000, txHz: 118300000 }), 5);
m.channels.at(-1).record = true;
add(names[3], { mode: "dmr", colorCode: 7, record: true });		// left on when an FM channel became DMR
add(names[4], { mode: "dmr", colorCode: 7, hearAll: true });
const seen = (x) => names.map((n) => x.channels.find((c) => c.name === n)).map((c) => [c.kind, !!c.record, !!c.hearAll]);
const want = [[0, true, false], [0, false, false], [5, true, false], [0, false, false], [0, false, true]];
const back = decode(encode(m));
eq("stored and read back", seen(back), want);
eq("the color code beside it", back.channels.find((c) => c.name === names[4]).colorCode, 7);
back.channels.find((c) => c.name === names[0]).record = false;
eq("taken off again", decode(encode(back)).channels.find((c) => c.name === names[0]).record, false);
const csv = exportTable(m, "channels"), other = empty();
importTable(other, csv, "channels");
eq("in a spreadsheet and back", seen(decode(encode(other))), want);
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
