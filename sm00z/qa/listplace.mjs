// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// (a full codeplug, as for t22) A page's lists stay where they are when a value far down them is changed: Priorities, and what to record
import { chromium } from "playwright";
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 } })).newPage();
page.setDefaultTimeout(8000);
let failed = 0;
const check = (name, ok) => { console.log((ok ? "ok   " : "FAIL ") + name); if (!ok) failed++; };
const issues = []; page.on("pageerror", (e) => issues.push(e.message));
await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/`, { waitUntil: "networkidle" });
await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
await page.locator("input[type=file]").first().setInputFiles(process.argv[2]);
await page.waitForTimeout(1500);
for (const [tab, box, control, act] of [
	["priorities", ".ed-scanner-table", "tbody tr select", (el) => el.selectOption({ index: 1 })],
	["priorities", ".ed-scanner-table", "tbody tr input[type=checkbox]", (el) => el.click()],
	["record", ".rec-pick", "input[type=checkbox]", (el) => el.click()]]) {
	await page.click(`[data-tab="${tab}"]`); await page.waitForTimeout(400);
	const list = page.locator(box).first(), at = () => list.evaluate((e) => Math.round(e.scrollTop)), all = list.locator(control), n = await all.count();
	const el = all.nth(Math.floor(n * .6));
	await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(200);
	const before = await at(); await act(el); await page.waitForTimeout(500);
	check(`${tab}, ${control}: ${before} before, ${await at()} after (${n} rows)`, before > 100 && await at() === before);
	await page.click('[data-tab="channels"]'); await page.waitForTimeout(200); await page.click(`[data-tab="${tab}"]`); await page.waitForTimeout(400);
	if (tab === "priorities") check("another page and back: from the top", await at() === 0);
}
check(`nothing went wrong on the page ${issues.join("; ")}`, !issues.length);
await browser.close();
process.exit(failed ? 1 : 0);
