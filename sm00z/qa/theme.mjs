// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// Light and dark (static/js/theme.js): a page follows the device, also when that changes; a choice made here is kept
// on every page; the app's own choice; and every text in both can be read (WCAG contrast 4.5, big text 3).
//   node sm00z/qa/server.cjs . &      node sm00z/qa/theme.mjs codeplug.bin
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { appSide } from "./appside.mjs";
const base = `${process.env.QA_BASE || "http://127.0.0.1:47325"}/`, file = process.argv[2], browser = await chromium.launch({ args: ["--no-sandbox"] }), bad = [];
const theme = (p) => p.evaluate(() => document.documentElement.dataset.theme);
const page = async (colorScheme, app) => {
	const ctx = await browser.newContext({ colorScheme, viewport: app ? { width: 390, height: 800 } : { width: 1280, height: 900 } }), p = await ctx.newPage();
	if (app) { for (const f of ["qaFrame", "qaBusy", "qaSaved"]) await p.exposeFunction(f, () => {}); await p.addInitScript(appSide); }
	p.on("pageerror", (e) => bad.push(e.message));
	p.at = async (u) => { await p.goto(base + u, { waitUntil: "networkidle" }); await p.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close())); };
	return p;
};
async function follows() {
	const p = await page("light");
	await p.at(""); assert.equal(await theme(p), "light");
	await p.emulateMedia({ colorScheme: "dark" }); await p.waitForFunction(() => document.documentElement.dataset.theme === "dark");
	await p.locator(".theme-toggle").first().click(); assert.equal(await theme(p), "light");
	for (const u of ["flash/index.html", "codeplug/index.html", "guides/index.html", ""]) { await p.at(u); assert.equal(await theme(p), "light", `${u} keeps the choice`); }
	const a = await page("dark", true);
	await a.at("phone/more.html"); assert.equal(await theme(a), "dark");
	const pick = (n) => a.getByRole("radio", { name: n, exact: true });
	assert.equal(await pick("Same as the phone").getAttribute("aria-checked"), "true");
	await pick("Light").click(); assert.equal(await theme(a), "light");
	await a.at("phone/index.html"); assert.equal(await theme(a), "light");
	await a.at("phone/more.html"); await pick("Same as the phone").click(); assert.equal(await theme(a), "dark");
}
const contrast = (where) => {
	const c = document.createElement("canvas"); c.width = c.height = 1;
	const g = c.getContext("2d", { willReadFrequently: true });
	const over = (color, under) => { g.fillStyle = `rgb(${under})`; g.fillRect(0, 0, 1, 1); g.fillStyle = color; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3); };
	const lum = (v) => { const [r, gr, b] = v.map((x) => ((x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * gr + 0.0722 * b; };
	const out = new Map();
	for (const e of document.querySelectorAll("body *")) {
		if (![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || e.closest("[disabled], .hs-plate, option, noscript")) continue;
		const s = getComputedStyle(e), chain = [];
		for (let x = e; x; x = x.parentElement) chain.unshift(getComputedStyle(x).backgroundColor);
		const back = chain.reduce((u, b) => over(b, u), [255, 255, 255]), text = over(s.color, back), [a, b] = [lum(back), lum(text)].sort((x, y) => y - x), r = (a + 0.05) / (b + 0.05);
		const px = parseFloat(s.fontSize), need = px >= 24 || (px >= 18.66 && s.fontWeight >= 700) ? 3 : 4.5;
		if (r < need - 0.02) out.set(`${where}: ${e.tagName.toLowerCase()}.${e.className} ${r.toFixed(2)} "${e.textContent.trim().slice(0, 30)}"`, 1);
	}
	return [...out.keys()];
};
async function readable(scheme, app) {
	const p = await page(scheme, app), look = async (n) => bad.push(...await p.evaluate(contrast, `${app ? "app " : ""}${scheme} ${n}`).catch((e) => [e.message]));
	for (const u of app ? ["phone/index.html", "phone/more.html", "phone/radio.html", "rescue/app/index.html#sim"] : ["", "flash/index.html", "guides/index.html", "rescue/app/index.html"]) { await p.at(u); await look(u || "home"); }
	await p.at(`codeplug/index.html${app ? "" : "#sim-calls"}`);
	await p.locator(".ed-toolbar input[type=file]").setInputFiles(file);
	await p.getByText(/^Opened/).waitFor();
	for (const t of app ? ["channels"] : ["rDisplay", "rKeys", "channels", "zones", "w2scan", "talkgroups", "systems", "priorities", "record", "calls", "problems", "room"]) { await p.locator(`[data-tab="${t}"]`).click(); await p.waitForTimeout(200); await look(t); }
}
const done = await Promise.allSettled([follows(), readable("light"), readable("dark"), readable("light", true), readable("dark", true)]);
for (const d of done) if (d.reason) bad.push(String(d.reason.message).split("\n").slice(0, 3).join(" "));
console.log(bad.length ? [...new Set(bad)].join("\n") : "theme.mjs: all passed");
await browser.close();
process.exit(bad.length ? 1 : 0);
