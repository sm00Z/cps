// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// What the sm00Z Rescue tests share: a simulated DM-32UV (static/js/flasher/fakec7000.js). No radio is touched. The
// tests are in several files, which node runs at the same time:
//   node --test rescue/test/*.test.mjs
// Real backups too, when their folder is given (they are only read, never copied into the project):
//   RESCUE_BACKUPS=<folder> node --test rescue/test/*.test.mjs
import { readFileSync } from "node:fs";
import * as R from "../app/rescue.js";

// the modules as rescue.js loads them (the same ?v= stamps), so classes are the same ones
const src = readFileSync(new URL("../app/rescue.js", import.meta.url), "utf8");
const mod = (name) => import(new URL(src.match(new RegExp(`"([^"]*/${name}\\.js\\?v=[0-9a-f]+)"`))[1], new URL("../app/rescue.js", import.meta.url)));
export const { Stub, stubImages, SECTOR } = await mod("stub");
export const { makeBundle } = await mod("backup");
const { FakeC7000, c7000Simulation } = await import("../../static/js/flasher/fakec7000.js");

export const fb = JSON.parse(readFileSync(new URL("../../data/flash-boards.json", import.meta.url)));
const st = stubImages(JSON.parse(readFileSync(new URL("../../data/c7000-stub.json", import.meta.url))));
export const sim = await c7000Simulation(fb.c7000, "dm32", 7000);
export const WINBOND = { jedec: "ef4018", uid: "d3643c1a2b4f5e21" }, PUYA = { jedec: "852018", uid: "00112233445566778899aabbccddeeff" };
const PROG = { jedec: "c84014", uid: null };

export const quiet = () => {};
export function radioWith({ chip = WINBOND, progmem = sim.progmem.slice(), q128 = null, cal = 5, ...more } = {}) {
	const f = new FakeC7000({ progmem, q128, speed: 100000, romWindow: 200, ids: { progmem: PROG, q128: chip }, ...more });
	if (!q128) {	// a calibration of this radio's own
		for (let i = 0; i < 0x175; i++) f.q128[0x7C000 + i] = (i * cal) & 0xFF;
		for (let a = 0x700000; a < 0x720000; a += 7) f.q128[a] = a & 0xFF;
	}
	return f;
}
export async function connect(f, { dataWrites = true } = {}) {
	if (f.state === "off") f.powerOn();
	f.stream.closed = false;
	const s = new Stub(f.stream, { log: quiet, dataWrites });
	const { answered } = await s.waitForRom(3000, { repeat: 0 });
	await s.loadThroughRom(st.image, st.load, quiet, { answered });
	await s.configure({ ...sim.c.boards.dm32.stub_board, protect: sim.c.boards.dm32.protect });
	return s;
}
export const full = async (f) => {
	const s = await connect(f), radio = await R.identify(s);
	return { s, radio, ...(await R.backUp(s, radio, sim.c)) };
};
export const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
export const change = (m, a) => { m[a] ^= 0x55; };
