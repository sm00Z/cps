// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// longtable.mjs: a table of 3,000 contacts while one is being typed in: rows wherever it is scrolled to, the typed text stays,
// and the buttons (Add) stay in sight however far it is scrolled
import { chromium } from "playwright";
const base = process.env.QA_BASE || "http://127.0.0.1:47325";
const browser = await chromium.launch(), page = await (await browser.newContext({ viewport: { width: 1300, height: 800 } })).newPage();
page.setDefaultTimeout(8000);
let failed = 0, n = 0;
const errors = [], check = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${more}`}`); };
page.on("pageerror", (e) => errors.push(e.message));
const shot = () => process.env.QA_OUT && page.screenshot({ path: `${process.env.QA_OUT}/${++n}.png` });
await page.goto(`${base}/codeplug/index.html`, { waitUntil: "networkidle" });
const b64 = await page.evaluate(async () => {	// a codeplug made here
	const at = (s) => performance.getEntriesByType("resource").map((r) => r.name).find((x) => x.includes(s));
	const { empty, encode, newContact, numberAll } = await import(at("/codeplug/model.js")), { saveBytes } = await import(at("/editor/files.js"));
	const m = empty();
	for (let i = 1; i <= 3000; i++) m.contacts.push(newContact({ name: `Made up ${i}`, id: 10000 + i, type: "group", number: i }));
	numberAll(m);
	const b = saveBytes(encode(m)); let s = "";
	for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
	return btoa(s);
});
await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
await page.locator(".ed-toolbar input[type=file]").setInputFiles({ name: "long.bin", mimeType: "application/octet-stream", buffer: Buffer.from(b64, "base64") });
await page.getByText(/^Opened/).first().waitFor();
await page.locator('[data-tab="contacts"]').first().click();
const grid = page.locator(".grid-wrap");
const top = (f) => grid.evaluate((e, k) => { e.scrollTop = k * e.scrollHeight; }, f);
// Rows drawn over the whole height of what is in sight
const filled = () => grid.evaluate((e) => {
	const r = e.getBoundingClientRect(), head = e.querySelector("thead").getBoundingClientRect().height, out = [];
	for (const f of [0.1, 0.5, 0.9]) out.push(!!document.elementFromPoint(r.left + 200, r.top + head + (Math.min(r.bottom, innerHeight) - r.top - head) * f)?.closest("tr[data-i]"));
	return out.every(Boolean);
});
const inSight = async (what) => { await page.waitForTimeout(120); const ok = await filled(); check(`${what}: rows in sight`, ok); if (!ok) await shot(); };
await top(0.5); await inSight("scrolled to the middle");
const cell = page.locator('.grid-wrap tr[data-i="1510"] td[data-key="name"]');
await cell.scrollIntoViewIfNeeded(); await cell.click(); await cell.locator("input").fill("Typed here");
for (const [f, what] of [[0.55, "a little down"], [0.9, "far down"], [0, "to the top"], [1, "to the end"], [0.2, "back up"]]) { await top(f); await inSight(`while typing, ${what}`); if (f === 0 || f === 0.9) await shot(); }
check("the field is still open, with its text", await page.locator("td.editing input").count() === 1 && await page.locator("td.editing input").inputValue() === "Typed here");
const add = page.locator(".ed-actions").getByRole("button", { name: "Add", exact: true });
const seen = () => add.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === e; });
await page.mouse.move(700, 600); for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 900);	// (as with a mouse, over the rows)
await page.evaluate(() => { document.querySelector(".ed-view").scrollTop = 1e6; scrollTo(0, 1e6); }); await page.waitForTimeout(150); await shot();
check("Add is in sight with the page scrolled down", await seen());
await page.setViewportSize({ width: 800, height: 800 }); await page.evaluate(() => scrollTo(0, document.querySelector(".grid-wrap").getBoundingClientRect().top + scrollY - 100)); await page.waitForTimeout(200); await shot();
check("Add is in sight in a narrow window", await seen());
await page.setViewportSize({ width: 1300, height: 800 }); await page.waitForTimeout(200);
const before = Number((await page.locator('[data-tab="contacts"] .ed-count').textContent()).replace(/\D/g, ""));
await add.click(); await page.waitForTimeout(400); await shot();
check("Add adds one", Number((await page.locator('[data-tab="contacts"] .ed-count').textContent()).replace(/\D/g, "")) === before + 1);
check("what was typed is kept", await page.evaluate(() => 1) && (await (async () => { await page.locator(".ed-filter").first().fill("Typed here"); await page.waitForTimeout(200); return page.locator('tr[data-i] td[data-key="name"]').allTextContents(); })()).includes("Typed here"));
await page.locator(".ed-filter").first().fill(""); await page.waitForTimeout(150); await inSight("after a filter");
if (errors.length) { failed++; console.log("FAIL page errors:", errors[0]); }
console.log(failed ? `${failed} failed` : "all passed");
await browser.close();
process.exit(failed ? 1 : 0);
