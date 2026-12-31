// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// sm00Z's own texts in every language: the guided start, the settings, priorities and recordings pages, the flasher, the
// notice of a new version, and Recovery with the simulated radio, on a phone's width and a computer's. No key shows, nothing is wider than the page, and the texts are not the English ones.
//   node sm00z/qa/server.cjs . &      node sm00z/qa/languages.mjs [language...]
// FILE=codeplug.bin (the example one) adds the editor's pages that need a codeplug.
import { chromium } from "playwright";
import fs from "node:fs";
import { out } from "./out.mjs";

const only = process.argv.slice(2), read = (l) => JSON.parse(fs.readFileSync(new URL(`../texts/${l}.json`, import.meta.url)));
const langs = fs.readdirSync(new URL("../texts", import.meta.url)).map((f) => f.slice(0, -5)).filter((l) => l !== "en" && (!only.length || only.includes(l)));
const en = read("en"), browser = await chromium.launch({ args: ["--no-sandbox"] });
let bad = 0;
const one = async (l) => {
	const T = read(l), faults = [];
	for (const width of [360, 1280]) {
		const page = await browser.newPage({ viewport: { width, height: 1000 } });
		page.on("pageerror", (e) => faults.push(e.message));
		await page.route("**/sm00z-update*", (r) => r.fulfill({ json: { ready: true, on: true, version: "2.1", newer: "2.2", page: "https://example.org" } }));
		const look = async (what) => {
			const r = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, text: document.body.innerText,
				cut: [...document.querySelectorAll("button, summary")].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 2).map((e) => e.innerText.slice(0, 40)) }));
			if (r.over > 0) faults.push(`${what} ${width}: ${r.over} px too wide`);
			if (r.cut.length) faults.push(`${what} ${width}: cut: ${r.cut.join(" / ")}`);
			const key = r.text.match(/\b(first|flash|editor|report|news|rescue)\.[a-z_]+(\.[a-z_0-9]+)*\b|\*\*|\{\w+\}/);
			if (key) faults.push(`${what} ${width}: shows ${key[0]}`);
			await page.screenshot({ path: out(`lang-${l}-${what}-${width}.png`), fullPage: true });
			return r.text;
		};
		await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/${l}/codeplug/`, { waitUntil: "networkidle" });
		page.setDefaultTimeout(8000);
		await page.locator("dialog.whatsnew[open] button").last().click().catch(() => {});
		await page.getByRole("button", { name: T["first.button"], exact: true }).first().click();
		for (const w of ["keep", "paste", "search", "type", "weather"]) {
			await page.locator(`#first-way-${w} > summary`).click();
			if (!(await look(`first-${w}`)).includes(T[`first.way.${w}`])) faults.push(`first ${w}: title missing`);
		}
		await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/${l}/flash/`, { waitUntil: "networkidle" });
		await look("flash");
		await page.locator("dialog[open] button.btn-primary").last().click().catch(() => {});
		await look("tasks");
		await page.locator("button.choice").nth(1).click();		// Install
		await page.locator("button.choice", { hasText: "DM-32UV" }).first().click({ timeout: 2000 }).catch(() => {});
		const text = await look("install");
		if (!text.includes(T["page.unchecked"])) faults.push("doesn't say that the translation is unchecked");
		for (const k of ["flash.other.text"]) if (!text.includes(T[k]) || T[k] === en[k]) faults.push(`${k} not shown`);
		if (process.env.FILE && width > 700) {
			await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/${l}/codeplug/#sim-calls`, { waitUntil: "networkidle" });
			await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
			await page.locator(".ed-toolbar input[type=file]").setInputFiles(process.env.FILE);
			await page.locator('[data-tab="rListen"]').waitFor(); await page.waitForTimeout(600);
			for (const [tab, key] of [["rSound", "editor.rset.1"], ["rDisplay", "editor.rset.20"], ["rKeys", "editor.rset.sk1"], ["rListen", "editor.rset.40"], ["rAlerts", "editor.rset.4"], ["rScan", "editor.rset.51"], ["rPower", "editor.rset.60"], ["rLocation", "editor.rset.81"],
				["followed", "editor.follow.every"], ["priorities", "editor.prio.wait"], ["record", "editor.record.modes_help"], ["room", "editor.room.intro"], ["calls", "editor.calls.log_help"]]) {
				await page.locator(`[data-tab="${tab}"]`).click(); await page.waitForTimeout(150);
				if (tab === "calls") { await page.getByRole("button", { name: T["editor.calls.list_get"], exact: true }).click(); await page.getByRole("button", { name: T["editor.calls.play"], exact: true }).first().waitFor(); }
				if (!(await look(tab)).includes(T[key])) faults.push(`${tab}: ${key} not shown`);
			}
		}
		// Recovery: a backup, a check that finds nothing, and one that finds something
		const press = async (key) => { await page.getByRole("button", { name: T[`rescue.${key}`], exact: true }).first().click(); }, sees = (key) => page.getByText(T[`rescue.${key}`], { exact: true }).first().waitFor({ timeout: 40000 });
		await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/rescue/app/?lang=${l}#sim`, { waitUntil: "networkidle" });
		await sees("home.title"); if (!(await look("rescue-start")).includes(T["rescue.unchecked"])) faults.push("Recovery doesn't say that the translation is unchecked");
		await press("connect.title"); await look("rescue-connect"); await press("connect.ready"); await sees("radio.title"); await look("rescue-radio");
		await press("home.backup"); await sees("backup.done"); await look("rescue-backup"); await press("to_start");
		await page.evaluate(() => { const r = window.__sim.radio; r.q128.fill(0x22, 0x800000, 0x840000); r.q128[0x7C020] ^= 1; });
		await press("home.check"); await sees("pick.right"); await look("rescue-file"); await press("pick.start"); await sees("check.differs"); await look("rescue-differs");
		await press("check.restore"); await sees("restore.ready"); await look("rescue-ready"); await page.check("#sure"); await press("restore.go"); await sees("restore.done"); await look("rescue-done");
		await page.close();
	}
	bad += faults.length;
	console.log(faults.length ? `FAIL ${l}\n  ${faults.join("\n  ")}` : `ok   ${l}`);
};
for (let i = 0; i < langs.length; i += 4) await Promise.all(langs.slice(i, i + 4).map((l) => one(l).catch((e) => { bad++; console.log(`FAIL ${l}: ${e.message.split("\n")[0]}`); })));
await browser.close();
console.log(bad ? `LANGUAGES ${bad} faults` : "LANGUAGES ok");
process.exit(bad ? 1 : 0);
