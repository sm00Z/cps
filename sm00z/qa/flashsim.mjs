// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// sm00Z: drive the flasher in practice mode (a simulated radio; nothing reaches a real one).
// node sm00z/qa/flashsim.mjs "#sim=dm32" <out prefix> Update Connect   (button texts in turn; wait=<ms>)
import { chromium } from "playwright";
// node _flashstep.mjs <hash> <out prefix> <button text>... : clicks each in turn, then reports the page
const [hash, outp, ...clicks] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1200, height: 1000 } })).newPage();
const issues = [];
page.on("pageerror", (e) => issues.push(`PAGEERROR ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/404|Failed to load resource/.test(m.text())) issues.push(`CONSOLE ${m.text().slice(0, 200)}`); });
await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/flash/${hash}`, { waitUntil: "networkidle" });
await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
await page.waitForTimeout(800);
for (const c of clicks) {
	if (c.startsWith("wait=")) { await page.waitForTimeout(+c.slice(5)); continue; }
	await page.locator("button:visible", { hasText: c }).first().click({ timeout: 15000 });
	await page.waitForTimeout(2500);
}
const main = (await page.locator("main").innerText()).replace(/\n+/g, " | ");
console.log("PAGE:", main.slice(0, 2500));
console.log("BUTTONS:", (await page.locator("button:visible").allInnerTexts()).map((x) => x.split("\n")[0].trim()).filter(Boolean).join(" / "));
await page.screenshot({ path: outp + ".png", fullPage: true });
console.log("ISSUES", JSON.stringify(issues));
await browser.close();
