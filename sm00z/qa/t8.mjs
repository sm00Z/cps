// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
import { chromium } from "playwright";
import { out } from "./out.mjs";
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1568, height: 900 } })).newPage();
const issues = [];
page.on("pageerror", (e) => issues.push(`PAGEERROR ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) issues.push(`CONSOLE ${m.text().slice(0, 200)}`); });
page.on("dialog", async (d) => { issues.push(`ALERT ${d.message().slice(0,200)}`); await d.dismiss(); });
await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/`, { waitUntil: "networkidle" });
await page.evaluate(()=>document.querySelectorAll("dialog[open]").forEach(d=>d.close()));
await page.locator('input[type=file]').first().setInputFiles(process.argv[2]);
await page.waitForTimeout(2500);
const closeAll = () => page.evaluate(()=>document.querySelectorAll("dialog[open]").forEach(d=>d.close()));
for (const tab of ["channels", "zones", "w2scan", "rxLists", "followed", "contacts", "talkgroups", "rStart"]) {
	await page.click(`[data-tab="${tab}"]`); await page.waitForTimeout(500);
	const view = page.locator("main");
	const btns = view.locator("button:visible");
	const labels = [...new Set((await btns.allInnerTexts()).map((x) => x.trim()).filter((x) => x && x.length < 40))];
	const tried = [];
	for (const lb of labels.filter((x) => /^(Edit|Members|Choose talk groups|Edit members|Talk groups…|Choose…|Open|Details)/i.test(x)).slice(0, 3)) {
		const before = issues.length;
		await view.locator("button:visible", { hasText: lb }).first().click({ timeout: 3000 }).catch((e) => issues.push(`click ${tab}/${lb}`));
		await page.waitForTimeout(600);
		const dl = page.locator("dialog[open]");
		const n = await dl.count();
		const len = n ? (await dl.first().innerText()).trim().length : -1;
		tried.push(`${lb}:${n ? len : "no dialog"}`);
		if (n) await dl.first().screenshot({ path: out(`dlg-${tab}-${lb.replace(/\W/g,"")}.png`) });
		await closeAll(); await page.waitForTimeout(200);
	}
	console.log(tab, "| buttons:", labels.slice(0, 25).join(", "), "| dialogs:", tried.join(" "));
}
// channel edit of Roam Southwest via table row double click / edit
await page.click('[data-tab="channels"]'); await page.waitForTimeout(500);
const row = page.locator("tr", { hasText: "Roam Southwest" }).first();
console.log("roam row", await row.count(), (await row.innerText().catch(()=> "")).replace(/\s+/g," ").slice(0,200));
console.log("ISSUES", issues);
await browser.close();
