// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
import { chromium } from "playwright";
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 } })).newPage();
const issues=[]; page.on("pageerror", e=>issues.push(e.message));
await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/`, { waitUntil: "networkidle" }); await page.evaluate(()=>document.querySelectorAll("dialog[open]").forEach(d=>d.close()));
await page.locator('input[type=file]').first().setInputFiles(process.argv[2]); await page.waitForTimeout(2000);
await page.click('[data-tab="priorities"]'); await page.waitForTimeout(400);
console.log(await page.$$eval('.ed-scanner input[type=number]', els => els.slice(0,3).map(e => `${e.placeholder} min ${e.min}`).join(" | ")));
console.log("contacts tab count:", await page.locator('[data-tab="contacts"] .ed-count').textContent());
console.log("issues", issues); await browser.close();
