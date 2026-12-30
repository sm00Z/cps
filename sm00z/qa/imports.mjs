// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// imports.mjs <example codeplug.bin>: the EZ Importer's page (categories, a DMR trunked system's site, numbers and control channels, what is
// refused and why) and CHIRP files opened and saved, by the pages of sm00z/qa/pages. QA_OUT: pictures
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const base = process.env.QA_BASE || "http://127.0.0.1:47325", browser = await chromium.launch({ args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1360, height: 1000 } })).newPage();
page.setDefaultTimeout(8000);
let failed = 0, n = 0;
const check = (what, ok, more = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${more}`}`); failed += !ok; };
page.on("pageerror", (e) => check("no page error", false, e.stack));
const shot = (name) => process.env.QA_OUT && page.screenshot({ path: `${process.env.QA_OUT}/${++n}-${name}.png` });
const here = new URL("./pages/", import.meta.url), text = (f) => readFileSync(new URL(f, here), "utf8");
const input = page.locator(".ed-toolbar input[type=file]");
await page.goto(`${base}/codeplug/index.html#sim-scanner`, { waitUntil: "networkidle" });
await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
await input.setInputFiles(process.argv[2]);
await page.getByText(/^Opened/).first().waitFor();
await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
const model = (fn, arg) => page.evaluate(async ([fn, arg]) => {
	const src = [...document.querySelectorAll("script[type=module]")].map((x) => x.src).find((x) => /editor\/app\.js/.test(x)), { S } = await import(src);
	return new Function("m", "arg", `return ${fn}`)(S.model, arg);
}, [fn, arg]);
const counts = () => model("[m.channels.length, m.zones.length, m.systems.length]");
const dlg = page.locator("dialog[open]"), go = dlg.getByRole("button", { name: "Import", exact: true });
async function start(tab = "systems") {
	await page.locator(`.ed-tabs [data-tab="${tab}"]`).click();
	await page.getByRole("button", { name: /Import from RadioReference/ }).click();
}
const paste = (f) => dlg.locator("textarea").fill(text(f));
const said = () => page.locator(".ed-messages, [role=status], .notice").allInnerTexts().then((x) => x.join(" | "));

let was = await counts();
// DMR systems the radio can't follow: plain channels
await start(); await paste("linked.txt");
check("linked Capacity Plus: says what comes in instead", /can’t follow/.test(await dlg.innerText()) && /linked sites/.test(await dlg.innerText()) && /makes 3 channels/.test(await dlg.innerText()), await dlg.innerText());
await shot("linked");
await dlg.locator("#rr-hear").selectOption("list");
check("  only its talk groups: asks for the color code", /Choose the system’s color code/.test(await dlg.innerText()));
await go.click();
check("  and Import waits", await dlg.count() === 1 && String(await counts()) === String(was));
await dlg.locator("#rr-cc").selectOption("5");
await dlg.locator("#rr-site").selectOption("0");
check("  two channels for each of the site's frequencies", /makes 4 channels/.test(await dlg.innerText()));
await shot("linked-list");
await dlg.locator("#rr-site").selectOption("");
await dlg.locator("#rr-hear").selectOption("all");
await go.click();
await dlg.waitFor({ state: "detached" }).catch(() => {});
let plain = await counts();
check("  three channels, two zones, no trunked system", plain[0] === was[0] + 3 && plain[1] === was[1] + 2 && plain[2] === was[2], String(plain));
check("  they hear everything", await model("m.channels.slice(-3).every((c) => c.hearAll && c.rxOnly && !c.kind)"));
await page.locator('.ed-tabs [data-tab="channels"]').click();
await page.getByRole("row", { name: /461\.4875/ }).first().getByRole("button", { name: "Edit" }).click();
await dlg.waitFor();
const hears = dlg.getByLabel("Hear everything");
check("  the channel's form shows it", await hears.isChecked());
await hears.scrollIntoViewIfNeeded(); await shot("channel-form");
await page.keyboard.press("Escape"); await dlg.waitFor({ state: "detached" }).catch(() => {});
await start(); await paste("xpt.txt");
check("Hytera XPT: the same", /Hytera XPT/.test(await dlg.innerText()) && /makes 2 channels/.test(await dlg.innerText()));
await dlg.locator("#rr-hear").selectOption("list");
check("  its talk groups alone: a warning", /safer choice/.test(await dlg.innerText()));
await page.keyboard.press("Escape"); await dlg.waitFor({ state: "detached" }).catch(() => {});
was = await counts();
await start();
// A P25 page: categories
await paste("p25-cards.txt");
const cats = dlg.locator(".w2-rr-cat-list input");
check("P25: three categories, each with its count", (await dlg.locator(".w2-rr-cat-list label").allInnerTexts()).map((x) => x.trim()).join() === "Cedar Fire (2),Harbor Police (1),Mesa Schools (1)", String(await dlg.locator(".w2-rr-cat-list label").allInnerTexts()));
await dlg.getByRole("button", { name: "None", exact: true }).click();
check("  None", await dlg.locator(".w2-rr-cat-list input:checked").count() === 0);
await cats.nth(2).check();
check("  the preview counts what's ticked", /Talk ?groups: 1, in 1 /i.test(await dlg.innerText()), await dlg.innerText());
await shot("p25-categories");
await go.click();
await dlg.waitFor({ state: "detached" }).catch(() => {});
let now = await counts();
check("  only that one came in", now[0] === was[0] + 1 && now[1] === was[1] + 1 && now[2] === was[2] + 1, String(now));
// DMR: two sites
await start(); await paste("t3.txt");
check("Tier III: sites to choose from", (await dlg.locator("#rr-site option").allInnerTexts()).join() === "Site 1 · East,Site 2 · Central", String(await dlg.locator("#rr-site option").allInnerTexts()));
await dlg.locator("#rr-site").selectOption("1");
check("  the site's frequencies, one of them the control channel", (await dlg.locator(".rr-dmr-rows tbody tr").allInnerTexts()).map((x) => x.trim()).join() === "461.050,461.425,461.875" && await dlg.locator(".rr-dmr-rows input:checked").count() === 1, String(await dlg.locator(".rr-dmr-rows tbody tr").allInnerTexts()));
await dlg.locator(".rr-dmr-rows input[type=checkbox]").nth(1).uncheck();
check("  without a control channel: says so", /Mark at least one control channel/.test(await dlg.innerText()));
await go.click();
check("  and Import waits", await dlg.count() === 1);
await dlg.locator(".rr-dmr-rows input[type=checkbox]").nth(1).check();
await dlg.locator(".rr-dmr-rows input[type=number]").nth(0).fill("7");
await dlg.locator("#rr-cc").selectOption("4");
await shot("tier3");
await go.click();
await dlg.waitFor({ state: "detached" }).catch(() => {});
const sys = () => model("(({ name, tx, fields, entries }) => [name, tx, fields.colorCode, fields.learnSystem, fields.capacityPlus, entries.map((e) => [e.rxHz, e.chan, e.control, e.cc])])(m.systems.at(-1))");
check("  as chosen", JSON.stringify(await sys()) === JSON.stringify(["Cedar Public 2", false, 4, true, false, [[461425000, 0, true, 4], [461050000, 7, false, 4]]]), JSON.stringify(await sys()));
await start(); await paste("capplus.txt");
check("Capacity Plus: numbers from the page, no control column", (await dlg.locator(".rr-dmr-rows input[type=number]").evaluateAll((e) => e.map((x) => x.value))).join() === "1,2,3" && await dlg.locator(".rr-dmr-rows input[type=checkbox]").count() === 0);
await shot("capacity-plus");
await go.click();
await dlg.waitFor({ state: "detached" }).catch(() => {});
check("  as the page says", (await sys())[4] === true && (await sys())[5].length === 3);
now = await counts();
check("no problem in the codeplug that wasn't there", await page.locator(".ed-err:visible").count() === 0);
// written to the connected radio and read back is connected.mjs' work; here: every page of a new system opens
await page.locator('.ed-tabs [data-tab="systems"]').click();
await page.getByText("Harbor Mall").first().waitFor();
// a control channel whose number isn't known (0): its system's form opens and closes with nothing to complain about
await page.getByRole("row", { name: /Cedar Public 2/ }).getByRole("button", { name: "Edit" }).click();
await dlg.waitFor();
await dlg.locator("details").evaluateAll((l) => l.forEach((d) => (d.open = true)));
await shot("system-form");
await dlg.getByRole("button", { name: /^(OK|Save|Done|Apply)$/ }).click();
await page.waitForTimeout(200);
check("  its form closes without a complaint", await dlg.count() === 0, (await dlg.allInnerTexts()).join().slice(0, 1500));
await shot("systems");
// a county's table: its headings
await start("talkgroups"); await paste("county.txt");
check("a county's table: its headings to choose", await cats.count() === 2);
await page.keyboard.press("Escape");
// CHIRP
await input.setInputFiles({ name: "Harbor list.csv", mimeType: "text/csv", buffer: Buffer.from(text("chirp.csv")) });
await page.getByText(/receive only: channels 5, zones 1\./).first().waitFor().catch(async () => check("CHIRP: opened", false, (await page.locator("body").innerText()).slice(0, 900)));
await shot("chirp");
check("CHIRP: what was left out is told", /mode this radio can.t receive \(SSB, CW…\): 1/.test(await dlg.innerText()) && /cut to 16 characters: 1/.test(await dlg.innerText()));
await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
const after = await counts();
check("  added, nothing replaced", after[0] === now[0] + 5 && after[1] === now[1] + 1 && after[2] === now[2]);
await page.locator(".ed-menu > summary").first().click();
const [file] = await Promise.all([page.waitForEvent("download"), page.getByText("CHIRP channel list (.csv)").click()]);
const saved = readFileSync(await file.path(), "utf8");
check("  saved as CHIRP's file", /^Location,Name,Frequency/.test(saved) && /Pine Tower,123\.450000,off/.test(saved) && /-chirp\.csv$/.test(file.suggestedFilename()), saved.slice(0, 200));
console.log(failed ? `${failed} FAILED` : "all passed");
await browser.close();
process.exit(failed ? 1 : 0);
