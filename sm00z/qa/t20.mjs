// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
import { chromium } from "playwright";
import { out } from "./out.mjs";
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 } })).newPage();
const issues=[]; page.on("pageerror", e=>issues.push(e.message)); page.on("console", m=>{ if (m.type()==="error") issues.push(m.text().slice(0,200)); });
await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/`, { waitUntil: "networkidle" }); await page.evaluate(()=>document.querySelectorAll("dialog[open]").forEach(d=>d.close()));
await page.locator('input[type=file]').first().setInputFiles(process.argv[2]); await page.waitForTimeout(2000);
console.log("RAIL:", await page.$$eval("nav.ed-tabs > *", els => els.map(e => e.classList.contains("ed-rail-label") ? "\n["+e.textContent+"]" : e.querySelector(".ed-tab-name")?.textContent).join(" | ")));
const tabs = await page.$$eval("nav.ed-tabs [data-tab]", els => els.map(e => e.dataset.tab));
for (const tab of tabs) {
  await page.click(`[data-tab="${tab}"]`); await page.waitForTimeout(350);
  const info = await page.evaluate(() => { const v = document.querySelector(".ed-radio-tab, .ed-scanner, .w2-kpg") || document.querySelector("#editor"); return [...v.querySelectorAll(".form-row > label:first-child, h2, h3")].map(e=>e.textContent.trim().slice(0,30)).join(" / "); });
  if (tab.startsWith("r") && tab !== "rxLists" || tab==="followed" || tab==="room") console.log(tab, "::", info.slice(0, 600));
  await page.screenshot({ path: out(`b-${tab}.png`), fullPage: true });
}
console.log("issues", issues);
await browser.close();
