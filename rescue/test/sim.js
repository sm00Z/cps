// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// sm00Z Rescue's page with a simulated radio (#sim) for rescue/test/page.mjs: the radio, and the program's side
// (files, folder, known radios) kept in memory. Not in the packaged program. window.__sim reaches both.
import { FakeC7000, c7000Simulation } from "../../static/js/flasher/fakec7000.js";

export async function start() {
	const boards = await fetch("../../data/flash-boards.json").then((r) => r.json());
	const { c, progmem } = await c7000Simulation(boards.c7000, "dm32", 7000);
	const radio = new FakeC7000({ progmem, speed: 100000, romWindow: 3000,
		ids: { progmem: { jedec: "c84014", uid: null }, q128: { jedec: "852018", uid: "00112233445566778899aabbccddeeff" } } });
	const files = [];
	let radios = {}, next = null;
	window.__sim = { radio, files, open: (f) => { next = f; } };
	return {
		conf: c,
		// the page has just asked for the radio to be turned off
		stream: () => { radio.powerOff(); radio.stream = radio.makeStream(); return radio.stream; },
		// something for a practice restore to put back: part of the settings and a little of the firmware
		change: () => { radio.q128.fill(0x22, 0x800000, 0x810000); radio.progmem[0x50000] ^= 1; },
		powerOn: () => setTimeout(() => radio.powerOn(), 300),
		host: {
			radios: async () => structuredClone(radios), saveRadios: async (r) => structuredClone(radios = r),
			save: async (name, bytes, key) => { files.push({ name, bytes, folder: key ? radios[key]?.folder || `Radio ${key.slice(-6)}` : "" }); return `C:\\Backups\\${name}`; },
			readBackup: async (name) => files.find((f) => f.name === name)?.bytes || null,
			open: async () => next || files.at(-1) || null, openFolder: () => {}, busy: () => {},
			// the backups folder, as ../files.js has it. window.__sim.older: what "Add older backups" finds
			library: async () => ({ folder: "C:\\Backups", there: true, files: files.map((f) => ({ name: f.name, folder: f.folder || "" })) }),
			move: async (name, key) => { files.find((f) => f.name === name).folder = radios[key]?.name || key; return true; },
			rename: async (key, name) => { if (!name.trim()) throw new Error("Type a name for the radio."); radios[key] = { ...radios[key], name, folder: name }; return structuredClone(radios); },
			chooseFolder: async () => ({ folder: "D:\\Radio backups", copied: files.length }),
			findBackups: async () => (window.__sim.older ? { found: window.__sim.older.map((f) => ({ path: `C:\\Old\\${f.name}`, name: f.name })), all: true } : null),
			readFound: async (p) => { const f = window.__sim.older.find((x) => p.endsWith(`\\${x.name}`)); return { bytes: f.bytes }; },
		},
	};
}
