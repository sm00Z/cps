// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The page of sm00Z Rescue with a simulated radio (sim.js), in four parts that can run at the same time:
//   main   connect, back up, check, restore, repair the calibration
//   wrong  another radio's backup, and a file that is no backup
//   library  the radios' names and folders, sorting older backups, adding them from elsewhere, another backups folder
//   cut    the radio loses power while restoring, then the restore is run again
//   node sm00z/qa/server.cjs . &      node rescue/test/page.mjs main|wrong|cut|library [screenshot folder]
//   MARK=1 before it: every text of texts/en.json is put between ⟦ ⟧, and what stands outside the marks is listed: it has
//   no key, so no language can translate it
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
const [part, out] = process.argv.slice(2);
if (!["main", "wrong", "cut", "library"].includes(part)) throw new Error("which part? main, wrong, cut or library");
const browser = await chromium.launch({ args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1000, height: 860 } })).newPage();
const issues = [];
page.on("pageerror", (e) => issues.push(e.message));
page.on("console", (m) => { if (m.type() === "error") issues.push(`${m.text()} ${m.location().url}`); });
let n = 0;
const mark = !!process.env.MARK, bare = new Set(), says = (t) => (mark ? `\u27E6${t}\u27E7` : t);
if (mark) await page.route("**/texts/en.json*", (r) => r.fulfill({ json: Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(new URL("../app/texts/en.json", import.meta.url)))).map(([k, v]) => [k, says(v)])) }));
const outside = async () => {
	for (const x of await page.evaluate(() => {
		const list = [], add = (s) => { let d = 0, rest = ""; for (const c of s) { if (c === "\u27E6") d++; else if (c === "\u27E7") d--; else if (!d) rest += c; } if (/[A-Za-z]{3}/.test(rest)) list.push(rest.trim()); };
		for (const e of document.querySelectorAll("header *, main, main *, summary")) { for (const c of e.childNodes) if (c.nodeType === 3 && e.tagName !== "OPTION") add(c.data); for (const a of ["aria-label", "title"]) if (e.hasAttribute(a)) add(e.getAttribute(a)); }
		return list;
	})) bare.add(x);
};
const shot = async (name) => { if (mark) await outside(); if (out) await page.screenshot({ path: `${out}/${part}-${++n}-${name}.png`, fullPage: true }); };
const click = (t) => page.getByRole("button", { name: says(t), exact: true }).first().click();
const sees = (t) => page.getByText(t).first().waitFor({ timeout: 40000 }).catch(async (e) => {
	console.log(`NOT SEEN: ${t}\n${await page.locator("main").innerText()}\n${await page.locator("#log").textContent()}`);
	throw e;
});
// choosing a file starts nothing: the confirmation page waits for its button
const check = async () => { await click("Check"); await sees("Is this the right backup?"); await click("Start the check"); };
await page.goto("http://127.0.0.1:47325/rescue/app/#sim", { waitUntil: "networkidle" });
await sees("Start here"); await shot("start");
await click("Connect the radio"); await shot("connect");
await click("The radio is off and plugged in");
await sees("Radio connected"); await shot("connected");
await click("Back up"); await sees("Backup complete"); await shot("backup");
await click("Back to start"); await sees("Last full backup");
if (part === "main") {
await click("Check"); await sees("Is this the right backup?"); await page.waitForTimeout(1500);
assert.equal(await page.getByText("Is this the right backup?").count(), 1, "nothing starts by itself");
assert.equal(await page.locator(".checks li.pass").count(), 7); await shot("confirm");
await click("Back to start");
await check(); await sees("matches this backup exactly"); await shot("same");
await page.evaluate(() => { const r = window.__sim.radio; r.q128.fill(0x22, 0x800000, 0x840000); r.progmem[0x50000] ^= 1; r.q128[0x7C020] ^= 1; });
await click("Back to start"); await check(); await sees("The radio is different from this backup"); await shot("different");
await click("Restore this backup"); await sees("Ready to restore"); await shot("ready");
assert.equal(await page.getByRole("button", { name: "Restore now" }).isDisabled(), true);
await page.check("#sure"); await click("Restore now"); await sees("Restore complete"); await shot("restored");
assert.equal(await page.evaluate(() => window.__sim.radio.q128[0x800000]), 0xFF);
await click("Back to start"); await check(); await sees("Almost the same");
await page.getByText("Emergency: repair the factory calibration").click();
assert.equal(await page.getByRole("button", { name: "Repair the calibration" }).isDisabled(), true);
await page.getByLabel("Type REPAIR to confirm").fill("REPAIR"); await shot("repair");
await click("Repair the calibration"); await sees("Restore complete");
await click("Back to start"); await check(); await sees("matches this backup exactly");
}
if (part === "wrong") {
await page.evaluate(() => { window.__sim.other = window.__sim.radio.ids.q128.uid; window.__sim.radio.ids.q128.uid = "ff".repeat(8) + "00".repeat(8); });
await click("Finish and restart the radio"); await click("Done");
await click("Connect the radio"); await click("The radio is off and plugged in"); await sees("Radio connected");
await click("Restore"); await sees("It was made from a different radio"); await shot("other");
assert.equal(await page.getByRole("button", { name: "Compare with the radio" }).count(), 0);
await page.evaluate(() => window.__sim.open({ name: "x.zip", bytes: new Uint8Array(100) }));
await click("Choose another file"); await sees("This file can't be used"); await shot("badfile");
}
if (part === "cut") {
await page.evaluate(() => { const r = window.__sim.radio; r.q128.fill(0x33, 0x800000, 0x810000); r.cutAfter = 5; });
await click("Restore"); await click("Compare with the radio"); await sees("Ready to restore"); await page.check("#sure"); await click("Restore now");
await sees("The restore didn't finish"); await shot("cut");
await click("Connect again"); await click("The radio is off and plugged in"); await sees("Radio connected");
await click("Restore"); await click("Compare with the radio"); await sees("Ready to restore"); await page.check("#sure"); await click("Restore now"); await sees("Restore complete");
}
if (part === "library") {
	await sees("Radio ddeeff"); await sees("C:\\Backups");
	await click("Rename"); await click("Save"); await sees("Type a name for the radio.");
	await page.getByLabel("The radio's name").fill("Radio 1"); await shot("name"); await click("Save"); await sees("1 backup, the last from");
	assert.equal(await page.locator(".radios b").innerText(), "Radio 1");
	await page.evaluate(() => { window.__sim.files[0].folder = ""; });
	await click("Back up"); await sees("Backup complete"); await click("Back to start");
	await sees("isn't in a radio's folder yet"); await shot("loose"); await click("Sort them by radio"); await sees("1 backup is in its radio's folder now"); await click("Back to start");
	await click("Add older backups"); await shot("add");
	// one from another radio, one that is there already, one of no radio's, and one damaged
	await page.evaluate(async () => {
		const s = window.__sim, z = await import("/static/js/flasher/zip.js"), R = await import("/rescue/app/rescue.js"), have = s.files[0].bytes;
		const b = await R.openBackup(have), { makeBundle } = await import("/static/js/flasher/backup.js");
		const make = (over, data) => makeBundle({ radio: { board: "dm32", name: "DM-32UV", chip: null, jedec: b.jedec }, firmware_now: { kind: "stock", version: null }, ...over },
			[{ file: "program-memory.bin", what: "c7000-progmem", addr: 0, data: b.progmem, complete: true }, ...(data ? [{ file: "data-memory.bin", what: "c7000-data", addr: 0, data, complete: true }] : [])]);
		const other = b.data.slice(); other[0x7C020] ^= 0xFF;
		const cut = have.slice(); cut[cut.length >> 1] ^= 0xFF;
		s.older = [{ name: "radio2.zip", bytes: await make({ created: "2026-12-16T01:02:03.004Z" }, other) }, { name: "same.zip", bytes: have }, { name: "small.zip", bytes: await make({}, null) },
			{ name: "cut.zip", bytes: cut }, { name: "photos.zip", bytes: await z.zip([{ name: "a.txt", data: "x" }]) }];
	});
	await click("Choose a folder"); await sees("1 backup found"); await shot("found");
	const text = await page.locator("main").innerText();
	assert.match(text, /New: Radio [0-9a-f]{6}/); assert.match(text, /Left out: 3/);
	await page.getByText("Left out: 3").click();
	const left = (await page.locator("main").innerText()).replace(/[\u27E6\u27E7]/g, "");
	assert.match(left, /same\.zip: Already in the backups folder/); assert.match(left, /small\.zip: .*only the program memory/); assert.match(left, /cut\.zip/); assert.doesNotMatch(left, /photos/);
	await click("Copy it"); await sees("1 backup was copied"); await shot("added"); await click("Back to start");
	await page.waitForFunction(() => document.querySelectorAll(".radios li").length === 2); await shot("home");
	await click("Add older backups"); await click("Choose a folder"); await sees("No new backups found");
	await click("Back to start"); await click("Change folder"); await sees("Backups folder changed"); await shot("folder");
	// not even its own calibration opens a backup without an ID to this radio when it is another's
	await page.evaluate(() => window.__sim.open(window.__sim.older[0])); await click("Back to start"); await click("Restore"); await sees("It was made from a different radio");
}
console.log(`PAGE ${part} ok, issues`, JSON.stringify(issues));
if (mark) console.log(`OUTSIDE ${[...bare].join(" | ")}`);
await browser.close();
process.exit(issues.length ? 1 : 0);
