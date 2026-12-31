// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The debugging log on the Recordings page: there with a radio whose firmware keeps one, saved as text, cleared; its setting on
// Listening; nothing of it with the ready-made firmware. On a computer and in the phone app's pages
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { SM00Z_FEATURES } from "../../static/js/editor/firmwarefeatures.js";
import { out } from "./out.mjs";
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
let failed = 0;
const check = (name, ok) => { console.log((ok ? "ok   " : "FAIL ") + name); if (!ok) failed++; };
const issues = [];
const FEATS = "FM,DMR,P25,P25_TRUNK,CALL_RECORD,KEY_ASSIGN,SIG_TONES";
const opened = async (feats) => {
	const page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true })).newPage();
	page.setDefaultTimeout(8000);
	page.on("pageerror", (e) => issues.push(e.message)); page.on("console", (m) => { if (m.type() === "error") issues.push(m.text().slice(0, 200)); });
	await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/#sim-calls${feats ? `&features=${feats}` : ""}`, { waitUntil: "networkidle" });
	await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
	await page.locator("input[type=file]").first().setInputFiles(process.argv[2]);
	await page.waitForTimeout(1500);
	return page;
};
const click = async (page, name) => { await page.getByRole("button", { name, exact: true }).first().click(); await page.waitForTimeout(500); };

let page = await opened(`${FEATS},TRACE_LOG`);
await page.click('[data-tab="calls"]');
const own = SM00Z_FEATURES.includes("TRACE_LOG");	// (a test build of our own)
check(`before a radio is read: ${own ? "" : "not "}shown`, (await page.getByText("Debugging log", { exact: true }).count() > 0) === own);
await click(page, "Get the list from the radio");
check("with a radio that keeps one: shown", await page.getByRole("heading", { name: "Debugging log" }).count() === 1);
await page.getByRole("heading", { name: "Debugging log" }).scrollIntoViewIfNeeded();
await page.screenshot({ path: out("trace-1.png") });
const [d] = await Promise.all([page.waitForEvent("download"), click(page, "Save the debugging log")]);
const text = readFileSync(await d.path(), "utf8"), lines = text.split("\r\n").filter((l) => /^\d{4}-/.test(l));
check(`saved as ${d.suggestedFilename()}`, /^Debugging log \d{4}-\d\d-\d\d \d\d\.\d\d\.txt$/.test(d.suggestedFilename()));
check(`its ${lines.length} lines, in order and in words`, lines.length === 90 && lines.every((l, i) => !i || l.slice(0, 23) >= lines[i - 1].slice(0, 23)) && / block 00 00 [0-9A-F]{20} nac 293 call group 1001 from 1000 on 1-7/.test(text)
	&& text.includes("tune 155.010000 group 1001") && text.includes("left group 1001: over") && text.includes("voice channel LDU x40 since 20") && text.includes("count 1200 blocks read, 3 damaged"));
if (failed) console.log(text.slice(0, 900));
await click(page, "Clear the debugging log");
await page.locator("dialog[open]").getByRole("button", { name: "Clear", exact: true }).click(); await page.waitForTimeout(500);
await click(page, "Save the debugging log");
check("cleared: nothing to save, and it says so", await page.getByText(/The debugging log is empty\. Turn it on first/).count() > 0);
await page.click('[data-tab="rListen"]'); await page.waitForTimeout(400);
check("its setting on Listening", await page.locator("#rs-99 option").allTextContents().then((o) => o.length === 3));

page = await opened(FEATS);
await page.click('[data-tab="calls"]'); await click(page, "Get the list from the radio");
check("a radio without one: not shown", await page.getByText("Debugging log", { exact: true }).count() === 0);
await page.click('[data-tab="rListen"]'); await page.waitForTimeout(400);
check("  nor its setting", await page.locator("#rs-99").count() === 0);
check(`nothing went wrong on the page ${issues.join("; ")}`, !issues.length);
await browser.close();
process.exit(failed ? 1 : 0);
