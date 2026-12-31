// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// Names for callers: a RadioID user list (made up) into the DMR ID database, an MDC unit named, both saved and read back.
// The radio's side: tests/host/iddbFileTest in sm00z/firmware takes the names.bin it saves
import { chromium } from "playwright";
import { out } from "./out.mjs";
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true });
const page = await ctx.newPage();
const issues = [], outside = [];
page.on("pageerror", (e) => issues.push(e.message));
page.on("console", (m) => { if (m.type() === "error") issues.push(m.text().slice(0, 200)); });
page.on("request", (r) => { if (!/^(http:\/\/127\.0\.0\.1:47325|data:|blob:)/.test(r.url())) outside.push(r.url()); });
const open = async (file) => {
	await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/`, { waitUntil: "networkidle" });
	await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
	await page.locator("input[type=file]").first().setInputFiles(file);
	await page.waitForTimeout(1500);
};
await open(process.argv[2]);
await page.click('[data-tab="iddb"]');
const csv = "RADIO_ID,CALLSIGN,FIRST_NAME,LAST_NAME,CITY,STATE,COUNTRY\n9990001,Q0AAA,Alex,Example,Cedar,Mesa,Testland\n9990002,Q0BBB,Sam,Example,Pine,Mesa,Testland\n";
await page.locator('input[type=file][accept=".csv,.txt"]').last().setInputFiles({ name: "user.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
await page.waitForTimeout(600);
await page.screenshot({ path: out("names-iddb.png"), fullPage: true });
await page.click('#editor button:has-text("Write ID Database")');
await page.waitForTimeout(600);
const count = (tab) => page.locator(`[data-tab="${tab}"] .ed-count`).innerText();
const check = (what, ok) => { console.log(ok ? "ok  " : "FAIL", what); if (!ok) issues.push(what); };
check("two names in the database", await count("iddb") === "2");
await page.click('[data-tab="mdcUnits"]');
await page.waitForTimeout(300);
await page.locator("#editor button", { hasText: /^Add$/ }).first().click();
await page.waitForTimeout(500);
await page.screenshot({ path: out("names-mdc.png"), fullPage: true });
check("an MDC unit added", await count("mdcUnits") === "1");
await page.click("body");
await page.locator("summary", { hasText: "Save" }).click();
await page.waitForTimeout(300);
const [file] = await Promise.all([page.waitForEvent("download"), page.locator("button", { hasText: "Codeplug File (.bin)" }).first().click()]);
await file.saveAs(out("names.bin"));
await open(out("names.bin"));
check("the names are in the saved file, the MDC unit with them", await count("iddb") === "3");
check("the MDC unit is in the saved file", await count("mdcUnits") === "1");
check("no problems", await count("problems") === "0");
check("nothing asked of the internet", outside.length === 0);
console.log("issues", issues);
await browser.close();
process.exit(issues.length ? 1 : 0);
