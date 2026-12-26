// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The backups folder (files.js) and the radios' records (app/library.js), in a new temporary folder (radio.mjs: how to run)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import F from "../files.js";
import * as L from "../app/library.js";

const A = "00112233445566778899aabbccddeeff", B = "d3643c1a2b4f5e21", SHA = "ab".repeat(32), CAL = `cal-${SHA}`;
function fresh() {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sm00z-files-")), documents = path.join(dir, "Documents"), dataDir = path.join(dir, "AppData", "sm00Z");
	return { dir, documents, dataDir, f: F.createFiles({ dataDir, documents }) };
}
const bytes = (n) => new Uint8Array(1000).fill(n);
const put = (p, data = "x") => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); return p; };

test("each radio's backups go into its folder; the name is the folder; nothing is overwritten", () => {
	const { f, documents } = fresh();
	const p = f.save("a.zip", bytes(1), A);
	assert.equal(p, path.join(documents, "sm00Z Backups", "Radio ddeeff", "a.zip"));
	assert.equal(path.basename(f.save("a.zip", bytes(2), A)), "a (2).zip");
	assert.deepEqual([...fs.readFileSync(p)], [...bytes(1)]);
	f.rename(A, "  My: radio?. ");
	assert.equal(f.radios()[A].name, "My radio");
	assert.deepEqual(f.list().map((x) => `${x.folder}/${x.name}`).sort(), ["My radio/a (2).zip", "My radio/a.zip"]);
	assert.match(f.find("a.zip"), /My radio/);
	f.rename(A, "my RADIO");	// only the case
	f.save("b.zip", bytes(3), B);
	for (const bad of ["My Radio", "", " . ", "con", "Radio 4f5e21/"]) if (bad !== "Radio 4f5e21/") assert.throws(() => f.rename(B, bad));
	assert.throws(() => f.save("x.zip", bytes(1), "../../x"));
	assert.throws(() => f.rename("__proto__", "x"));
});

test("two radios whose IDs end the same don't share a folder", () => {
	const { f } = fresh(), other = "ffffffffffffffffffffffffffddeeff";
	f.save("a.zip", bytes(1), A);
	f.save("b.zip", bytes(1), other);
	assert.notEqual(f.radios()[A].folder, f.radios()[other].folder);
});

test("backups from version 0.2 lie in the folder itself: found, and moved into the radio's folder", () => {
	const { f, documents } = fresh();
	put(path.join(documents, "sm00Z Backups", "old.zip"));
	assert.deepEqual(f.list(), [{ name: "old.zip", folder: "" }]);
	assert.ok(f.find("old.zip"));
	assert.equal(f.move("old.zip", A), true);
	assert.deepEqual(f.list(), [{ name: "old.zip", folder: "Radio ddeeff" }]);
	put(path.join(documents, "sm00Z Backups", "old.zip"), "another");
	assert.equal(f.move("old.zip", A), false, "one of that name is there: both stay");
	assert.equal(f.list().length, 2);
});

test("another backups folder: the backups are copied, or not; the old ones stay", () => {
	const { f, dir } = fresh(), to = path.join(dir, "USB", "Backups");
	f.save("a.zip", bytes(1), A);
	const old = f.root();
	assert.deepEqual(f.setRoot(to, { copy: true }), { folder: to, copied: 1 });
	assert.equal(f.root(), to);
	assert.ok(fs.existsSync(path.join(old, "Radio ddeeff", "a.zip")) && fs.existsSync(path.join(to, "Radio ddeeff", "a.zip")));
	const third = path.join(dir, "third");
	assert.equal(f.setRoot(third).copied, 0);
	assert.equal(f.find("a.zip"), null);
	assert.throws(() => f.setRoot(path.join(put(path.join(dir, "file")), "x")), /can't|Nothing can be saved/);
	assert.equal(f.root(), third, "a folder that can't be used changes nothing");
});

test("looking for older backups: zips and unpacked ones, never the backups folder, never a file that wasn't found", () => {
	const { f, dir } = fresh();
	f.save("mine.zip", bytes(1), A);
	const zip = put(path.join(dir, "Old", "Radio 2", "b.zip")), un = path.join(dir, "Old", "c");
	put(path.join(un, "backup.json"), "{}"); put(path.join(un, "data-memory.bin")); put(path.join(un, "x.exe"));
	put(path.join(dir, "Old", "notes.txt")); put(path.join(dir, "Old", ".hidden", "d.zip"));
	const got = f.scan([dir]);
	assert.deepEqual(got.found.map((x) => x.name).sort(), ["b.zip", "c"]);
	assert.equal(got.all, true);
	assert.equal(f.readFound(zip).bytes.length, 1);
	assert.deepEqual(f.readFound(un).files.map((x) => x.name).sort(), ["backup.json", "data-memory.bin"]);
	assert.throws(() => f.readFound(path.join(dir, "Old", "notes.txt")));
	const big = path.join(dir, "Many");
	for (let i = 0; i < 505; i++) put(path.join(big, `${i}.zip`));
	assert.equal(f.scan([big]).all, false, "said when it isn't everything");
});

test("the flasher's own backup counts as the last one; a damaged list is an empty one", () => {
	const { f, dataDir } = fresh();
	f.noteBackup(A, "x.zip", "2026-12-24T10:00:00Z");
	assert.equal(f.radios()[A].backups.length, 1);
	assert.throws(() => f.noteBackup("__proto__", "x.zip", "2026-12-24"));
	assert.throws(() => f.noteBackup(A, "x.zip", "never"));
	put(path.join(dataDir, "radios.json"), "{half");
	assert.deepEqual(f.radios(), {});
});

test("whose backup it is: the ID, else the calibration, and what was filed under it moves to the radio", () => {
	const known = {}, cal = { sha: SHA };
	assert.equal(L.radioKey(known, { uid: A, cal }), A);
	assert.equal(L.radioKey(known, { uid: null, cal }), CAL);
	assert.equal(L.radioKey(known, { uid: null, cal: { sha: null } }), null);
	L.addRecord(known, CAL, { date: "2026-12-16T00:00:00Z", file: "2.zip" });
	Object.assign(known[CAL], { name: "Radio 2", folder: "Radio 2" });
	known[A] = { cal: [SHA], backups: [{ date: "2026-12-20T00:00:00Z", file: "3.zip" }] };
	assert.equal(L.adopt(known, A, SHA), true);
	assert.equal(known[CAL], undefined);
	assert.equal(L.nameOf(known, A), "Radio 2");
	L.addRecord(known, A, { date: "2026-12-14T00:00:00Z", file: "1.zip" });
	assert.deepEqual(known[A].backups.map((b) => b.file), ["1.zip", "2.zip", "3.zip"], "the newest is last, whenever it was added");
	assert.equal(L.radioKey(known, { uid: null, cal }), A);
	known[B] = { seen: [SHA] };	// two radios with one calibration: not guessed
	assert.equal(L.radioKey(known, { uid: null, cal }), CAL);
	assert.equal(L.have(known, new Set(["1.zip"]), "2026-12-14T00:00:00Z"), true);
	assert.equal(L.have(known, new Set(), "2026-12-14T00:00:00Z"), false, "its file is gone: it can be added again");
	assert.deepEqual(known[A].cal, [SHA], "what is trusted for a restore comes from the radio only");
});
