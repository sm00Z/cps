// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// A codeplug past the open-firmware limits (tools/check_limits.mjs --out full.bin) in the editor's pages: how long each
// page takes to come up, an edit, the saved file, and the Room and Problems pages. node sm00z/qa/t22.mjs full.bin
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { out } from "./out.mjs";
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1568, height: 900 }, acceptDownloads: true })).newPage();
const issues = [];
page.on("pageerror", (e) => issues.push(`PAGEERROR ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) issues.push(`CONSOLE ${m.text().slice(0, 200)}`); });
page.on("dialog", async (d) => { issues.push(`ALERT ${d.message().slice(0, 200)}`); await d.dismiss(); });
await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/`, { waitUntil: "networkidle" });
const closeAll = () => page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
await closeAll();
await page.locator("input[type=file]").first().setInputFiles(process.argv[2]);
await page.waitForFunction(() => /4,?000/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => issues.push("the file's 4,000 channels don't show"));
await closeAll();
// from the click to the next painted frame after the page's own work
const open = (tab) => page.evaluate(async (tab) => {
	const el = document.querySelector(`[data-tab="${tab}"]`);
	if (!el) return -1;
	const t = performance.now();
	el.click();
	await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
	return Math.round(performance.now() - t);
}, tab);
const slow = [];
for (const tab of ["channels", "zones", "talkgroups", "contacts", "rxLists", "w2scan", "systems", "followed", "priorities", "problems", "room"]) {
	const ms = await open(tab);
	console.log(tab.padEnd(12), ms, "ms");
	if (ms < 0 || ms > 1500) slow.push(`${tab} ${ms} ms`);
	await page.waitForTimeout(150);
	if (["channels", "zones", "room", "problems", "systems", "followed"].includes(tab)) await page.screenshot({ path: out(`full-${tab}.png`) });
}
console.log("slow pages", slow);
const room = await page.locator("main").innerText();
console.log(room.replace(/\s+/g, " ").slice(0, 700));
const save = async () => {
	await page.locator("details.ed-menu > summary", { hasText: "Save" }).click();
	const [d] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), page.locator("details[open] .ed-menu-list button").first().click()]);
	return d;
};
const down = await save().catch((e) => void issues.push(`save: ${e.message.split("\n")[0]}`));
if (down) {
	const [a, b] = [readFileSync(await down.path()), readFileSync(process.argv[2])];
	console.log("SAVED", down.suggestedFilename(), a.length, "same as the file opened:", Buffer.compare(a, b) === 0);
}
// The table: only the rows in view are drawn, wherever it is scrolled, moved or edited
await open("channels");
const wrap = page.locator(".grid-wrap"), rows = () => page.locator(".grid tr[data-i]");
const seen = async (what, name) => {
	const ok = await page.locator(".grid td[data-key=name]", { hasText: new RegExp(`^${name}$`) }).isVisible().catch(() => false);
	console.log(what, ok ? "ok" : "NOT IN VIEW", `(${await rows().count()} rows drawn)`);
	if (!ok) issues.push(what);
};
for (const [part, name] of [[0.5, null], [1, "Channel 4000"], [0, "Channel 1"]]) {
	await wrap.evaluate((e, part) => { e.scrollTop = part * e.scrollHeight; }, part);
	await page.waitForTimeout(150);
	if (name) await seen(`scrolled to ${part}`, name);
	else {
		const blank = await wrap.evaluate((e) => { const r = e.getBoundingClientRect(); return [60, r.height / 2, r.height - 40].filter((y) => !document.elementFromPoint(r.left + 200, r.top + y)?.closest("tr[data-i]")); });
		console.log("scrolled to the middle", blank.length ? `BLANK at ${blank}: ${await wrap.evaluate((e) => [e.scrollTop, e.scrollHeight, e.clientHeight, ...[...e.querySelectorAll("tr[data-i]")].filter((_, i, a) => !i || i === a.length - 1).map((r) => r.dataset.i + "@" + Math.round(r.getBoundingClientRect().top - e.getBoundingClientRect().top))].join(" "))}` : "ok");
		if (blank.length) issues.push("blank rows");
	}
}
await page.locator(".grid td[data-key=name]").first().click();
await page.keyboard.press("Escape");	// (a click opens the field: Page Down moves in the table once it is closed)
for (let i = 0; i < 20; i++) await page.keyboard.press("PageDown");
await seen("PageDown 20 times", "Channel 301");
await wrap.evaluate((e) => { e.scrollTop = e.scrollHeight; });
await page.waitForTimeout(150);
await page.locator(".grid td[data-key=name]", { hasText: "Channel 4000" }).dblclick();
await page.keyboard.press("Control+A");
await page.keyboard.type("Last one");
const t0 = Date.now();
await page.keyboard.press("Enter");
await seen("edited", "Last one");
console.log("an edit took", Date.now() - t0, "ms");
await page.screenshot({ path: out("full-edited.png") });
await page.locator("input.ed-filter").fill("Channel 2222");
await seen("filtered", "Channel 2222");
await page.locator("input.ed-filter").fill("");
const again = await save().catch((e) => void issues.push(`save again: ${e.message.split("\n")[0]}`));
if (again) console.log("the edit is in the saved file:", readFileSync(await again.path()).includes("Last one"));
console.log("ISSUES", issues);
await browser.close();
