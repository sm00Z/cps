// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
import { chromium } from "playwright";
import { out } from "./out.mjs";
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1568, height: 900 } })).newPage();
const issues = [];
page.on("pageerror", (e) => issues.push(`PAGEERROR ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) issues.push(`CONSOLE ${m.text().slice(0, 200)}`); });
await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/`, { waitUntil: "networkidle" });
await page.evaluate(()=>document.querySelectorAll("dialog[open]").forEach(d=>d.close()));
await page.locator('input[type=file]').first().setInputFiles(process.argv[2]);
await page.waitForTimeout(2500);
for (const [tab, lb] of [["followed", "Choose talk groups"], ["rxLists", "Members"], ["zones", "Members"]]) {
	await page.click(`[data-tab="${tab}"]`); await page.waitForTimeout(500);
	const b = page.locator("main button:visible", { hasText: lb }).first();
	await b.scrollIntoViewIfNeeded(); await b.click(); await page.waitForTimeout(800);
	const dl = page.locator("dialog[open]");
	console.log(tab, lb, "dialogs", await dl.count(), await dl.count() ? (await dl.first().innerText()).replace(/\s+/g," ").slice(0,250) : "");
	await page.screenshot({ path: out(`m-${tab}.png`) });
	await page.evaluate(()=>document.querySelectorAll("dialog[open]").forEach(d=>d.close()));
}
console.log("ISSUES", issues);
await browser.close();
