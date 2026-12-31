// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
import { chromium } from "playwright";
import { readFileSync } from "fs";
import { out } from "./out.mjs";
const [file, mode] = process.argv.slice(2);
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1568, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const issues = [];
page.on("pageerror", (e) => issues.push(`PAGEERROR ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) issues.push(`CONSOLE ${m.text().slice(0, 200)}`); });
await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/`, { waitUntil: "networkidle" });
await page.evaluate(()=>document.querySelectorAll("dialog[open]").forEach(d=>d.close()));
await page.locator('input[type=file]').first().setInputFiles(file);
await page.waitForTimeout(2500);
await page.click('[data-tab="systems"]'); await page.waitForTimeout(400);
const ctlCol = await page.$$eval("table.data tbody tr", (rs) => rs.map((r) => r.children[1].innerText + "=" + r.children[6].innerText));
console.log("CTL", ctlCol.join(" | "));
if (mode === "edit") for (const name of ["ValleyNet Roam", "ValleyNet Cedar"]) {
	await page.locator("tr", { hasText: name }).getByText("Edit").click(); await page.waitForTimeout(500);
	const dlg = page.locator("dialog[open]");
	const n = await dlg.locator("tbody tr").count();
	console.log(name, "dialog rows", n);
	await dlg.screenshot({ path: out(`t3-${name.replace(/ /g, "_")}.png`) });
	const btns = await dlg.locator("button").allInnerTexts();
	const saveBtn = dlg.locator("button", { hasText: /^(Save|OK|Apply|Done)$/ }).last();
	await saveBtn.click(); await page.waitForTimeout(500);
	console.log(" dialog open after save:", await page.locator("dialog[open]").count(), "buttons", btns.filter(b=>b.length<12).join(","));
}
await page.locator("summary", { hasText: "Save" }).click(); await page.waitForTimeout(300);
const items = await page.$$eval(".ed-menu-list > *", (e) => e.map((x) => x.innerText.trim()));
console.log("SAVE MENU", items);
const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 8000 }).catch(() => null), page.locator(".ed-menu-list > *").first().click()]);
if (dl) { const rt = out(`rt-${mode ?? "plain"}.bin`); await dl.saveAs(rt); const a = readFileSync(file), b = readFileSync(rt); let d = 0, first = -1; for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) { d++; if (first < 0) first = i; } console.log("ROUNDTRIP", dl.suggestedFilename(), a.length, b.length, "diff bytes", d, "first", first.toString(16)); }
else console.log("no download");
console.log("ISSUES", issues);
await browser.close();
