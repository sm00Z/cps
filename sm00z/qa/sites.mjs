// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// sm00Z: the site settings, the priorities' Apply to all and the zone list in the browser: node sites.mjs <codeplug>
import { chromium } from "playwright";
import { out } from "./out.mjs";
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1568, height: 1000 }, acceptDownloads: true })).newPage();
const issues = [];
page.on("pageerror", (e) => issues.push(`PAGEERROR ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) issues.push(`CONSOLE ${m.text().slice(0, 200)}`); });
await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/`, { waitUntil: "networkidle" });
await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
await page.locator("input[type=file]").first().setInputFiles(process.argv[2]);
await page.waitForTimeout(2500);
const tabs = await page.$$eval("[data-tab]", (e) => e.map((x) => x.dataset.tab));
console.log("tabs", tabs.join(" "));
await page.click('[data-tab="zones"]'); await page.waitForTimeout(500);
await page.screenshot({ path: out("sites-zones.png") });
for (const tab of tabs) {
	await page.click(`[data-tab="${tab}"]`).catch(() => {}); await page.waitForTimeout(250);
	if (await page.locator("#g-zoneFollow").count()) {
		console.log("zone following on", tab, await page.inputValue("#g-zoneFollow"), await page.inputValue("#g-p25Sites"));
		await page.selectOption("#g-zoneFollow", "2"); await page.waitForTimeout(300);
		console.log(" after", await page.inputValue("#g-zoneFollow"), await page.inputValue("#g-p25Sites"));
		await page.locator("#g-zoneFollow").scrollIntoViewIfNeeded();
		await page.screenshot({ path: out("sites-setting.png") });
		break;
	}
}
for (const tab of tabs) {
	await page.click(`[data-tab="${tab}"]`).catch(() => {}); await page.waitForTimeout(250);
	const b = page.locator("button", { hasText: "Same in all" });
	if (!(await b.count())) continue;
	const row = page.locator("tr", { hasText: "Cedar Law 2" }).first();
	console.log("priorities on", tab, "before:", await row.innerText().then((x) => x.split("\n").pop()));
	await row.locator("select").selectOption("1"); await page.waitForTimeout(400);
	await page.screenshot({ path: out("sites-prio.png") });
	await page.locator("tr", { hasText: "Cedar Law 2" }).first().locator("button").click(); await page.waitForTimeout(500);
	const sys = page.locator("select").filter({ has: page.locator("option", { hasText: "ValleyNet Cedar" }) }).first();
	const got = [];
	for (const n of ["ValleyNet Cedar", "ValleyNet Harbor", "ValleyNet Roam"]) {
		await sys.selectOption({ label: n }); await page.waitForTimeout(400);
		got.push(`${n}: ${await page.locator("tr", { hasText: "Cedar Law 2" }).first().locator("select").inputValue().catch(() => "not shown")}`);
	}
	console.log(" after Apply to all:", got.join(", "));
	break;
}
console.log("ISSUES", JSON.stringify(issues));
await browser.close();
