// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The Android app in every language, on a narrow phone and with its simulated radio: its own pages, the editor's lists, sheets
// and forms, the recordings, an update of the firmware, and Recovery. Every page is in the language, no key shows, nothing
// is wider than the screen or cut off, and the links stay in the language.
//   node sm00z/qa/server.cjs . &      node sm00z/qa/phonelang.mjs codeplug.bin [language...]
// "marked" for a language: English with every text of the catalogs between ⟦ ⟧, and what stands outside is listed: it has no key.
import { chromium } from "playwright";
import fs from "node:fs";
import { out } from "./out.mjs";
import { appSide } from "./appside.mjs";

const [file, ...only] = process.argv.slice(2), root = new URL("../../", import.meta.url), base = (process.env.QA_BASE || "http://127.0.0.1:47325");
const texts = (l) => JSON.parse(fs.readFileSync(new URL(`sm00z/texts/${l}.json`, root))), en = texts("en");
const catalog = (path) => JSON.parse(/id="i18n">([\s\S]*?)<\/script>/.exec(fs.readFileSync(new URL(path, root), "utf8"))[1]);
const langs = only.length ? only : fs.readdirSync(new URL("sm00z/texts", root)).map((f) => f.slice(0, -5)).filter((l) => l !== "en");
const browser = await chromium.launch({ args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
let bad = 0;

async function walk(l) {
	const marked = l === "marked", dir = marked ? "" : `${l}/`, faults = [], found = new Map();
	const mark = (s) => (marked ? `⟦${s}⟧` : s);
	const T = { ...en, ...catalog(`${dir}codeplug/index.html`), ...catalog(`${dir}flash/index.html`), ...(marked ? {} : texts(l)) };
	const t = (key, fmt = {}) => mark(T[key]).replace(/\{(\w+)\}/g, (_, k) => fmt[k] ?? `{${k}}`);
	const ctx = await browser.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true }), page = await ctx.newPage();
	page.setDefaultTimeout(12000);
	page.on("pageerror", (e) => faults.push(e.message));
	page.on("console", (m) => { if (m.type() === "error" && !/\/licenses\//.test(m.location().url)) faults.push(`${m.text()} ${m.location().url}`); });
	for (const f of ["qaFrame", "qaBusy", "qaSaved"]) await page.exposeFunction(f, () => {});
	await page.addInitScript(appSide);
	await page.addInitScript((x) => { if (!sessionStorage.getItem("qaPhone")) sessionStorage.setItem("qaPhone", x); }, marked ? "en" : l);
	if (marked) {
		const all = (json) => JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(json)).map(([k, v]) => [k, `⟦${v}⟧`]))).replace(/<\//g, "<\\/");
		await page.route((u) => u.pathname.endsWith(".html"), async (r) => {
			let s = await (await r.fetch()).text();
			s = s.replace(/(id="i18n">)([\s\S]*?)(<\/script>)/, (_, a, b, c) => a + all(b) + c)
				.replace(/(<(\w+)[^<>]*\sdata-t="[^"]+"[^<>]*>)([\s\S]*?)(<\/\2>)/g, "$1⟦$3⟧$4").replace(/(data-t-label="[^"]+" aria-label=")([^"]*)/g, "$1⟦$2⟧");
			return r.fulfill({ contentType: "text/html", body: s });
		});
		await page.route("**/rescue/app/texts/*.json", async (r) => r.fulfill({ contentType: "application/json", body: all(await (await r.fetch()).text()) }));
	}
	let n = 0;
	const look = async (what) => {
		await page.waitForTimeout(120);
		const r = await page.evaluate(() => {
			const seen = (e) => e.offsetParent && e.getClientRects().length, top = [...document.querySelectorAll("dialog[open]")].at(-1), out = [], roots = top ? [top] : [document.body];
			const add = (s) => {
				let d = 0, rest = "";
				for (const c of s) { if (c === "⟦") d++; else if (c === "⟧") d--; else if (!d) rest += c; }
				if (/[A-Za-z]{3}/.test(rest)) out.push(rest.trim().replace(/\s+/g, " "));
			};
			for (const x of roots) for (const e of x.querySelectorAll("*")) {
				if (!seen(e) || e.closest("script, .site-header, footer, #log, .log, pre")) continue;
				for (const c of e.childNodes) if (c.nodeType === 3) add(c.data);
				for (const a of ["title", "aria-label", "placeholder"]) if (e.hasAttribute(a)) add(e.getAttribute(a));
			}
			return { out, text: (top || document.body).innerText, over: document.documentElement.scrollWidth - innerWidth,
				cut: [...document.querySelectorAll("button, .app-nav span, .app-title, summary, select")].filter((e) => seen(e) && e.tagName !== "SELECT" && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== "inline" || (seen(e) && e.classList.contains("app-title") && e.scrollHeight > e.clientHeight + 2)).map((e) => e.innerText.slice(0, 40)) };
		});
		if (r.over > 1) faults.push(`${what}: ${r.over} px too wide`);
		if (r.cut.length) faults.push(`${what}: cut: ${[...new Set(r.cut)].join(" / ")}`);
		const key = r.text.match(/\b(app|first|flash|editor|report|news|rescue|android)\.[a-z_]+(\.[a-z_0-9]+)*\b|\*\*|\{\w+\}/);
		if (key && !/^app\.sm00z/.test(key[0])) faults.push(`${what}: shows ${key[0]}`);
		if (marked) for (const x of r.out) if (!found.has(x)) found.set(x, what);
		await page.screenshot({ path: out(`app-${l}-${String(++n).padStart(2, "0")}-${what}.png`) });
		return r.text;
	};
	const has = (text, key, what, fmt) => { if (!text.replace(/\s+/g, " ").includes(t(key, fmt).replace(/\*\*/g, "").replace(/\s+/g, " "))) faults.push(`${what}: ${key} not shown`); };
	const tap = async (key, fmt) => { await page.getByRole("button", { name: t(key, fmt), exact: true }).filter({ visible: true }).last().click(); };
	const tapText = (key) => page.locator("dialog[open] button").filter({ hasText: t(key) }).first().click();
	const sees = (key, fmt) => page.getByText(t(key, fmt)).filter({ visible: true }).first().waitFor({ timeout: 40000 });
	const back = async () => { await page.evaluate(() => window.__appBack()); await page.waitForTimeout(120); };
	const go = async (path) => {	// (a new #… alone loads nothing: loaded again)
		const same = page.url().split("#")[0] === `${base}/${path}`.split("#")[0];
		await page.goto(`${base}/${path}`, { waitUntil: "networkidle" });
		if (same) await page.reload({ waitUntil: "networkidle" });
	};
	const inside = async (path) => { const at = new URL(page.url()).pathname; if (at !== `/${path}`) faults.push(`a link left the language: ${at}`); };
	const step = async (name, fn) => { try { await fn(); } catch (e) { faults.push(`${name}: ${e.message.split("\n").slice(0, 4).join(" ").slice(0, 330)}`); await page.screenshot({ path: out(`app-${l}-FAIL-${name}.png`) }).catch(() => {}); } };

	await step("start pages", async () => {
		await go(`${dir}phone/index.html`);
		await page.evaluate(() => { window.__qa.update({ ask: true }); window.__qa.plug(""); });
		has(await look("home"), "app.upd.may", "home");
		await page.evaluate(() => { window.__qa.update({ ask: false, newer: "2.2" }); window.__qa.plug("USB2.0-Serial"); });
		has(await look("home-cable"), "app.home.radio_on", "home");
		await page.locator(".app-nav a[data-place=radio]").click(); await page.waitForLoadState("networkidle"); await inside(`${dir}phone/radio.html`);
		has(await look("radio"), "app.radio.recovery_text", "radio");
		await page.locator(".app-nav a[data-place=more]").click(); await page.waitForLoadState("networkidle"); await inside(`${dir}phone/more.html`);
		await look("more"); await page.locator("#language").scrollIntoViewIfNeeded(); has(await look("more-language"), "app.more.about_text", "more"); await page.locator("#files").scrollIntoViewIfNeeded(); await look("more-end");
		for (const s of [{ step: "downloading", percent: 40 }, { step: "", withdrawn: true, newer: "", checked: 1766600000000 }, { withdrawn: false, checked: 0, error: "network" }, { error: "file", on: true }]) { await page.evaluate((x) => window.__qa.update(x), s); await look("more-update"); }
		await page.locator('a[href="new.html"]').click(); await page.locator("#news h3").first().waitFor(); await inside(`${dir}phone/new.html`); await look("new"); await go(`${dir}phone/more.html`);
		await page.locator('a[href="projects.html"]').click(); await page.waitForLoadState("networkidle"); await inside(`${dir}phone/projects.html`); await look("projects");
		await go(`${dir}phone/licenses.html`); await look("licenses");
	});
	// the language chosen on the More page
	if (!marked) await step("choice", async () => {
		await go(`${dir}phone/more.html`);
		await page.locator("#language").selectOption("en"); await page.waitForURL(`${base}/phone/more.html`); await page.locator(".app-nav").waitFor();
		if (!(await page.locator("body").innerText()).includes(en["app.more.about_text"])) faults.push("English was not shown when chosen");
		await page.locator("#language").selectOption(l); await page.waitForURL(`${base}/${l}/phone/more.html`); await page.locator(".app-nav").waitFor();
		await page.locator("#language").selectOption(""); await page.waitForTimeout(300); await inside(`${dir}phone/more.html`);
	});
	await step("editor", async () => {
		await go(`${dir}codeplug/index.html`);
		await page.locator(".ed-toolbar input[type=file]").setInputFiles(file); await page.waitForTimeout(500);
		await page.locator(".app-nav a[data-place=codeplug]").click(); await look("menu");
		const open = async (tab) => { await page.locator(".app-nav a[data-place=codeplug]").click(); await page.locator(`.ed-tabs [data-tab="${tab}"]`).click(); await page.waitForTimeout(120); };
		for (const tab of await page.locator(".ed-tabs [data-tab]:visible").evaluateAll((x) => x.map((e) => e.dataset.tab))) { await open(tab); await look(tab); }
		await open("channels"); await page.locator(".app-chip-btn").last().click(); await look("zone-sheet"); await back();
		await page.locator(".rows .row-main").first().click(); await look("channel-form"); await page.locator("#f-zones").click(); await look("in-zones"); await back();
		await page.locator("dialog[open] input[type=text]").first().fill("X"); await back(); has(await look("leave"), "editor.phone.leave", "leave"); await tap("editor.phone.drop");
		await page.getByRole("button", { name: t("app.nav.more"), exact: true }).click(); await look("sheet"); await tapText("editor.phone.several"); await page.locator(".rows .row-main").first().click(); await look("choosing"); await back();
		await open("zones"); await page.locator(".rows .row-main").first().click(); await look("zone-form"); await page.locator(".app-member").first().click(); await look("member"); await back(); await back();
		await open("talkgroups"); await page.locator(".row-prio").first().click(); await look("priority"); await back();
		await page.locator(".rows .row-main").first().click(); await look("tg-form"); await back();
		await page.locator(".app-chip-btn").first().click(); await look("tg-groups"); await back(); if (await page.locator(".app-line").count()) { await page.locator(".app-line").click(); await look("tg-systems"); await back(); }
		await page.getByRole("button", { name: t("app.nav.more"), exact: true }).click(); await look("tg-sheet"); await tapText("editor.phone.several"); await page.locator(".rows .row-main").first().click(); await look("tg-choosing"); await tap("editor.phone.record"); await look("tg-record"); await back(); await back();
	});
	await step("recordings", async () => {
		await go(`${dir}codeplug/index.html#sim-calls`); has(await look("calls-start"), "editor.phone.calls_intro", "recordings");
		await tap("editor.calls.list_get"); await page.locator(".phone-calls .row").first().waitFor(); await look("calls");
		await page.locator(".phone-calls .row-main").first().click(); await page.locator(".calls-card").waitFor(); await look("player");
		await page.getByRole("button", { name: t("app.nav.more"), exact: true }).click(); await look("calls-sheet"); await back();
		await tap("editor.calls.log"); await tap("editor.calls.log_get"); await page.locator(".phone-calls .row").first().waitFor(); await look("log");
	});
	await step("update", async () => {
		await go(`${dir}flash/index.html`); await look("flash");
		await page.locator("#beta-notice[open] button").last().click().catch(() => {}); await look("flash-tasks");
		await go(`${dir}flash/index.html#sim=dm32&update`); await look("update");
		await page.locator("dialog[open] button.btn-primary").last().click({ timeout: 1500 }).catch(() => {});
		for (let k = 0; k < 9; k++) {
			await look(`update-${k}`);
			const next = page.locator(".nav-forward button.btn-primary:visible, #flasher button.btn-primary:visible, dialog[open] button.btn-primary").last();
			await page.waitForFunction(() => [...document.querySelectorAll(".nav-forward button.btn-primary, #flasher button.btn-primary, dialog[open] button.btn-primary")].some((b) => b.offsetParent && !b.disabled), null, { timeout: 5000 }).catch(() => {});
			if (!await next.count()) break;
			await next.click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(300);
		}
	});
	await step("recovery", async () => {
		await go("rescue/app/index.html#sim"); await sees("rescue.home.backup"); has(await look("rescue"), "rescue.app.lead", "recovery");
		await tap("rescue.home.backup"); await look("rescue-connect"); await tap("rescue.connect.ready"); await sees("rescue.app.job_backup_go"); await look("rescue-job"); await tap("rescue.app.job_backup_go");
		await sees("rescue.backup.done"); has(await look("rescue-done"), "rescue.app.practice_changed", "recovery"); await tap("rescue.to_start");
		await look("rescue-home"); await tap("rescue.home.restore"); await page.waitForTimeout(400); await look("rescue-restore");
		await page.locator(".app-nav a[data-place=home]").click(); await page.waitForLoadState("networkidle"); await inside(`${dir}phone/index.html`);
	});
	await ctx.close();
	bad += faults.length;
	console.log(faults.length ? `FAIL ${l}\n  ${[...new Set(faults)].join("\n  ")}` : `ok   ${l} (${n} pictures)`);
	if (marked) for (const [x, where] of found) console.log(`${where}\t${x.slice(0, 260)}`);
}
for (let i = 0; i < langs.length; i += 6) await Promise.all(langs.slice(i, i + 6).map(walk));
await browser.close();
console.log(bad ? `APP LANGUAGES ${bad} faults` : "APP LANGUAGES ok");
process.exit(bad ? 1 : 0);
