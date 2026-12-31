// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// "Get your first channels" (static/js/editor/firstpart.js): its rules alone, then each way in the editor's page, a
// write to a simulated radio read back, and the page on a phone. firstinstall.mjs checks the button that leads here.
//   node sm00z/qa/server.cjs . &      node sm00z/qa/firstchannels.mjs [names of runs...]
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { out } from "./out.mjs";
import { appSide } from "./appside.mjs";
import * as f from "../../static/js/editor/firstpart.js";
import { empty, encode, decode, validate } from "../../static/js/codeplug/model.js";
import { wideOf } from "../../static/js/codeplug/radiosettings.js";

const only = process.argv.slice(2), want = (n) => !only.length || only.includes(n);
if (want("rules")) {
	const m = empty();
	assert.equal(f.addWeather(m).counts.channels, 7);
	assert.equal(f.weatherMissing(m).length, 0);
	const row = (freq, mode = "FMN", code = "", name = "") => ({ freq, mode, code, name });
	for (const ok of [row("154.280"), row("155,5"), row("453.2125", "DMR", "7"), row("460.5", "P25", "293"), row("460.5", "P25", "F7E"), row("461", "NXDN", "12"), row("154.1", "FM", "D023"), row("154.1", "FM", "141.3")]) assert.equal(f.rowProblem(ok), null, JSON.stringify(ok));
	for (const bad of [row(""), row("abc"), row("121.5"), row("300"), row("154.28x"), row("453", "DMR", "16"), row("453", "P25", "XYZ"), row("453", "NXDN", "64"), row("154", "FM", "hello")]) assert.ok(f.rowProblem(bad), JSON.stringify(bad));
	f.addRows(m, [row("154.280", "FMN", "141.3", "Fire"), row("453.2125", "DMR", "7"), row("460.5", "P25", "293", "County"), row("461", "NXDN", "12")], "My channels");
	f.addRows(m, [row("155.5")], "My channels");
	assert.deepEqual(m.zones.map((z) => [z.name, z.channels.length]), [["Weather", 7], ["My channels", 5]], "one zone that grows");
	for (const bad of [[NaN, 160], [160, 150], [150, 450], [100, 120], [150, 150]]) assert.ok(f.rangeProblem(...bad), String(bad));
	for (const ok of [[150, 162], [136, 174], [400, 480]]) assert.equal(f.rangeProblem(...ok), null);
	f.setRange(m, 150, 162.5);
	const back = decode(encode(m));
	assert.equal(back.channels.length, 12);
	assert.ok(back.channels.every((c) => c.rxOnly && c.txHz === c.rxHz), "receive only");
	assert.deepEqual(back.channels.slice(0, 7).map((c) => [c.rxHz, c.bw, c.mode]), f.WEATHER.map((x) => [Math.round(Number(x) * 1e6), 25, "fm"]));
	const by = (hz) => back.channels.find((c) => c.rxHz === hz);
	assert.equal(by(154280000).rxTone, "141.3");
	assert.equal(by(453212500).colorCode, 7);
	assert.equal(by(460500000).params.rxNac, 0x293);
	assert.equal(by(461000000).params.rxRan, 12);
	assert.equal((back.w2systems ?? []).length, 0, "no personality made");
	assert.deepEqual([wideOf(back.general.radioSettings, 52), wideOf(back.general.radioSettings, 54), back.general.vfoAutoBoot], [150000000, 162500000, 1]);
	assert.deepEqual(validate(back).filter((p) => p.level === "error"), []);
	const full = empty();
	assert.throws(() => { for (let i = 0; i < 2000; i++) f.addRows(full, Array.from({ length: 100 }, () => row("155.5")), "x"); }, /./, "a full codeplug is said");
	console.log("ok   rules");
}

const base = (process.env.QA_BASE || "http://127.0.0.1:47325");
const browser = await chromium.launch({ args: ["--no-sandbox"] });
let failed = 0;
async function run(name, url, steps, { phone = false } = {}) {
	if (!want(name)) return;
	const ctx = await browser.newContext({ viewport: phone ? { width: 384, height: 820 } : { width: 1280, height: 950 }, acceptDownloads: true });
	const page = await ctx.newPage(), issues = [];
	page.setDefaultTimeout(15000);
	page.on("pageerror", (e) => issues.push(e.message));
	page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) issues.push(m.text()); });
	if (phone) {
		for (const n of ["qaFrame", "qaSaved", "qaBusy"]) await page.exposeFunction(n, () => {});
		await page.addInitScript(appSide);
	}
	const t = { page, tap: (n, o = {}) => page.getByRole("button", { name: n, exact: true, ...o }).first().click(), sees: (x) => page.getByText(x).first().waitFor(),
		way: (k) => page.locator(`#first-way-${k} > summary`).click(), shot: (n, o = {}) => page.screenshot({ path: out(`firstch-${n}.png`), ...o }) };
	try {
		await page.goto(`${base}/${url}`, { waitUntil: "networkidle" });
		await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
		await steps(t);
		assert.deepEqual(issues, []);
		console.log(`ok   ${name}`);
	} catch (e) {
		failed++;
		console.log(`FAIL ${name}: ${e.message.split("\n").slice(0, 6).join(" | ")}`);
		console.log("page:", (await page.locator("main").innerText().catch(() => "")).slice(0, 700).replace(/\n+/g, " / "), issues);
		await t.shot(`fail-${name}`).catch(() => {});
	}
	await ctx.close();
}

await run("ways", "codeplug/index.html#sim", async (t) => {
	const { page } = t;
	await t.sees("No channels yet.");
	await t.tap("Get Your First Channels");
	await t.shot("start", { fullPage: true });
	assert.equal(await page.locator(".first-way").count(), 5);
	assert.equal(await page.locator("#first-read").count(), 1, "reading first is offered");
	assert.ok(await page.locator(".first-end").getByRole("button", { name: "Write to Radio" }).isDisabled(), "an empty codeplug isn't written from here");
	await t.way("weather");
	await t.tap("Add the Weather Channels");
	await t.sees("7 channels were added");
	assert.equal(await page.locator("#first-way-weather").getAttribute("open"), "", "the way stays open");
	assert.ok(await page.getByRole("button", { name: "Added" }).isDisabled(), "not twice");
	await t.way("type");
	await page.waitForFunction(() => document.querySelectorAll(".first-way[open]").length === 1);
	await t.tap("Add These Channels");
	await t.sees("Type a frequency first.");
	await page.getByLabel("Frequency in MHz").fill("121.5");
	await t.tap("Add These Channels");
	await t.sees("This page takes 136 to 174");
	await page.getByLabel("Frequency in MHz").fill("154.28");
	await page.getByRole("textbox", { name: "Name", exact: true }).fill("Fire");
	await t.tap("Another Line");
	await page.getByLabel("Frequency in MHz").nth(1).fill("453.2125");
	await page.getByLabel("Kind of signal").nth(1).selectOption("DMR");
	await page.getByLabel("Tone or code, if you know it").nth(1).fill("7");
	await t.shot("type", { fullPage: true });
	await t.tap("Add These Channels");
	await t.sees("2 channels were added");
	await t.way("search");
	await page.getByLabel("From").fill("150");
	await page.getByLabel("to MHz").fill("450");
	await t.tap("Use This Range");
	await t.sees("Both must be between");
	await page.getByLabel("Range", { exact: true }).selectOption({ index: 1 });
	await t.tap("Use This Range");
	await t.sees("450 to 470 MHz.");
	await t.shot("search", { fullPage: true });
	await t.way("paste");
	await t.tap("Open the Importer");
	await page.locator("dialog textarea").fill("Frequency\tLicense\tType\tTone\tAlpha Tag\tDescription\tMode\tTag\n155.01000\tWQAA123\tRM\t100.0 PL\tCedar FD\tFire Dispatch\tFMN\tFire Dispatch");
	await page.locator("dialog").getByRole("button", { name: /^Import/ }).last().click();
	await t.sees("In your codeplug: channels 10");
	await t.tap("Undo");
	await t.sees("In your codeplug: channels 9");
	await page.locator(".first-end").getByRole("button", { name: "Write to Radio" }).click();
	await page.locator("dialog[open]").getByRole("button", { name: "Write to Radio" }).waitFor();
	assert.equal(await page.locator("#write-lost").count(), 0, "the radio has no channels to lose");
	await page.locator("dialog[open]").getByRole("button", { name: "Write to Radio" }).click();
	await page.getByText(/now holds this codeplug/).first().waitFor({ timeout: 25000 });
	await t.tap("New");
	const sure = page.locator("dialog[open]");
	if (await sure.count()) await sure.getByRole("button", { name: "Discard My Changes" }).click();
	await t.sees("Your codeplug has no channels yet.");
	// weather alone over a radio with nine channels: the write says what goes
	await t.way("weather");
	await t.tap("Add the Weather Channels");
	await page.locator(".first-end").getByRole("button", { name: "Write to Radio" }).click();
	await page.locator("#write-lost").getByText("2 of the 9 channels on the radio").waitFor();
	await t.shot("lost");
	await page.locator("dialog[open]").getByRole("button", { name: "Cancel" }).click();
	await t.tap("Undo");
	await t.sees("Your codeplug has no channels yet.");
	await t.way("keep");
	await t.shot("keep", { fullPage: true });
	await page.locator("#first-way-keep").getByRole("button", { name: "Read from Radio" }).click();
	await page.locator("dialog[open]").getByRole("button", { name: "Discard My Changes" }).click();	// the undone channels count as a change
	await page.getByText("In your codeplug: channels 9, zones 2.").waitFor({ timeout: 25000 });
	assert.equal(await page.locator("#first-read").count(), 0, "it was read");
	await page.locator("#first-way-keep").getByRole("button", { name: "Open the Backup" }).click();
	await t.sees("This replaces the 9 channels in the editor.");
	await t.tap("Cancel");
	await t.tap("See the Channels");
	assert.equal(await page.locator(".first-banner").count(), 0);
	assert.equal(await page.locator('[data-tab="first"]').count(), 0, "gone from the menu once there are channels");
});

await run("backup", "codeplug/index.html#first", async (t) => {
	const { page } = t;
	const zip = process.env.STOCK_BACKUP;
	if (!zip) return console.log("     (without STOCK_BACKUP: a simulated radio's backup, sm00z/qa/firstinstall.mjs keeps one)");
	await t.way("keep");
	await page.locator("#first-way-keep input[type=file]").setInputFiles(zip);
	await page.getByText(/In your codeplug: channels [1-9]/).waitFor();
	console.log("    ", await page.locator(".first-end p").first().innerText(), "|", (await page.locator(".ed-messages").innerText()).replace(/\n+/g, " "));
});

await run("phone", "codeplug/index.html#sim-first", async (t) => {
	const { page } = t;
	await t.sees("Choose a way.");
	assert.ok(await page.getByText("First channels", { exact: true }).first().isVisible(), "the title bar");
	await t.way("weather");
	await t.tap("Add the Weather Channels");
	await t.sees("In your codeplug: channels 7, zones 1.");
	await t.shot("phone");
	await t.way("type");
	await t.shot("phone-type");
	await t.way("search");
	await t.shot("phone-search");
	const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
	assert.ok(wide <= 0, `the page is ${wide} pixels too wide`);
}, { phone: true });

await browser.close();
if (failed) process.exit(1);
