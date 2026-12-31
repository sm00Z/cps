// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
import { chromium } from "playwright";
import { out } from "./out.mjs";
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 } })).newPage();
const issues=[]; page.on("pageerror", e=>issues.push(e.message)); page.on("console", m=>{ if (m.type()==="error") issues.push(m.text().slice(0,150)); });
await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/`, { waitUntil: "networkidle" }); await page.evaluate(()=>document.querySelectorAll("dialog[open]").forEach(d=>d.close()));
await page.locator('input[type=file]').first().setInputFiles(process.argv[2]); await page.waitForTimeout(2000);
await page.click('[data-tab="w2scan"]'); await page.waitForTimeout(400);
const pri = () => page.locator(".w2-box", { hasText: "Priority 1" }).locator("select");
const st = async (l) => console.log(l, JSON.stringify(await pri().evaluateAll(s => s.map(x => x.options[x.selectedIndex]?.text))), "| col:", JSON.stringify(await page.$$eval(".w2-col:nth-child(2) .w2-list tbody tr", rs => rs.map(r => r.children[3]?.innerText).filter(Boolean))), "| warn:", await page.locator("text=same channel").count());
await st("start");
await page.locator(".w2-col:nth-child(2) .w2-list tbody tr").nth(4).click(); await page.waitForTimeout(200);
await page.locator("button", { hasText: "Make it priority 1" }).click(); await page.waitForTimeout(300); await st("row5 -> P1");
await page.locator(".w2-col:nth-child(2) .w2-list tbody tr").nth(1).click(); await page.waitForTimeout(200);
await page.locator("button", { hasText: "Make it priority 2" }).click(); await page.waitForTimeout(300); await st("row2 -> P2");
await pri().nth(0).selectOption("selected"); await page.waitForTimeout(300);
await pri().nth(1).selectOption("selected"); await page.waitForTimeout(300); await st("both radio's channel");
await page.screenshot({ path: out("t18.png") });
await pri().nth(1).selectOption("none"); await page.waitForTimeout(300); await st("p2 none");
console.log("issues", issues);
await browser.close();
