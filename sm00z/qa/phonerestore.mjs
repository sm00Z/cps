// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The Android app's restore and its updates page in a browser, at a phone's size, with the app's side and a radio on its
// cable simulated (nothing reaches a real one):
//   restore  a backup, a changed radio put back, Android's question refused and confirmed, the calibration left alone, then
//            repaired; a low phone battery; the cable out in the middle, and the same restore finished
//   practice the same without a radio, started by Restore before anything is connected or backed up
//   updates  each state of the updates page, and the start page's line
//   node sm00z/qa/server.cjs . &      node sm00z/qa/phonerestore.mjs [restore|cut|practice|updates]
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { out } from "./out.mjs";
import { appSide } from "./appside.mjs";
import { FakeC7000, c7000Simulation } from "../../static/js/flasher/fakec7000.js";
const base = (process.env.QA_BASE || "http://127.0.0.1:47325"), only = process.argv[2];
const sim = await c7000Simulation(JSON.parse(readFileSync(new URL("../../data/flash-boards.json", import.meta.url))).c7000, "dm32", 7000);
const browser = await chromium.launch({ args: ["--no-sandbox"] });

async function run(name, steps) {
	if (only && only !== name) return;
	const page = await (await browser.newContext({ viewport: { width: 384, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
	page.setDefaultTimeout(9000);
	const issues = [], saved = [], open = { state: false, writes: 0 };
	page.on("pageerror", (e) => { if (!/cable was disconnected/.test(e.message)) issues.push(e.message); });
	page.on("console", (m) => { if (m.type() === "error") issues.push(`${m.text()} ${m.location().url}`); });
	page.on("request", (r) => { if (!r.url().startsWith(`${base}/`)) issues.push(`outside: ${r.url()}`); });
	await page.route("**/data/flash-boards.json*", async (r) => { const j = await (await r.fetch()).json(); return r.fulfill({ json: { ...j, c7000: sim.c } }); });
	await page.route("**/saved/*", (r) => { const f = saved.find((s) => s.name === decodeURIComponent(r.request().url().split("/").pop())); return r.fulfill(f ? { body: f.buffer } : { status: 404, body: "" }); });
	const radio = new FakeC7000({ progmem: sim.progmem.slice(), speed: 100000, romWindow: 3000, ids: { progmem: { jedec: "c84014", uid: null }, q128: { jedec: "852018", uid: "00112233445566778899aabbccddeeff" } } });
	await page.exposeFunction("qaFrame", async (hex) => {	// a data memory write only while the lock is open
		if (/^020e.{8}140a0000/.test(hex)) { open.writes++; if (!await page.evaluate(() => window.__qa.open)) issues.push("a data memory write with the lock closed"); }
	});
	await page.exposeFunction("qaSaved", (file, b64) => { saved.push({ name: file, mimeType: "application/zip", buffer: Buffer.from(b64, "base64") }); });
	await page.exposeFunction("qaBusy", () => {});
	await page.exposeFunction("qaRadioOpen", () => { radio.stream = radio.makeStream(); });
	await page.exposeFunction("qaRadioWrite", (b64) => radio.stream.write(new Uint8Array(Buffer.from(b64, "base64"))));
	const pump = setInterval(() => { const st = radio.stream; if (st?.buf.length) page.evaluate((b) => window.__qaIn?.(b), Buffer.from(st.take(st.buf.length)).toString("base64")).catch(() => {}); }, 2);
	await page.addInitScript(appSide);
	await page.addInitScript(() => {
		const s = { buf: new Uint8Array(0), take(n) { const o = s.buf.slice(0, n); s.buf = s.buf.slice(n); return o; },
			write: (d) => { let t = ""; for (const x of d) t += String.fromCharCode(x); return window.qaRadioWrite(btoa(t)); } };
		window.__qaIn = (b64) => { const d = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), n = new Uint8Array(s.buf.length + d.length); n.set(s.buf); n.set(d, s.buf.length); s.buf = n; };
		window.__qa.radio = async () => { s.buf = new Uint8Array(0); await window.qaRadioOpen(); return s; };
	});
	let n = 0;
	const t = { page, radio, saved, open,
		sees: (x, timeout = 30000) => page.getByText(x).filter({ visible: true }).first().waitFor({ timeout }),
		tap: (x) => page.getByRole("button", { name: x, exact: typeof x === "string" }).first().click(),
		shot: async (what) => { await page.waitForTimeout(150); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${what} is wider than the screen`);
			assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll(".card button")].filter((b) => b.offsetParent && b.getBoundingClientRect().bottom > b.closest(".card").getBoundingClientRect().bottom).map((b) => b.textContent)), [], `${what}: buttons outside their card`); await page.screenshot({ path: out(`${name}-${++n}-${what}.png`) }); } };
	t.connect = async () => { radio.powerOff(); await t.tap("The radio is off and plugged in"); await t.sees("Now turn the radio on"); radio.powerOn(); await t.sees("Radio connected"); };
	t.choose = async (task, file) => { const c = page.waitForEvent("filechooser"); await t.tap(task); await (await c).setFiles(file); await t.sees("Is this the right backup?"); };
	t.ready = async (file) => { await t.choose("Restore", file); await t.tap("Compare with the radio"); await t.sees("Ready to restore"); await page.check("#sure"); };
	t.answer = async (kind, yes) => { await page.waitForFunction((k) => window.__qa.asked === k, kind); await page.evaluate((y) => window.__qa.answer(y), yes); };
	try {
		await steps(t);
		assert.deepEqual(issues, []);
		console.log(`ok   ${name}`);
	} catch (e) {
		process.exitCode = 1;
		console.log(`FAIL ${name}: ${e.message.slice(0, 500)}\n${issues.join("\n").slice(0, 600)}\n${(await page.locator("main").innerText().catch(() => "")).slice(0, 700)}`);
		await page.screenshot({ path: out(`${name}-FAIL.png`) }).catch(() => {});
	}
	clearInterval(pump);
	radio.powerOff();
}
const start = async (t) => {
	await t.page.goto(`${base}/phone/index.html`, { waitUntil: "networkidle" });
	await t.page.evaluate(() => window.__qa.plug("USB2.0-Serial"));
	await t.page.getByRole("link", { name: /Recovery and full backup/ }).click();
	await t.tap("Connect the radio"); await t.connect();
	await t.tap("Back up"); await t.sees("Backup complete"); await t.tap("Back to start");
	return { file: t.saved[0], prog: Buffer.from(t.radio.progmem), data: Buffer.from(t.radio.q128) };
};
const CAL = 0x7C020;

await Promise.all([run("restore", async (t) => {
	const { page, radio } = t, was = await start(t);
	await t.shot("connected");
	radio.q128.fill(0x22, 0x800000, 0x808000); radio.progmem[0x50000] ^= 1; radio.q128[0x7D010] ^= 1;
	await t.ready(t.saved[0]); await t.shot("ready");
	await t.tap("Restore now"); await t.answer("restore", false); await page.waitForTimeout(300);
	assert.equal(t.open.writes, 0, "refused: nothing written"); await t.sees("Ready to restore");
	await page.evaluate(() => { const f = window.AndroidApp.info; window.__qa.info = f; window.AndroidApp.info = () => JSON.stringify({ ...JSON.parse(f()), battery: 12 }); });
	await t.tap("Restore now"); await t.sees("Charge the phone first"); await t.shot("battery");
	await page.evaluate(() => { window.AndroidApp.info = window.__qa.info; });
	await t.tap("Try again"); await t.answer("restore", true); await t.sees("Restore complete"); await t.shot("done");
	assert.ok(was.prog.equals(Buffer.from(radio.progmem)) && was.data.equals(Buffer.from(radio.q128)), "the radio is as it was");
	assert.equal(await page.evaluate(() => window.__qa.open), false, "the lock is closed again");
	// a changed calibration: a normal restore leaves it, the repair brings it back
	radio.q128[CAL] ^= 1; radio.q128.fill(0x22, 0x800000, 0x801000);
	await t.tap("Back to start"); await t.ready(t.saved[0]); await t.tap("Restore now"); await t.answer("restore", true); await t.sees("Restore complete");
	assert.notEqual(radio.q128[CAL], was.data[CAL], "the calibration was left alone"); assert.equal(radio.q128[0x800000], was.data[0x800000]);
	await t.tap("Back to start"); await t.choose("Check", t.saved[0]); await t.tap("Start the check"); await t.sees("Almost the same");
	await page.getByText("Emergency: repair the factory calibration").click();
	await page.getByLabel("Type REPAIR to confirm").fill("REPAIR"); await t.shot("repair");
	await t.tap("Repair the calibration"); await t.answer("repair", true); await t.sees("Restore complete");
	assert.ok(was.data.equals(Buffer.from(radio.q128)), "the calibration is back");
}), run("cut", async (t) => {
	const { radio } = t, was = await start(t);
	radio.q128.fill(0x33, 0x800000, 0x810000); radio.cutAfter = 5;
	await t.ready(t.saved[0]); await t.tap("Restore now"); await t.answer("restore", true);
	await t.sees("The restore didn't finish", 70000);	// it asks a silent radio several times first
	 await t.shot("stopped");
	assert.equal(await t.page.evaluate(() => window.__qa.open), false);
	await t.tap("Connect again"); await t.connect();
	await t.ready(t.saved[0]); await t.tap("Restore now"); await t.answer("restore", true); await t.sees("Restore complete");
	assert.ok(was.data.equals(Buffer.from(radio.q128)) && was.prog.equals(Buffer.from(radio.progmem)));
}), run("practice", async (t) => {
	const { page } = t;
	await page.goto(`${base}/phone/more.html`, { waitUntil: "networkidle" });
	await page.getByRole("link", { name: /Practice recovery/ }).click();
	await t.sees("Start here"); await t.shot("start");
	const go = async () => { await t.tap("The radio is off and plugged in"); await t.sees("The radio is connected"); };
	await t.tap("Restore"); await go(); await t.sees("Restore a backup"); await t.shot("onward");
	await t.tap("Choose the backup"); await t.sees("Make a practice backup first"); await t.shot("no-backup");
	await t.tap("Make a practice backup"); await t.sees("Backup complete"); await t.shot("backup"); await t.tap("Back to start");
	await t.tap("Restore"); await t.sees("Is this the right backup?"); await page.locator("main").evaluate((e) => e.scrollIntoView(false)); await t.shot("confirm");
	assert.equal(await page.locator(".checks li.pass").count(), 7, "the practice backup opens again");
	await t.tap("Compare with the radio"); await t.sees("Ready to restore"); await page.check("#sure"); await t.tap("Restore now"); await t.sees("Restore complete");
	assert.equal(t.open.writes + t.saved.length, 0, "practice reaches no radio and saves no file");
	assert.equal(await page.evaluate(() => window.__appBack()), true); await page.waitForURL(/radio\.html/);
}), run("updates", async (t) => {
	const { page } = t, set = (s) => page.evaluate((x) => window.__qa.update(x), s), calls = () => page.evaluate(() => window.__qa.calls.splice(0));
	await page.goto(`${base}/phone/more.html#updates`, { waitUntil: "networkidle" });
	await set({ ready: false }); await t.sees("doesn't look for updates yet"); assert.equal(await page.locator("#update button").count(), 0); await t.shot("off");
	await set({ ready: true, ask: true }); await t.shot("not-asked"); await t.tap("Look once a day"); await t.tap("Stop looking by itself"); assert.deepEqual(await calls(), ["allow true", "allow false"]);
	for (const error of ["network", "allow", "busy", "file", "install", "answer"]) {
		await set({ step: "", error });
		assert.ok((await page.locator("#update .app-warn").innerText()).length > 20, error);
	}
	await t.shot("problem");
	await set({ error: "", on: true, checked: Date.now() }); await t.sees("You have the newest version"); await t.sees("Last checked"); await t.shot("newest");
	await t.tap("Check now"); assert.deepEqual(await calls(), ["check"]);
	await set({ newer: "0.6", size: 26e6, notes: "What's new\n- <b>One</b> thing" }); await t.sees("Version 0.6 is out"); await t.sees("<b>One</b> thing"); await t.shot("newer");
	await t.tap("Install 0.6"); assert.deepEqual(await calls(), ["install"]);
	await set({ step: "downloading", percent: 40 }); await t.sees("Downloading: 40%"); await t.shot("downloading");
	await set({ step: "" }); await page.goto(`${base}/phone/index.html`, { waitUntil: "networkidle" }); await t.sees("Version 0.6 of this app is out"); await t.shot("start");
	assert.deepEqual(await calls(), ["daily"]);
	await set({ withdrawn: true }); await t.sees("Don't use this version of the app"); await t.shot("withdrawn"); await set({ withdrawn: false });
	await set({ newer: "" }); assert.equal(await page.locator("#update").isVisible(), false); assert.equal(await page.locator("#ask").isVisible(), false);
	await set({ ask: true, on: false }); await t.sees("May the app look for new versions?"); await t.shot("ask"); await t.tap("No"); assert.equal(await page.locator("#ask").isVisible(), false); assert.deepEqual(await calls(), ["allow false"]);
	await set({ ready: false, ask: true }); assert.equal(await page.locator("#ask").isVisible(), false);
})]);
await browser.close();
process.exit();
