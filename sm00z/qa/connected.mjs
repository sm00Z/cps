// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// connected.mjs <example codeplug.bin> [firmware source]: every page and form shows with a radio connected what it shows without one. The simulated
// radio names the features the sm00Z firmware really tells (core/hostlink/build_info.c, by features.txt). QA_OUT: pictures
import { chromium } from "playwright";
import { existsSync, readFileSync } from "node:fs";
const root = new URL("../../", import.meta.url).pathname, base = process.env.QA_BASE || "http://127.0.0.1:47325";
const fw = process.argv[3] ?? ["firmware", "sm00Z-firmware"].map((d) => `${root}../${d}`).find((d) => existsSync(`${d}/core/hostlink/build_info.c`));
const mine = ["TRACE_LOG", "SATELLITES", "SSTV"].filter((f) => readFileSync(`${root}static/js/editor/firmwarefeatures.js`, "utf8").includes(f));	// (a test build of our own)
const built = new Set(readFileSync(`${fw}/sm00z/features.txt`, "utf8").trim().split(",").concat(mine));
const told = [...new Set([...readFileSync(`${fw}/core/hostlink/build_info.c`, "utf8").matchAll(/"([A-Z0-9_,]+)"/g)].flatMap((m) => m[1].split(",")))].filter((f) => built.has(f));
const browser = await chromium.launch(), page = await (await browser.newContext({ viewport: { width: 1300, height: 1000 } })).newPage();
page.setDefaultTimeout(8000);
let failed = 0;
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => d.accept());
const shut = () => page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
const load = async () => {
	await page.locator(".ed-toolbar input[type=file]").setInputFiles(process.argv[2]);
	await page.getByText(/^Opened/).first().waitFor();
	await shut();
};
// What a page or a form offers: its fields, their choices, buttons, column heads and headings
const offers = (where) => page.evaluate((w) => {
	const box = [...document.querySelectorAll(w)].at(-1), out = new Set();
	for (const e of box?.querySelectorAll("input,select,textarea,section[id],button,th,h2,h3,h4,label,summary") ?? []) {
		const name = e.id || e.getAttribute("aria-label") || e.name || (e.matches("input,select,textarea") ? "" : e.textContent.trim().slice(0, 60));
		if (name) out.add(`${e.tagName.toLowerCase()} ${name}`);
		if (e.tagName === "SELECT") for (const o of [...e.options].slice(0, 60)) out.add(`${name} = ${o.textContent.trim()}`);
	}
	return [...out].sort();
}, where);
const everything = async (shots) => {
	const out = {}, shot = async (n) => { if (shots && process.env.QA_OUT) await page.screenshot({ path: `${process.env.QA_OUT}/${n}.png` }); };
	const tabs = await page.locator("[data-tab]").evaluateAll((l) => [...new Set(l.map((x) => x.dataset.tab))]);
	out.pages = tabs;
	for (const p of tabs.filter((x) => x !== "calls")) {	// the recordings are the radio's: another page without one
		await page.locator(`[data-tab="${p}"]`).first().click();
		await page.waitForTimeout(60);
		await page.evaluate(() => document.querySelectorAll(".ed-view details").forEach((d) => (d.open = true)));
		out[p] = await offers(".ed-view");
		await shot(p);
	}
	const form = async (name, open) => { await open(); await page.locator("dialog[open]").last().waitFor(); out[name] = await offers("dialog[open]"); await shot(name); await shut(); await page.waitForTimeout(80); };
	await page.locator('[data-tab="channels"]').first().click();
	const names = page.locator('.ed-view [data-key="name"][role="gridcell"], .ed-view td[data-key="name"]'), count = Math.min(await names.count(), 14);
	if (count < 5) throw new Error("no channel rows to open");
	for (let i = 0; i < count; i++) await form(`channel form ${i + 1}`, async () => {
		await names.nth(i).click({ button: "right" });
		await page.locator(".grid-menu").getByText("Edit Row", { exact: true }).click();
	});
	await page.locator('[data-tab="systems"]').first().click();
	const edits = page.locator(".ed-view tr").getByRole("button", { name: "Edit" }), systems = Math.min(await edits.count(), 5);
	if (!systems) throw new Error("no systems to open");
	for (let i = 0; i < systems; i++) await form(`system form ${i + 1}`, () => edits.nth(i).click());
	return out;
};
await page.goto(`${base}/codeplug/index.html#sim-scanner&features=${told.join(",")}`, { waitUntil: "networkidle" });
await shut(); await load();
const before = await everything(false);
await page.goto("about:blank");
await page.goto(`${base}/codeplug/index.html#sim-scanner&features=${told.join(",")}`, { waitUntil: "networkidle" });
await shut();
await page.getByRole("button", { name: "Read from Radio" }).first().click();
await page.waitForTimeout(2500);
await shut(); await load();
await page.locator('[data-tab="rStart"]').click();
if (!await page.getByText("Connected radio").count()) { failed++; console.log("FAIL the simulated radio isn't connected"); }
const after = await everything(true);
for (const p of Object.keys(before)) {
	const known = (x) => p === "iddb" && /Any radio/.test(x);	// with a radio, the page names it
	const gone = before[p].filter((x) => !(after[p] ?? []).includes(x) && !known(x)), more = (after[p] ?? []).filter((x) => !before[p].includes(x));
	console.log(`${gone.length ? "FAIL" : "ok  "} ${p}: ${after[p]?.length}${gone.length ? ` GONE with a radio: ${gone.slice(0, 12).join(" | ")}` : ""}${more.length ? ` (more with one: ${more.slice(0, 6).join(" | ")})` : ""}`);
	failed += gone.length ? 1 : 0;
}
for (const id of ["section g-weatherPlaces", "select rs-16"]) if (!after.rAlerts.includes(id)) { failed++; console.log(`FAIL no ${id}`); }
// The bar with the file and the radio's name fits a narrow window too
for (const width of [320, 400, 480, 640]) {
	await page.setViewportSize({ width, height: 800 }); await page.waitForTimeout(150);
	const over = await page.evaluate(() => { const e = document.querySelector(".ed-conn"); return e ? Math.max(document.documentElement.scrollWidth - innerWidth, Math.ceil(e.getBoundingClientRect().right) - innerWidth) : 999; });
	if (over > 0) { failed++; console.log(`FAIL a window of ${width}: the bar is ${over} px too wide`); }
}
if (errors.length) { failed++; console.log("FAIL page errors:", errors[0]); }
console.log(failed ? `${failed} failed` : "all passed");
await browser.close();
process.exit(failed ? 1 : 0);
