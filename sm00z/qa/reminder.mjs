// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The flasher's "last full backup" reminder, with a simulated radio and a made-up list of radios (the program's
// /sm00z-radios.json): node sm00z/qa/reminder.mjs none|old|recent|web [screenshot]
import { chromium } from "playwright";
import assert from "node:assert/strict";
const [kind, png] = process.argv.slice(2);
const UID = "00112233445566778899aabbccddeeff";
const browser = await chromium.launch({ args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1200, height: 1000 } })).newPage();
const issues = [];
page.on("pageerror", (e) => issues.push(e.message));
// the simulated radio gives no unique ID: this one does
await page.route("**/flasher/fakec7000.js*", async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace('q128: { jedec: "c84018", uid: null }', `q128: { jedec: "852018", uid: "${UID}" }`) }); });
const days = { old: 90, recent: 2 }[kind];
if (kind !== "web") await page.route("**/sm00z-radios.json", (r) => r.fulfill({ contentType: "application/json",
	body: JSON.stringify(days ? { [UID]: { backups: [{ date: new Date(Date.now() - days * 86400000).toISOString(), file: "x.zip" }] } } : {}) }));
await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/flash/#sim=dm32`, { waitUntil: "networkidle" });
await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
const click = (t) => page.locator("button:visible", { hasText: t }).first().click({ timeout: 15000 });
await click("Update"); await page.waitForTimeout(1500); await click("Connect");
await page.waitForTimeout(3000);
await page.locator("button:visible", { hasText: /^Update$/ }).last().click();
const text = () => page.locator("main").innerText();
const until = async (re, ms = 45000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await page.waitForTimeout(200)) if (re.test(await text())) return; throw new Error(`not seen: ${re}\n${(await text()).slice(0, 1500)}`); };
if (kind === "none" || kind === "old") {
	await until(kind === "none" ? /No full backup of this radio is on record/ : /Last full backup of this radio:/);
	await page.waitForTimeout(1500);
	assert.match(await text(), /Make a full backup first/);
	if (png) await page.screenshot({ path: png, fullPage: true });
	await click("Make a full backup first");
	await until(/16 MB/);
} else await until(/restart|Restart|done|Done/);
console.log("REMINDER", kind, "ok, issues", JSON.stringify(issues));
await browser.close();
process.exit(issues.length ? 1 : 0);
