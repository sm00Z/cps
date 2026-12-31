// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The page's answer reaches the radio's boot ROM too late: the page says that the radio stopped waiting, not that the
// cable is bad. The loader's first block holds the same bytes as the radio's message, which hid it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Stub, stubImages, radioWith, quiet } from "./radio.mjs";

const st = stubImages(JSON.parse(readFileSync(new URL("../../data/c7000-stub.json", import.meta.url))));
const wait = (ms) => new Promise((f) => setTimeout(f, ms));
const hex = (...x) => Uint8Array.from(x);

for (const [window, held] of [[48, 60], [48, 150], [200, 240], [400, 420], [400, 900]])
	test(`answer held ${held} ms, the radio waits ${window} ms: said as it is`, async () => {
		const f = radioWith({ romWindow: window, faults: { slowCable: held } }), before = f.progmem.slice();
		f.powerOn();
		while (!f.stream.buf.length) await wait(1);
		f.stream.take(4);
		const s = new Stub(f.stream, { log: quiet }), began = Date.now();
		await assert.rejects(s.loadThroughRom(st.image, st.load), (e) => {
			assert.equal(e.code, "rom-late", e.message);
			assert.match(e.message, /stopped waiting/);
			return true;
		});
		assert.ok(Date.now() - began < window + 700, "said soon");
		assert.deepEqual(f.progmem, before);
	});

test("late even in slow cable mode: the other ways out are named", () => {
	const s = new Stub(radioWith().stream, { log: quiet, cable: "FTDI" });
	assert.match(s.romLate(hex(0, 0x10, 0, 3)).message, /try the slow cable mode$/);
	s.repeated = true;
	assert.match(s.romLate(hex(0, 0x10, 0, 3)).message, /sent ahead\. Check that the plug is all the way in, .*CP210x or PL2303, or install through the radio's factory update mode/);
});

// the frame of the first block, which holds such addresses, and what may come back for it
const frame = new Uint8Array(268).fill(0x33);
frame.set([0x02, 0x18], 0);
for (const at of [20, 60, 200]) frame.set([0x00, 0xC0, 0x00, 0x03], at);
const ACK = [0x02, 0x05, 0x00, 0x03];
const ack = async (parts, timeout = 400) => {	// [ms, bytes] ...
	const f = radioWith(), s = new Stub(f.stream, { log: quiet });
	f.stream.closed = false; f.stream.clear();
	(async () => { for (const [ms, bytes] of parts) { await wait(ms); f.stream.buf = Uint8Array.from([...f.stream.buf, ...bytes]); } })();
	return s.romAck(frame, timeout);
};
test("the radio's message alone, in pieces, after a NAK", async () => {
	assert.equal((await ack([[5, hex(0, 0x10, 0, 3)]])).late, true);
	assert.equal((await ack([[5, hex(0, 0x10)], [8, hex(0, 3)]])).late, true);
	assert.equal((await ack([[5, hex(2, 0x0A, 0, 3, 0, 0xC0, 0, 3)]])).late, true);
});
test("no false alarm: echoes, whole, slow or damaged, then the acknowledgement", async () => {
	assert.equal((await ack([[5, ACK]])).ok, true);
	assert.equal((await ack([[5, frame], [40, ACK]])).ok, true, "whole echo");
	assert.equal((await ack([[5, frame.slice(0, 24)], [45, frame.slice(24)], [5, ACK]])).ok, true, "an echo that stops after an address");
	for (const lost of [1, 2, 7, 12]) {	// a damaged echo: its first bytes are missing, it comes in packets
		const e = frame.slice(lost), parts = [];
		for (let i = 0; i < e.length; i += 32) parts.push([16, e.slice(i, i + 32)]);
		assert.equal((await ack([...parts, [16, ACK]], 900)).ok, true, `echo without its first ${lost}`);
	}
});
test("nothing, or something else: not called late", async () => {
	for (const parts of [[], [[5, hex(2, 0x0A, 0, 3)]], [[5, hex(1, 2, 3)]]]) {
		const r = await ack(parts, 120);
		assert.equal(r.ok, false);
		assert.ok(!r.late);
	}
});
