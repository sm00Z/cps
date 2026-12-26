// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// A made-up firmware file as Baofeng packs one (a header, then what goes in the program memory from the application on),
// of the simulated radio's classic firmware. No real firmware is in it.
import { readFileSync } from "node:fs";
import { c7000Simulation } from "../../static/js/flasher/fakec7000.js";

export async function stockHeader(text) {
	const boards = JSON.parse(readFileSync(new URL("../../data/flash-boards.json", import.meta.url)));
	const sim = await c7000Simulation(boards.c7000, "dm32", 7000, null, text), n = sim.c.stock_header, app = sim.progmem.subarray(sim.c.app_start, 0xE0000);
	const b = new Uint8Array(n + app.length).fill(0xFF);
	b.set(new TextEncoder().encode(sim.c.stock_magic));
	b.set(new TextEncoder().encode("END"), n - 3);
	b.set(app, n);
	return b;
}
