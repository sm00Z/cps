// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The debugging log in a radio's whole 16 MB data memory, as the CPS saves it: for the firmware's emulator (tests/emulator/run.py --keep
// leaves each run's memory). Run from the repository root:
//     node tools/log_of_memory.mjs run1.bin [> log.txt]
import { readFileSync } from "node:fs";
import { traceText } from "../static/js/codeplug/tracelog.js";

const AT = 0xFDB000, SIZE = 0x20000, ENTRY = 32, SEED = 0x43415254;	// (boards/dm32, tracelog.c)
const m = new Uint8Array(readFileSync(process.argv[2])).subarray(AT, AT + SIZE), v = new DataView(m.buffer, m.byteOffset, m.length);
function crc(b, c) {	// storage_crc32
	c = ~c;
	for (const x of b) {
		c ^= x;
		for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xEDB88320 : 0);
	}
	return ~c >>> 0;
}
const entries = [];
for (let o = 0; o < SIZE; o += ENTRY)
	if (v.getUint32(o, true) !== 0xFFFFFFFF && crc(m.subarray(o, o + 28), SEED) === v.getUint32(o + 28, true))
		entries.push({ entry: v.getUint32(o, true), ms: v.getUint32(o + 4, true), kind: m[o + 8], level: m[o + 9], data: m.slice(o + 10, o + 28) });
console.log(traceText(entries, { zone: 0 }));
