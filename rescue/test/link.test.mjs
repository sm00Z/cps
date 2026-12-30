// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// A bad or dropped cable in the middle of an install (radio.mjs: how to run): static/js/flasher/stub.js checkLink, keepWriting, reconnect
import test from "node:test";
import assert from "node:assert/strict";
import { sim, radioWith, connect, same, Stub, SECTOR } from "./radio.mjs";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../app/rescue.js", import.meta.url), "utf8");
const { keepWriting, isTransport, StubError } = await import(new URL(src.match(/"([^"]*\/stub\.js\?v=[0-9a-f]+)"/)[1], new URL("../app/rescue.js", import.meta.url)));
const START = 0xC000, SIZE = 0x40000, image = new Uint8Array(SIZE).map((_, i) => (i * 7 + (i >> 9)) & 0xFF);
const write = (s) => () => s.writeProgram(image, START, { appStart: START, appEnd: 0x100000 });

// The cable leaves the computer at the WRITE after `n` more, and comes back as a new port after `ms`
function drops(f, s, times, ms) {
	const log = [];
	const arm = () => {
		const n = times.shift(), st = f.stream, w = st.write;
		if (n === undefined) return;
		let left = n;
		st.write = async (d) => {
			if (st.lost) throw new DOMException("The device has been lost.", "NetworkError");
			if (d[1] === 0x0E && left-- <= 0) {
				st.lost = true;
				if (n % 2) await w(d);	// the sector was still written, its answer lost
				st.closed = true;
				f.back = Date.now() + ms;
				log.push("drop");
				throw new DOMException("The device has been lost.", "NetworkError");
			}
			return w(d);
		};
	};
	arm();
	s.reopen = async () => {
		if (Date.now() < f.back) throw new Error("not back yet");
		f.stream = f.makeStream();
		arm();
		log.push("open");
		return f.stream;
	};
	return log;
}

for (const at of [[0], [5], [30, 11]]) test(`the cable drops at write ${at.map((x) => x + 1).join(" and again at ")}: it goes on by itself`, async () => {
	const f = radioWith(), below = f.progmem.slice(0, START), above = f.progmem.slice(START + SIZE), s = await connect(f), n = at.length;
	const log = drops(f, s, [...at], 700);
	let again = 0;
	const r = await keepWriting(s, write(s), { onAgain: () => again++ });
	assert.equal(log.join(), Array(n).fill("drop,open").join());
	assert.equal(again, n);
	assert.ok(same(f.progmem.slice(START, START + SIZE), image));
	assert.ok(same(f.progmem.slice(0, START), below) && same(f.progmem.slice(START + SIZE), above), "nothing else changed");
	assert.ok(r.same >= at[at.length - 1] - 1, "only what was left was written");
});

test("a cable that never comes back: it ends, with the drop as the reason; Try Again finishes it", async () => {
	const f = radioWith(), s = await connect(f);
	drops(f, s, [9], 1e9);
	s.reconnectMs = 800;
	await assert.rejects(keepWriting(s, write(s)), (e) => isTransport(e) && e.name === "NetworkError");
	f.stream = f.makeStream();
	const s2 = new Stub(f.stream, {});
	assert.ok(await s2.attach());
	await s2.configure({ ...sim.c.boards.dm32.stub_board, protect: sim.c.boards.dm32.protect });
	const r = await keepWriting(s2, write(s2));
	assert.ok(r.same >= 9 && same(f.progmem.slice(START, START + SIZE), image));
});

test("the radio's own refusal is no cable fault: said at once, never repeated", async () => {
	const f = radioWith(), s = await connect(f);
	let again = 0;
	s.reconnect = async () => { again++; };
	f.faults.writeStatus = 0x0F;
	await assert.rejects(keepWriting(s, write(s)), (e) => e instanceof StubError && /write enable/.test(e.message));
	assert.equal(again, 0);
});

test("a cable that damages much: refused before anything is erased", async () => {
	const f = radioWith(), before = f.progmem.slice(), s = await connect(f);
	f.faults.flip = 0.5;
	s.checkId = async () => "c84014";	// so the check itself is what meets the cable
	s.verify = async () => [START, START + SECTOR];
	s.reconnect = async () => assert.fail("nothing was written: nothing to go on with");
	await assert.rejects(keepWriting(s, write(s)), (e) => e.code === "unreliable");
	assert.equal(f.writes, 0);
	assert.ok(same(f.progmem, before));
});

test("a cable that damages a frame now and then still installs", async () => {
	const f = radioWith(), s = await connect(f);
	f.faults.flip = 0.03;
	await keepWriting(s, write(s));
	assert.ok(same(f.progmem.slice(START, START + SIZE), image));
});

test("nothing to write: no check, nothing written; a second write checks no second time", async () => {
	const f = radioWith(), s = await connect(f);
	await keepWriting(s, write(s));
	const n = f.writes, check = s.checkLink;
	let checks = 0;
	s.checkLink = () => { checks++; return check.call(s); };
	await keepWriting(s, write(s));
	assert.equal(f.writes, n);
	assert.equal(checks, 0);
});
