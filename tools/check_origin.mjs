// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// Which radio the open codeplug came from, and what that means for a write (static/js/editor/origin.js with kv.js areaForWrite):
// another radio takes the codeplug whole; what the radio changed itself stays; what was changed in its menus is noticed. The
// page itself: sm00z/qa/radios.mjs. Run from the repository root:
//
//     node tools/check_origin.mjs
import assert from "node:assert/strict";
import { originOf, sameRadio, changedOnRadio, sameContent } from "../static/js/editor/origin.js";
import { CodeplugImage } from "../static/js/codeplug/image.js";
import { empty, encode, decode, newChannel } from "../static/js/codeplug/model.js";
import { setKind } from "../static/js/codeplug/channelmodes.js";
import { areaForWrite, decodeArea, getKey, putArea, dedupe } from "../static/js/codeplug/kv.js";
import { imageToStore, storeToImage } from "../static/js/codeplug/cpstore.js";

const LEARNED = 0x810B, OWN = 0x80F0;	// the learned tones; a key this editor doesn't know
const learned = (n) => Uint8Array.from({ length: 24 }, (_, i) => (i === 8 ? n : i < 4 ? n + i : 65));
const plug = (names, kind = 2) => {
	const m = empty();
	for (const [i, name] of names.entries()) {
		const c = newChannel({ name, number: i + 1, rxHz: 154e6 + i * 12500, txHz: 154e6 + i * 12500 });
		m.channels.push(c);
		if (kind) setKind(m, c, kind);
	}
	return m;
};
const add = (img, key, value) => {
	putArea(img.bytes, [...dedupe(decodeArea(img.bytes).entries).filter((e) => e.key !== key), { key, value }]);
	return img;
};
const get = (img, key) => { const e = dedupe(decodeArea(img.bytes).entries).find((x) => x.key === key); return e ? [...e.value] : null; };
let done = 0;
const test = (name, fn) => { fn(); done++; console.log(`ok   ${name}`); };

test("the same radio by its ID, and without one only by what it holds", () => {
	const a = encode(plug(["Cedar 1"])), b = encode(plug(["Mesa 1"]));
	const o = originOf("11", a);
	assert.ok(sameRadio(o, "11", b));
	assert.ok(!sameRadio(o, "22", a), "another ID is another radio, whatever it holds");
	assert.ok(!sameRadio(o, null, a), "a radio that stopped saying its ID isn't taken for it");
	assert.ok(!sameRadio(null, "11", a), "an opened file came from no radio");
	const n = originOf(null, a);
	assert.ok(sameRadio(n, null, a.clone()) && !sameRadio(n, null, b));
	const wide = a.clone().widen();
	wide.bytes[0x1000000 + 0x1000] ^= 1;
	assert.ok(!sameContent(a, wide), "channels past the old limits count too");
});

test("C5: what the radio wrote itself survives a second write", () => {
	const read = encode(plug(["Cedar 1"])), radio = add(add(read.clone(), LEARNED, learned(3)), OWN, Uint8Array.of(7));
	let o = originOf("11", read);
	const m = decode(read.clone());
	for (const name of ["Cedar A", "Cedar B"]) {
		m.channels[0].name = name;
		const file = encode(m), whole = file.clone();
		areaForWrite(file.bytes, radio.bytes, o.base.bytes);
		assert.deepEqual(get(file, LEARNED), [...learned(3)], `${name}: the learned tone`);
		assert.deepEqual(get(file, OWN), [7], `${name}: the radio's own key`);
		o = originOf("11", whole, file);
		m.base = whole;
		assert.equal(changedOnRadio(o, file), null, "nothing changed by the write itself");
	}
});

test("C6: a change made in the radio's menus is noticed, what it does by itself isn't", () => {
	const a = plug(["Cedar 1", "Cedar 2", "Cedar 3"]), img = encode(a), o = originOf("11", img);
	assert.equal(changedOnRadio(o, img.clone()), null);
	assert.equal(changedOnRadio(o, add(img.clone(), LEARNED, learned(5))), null, "a learned tone is merged, not lost");
	const m = decode(img.clone());
	m.channels[1].name = "Harbor";
	assert.deepEqual(changedOnRadio(o, encode(m)), { channels: 1 });
	m.channels[2].params = { ...m.channels[2].params, rxNac: 0x123 };
	assert.deepEqual(changedOnRadio(o, encode(m)), { channels: 2 }, "a system's codes too");
	m.channels.pop();
	assert.deepEqual(changedOnRadio(o, encode(m)), { channels: 2 }, "and a channel taken off");
});

test("what a radio's store gives back is what was written: no false warning", () => {
	for (const n of [3, 1500]) {
		const img = encode(plug(Array.from({ length: n }, (_, i) => `Pine ${i + 1}`), n > 1024 ? 0 : 2)), o = originOf("11", img);
		assert.equal(changedOnRadio(o, storeToImage(imageToStore(img))), null, `${n} channels`);
	}
});
console.log(`check_origin: ${done} passed`);
