// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The Satellites and SSTV pictures pages: satellites ticked, made, edited, their orbit data from the website (a made-up answer:
// celestrak.org is never asked) and from a file, a write to the practice radio read back; the pictures got, saved, deleted
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { out } from "./out.mjs";
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true });
const page = await context.newPage();
page.setDefaultTimeout(8000);
let failed = 0;
const check = (name, ok, more = "") => { console.log((ok ? "ok   " : "FAIL ") + name + (ok ? "" : ` ${more}`)); if (!ok) failed++; };
const issues = []; page.on("pageerror", (e) => issues.push(e.message)); page.on("console", (m) => { if (m.type() === "error") issues.push(m.text().slice(0, 200)); });
// A made-up answer for each request
const HEAD = "OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT";
const ago = (days) => new Date(Date.now() - days * 864e5).toISOString().slice(0, 23) + "000";
const line = (name, n, days) => `${name},2026-001A,${ago(days)},15.5,.0006,51.6,52.6,180.8,179.2,0,U,${n},999,1,0,.65E-4,0`;
const asked = []; let answer = () => ({ status: 200, body: "" });
await context.route("https://celestrak.org/**", (r) => { asked.push(r.request().url()); const a = answer(r.request().url()); return a ? r.fulfill({ ...a, contentType: "text/plain", headers: { "access-control-allow-origin": "*" } }) : r.abort(); });
const open = async (hash) => {
	await page.goto("about:blank"); await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/${hash}`, { waitUntil: "networkidle" });
	await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
};
const click = async (name, root = page) => { await root.getByRole("button", { name, exact: true }).first().click(); await page.waitForTimeout(350); };
const tab = (k) => page.locator(`[data-tab="${k}"]`), row = (n) => page.locator(`tr[data-sat="${n}"]`), text = () => page.locator(".satellites").innerText();
const said = () => page.locator("#editor-messages, .ed-messages, [role=status], .notice").allInnerTexts().then((l) => l.join(" "));
const tick = async (n) => { await row(n).locator("input").click(); await page.waitForTimeout(250); };

await open("");
await page.locator("input[type=file]").first().setInputFiles(process.argv[2]); await page.waitForTimeout(1200);
const mine = readFileSync(new URL("../../static/js/editor/firmwarefeatures.js", import.meta.url), "utf8").includes("SATELLITES");	// (a test build of our own has them)
if (!mine) check("a firmware without them: no pages", await tab("satellites").count() === 0 && await tab("sstv").count() === 0 && await tab("calls").count() === 1);
await open("#sim-calls");
await page.locator("input[type=file]").first().setInputFiles(process.argv[2]); await page.waitForTimeout(1200);
await tab("calls").click(); await click("Get the list from the radio");	// connects
check("with a radio that has them: both", await tab("satellites").count() === 1 && await tab("sstv").count() === 1);
await tab("satellites").click();
check("six offered, none ticked", await page.locator("tr[data-sat]").count() === 6 && await page.locator("tr[data-sat] input:checked").count() === 0 && /0 of 10/.test(await text()) && /No satellite is ticked yet/.test(await text()));
await page.screenshot({ path: out("sat-0.png") });
await tick(25544); await tick(27607); await tick(67291);
check("three ticked, no data yet", /3 of 10/.test(await text()) && /no orbit data yet/.test(await text()) && await page.getByRole("button", { name: /by itself/ }).count() === 0);

// From the website
answer = () => null;
await click("Update the orbit data");
check("no internet: said, may be tried again", /didn.t answer/.test(await said()) && asked.length === 1);
answer = () => ({ status: 403, body: "no" });
await click("Update the orbit data");
check("refused: said", /refused/.test(await said()) && asked.length === 2);
answer = (u) => ({ status: 200, body: u.includes("GROUP") ? [HEAD, line("ISS (ZARYA)", 25544, 3.2), line("SO-50", 27607, 1), line("AO-91", 43017, 1)].join("\r\n") : [HEAD, line("RS95S", 67291, .2)].join("\r\n") });
await click("Update the orbit data");
check("one file for two of them, the third named", asked.length === 3 && asked[2].endsWith("GROUP=amateur&FORMAT=csv") && /2 satellites have newer/.test(await said()) && /Not in this file: RS95S/.test(await said()), await said());
check("its age", /3 days old\. It stays good for about 14 days/.test(await text()) && /No data yet: RS95S/.test(await text()), await text());
await click("Update the orbit data");
check("not asked again within two hours", asked.length === 3 && /can be asked for again from/.test(await said()), await said());
await page.screenshot({ path: out("sat-1.png") });
await click("Get RS95S by itself");
check("the third by itself", asked.length === 4 && asked[3].endsWith("CATNR=67291&FORMAT=csv") && !/No data yet/.test(await text()));
await tick(43017);
check("one ticked later has its data without asking", asked.length === 4 && !/No data yet/.test(await text()));

// Edited and made
await click("Edit", row(27607));
const d = page.locator("dialog[open]");
await d.locator("input").first().fill("Mesa-1"); await click("Done", d);
check("another name", /Mesa-1/.test(await row(27607).innerText()));
await click("Add a satellite"); await click("Add a satellite", d);
check("a name is asked for", /Give it a name/.test(await d.innerText()));
await d.locator("input").nth(0).fill("Cedar"); await d.locator("input").nth(1).fill("25544"); await click("Add a satellite", d);
check("a number that is there already", /ISS has this number/.test(await d.innerText()));
await d.locator("input").nth(1).fill("90007"); await d.locator("input").nth(2).fill("700"); await click("Add a satellite", d);
check("a frequency the radio can't receive", /can.t receive/.test(await d.innerText()));
await page.screenshot({ path: out("sat-2.png") });
await d.locator("input").nth(2).fill("437.125"); await d.locator("select").nth(0).selectOption("2"); await click("Add a satellite", d);
check("made", await d.count() === 0 && /Cedar\s+90007\s+437\.125 data/.test((await row(90007).innerText()).replace(/\s+/g, " ")), await row(90007).innerText());
await page.locator(".satellites input[type=file]").setInputFiles({ name: "mine.txt", mimeType: "text/plain", buffer: Buffer.from("nothing") }); await page.waitForTimeout(300);
check("a file without orbits: said", /mine\.txt has no orbit data/.test(await said()));
await page.locator(".satellites input[type=file]").setInputFiles({ name: "mine.csv", mimeType: "text/csv", buffer: Buffer.from([HEAD, line("CEDAR", 90007, 16)].join("\n")) }); await page.waitForTimeout(300);
check("data from a file; old data says so", !/No data yet/.test(await text()) && /16 days old\. It is getting old/.test(await text()), await text());
await tick(90007);
check("unticked: still offered, off the radio's list", await row(90007).count() === 1 && /4 of 10/.test(await text()) && /3 days old/.test(await text()));
await page.keyboard.press("Control+z"); await page.waitForTimeout(300);
check("Undo brings it back", /5 of 10/.test(await text()) && await row(90007).locator("input").isChecked());
const had = (await page.locator("tr[data-sat]:has(input:checked)").allInnerTexts()).join("|");

// To the radio, and back in a new editor
await page.locator("#toolbar button, .ed-toolbar button, button").filter({ hasText: "Write to Radio" }).first().click(); await page.waitForTimeout(600);
for (let i = 0; i < 6 && await d.count(); i++) { const b = d.last().getByRole("button").filter({ hasNotText: /cancel|not now|don.t/i }).last(); await b.click(); await page.waitForTimeout(1500); }
await page.waitForTimeout(2500);
check("written", /now holds this codeplug/.test(await said()), (await said()).slice(0, 200));
await page.screenshot({ path: out("sat-3.png") });
await page.locator("button").filter({ hasText: "Read from Radio" }).first().click(); await page.waitForTimeout(3000);
for (let i = 0; i < 3 && await d.count(); i++) { await d.last().getByRole("button").last().click(); await page.waitForTimeout(1500); }
await tab("satellites").click(); await page.waitForTimeout(300);
check("read back: the same", (await page.locator("tr[data-sat]:has(input:checked)").allInnerTexts()).join("|") === had, await text());

// The reminder's settings
await tab("rAlerts").click(); await page.waitForTimeout(300);
const alerts = await page.locator("#editor-view, .ed-view, main").first().innerText();
check("the reminder's settings on Alerts", ["Pass reminder", "Before the pass", "Passes above", "Show passes", "Pass sound", "Pass color"].every((x) => alerts.includes(x)), alerts.slice(0, 300));

// The pictures
const save = async (go) => { const [f] = await Promise.all([page.waitForEvent("download"), go()]); return { name: f.suggestedFilename(), data: readFileSync(await f.path()) }; };
const png = (b) => b.subarray(0, 8).toString("latin1") === "\u0089PNG\r\n\u001a\n" && [b.readUInt32BE(16), b.readUInt32BE(20)];
await tab("sstv").click(); await page.screenshot({ path: out("pics-0.png") });
await click("Get the pictures from the radio"); await page.waitForTimeout(1500);
const pics = page.locator(".pic");
check("three pictures", await pics.count() === 3 && /2026-12-29 14:14:00/.test(await pics.nth(0).innerText()) && /PD120, 437\.550 MHz, ISS$/.test((await pics.nth(0).innerText()).split("\n")[1]) && /79% received/.test(await pics.nth(1).innerText()), (await pics.allInnerTexts()).join("|"));
const dot = (n, y) => pics.nth(n).locator("canvas").evaluate((c, y) => [...c.getContext("2d").getImageData(200, y, 1, 1).data].join(), y);
check("a cut one is dark below, a late one above", await dot(1, 247) === "20,20,20,255" && await dot(1, 190) !== "20,20,20,255" && await dot(2, 0) === "20,20,20,255" && await dot(2, 239) !== "20,20,20,255");
await page.screenshot({ path: out("pics-1.png") });
const one = await save(() => click("Save", pics.nth(0)));
check(`saved: ${one.name}`, one.name === "SSTV 2026-12-29 14.14.00 PD120.png" && String(png(one.data)) === "320,248", String(png(one.data)));
const all = await save(() => click("Save all"));
check(`all: ${all.name}`, all.name === "SSTV 3 pictures.zip" && all.data.subarray(0, 2).toString() === "PK");
await click("Delete", pics.nth(1)); await click("Delete", d); await page.waitForTimeout(400);
check("one deleted", await pics.count() === 2);
await click("Get them again"); await page.waitForTimeout(500);
check("gone from the radio too", await pics.count() === 2 && !/79%/.test((await pics.allInnerTexts()).join()));
await page.setViewportSize({ width: 400, height: 850 }); await page.waitForTimeout(300); await page.screenshot({ path: out("pics-2.png"), fullPage: true });
await tab("satellites").first().evaluate((b) => b.click()); await page.waitForTimeout(300); await page.screenshot({ path: out("sat-4.png"), fullPage: true });
check("fits a narrow window", await page.locator(".satellites").evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= innerWidth));
const bad = issues.filter((x) => !/net::ERR_FAILED|status of 403/.test(x));
check("no page errors", !bad.length, bad.join(" | "));
await browser.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
