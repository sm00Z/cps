// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// csvask.mjs <example codeplug.bin>: a CSV table with fewer rows asks before entries go: canceled, kept, removed, undone; one with every
// row doesn't ask. A codeplug saved for qdmr says what it left out. No cable chosen: no word of a USB network
import { chromium } from "playwright";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
const base = process.env.QA_BASE || "http://127.0.0.1:47325", tmp = mkdtempSync(`${tmpdir()}/sm00z-csv-`), browser = await chromium.launch({ args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })).newPage();
page.setDefaultTimeout(8000);
let failed = 0;
const check = (what, ok, more = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${more}`}`); failed += !ok; };
page.on("pageerror", (e) => check("no page error", false, e.stack));
const input = page.locator(".ed-toolbar input[type=file]"), dlg = page.locator("dialog[open]");
await page.goto(`${base}/codeplug/index.html#sim-scanner`, { waitUntil: "networkidle" });
await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
await input.setInputFiles(process.argv[2]);
await page.getByText(/^Opened/).first().waitFor();
await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
const model = (fn) => page.evaluate(async (fn) => {
	const src = [...document.querySelectorAll("script[type=module]")].map((x) => x.src).find((x) => /editor\/app\.js/.test(x)), { S } = await import(src);
	return new Function("m", "S", `return ${fn}`)(S.model, S);
}, fn);
const state = () => model("JSON.stringify([m.channels.map((c) => [c.number, c.name]), m.zones.map((z) => z.channels.length)])");
const said = () => page.locator(".ed-messages").innerText();
await page.locator('.ed-tabs [data-tab="channels"]').click();
async function save(name) {
	await page.locator(".ed-toolbar details summary").first().click();
	const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name }).or(page.getByRole("menuitem", { name })).first().click()]);
	const path = `${tmp}/${file.suggestedFilename()}`; await file.saveAs(path); return path;
}
const csv = readFileSync(await save(/Channels as CSV/), "utf8"), lines = csv.trim().split(/\r?\n/), less = `${tmp}/less.csv`, all = `${tmp}/all.csv`;
writeFileSync(less, [lines[0], ...lines.slice(4)].join("\n")); writeFileSync(all, csv);
const was = await state(), n = lines.length - 1;
await input.setInputFiles(all); await page.getByText(/^Imported/).first().waitFor();
check("a file with every row doesn't ask", await dlg.count() === 0 && await state() === was);
await input.setInputFiles(less); await dlg.waitFor();
check("one with 3 rows less asks, and says how many", /3 entries of your codeplug aren't in less\.csv \(Channels: 3\)/.test(await dlg.innerText()), await dlg.innerText());
check("  nothing is changed yet", await state() === was);
if (process.env.QA_OUT) await page.screenshot({ path: `${process.env.QA_OUT}/csvask.png` });
await dlg.getByRole("button", { name: "Cancel" }).click(); await dlg.waitFor({ state: "detached" });
check("  canceled: nothing is changed", await state() === was);
await input.setInputFiles(less); await dlg.getByRole("button", { name: "Keep them" }).click(); await dlg.waitFor({ state: "detached" });
check("  kept: all channels are there, in their zones", JSON.parse(await state())[0].length === n && JSON.stringify(JSON.parse(await state())[1]) === JSON.stringify(JSON.parse(was)[1]));
await page.getByRole("button", { name: "Undo", exact: true }).first().click();
check("  undone in one step", await state() === was, await state());
await input.setInputFiles(less); await dlg.getByRole("button", { name: "Remove them" }).click(); await dlg.waitFor({ state: "detached" });
check("  removed: three channels fewer", JSON.parse(await state())[0].length === n - 3 && /3 removed/.test(await said()), await said());
await page.getByRole("button", { name: "Undo", exact: true }).first().click();
check("  undone in one step", await state() === was);
const special = await model("m.channels.filter((c) => c.kind).length"), yaml = readFileSync(await save(/qdmr/), "utf8");
await dlg.waitFor();
check("saved for qdmr: says how many channels were left out", special > 0 && new RegExp(`${special} channels of a type other than FM or DMR`).test(await dlg.innerText()), await dlg.innerText());
check("  and they aren't in the file", (yaml.match(/^ {2}- (fm|dmr):$/gm) ?? yaml.match(/id: ch\d+/g)).length >= 1 && (yaml.match(/id: ch\d+/g) ?? []).length === n - special, String((yaml.match(/id: ch\d+/g) ?? []).length));
await dlg.getByRole("button").last().click();
for (const [url, name] of [["codeplug/index.html", /Read from Radio/], ["flash/index.html", null]]) {
	const p = await browser.newPage(); p.setDefaultTimeout(8000);
	await p.addInitScript(() => { const none = async () => { throw new DOMException("none", "NotFoundError"); }; Object.defineProperty(navigator, "serial", { value: { requestPort: none, getPorts: async () => [], addEventListener() {} } }); });
	await p.goto(`${base}/${url}`, { waitUntil: "networkidle" }); await p.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
	if (name) await p.getByRole("button", { name }).first().click();
	else { await p.locator("button.choice").first().click(); await p.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close())); await p.getByRole("button", { name: /^(Update|Connect)$/ }).last().click(); }
	await p.waitForTimeout(1500);
	const t = await p.locator("body").innerText();
	check(`${url}: no cable chosen says so, without a USB network`, /No (port|cable) (was )?(chosen|selected)/.test(t) && !/network mode|USB serial|USB network/i.test(t), t.slice(0, 1500));
}
console.log(failed ? `${failed} FAILED` : "all passed");
await browser.close(); process.exit(failed ? 1 : 0);
