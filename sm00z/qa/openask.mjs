// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// Unsaved changes are never replaced without a question (opening a file, a new codeplug, reading the radio), also when
// the button is pressed while a cell is still being typed in: Save First, Discard My Changes, Cancel. A second read of
// a radio nothing changed on says so. The simulated radio.   node sm00z/qa/openask.mjs example.bin
import { chromium } from "playwright";
const file = process.argv[2];
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1568, height: 900 } });
const bad = [];
const check = (what, ok) => { if (!ok) bad.push(what); console.log(`${ok ? "ok  " : "FAIL"} ${what}`); };
page.on("pageerror", (e) => bad.push(e.message));
await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/#sim`, { waitUntil: "networkidle" });
await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
const open = async () => { await page.locator("input[type=file]").first().setInputFiles([]); await page.locator("input[type=file]").first().setInputFiles(file); await page.waitForTimeout(1500); };
const ask = page.locator("dialog[open]", { hasText: "You have unsaved changes" });
const answer = async (b) => { await page.locator("dialog[open] button", { hasText: b }).last().click(); await page.waitForTimeout(500); };
// a press as a hand makes it: the button is down for a moment
const press = async (l) => { const x = await l.boundingBox(); await page.mouse.move(x.x + x.width / 2, x.y + x.height / 2); await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up(); await page.waitForTimeout(500); };
const tool = (name) => page.locator(".ed-toolbar button", { hasText: name }).first();
const cell = (i, k) => page.locator(`table.grid tr[data-i="${i}"] td[data-key="${k}"]`);
const name = () => cell(0, "name").innerText();
const type = async (text) => { await press(cell(0, "name")); await page.keyboard.type(text); };	// left open
const state = () => page.locator(".ed-state").getAttribute("class");
const said = () => page.locator(".ed-messages").innerText();
const readDone = () => page.waitForFunction(() => !document.querySelector("dialog[open]"), null, { timeout: 15000 });

await open();
const first = await name();
check("nothing changed: no question", await ask.count() === 0);
await type("Typed A"); await open();
check("open after typing: asked", await ask.count() === 1);
check("the three answers", (await ask.locator("button").allInnerTexts()).join("|") === "Cancel|Discard My Changes|Save First");
await answer("Cancel");
check("Cancel keeps the change", await name() === "Typed A" && /dirty/.test(await state()));
await open(); await answer("Discard My Changes"); await page.waitForTimeout(1000);
check("Discard opens the file", await name() === first && /saved/.test(await state()));

await type("Typed B"); await press(tool("New"));
check("New while a cell is typed in: asked at the first press", await ask.count() === 1);
await page.keyboard.press("Escape"); await page.waitForTimeout(300);
check("Esc is Cancel", await name() === "Typed B");
await type("Typed C"); await press(tool("Read from Radio"));
check("Read while a cell is typed in: asked at the first press", await ask.count() === 1);
const [save] = await Promise.all([page.waitForEvent("download"), answer("Save First")]);
check("Save First makes the file", /\.bin$/.test(save.suggestedFilename()));
check("a browser asks whether it is there", (await page.locator("dialog[open]").innerText()).includes("Is your file saved?"));
await answer("Cancel");
check("not there: nothing was replaced", await name() === "Typed C");
await type("Typed D"); await press(tool("Read from Radio"));
await Promise.all([page.waitForEvent("download"), answer("Save First")]); await answer("Continue"); await readDone();
check("then the radio is read", (await said()).includes("Read from the"));
await press(tool("Read from Radio")); await page.waitForTimeout(500);
check("nothing changed: the second read doesn't ask", await ask.count() === 0);
const win = await page.locator("dialog[open]").innerText();
check("the second read says it found nothing new, and stays to be read", /Nothing changed on the radio since the last read/.test(win) && /100%/.test(win));
await readDone();
check("and so does its message", (await said()).includes("nothing changed on it since the last read"));
await page.locator(".ed-actions button", { hasText: /^Add/ }).click(); await page.waitForTimeout(300);
await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close())); await page.waitForTimeout(300);
await press(tool("Read from Radio"));
check("a channel added: the read asks", await ask.count() === 1);
await answer("Discard My Changes"); await readDone();
console.log(bad.length ? `${bad.length} failed: ${bad.join("; ")}` : "all passed");
await browser.close();
process.exit(bad.length ? 1 : 0);
