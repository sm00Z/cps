// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// sm00Z: the radio's settings pages: the buttons' choices, the settings typed in (VFO scan range, fixed position), and that
// they are in the saved codeplug. node sm00z/qa/settings.mjs codeplug.bin <out prefix>
import { chromium } from "playwright";
import { join } from "node:path";
import { OUT } from "./out.mjs";
import { readFileSync } from "node:fs";
import { openFile } from "../../static/js/editor/files.js";
import { decode } from "../../static/js/codeplug/model.js";
import { wideOf } from "../../static/js/codeplug/radiosettings.js";
const [file, out = join(OUT, "settings")] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1300, height: 1100 }, acceptDownloads: true })).newPage();
const issues = [];
let failed = 0;
const check = (what, ok, more = "") => (console.log(`${ok ? "ok  " : "FAIL"} ${what} ${ok ? "" : more}`), ok || failed++);
page.setDefaultTimeout(8000);
page.on("pageerror", (e) => issues.push(e.message));
await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/`, { waitUntil: "networkidle" });
await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
await page.locator('input[type="file"]').first().setInputFiles(file);
await page.waitForTimeout(1500);
const tab = async (name) => {
	await page.click(`[data-tab="${name}"]`);
	await page.waitForTimeout(400);
};
await tab("rKeys");
const lists = await page.locator("select").evaluateAll((l) => l.map((s) => [...s.options].map((o) => o.text)));
const keys = lists.filter((l) => l.some((x) => x.startsWith("Default")) && l.includes("Nothing"));
check("eight button lists", keys.length === 8, String(keys.length));
check("none names something the radio doesn't do", !keys.flat().some((x) => /Power|Emergency|Call back|Tone burst|WIRES|editor\./i.test(x)), keys.flat().join());
console.log(keys.map((k) => k[0]).join(" / "));
await page.screenshot({ path: `${out}-keys.png`, fullPage: true });
await page.locator("#rs-72").selectOption("800");
await tab("rLocation");
await page.locator("#rs-83").fill("39.7392"), await page.locator("#rs-83").blur();
await page.locator("#rs-85").fill("999"), await page.locator("#rs-85").blur();
check("a wrong longitude is refused", (await page.locator("main").innerText()).includes("Between -180 and 180"));
await page.locator("#rs-85").fill("-104.9903"), await page.locator("#rs-85").blur();
await page.screenshot({ path: `${out}-location.png`, fullPage: true });
for (const name of ["rDisplay", "rSound", "rListen", "rAlerts", "rScan", "rPower"]) await tab(name).then(() => page.screenshot({ path: `${out}-${name}.png`, fullPage: true }), () => console.log("no page", name));
await page.locator("summary", { hasText: "Save" }).click();
const [d] = await Promise.all([page.waitForEvent("download"), page.locator(".ed-menu-list > *").first().click()]);
const m = await openFile(d.suggestedFilename(), new Uint8Array(readFileSync(await d.path())));
const set = (m.model ?? decode(m.image ?? m)).general.radioSettings;
check("saved in the codeplug", set[72] === 800 && wideOf(set, 83) === 397392000 && wideOf(set, 85) === -1049903000, JSON.stringify(set));
check("no page errors", issues.length === 0, issues.join("; "));
await browser.close();
process.exit(failed ? 1 : 0);
