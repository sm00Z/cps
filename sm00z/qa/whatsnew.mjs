// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The What's New window: each way out of it leaves it closed, also on the page its links open, and on the next visit. The
// menu opens it again, on every page. The Android app's page: once after an installation, then from More
import { chromium } from "playwright";
import { appSide } from "./appside.mjs";
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
let fails = 0;
const check = (what, ok) => { console.log(ok ? "ok  " : "FAIL", what); if (!ok) fails++; };
const { releases } = JSON.parse((await import("node:fs")).readFileSync(new URL("../../data/changes.json", import.meta.url)));
const newest = releases[0].en.groups.length, tour = releases.find((r) => r.tour).en.groups.length;
const at = `${process.env.QA_BASE || "http://127.0.0.1:47325"}/`;
for (const start of ["index.html", "codeplug/index.html", "es/index.html"]) {
	for (const [name, sel, goes] of [["Update the Radio", ".wn-foot a.btn", "flash/"], ["How to update", ".wn-foot a:not(.btn)", "index.html"],
		["Got It", ".wn-foot button", null], ["×", ".wn-x", null], ["Escape", null, null]]) {
		const ctx = await browser.newContext(), page = await ctx.newPage();
		await page.goto(at + start, { waitUntil: "networkidle" });
		const open = () => page.locator("dialog.whatsnew[open]").count();
		if (await open() !== 1) { check(`${start}: the window opens`, false); await ctx.close(); continue; }
		if (name === "Got It") check(`${start}: no "null" in it`, !/\bnull\b/.test(await page.locator("dialog.whatsnew").innerText()));
		if (sel) await page.click(`dialog.whatsnew ${sel}`); else await page.keyboard.press("Escape");
		await page.waitForTimeout(300); await page.waitForLoadState("networkidle"); await page.waitForTimeout(300);
		check(`${start}, ${name}: closed${goes ? `, on ${goes}` : ""}`, await open() === 0 && (!goes || page.url().includes(goes)));
		await page.reload({ waitUntil: "networkidle" });
		check(`${start}, ${name}: stays closed`, await open() === 0);
		await ctx.close();
	}
}
// A first visit shows everything it can do, a visit after an update what changed; each has a button to the other
for (const [start, old, parts] of [["index.html", null, tour], ["index.html", "sm00Z-3.6.9", newest], ["de/index.html", null, tour], ["codeplug/index.html", "sm00Z-3.6.9", newest]]) {
	const page = await (await browser.newContext()).newPage(), n = () => page.locator("dialog.whatsnew[open] .wn-cols section").count(), title = () => page.locator("#wn-title").innerText();
	if (old) await page.addInitScript((v) => { if (!localStorage.getItem("sm00z-whatsnew")) localStorage.setItem("sm00z-whatsnew", v); }, old);
	const name = `${start}, ${old ? "after an update" : "first visit"}`;
	await page.goto(at + start, { waitUntil: "networkidle" });
	check(`${name}: the right list, under the newest version's name`, await n() === parts && (await title()).includes(releases[0].firmware));
	await page.click(".wn-swap");
	check(`${name}: the button shows the other list`, await n() === (parts === tour ? newest : tour) && await page.locator("dialog.whatsnew").count() === 1);
	await page.click(".wn-swap");
	check(`${name}: and back`, await n() === parts);
	await page.click(".wn-foot button"); await page.reload({ waitUntil: "networkidle" });
	check(`${name}: closed for good`, await page.locator("dialog.whatsnew").count() === 0);
	await page.click(".site-nav .nav-new"); await page.waitForSelector("dialog.whatsnew[open]");
	check(`${name}: the menu opens the changes`, await n() === newest);
	await page.context().close();
}
for (const start of ["flash/index.html", "es/flash/index.html"]) {
	const page = await (await browser.newContext()).newPage();
	await page.goto(at + start, { waitUntil: "networkidle" });
	check(`${start}: only the flasher's own notice`, await page.locator("dialog[open]").count() === 1 && await page.locator("dialog.beta-notice[open]").count() === 1);
	await page.click("dialog.beta-notice .confirm-actions button");
	check(`${start}: the flasher is free`, await page.locator("dialog[open]").count() === 0);
}
for (const [start, stays] of [["index.html", true], ["flash/index.html", true], ["codeplug/index.html", true], ["guides/index.html", false], ["ru/codeplug/index.html", true]]) {
	const page = await (await browser.newContext({ viewport: { width: 1200, height: 800 } })).newPage(), open = () => page.locator("dialog.whatsnew[open]").count();
	await page.goto(at + "index.html"); await page.waitForSelector("dialog.whatsnew[open]"); await page.keyboard.press("Escape");
	await page.goto(at + start, { waitUntil: "networkidle" });
	for (const b of await page.locator("dialog.beta-notice[open] .confirm-actions button").all()) await b.click();
	check(`${start}: not by itself again`, await open() === 0);
	await page.click(".site-nav .nav-new"); await page.waitForSelector("dialog.whatsnew[open]");
	check(`${start}: the menu opens it${stays ? " in place" : " on Home"}, at its top`, (page.url() === at + start) === stays && await page.locator("dialog.whatsnew").evaluate((d) => d.scrollTop === 0));
	await page.context().close();
}
await Promise.all(["", "es/", "pt/", "fr/", "it/", "de/", "pl/", "ru/", "sr/", "el/", "fil/", "ms/"].map(async (l) => {
	const page = await (await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true })).newPage(), errors = [];
	page.on("pageerror", (e) => errors.push(e.message));
	for (const f of ["qaFrame", "qaBusy", "qaSaved"]) await page.exposeFunction(f, () => {});
	await page.addInitScript(() => sessionStorage.setItem("qaNews", "1")); await page.addInitScript(appSide);
	const name = `app ${l || "en/"}`;
	await page.goto(`${at}${l}phone/index.html`); await page.waitForURL(/new\.html#first$/); await page.locator("#news h3").first().waitFor();
	check(`${name}: opens on the first start, whole, none too wide`, await page.locator("#news section").count() === tour && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
	await page.click("#swap");
	check(`${name}: its button shows the changes, none too wide`, await page.locator("#news section").count() === newest && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
	await page.click("#ok"); await page.waitForURL(/phone\/index\.html$/); await page.waitForTimeout(500);
	check(`${name}: Got It leads home, and it stays there`, /phone\/index\.html$/.test(page.url()));
	await page.goto(`${at}${l}phone/more.html`); await page.click('a[href="new.html"]'); await page.locator("#news h3").first().waitFor();
	await page.evaluate(() => window.__appBack()); await page.waitForURL(/more\.html$/);
	check(`${name}: More opens it, Back leads to More`, !errors.length);
	await page.context().close();
}));
await browser.close();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
