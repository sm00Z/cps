// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The Android app's pages in a browser, with the app's side (window.AndroidApp, window.AndroidSerial) and a radio on its
// cable simulated here, at a phone's or a tablet's size:
//   node sm00z/qa/server.cjs . &      node sm00z/qa/phone.mjs <codeplug.bin> [phone|tablet] [a v1.0 codeplug.bin: only the write, to a radio that has it]
// Every request the pages send to the radio is kept in frames.json (hex): the app's lock is tested with them
// (sm00z/android, RadioGuardTest).
import { chromium } from "playwright";
import { readFileSync, unlinkSync, writeFileSync } from "fs";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { out } from "./out.mjs";
import { appSide } from "./appside.mjs";
const [codeplug, size = "phone", v1] = process.argv.slice(2);
const viewport = size === "tablet" ? { width: 1200, height: 800 } : { width: 384, height: 780 };
const browser = await chromium.launch({ args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.setDefaultTimeout(8000);
const issues = [], frames = new Set(), saved = [], busy = [];
page.on("pageerror", (e) => issues.push(e.message));
page.on("console", (m) => { if (m.type() === "error") issues.push(`${m.text()} ${m.location().url}`); });
// (a request the browser drops because the check went on to another page is no fault)
page.on("requestfailed", (r) => { if (r.failure()?.errorText !== "net::ERR_ABORTED") issues.push(`failed ${r.url()}`); });
page.on("request", (r) => { if (!r.url().startsWith(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/`)) issues.push(`outside: ${r.url()}`); });
await page.exposeFunction("qaFrame", (hex) => { frames.add(hex); });
await page.exposeFunction("qaSaved", (name, b64) => { saved.push({ name, bytes: Buffer.from(b64, "base64") }); });
await page.exposeFunction("qaBusy", (what) => { busy.push(what); });
await page.route("**/data/site.json", async (r) => {	// as the app's build makes it
	const j = await (await r.fetch()).json();
	await r.fulfill({ json: { ...j, community: "", repo: "" } });
});
// a radio with a codeplug store: the firmware's own transfer code (make -C ../firmware/tests/host cpsSimStore)
const SIM = new URL("../../../firmware/tests/host/cpsSimStore", import.meta.url).pathname;
let sim = null, writes = 0, cutAt = Infinity;
await page.exposeFunction("qaSimWrite", (hex) => {
	const b = Buffer.from(hex, "hex");
	if (b[0] === 0xA5 && b[2] === 0x1C && b[6] >= 3 && b[6] <= 7 && ++writes === cutAt) {	// the cable is pulled
		sim.stdin.end();
		return page.evaluate(() => window.__androidSerial.error(7, "The cable was disconnected."));
	}
	return void sim.stdin.write(b);
});
async function simRadio(image, dump) {
	sim = spawn(SIM, ["--image", image, "--store", "--dump", dump], { stdio: ["pipe", "pipe", "inherit"] });
	sim.ended = new Promise((r) => sim.on("close", r));
	sim.stdout.on("data", (d) => page.evaluate((b64) => window.__qaIn?.(b64), d.toString("base64")).catch(() => {}));
	await page.evaluate(() => {
		const s = { buf: new Uint8Array(0), take(n) { const o = s.buf.slice(0, n); s.buf = s.buf.slice(n); return o; },
			write: (d) => window.qaSimWrite([...d].map((x) => x.toString(16).padStart(2, "0")).join("")) };
		window.__qaIn = (b64) => { const d = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), n = new Uint8Array(s.buf.length + d.length); n.set(s.buf); n.set(d, s.buf.length); s.buf = n; };
		window.__qa.radio = () => s;
	});
}
await page.route("**/saved/*", (r) => {
	const f = saved.find((s) => s.name === decodeURIComponent(r.request().url().split("/").pop()));
	return r.fulfill(f ? { body: f.bytes } : { status: 404, body: "" });
});
await page.addInitScript(appSide);
const base = (process.env.QA_BASE || "http://127.0.0.1:47325");
let n = 0;
const shot = async (name) => { await page.waitForTimeout(250); await page.screenshot({ path: out(`${size}-${++n}-${name}.png`) }); };
const sees = (x) => page.getByText(x).first().waitFor({ timeout: 25000 });
const tap = (x) => page.getByRole("button", { name: x }).first().click();
const fits = async (what) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${what} is wider than the screen`);

async function pages() {
	// the start page
	await page.goto(`${base}/phone/index.html`, { waitUntil: "networkidle" });
	await sees("No cable"); await shot("start"); await fits("start");
	await page.evaluate(() => window.__qa.plug("USB2.0-Serial"));
	await sees("Cable plugged in"); await shot("start-cable");

	// a backup of a simulated radio over the simulated cable
	await page.getByRole("link", { name: /Recovery and full backup/ }).click();
	await sees("Connect the radio");
	assert.equal(await page.getByRole("button", { name: "Restore", exact: true }).count(), 1, "a backup can be restored");
	await shot("backup-start"); await fits("backup");
	await page.evaluate(async () => {
		const { FakeC7000, c7000Simulation } = await import("/static/js/flasher/fakec7000.js");
		const boards = await fetch("/data/flash-boards.json").then((r) => r.json());
		const { progmem } = await c7000Simulation(boards.c7000, "dm32", 7000);
		const radio = window.__qaRadio = new FakeC7000({ progmem, speed: 100000, romWindow: 3000,
			ids: { progmem: { jedec: "c84014", uid: null }, q128: { jedec: "852018", uid: "00112233445566778899aabbccddeeff" } } });
		window.__qa.radio = () => { radio.powerOff(); radio.stream = radio.makeStream(); return radio.stream; };
	});
	await tap("Connect the radio"); await sees("into this phone with the USB adapter"); await shot("backup-connect");
	await tap("The radio is off and plugged in"); await sees("Now turn the radio on"); await shot("backup-turn-on");
	await page.evaluate(() => window.__qaRadio.powerOn());
	await sees("Radio connected"); await shot("backup-connected");
	await tap("Back up"); await page.locator(".bar-percent").waitFor(); await shot("backup-running");
	assert.ok(await page.evaluate(() => document.documentElement.classList.contains("is-busy")), "busy while it reads");
	assert.equal(await page.locator(".app-nav").isVisible(), false, "no navigation while it reads");
	await sees("Backup complete"); await shot("backup-done"); await fits("backup done");
	assert.deepEqual(busy.filter(Boolean), ["Backing up the radio"]);
	assert.equal(busy.at(-1), "");
	const zip = saved.at(-1);
	writeFileSync(out(zip.name), zip.bytes);
	await tap("Back to start");
	const [chooser] = await Promise.all([page.waitForEvent("filechooser"), tap("Check")]);
	await chooser.setFiles(out(zip.name));
	await sees("Is this the right backup?"); await shot("check-confirm");
	await tap("Start the check"); await sees("matches this backup exactly"); await shot("check-same");
	await tap("Back to start"); await tap("Finish and restart the radio"); await sees("Restarting the radio");

	// the start page remembers it; the codeplug from a file
	await page.locator(".app-back").click();
	await sees("The everyday backup"); await shot("radio"); await fits("radio"); await sees(/Last full backup/);
	await page.locator(".app-back").click(); await sees(/Last full backup/);
	const [open] = await Promise.all([page.waitForEvent("filechooser"), tap("Open a codeplug file")]);
	await open.setFiles(codeplug);
	await page.waitForURL(/codeplug/); await sees(/Opened/); await shot("codeplug"); await fits("codeplug");
	assert.equal(await page.getByRole("button", { name: "Write to Radio" }).count(), 1, "the codeplug can be written");
	const toMenu = async () => { if (await page.evaluate(() => document.documentElement.dataset.place) !== "menu" && size !== "tablet") await page.evaluate(() => window.__appBack()); };
	assert.equal(await page.locator('[data-tab="calls"]').count(), 1, "the recordings are there");
	for (const tab of ["zones", "systems", "talkgroups", "rSound", "problems"]) {
		await toMenu(); await page.locator(`[data-tab="${tab}"]`).click(); await shot(`tab-${tab}`); await fits(tab);
	}
	await toMenu();
	const channels = await page.locator('[data-tab="channels"] .ed-count').innerText();

	// reading the radio's codeplug over the cable: the simulated radio holds the same file
	const radioHolds = async () => page.evaluate(async (b64) => {
		const { FakeCpsRadio } = await import("/static/js/codeplug/fakecps.js");
		const { openFile } = await import("/static/js/editor/files.js");
		const f = await openFile("x.bin", Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
		const radio = new FakeCpsRadio({ board: "DM-32UV", image: f.image.bytes, base: 0x700000, end: 0xF00000, features: "FM,DMR,P25,P25_TRUNK,SIG_TONES,APRS_MAP" });
		window.__qa.radio = () => radio.stream();
	}, readFileSync(codeplug).toString("base64"));
	await radioHolds();
	await tap("Read from Radio"); await sees(/Read .*channels|channels.*read/i); await shot("codeplug-read");
	assert.equal(await page.locator('[data-tab="channels"] .ed-count').innerText(), channels, "the same channels read back");
	// saving goes through the app
	await page.locator("summary", { hasText: "Save" }).click();
	const before = saved.length;
	await page.getByRole("button", { name: "Codeplug File (.bin)" }).click(); await page.waitForTimeout(1500);
	assert.equal(saved.length, before + 1, "saved through the app");
	console.log("saved", saved.at(-1).name, saved.at(-1).bytes.length, (await page.evaluate(() => window.__qa.toasts)).join(" | "));

	// a radio without the codeplug store: refused before anything is sent
	const quiet = async (what, fn) => { const n = [...frames].filter((f) => /^a55a1c.{6}0[3-79]/.test(f)).length; await fn(); assert.equal([...frames].filter((f) => /^a55a1c.{6}0[3-79]/.test(f)).length, n, what); };
	await quiet("nothing written to older firmware", async () => { await tap("Write to Radio"); await sees("needs sm00Z v2.0 or later"); await shot("write-old-firmware"); });

	// practice keeps its own codeplug
	await page.goto(`${base}/phone/more.html`); await sees("Practice recovery"); await shot("more"); await fits("more"); await sees("Look once a day");
	await page.getByRole("link", { name: /Practice with a codeplug/ }).click();
	await sees("simulated radio"); await shot("practice-codeplug");
	assert.equal(await page.locator('[data-tab="channels"] .ed-count').innerText(), "0", "practice starts empty");
	await page.goto(`${base}/phone/index.html`); await page.goto(`${base}/codeplug/index.html`, { waitUntil: "networkidle" });
	assert.equal(await page.locator('[data-tab="channels"] .ed-count').innerText(), channels, "the own codeplug is still there");
	await page.goto(`${base}/phone/more.html`);
	await page.getByRole("link", { name: /Practice recovery/ }).click();
	await tap("Connect the radio"); await tap("The radio is off and plugged in"); await sees("Radio connected");
	const real = saved.length;
	await tap("Back up"); await sees("practice, not saved"); await shot("practice-backup");
	assert.equal(saved.length, real, "practice saves no file");
}

// writing to a radio with the store: the cable pulled part way, then again to the end
async function write() {
	await page.route("**/data/radios.json*", async (r) => {	// the simulated radio's own name and addresses, as the DM-32UV's
		const j = await (await r.fetch()).json(), dm32 = (j.radios || j).find((x) => /DM-32UV/.test(JSON.stringify(x.codeplug?.names || x.name)));
		dm32.codeplug = { ...dm32.codeplug, names: ["sim"], base: 0, end: 0xB00000 };
		await r.fulfill({ json: j });
	});
	await page.goto(`${base}/phone/index.html`, { waitUntil: "networkidle" });
	await page.evaluate(() => window.__qa.plug("USB2.0-Serial"));
	const [open] = await Promise.all([page.waitForEvent("filechooser"), tap("Open a codeplug file")]);
	await open.setFiles(codeplug);
	await page.waitForURL(/codeplug/); await sees(/Opened/);
	const channels = await page.locator('[data-tab="channels"] .ed-count').innerText();
	const chip = out("chip.bin"), cut = out("chip-cut.bin"), done = out("chip-done.bin");
	const flash = Buffer.alloc(0x1000000, 0xFF);
	readFileSync(v1).copy(flash);
	flash.fill(0xFF, 0x10000, 0x20000);
	writeFileSync(chip, flash);
	const detail = (f) => execFileSync(SIM, ["--image", f, "--store", "--detail"], { encoding: "utf8", maxBuffer: 1 << 26 });
	const again = async (from, to) => { await simRadio(from, to); await tap("Write to Radio"); await page.locator("dialog").getByText("keeps the one it has now").waitFor({ timeout: 40000 }); };
	const go = () => page.locator("dialog").getByRole("button", { name: "Write to Radio" }).click();
	await again(chip, cut); await shot("write-confirm"); await fits("write confirm");
	writes = 0; cutAt = 300;
	await go(); await page.waitForTimeout(400); await shot("write-running");
	assert.ok(await page.evaluate(() => document.documentElement.classList.contains("is-busy")), "busy while it writes");
	await sees("only switches to a codeplug it has received whole"); await shot("write-unplugged"); await fits("unplugged");
	await sim.ended;
	cutAt = Infinity;
	assert.equal(detail(cut), detail(chip), "the radio has its old codeplug");
	assert.ok(!(await page.evaluate(() => document.documentElement.classList.contains("is-busy"))), "not busy after it failed");
	await again(cut, done);
	await go(); await sees("now holds this codeplug"); await shot("write-done");
	await page.locator('[data-tab="channels"]').click();
	sim.stdin.end(); await sim.ended;
	const lines = detail(done).split("\n").filter((l) => l.startsWith("channel "));
	assert.equal(String(lines.length), channels.replace(/\D/g, ""), "every channel is on the radio");
	for (const f of [chip, cut, done]) unlinkSync(f);
	issues.splice(0, issues.length, ...issues.filter((x) => !/failed:|disconnected|NetworkError|lost/.test(x)));	// (the pulled cable, as logged)
	console.log(`written, ${lines.length} channels on the radio; a pulled cable left the old codeplug`);
}

await (v1 ? write() : pages()).catch(async (e) => { await shot("failed"); console.log((await page.locator(".ed-messages, dialog").allInnerTexts()).join(" | ")); throw e; });
writeFileSync(out("frames.json"), JSON.stringify([...frames]));
assert.deepEqual(issues, []);
console.log(`phone.mjs ${size}: ok, ${frames.size} different requests`);
await browser.close();
