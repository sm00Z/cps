// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// search.mjs <example codeplug.bin> [full codeplug.bin]: the search of the codeplug editor (static/js/editor/searchpart.js): every kind of line
// it finds opens its place and marks it, by mouse and by keys. QA_OUT: pictures
import { chromium } from "playwright";
const base = process.env.QA_BASE || "http://127.0.0.1:47325", browser = await chromium.launch({ args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
page.setDefaultTimeout(8000);
let failed = 0, n = 0;
const check = (what, ok, more = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${more}`}`); failed += !ok; };
page.on("pageerror", (e) => check("no page error", false, e.stack));
const shot = (name) => process.env.QA_OUT && page.screenshot({ path: `${process.env.QA_OUT}/${++n}-${name}.png` });
const open = async (file) => {
	await page.locator(".ed-toolbar input[type=file]").setInputFiles(file);
	await page.getByText(/^Opened/).first().waitFor();
	await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
};
await page.goto(`${base}/codeplug/index.html#sim-scanner`, { waitUntil: "networkidle" });
await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
await open(process.argv[2]);
const box = page.getByRole("combobox", { name: /Find anything/ }), lines = page.locator(".ed-found-line");
const at = () => page.locator('.ed-tabs [aria-selected="true"]').getAttribute("data-tab");
const m = await page.evaluate(async () => {
	const src = [...document.querySelectorAll("script[type=module]")].map((x) => x.src).find((x) => /editor\/app\.js/.test(x)), { S } = await import(src);
	const c = S.model.channels.at(-1), tg = S.model.contacts.find((x) => x.folder || x.trunk) ?? S.model.contacts[0];
	return { channel: c.name, zone: S.model.zones.at(-1).name, tg: tg.name, id: String(tg.id), system: S.model.systems[0]?.name, scan: S.model.scanLists?.[0]?.name };
});
// type, choose the line of a kind, then what must be shown
async function find(text, kind, name, tab, seen) {
	await box.fill(text);
	await lines.first().waitFor().catch(() => {});
	const line = page.locator(".ed-found > *").filter({ hasText: name });
	const i = await page.evaluate(([kind, name]) => {
		let k = "";
		return [...document.querySelectorAll(".ed-found > *")].findIndex((e) => { if (e.className === "ed-found-kind") k = e.textContent; return k === kind && e.querySelector(".ed-found-name")?.textContent === name; });
	}, [kind, name]);
	if (i < 0) return check(`"${text}": ${kind}, ${name}`, false, `not found: ${(await page.locator(".ed-found").innerText()).replace(/\n/g, " | ").slice(0, 300)}`);
	await page.locator(".ed-found > *").nth(i).click();
	await page.waitForTimeout(120);
	const now = await at(), here = await page.evaluate(() => { const e = document.querySelector(".ed-here"); if (!e) return null; const r = e.getBoundingClientRect(); return { text: e.innerText || e.textContent, in: r.top >= 0 && r.bottom <= innerHeight + 2 && r.height > 0 }; });
	check(`"${text}": ${kind}, ${name}`, now === tab && (seen === null || (here?.in && here.text.includes(seen))), `at ${now}, marked ${JSON.stringify(here)}`);
	check("  the list is closed and empty", await page.locator(".ed-found").isHidden() && await box.inputValue() === "");
}
await box.fill("wea");
await shot("list");
await find("weather alerts", "Settings and sections", "Weather alerts", "rAlerts", "Weather alerts");
await find("quiet weather", "Settings and sections", "Quiet weather channel", "rAlerts", "Quiet weather channel");
await find("squelch", "Settings and sections", "Default squelch", "rListen", "Default squelch");
await find("radio codes", "Settings and sections", "Your own radio codes", "rListen", "radio codes");
await shot("codes");
await find("speaker eq", "Settings and sections", "Speaker EQ", "rSound", "Speaker EQ");
await find("tones", "Pages", "Fire Tones", "fireTones", null);
await find("bandwidth", "Settings and sections", "Bandwidth kHz", "channels", "Bandwidth");
await find("priorities", "Pages", "Priorities", "priorities", null);
await find(m.channel.toLowerCase(), "Channels", m.channel, "channels", null);
check("  its row has the focus", await page.evaluate((x) => { const r = document.activeElement?.closest("tr"); return !!r && [...r.querySelectorAll("td")].some((c) => c.innerText.trim() === x); }, m.channel));
await shot("channel");
await find(m.zone, "Zones", m.zone, "zones", null);
await find(m.tg, "Talk groups", m.tg, "talkgroups", m.tg);
await find(m.id, "Talk groups", m.tg, "talkgroups", m.tg);
await shot("talkgroup");
if (m.system) await find(m.system, "Systems", m.system, "systems", m.system);
if (m.scan) await find(m.scan, "Scan lists", m.scan, "w2scan", null);
{	// a channel the page's own filter hides
	await page.locator('[data-tab="channels"]').click();
	await page.locator(".ed-filter").fill("zzzz");
	await find(m.channel, "Channels", m.channel, "channels", null);
	check("  the page's filter doesn't hide it", await page.locator(".ed-filter").inputValue() === "" && await page.evaluate((x) => document.activeElement?.closest("tr")?.innerText.includes(x), m.channel));
}
// keys
await page.keyboard.press("Control+k");
await page.keyboard.type("zones");
await page.keyboard.press("ArrowDown");
await page.keyboard.press("ArrowUp");
await page.keyboard.press("Enter");
await page.waitForTimeout(100);
check("Ctrl+K, arrows and Enter", await at() === "zones", await at());
await page.keyboard.press("Control+k");
await page.keyboard.type("xqxqxq");
check("nothing found says so", await page.getByText("Nothing found.").isVisible());
await page.keyboard.press("Escape");
check("Esc closes it", await page.locator(".ed-found").isHidden() && await box.inputValue() === "");
await page.evaluate(() => { for (const e of document.querySelectorAll('[data-tab]')) if (e.dataset.tab === "rSound") e.click(); });
check("nothing in the codeplug changed", await page.locator(".ed-state").getAttribute("class").then((x) => !/is-dirty/.test(x)));
for (const f of [process.argv[3]].filter(Boolean)) {
	await open(f);
	await page.waitForFunction(() => document.querySelector('[data-tab="channels"] .ed-count').textContent.length > 3);
	const ms = await page.evaluate(async () => { const i = document.querySelector(".ed-find"), t0 = performance.now(); i.focus(); i.value = "e"; i.dispatchEvent(new Event("input")); const first = performance.now() - t0, t1 = performance.now(); i.value = "en"; i.dispatchEvent(new Event("input")); return [first, performance.now() - t1].map(Math.round); });
	check(`a full codeplug: first letter ${ms[0]} ms, the next ${ms[1]} ms`, ms[0] < 1500 && ms[1] < 300);
}
await page.setViewportSize({ width: 700, height: 800 });
await box.fill("sq");
await shot("narrow");
check("a narrow window: the list fits", await page.evaluate(() => { const r = document.querySelector(".ed-found").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }));
console.log(failed ? `${failed} failed` : "all passed");
await browser.close();
process.exit(failed ? 1 : 0);
