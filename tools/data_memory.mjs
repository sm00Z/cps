// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// A radio's whole 16 MB data memory with one codeplug in its store and nothing else, for the firmware's emulator (tests/emulator in the
// firmware). Run from the repository root:
//     node tools/data_memory.mjs codeplug.bin out.bin [--fusion] [--setting CODE=VALUE ...]
// --setting: one of the radio's settings (codeplug/radiosettings.js), e.g. 99=1, the debugging log
// --fusion puts a zone with System Fusion channels on 446.525 MHz first (run.py --fusion): all DG-IDs, DG-ID 12 only, and an FM channel
import { readFileSync, writeFileSync } from "node:fs";
import "./nodom.mjs";

const { imageToStore } = await import("../static/js/codeplug/cpstore.js"), { openFile } = await import("../static/js/editor/files.js");
const args = process.argv.slice(2), settings = args.flatMap((a, i) => (args[i - 1] === "--setting" ? [a.split("=").map(Number)] : []));
const [from, to] = args, fusion = args.includes("--fusion"), AT = 0x280000;	// CPSTORE_BASE of the board (boards/dm32)
if (!to) throw new Error("node tools/data_memory.mjs codeplug.bin out.bin [--fusion] [--setting CODE=VALUE ...]");
let { image } = await openFile(from, new Uint8Array(readFileSync(from)));
const { decode, encode, newChannel, numberAll } = await import("../static/js/codeplug/model.js");
if (settings.length) {
	const model = decode(image);
	model.general = { ...model.general, radioSettings: { ...model.general.radioSettings, ...Object.fromEntries(settings) } };
	image = encode(model);
}
if (fusion) {
	const { setKind } = await import("../static/js/codeplug/channelmodes.js");
	const model = decode(image), HZ = 446525000;
	const channels = [["Fusion", 6, 0], ["Fusion 12", 6, 12], ["Fusion FM", 0, 0]].map(([name, kind, dgid]) => {
		const ch = newChannel({ name, rxHz: HZ, txHz: HZ, rxOnly: true, mode: "fm" });
		if (kind) {
			setKind(model, ch, kind, "fm");
			ch.params.rxDgid = dgid;
		}
		return ch;
	});
	model.channels.push(...channels);
	numberAll(model);
	model.zones.unshift({ ...model.zones[0], name: "Fusion", channels });
	image = encode(model);
}
const memory = new Uint8Array(1 << 24).fill(0xFF);
memory.set(imageToStore(image), AT);
writeFileSync(to, memory);
