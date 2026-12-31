// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// Fixed English texts in the editor: every text of the page's catalog is put between ⟦ ⟧, each page of the editor is
// opened, and what stands outside the marks has no key, so no language can translate it. Names, numbers and units pass.
//   node sm00z/qa/server.cjs . &      node sm00z/qa/untranslated.mjs codeplug.bin [tab...]
import { chromium } from "playwright";
import fs from "node:fs";

const [file, ...only] = process.argv.slice(2), browser = await chromium.launch({ args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } }), html = fs.readFileSync(new URL("../../codeplug/index.html", import.meta.url), "utf8");
const marked = html.replace(/(id="i18n">)([\s\S]*?)(<\/script>)/, (_, a, b, c) => a + JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(b)).map(([k, v]) => [k, `⟦${v}⟧`]))).replace(/<\//g, "<\\/") + c);
await page.route((u) => u.pathname === "/codeplug/index.html", (r) => r.fulfill({ contentType: "text/html", body: marked }));
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(8000);
await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/index.html#sim-calls`, { waitUntil: "networkidle" });
await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
await page.locator(".ed-toolbar input[type=file]").setInputFiles(file);
await page.waitForSelector('[data-tab="channels"]');
await page.waitForTimeout(800);
const names = new Set(), found = new Map();
const look = async (where) => {
	for (const x of await page.evaluate(() => {
		const out = [], add = (s) => {
			let d = 0, rest = "";
			for (const c of s) { if (c === "⟦") d++; else if (c === "⟧") d--; else if (!d) rest += c; }
			rest = rest.trim();
			if (/[A-Za-z]{3}/.test(rest)) out.push(rest.replace(/\s+/g, " "));
		};
		const root = document.querySelector("main") ?? document.body;
		for (const top of [root, ...document.querySelectorAll("dialog[open]")]) {
			for (const e of [top, ...top.querySelectorAll("*")]) {
				if (e.closest("td:not(:has(button,select,label)), [data-value]") && !e.closest("button,label,select")) continue;
				for (const n of e.childNodes) if (n.nodeType === 3) add(n.data);
				for (const a of ["title", "aria-label", "placeholder"]) if (e.hasAttribute?.(a)) add(e.getAttribute(a));
			}
		}
		return out;
	})) if (!found.has(x)) found.set(x, where);
};
const tabs = await page.locator("[data-tab]").evaluateAll((l) => l.map((e) => e.dataset.tab));
for (const t of tabs.filter((t) => !only.length || only.includes(t))) {
	await page.locator(`[data-tab="${t}"]`).click({ force: true });
	await page.waitForTimeout(250);
	await look(t);
	if (t === "calls") for (const n of [0, 1]) {
		await page.locator(".calls > .w2-btns").nth(n).locator("button").first().click();
		await page.waitForTimeout(1500);
		await look(t);
	}
	if (t === "followed") { await page.locator(".ed-scanner button").first().click(); await page.waitForTimeout(200); await look(t); }
}
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
for (const [x, where] of found) console.log(`${where}\t${x.slice(0, 400)}`);
console.log(errors.length ? `errors: ${errors.join("; ")}` : "", `UNTRANSLATED ${found.size}`);
await browser.close();
