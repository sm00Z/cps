// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// "Build your own firmware" (static/js/flasher/ownbuild.js) with the program's real builder behind it:
//   node sm00z/qa/server.cjs . 47399 <folder with the kit> <compiler folder> <new work folder> &
//   QA_OUT=<new folder> node sm00z/qa/ownbuild.mjs
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { out } from "./out.mjs";
const AT = process.env.AT || "http://127.0.0.1:47399";
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
const context = async (o = {}) => { const c = await browser.newContext({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true, ...o }); await c.addInitScript(() => { window.sm00zProgram = "cps"; }); return c; };
let page, failed = 0;
const check = (name, ok, more = "") => { console.log((ok ? "ok   " : "FAIL ") + name + (ok || !more ? "" : `: ${more}`)); if (!ok) failed++; };
const issues = [];
const open = async (c, lang = "") => { page = await c.newPage(); page.setDefaultTimeout(8000); page.on("pageerror", (e) => issues.push(e.message)); page.on("console", (m) => { if (m.type() === "error" && !/sm00z-update|sw\.js|fetching the script/.test(m.location().url + m.text())) issues.push(m.text().slice(0, 200)); });
	await page.goto(`${AT}/${lang}flash/`, { waitUntil: "networkidle" }); await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close())); await page.click("#own-firmware"); await page.waitForSelector(".own-list"); };
const on = (id) => page.locator(`#own-${id}`).isChecked(), said = () => page.locator(".own-said").innerText(), code = () => page.locator("#own-code").inputValue();
const group = async (id) => { const g = page.locator("details.feature-group", { has: page.locator(`#own-${id}`) }); if (!await g.evaluate((x) => x.open)) await g.locator("summary").click(); };
const flip = async (id) => { await group(id); await page.click(`#own-${id}`); };
const button = (name) => page.getByRole("button", { name, exact: true });
let c = await context();
await open(c);
await page.screenshot({ path: out("own-1.png"), fullPage: true });
check("starts with everything", await page.locator("#own-preset-all").getAttribute("aria-pressed") === "true");
await flip("rec");
check("what goes with the recordings is told", /P25 Phase 2/.test(await said()) && !await on("p25p2") && !await on("fmrec"), await said());
await page.screenshot({ path: out("own-2.png"), fullPage: true });
await button("Undo").click();
check("and comes back with Undo", await on("rec") && await on("p25p2") && await on("fmrec"));
await page.click("#own-preset-none");
await flip("p25t");
check("what trunking needs comes along", await on("p25") && await on("dmr") && /P25 Phase 1/.test(await said()), await said());
await flip("replay");
await flip("rec");
check("the recordings take the replay's place", await on("rec") && !await on("replay") && /place/.test(await said()), await said());
// the (i): hover, click, elsewhere, Escape
const tip = page.locator("#own-tip-p25t"), i = page.locator('[aria-controls="own-tip-p25t"]');
await i.scrollIntoViewIfNeeded();
await i.hover();
check("the explanation opens on hover", await tip.isVisible());
await page.screenshot({ path: out("own-3.png") });
await page.mouse.move(5, 5);
check("and closes when the mouse leaves", !await tip.isVisible());
await i.click(); await page.mouse.move(5, 5);
check("a click keeps it open", await tip.isVisible());
await page.keyboard.press("Escape");
check("Escape closes it", !await tip.isVisible());
await i.click(); await page.locator("h1, .own-meter").first().click();
check("a click elsewhere closes it", !await tip.isVisible());
// parts
await page.click("#own-parts");
await flip("fmdata");
await page.click("#own-p-APRS_OWN");
check("a part goes off by itself", (await code()).includes("-APRS_OWN") && await on("fmdata"), await code());
check("what every build has is said, and is no choice", /Scanning:.*several zones/.test(await page.locator(".own-basics").innerText()) && await page.locator("#own-scan, #own-units, #own-edit, #own-p-P25_SITES, #own-p-W2_AUDIO").count() === 0);
await page.screenshot({ path: out("own-4.png"), fullPage: true });
const mine = await code();
// kept for the next time, and new features told
await page.close(); await open(c);
check("the choices are kept", await code() === mine, await code());
await page.evaluate(() => { const v = JSON.parse(localStorage.getItem("sm00z-own-firmware")); v.known = v.known.filter((x) => x !== "boats" && x !== "codes"); localStorage.setItem("sm00z-own-firmware", JSON.stringify(v)); });
await page.close(); await open(c);
check("new features are told, and stay off", await page.locator(".own-news li").count() === 2 && await code() === mine);
await page.screenshot({ path: out("own-5.png"), fullPage: true });
await page.close(); await open(c);
check("until they were seen", await page.locator(".own-news").count() === 1);
await button("Got it").click(); await page.close(); await open(c);
check("then no more", await page.locator(".own-news").count() === 0);
// a code from elsewhere
await page.locator("details", { has: page.locator("#own-code") }).locator("summary").click();
await page.fill("#own-code", "???"); await button("Use this code").click();
check("not a code", /isn’t a build code/.test(await page.locator(".own-side").innerText()) && await code() === "???");
// (a mix of its own each time: the same one isn't built twice)
const extra = ["codes", "radio", "airband", "morse", "lists", "bigname", "styles", "callpos", "callfull", "spanish", "dual"].filter(() => Math.random() < 0.5).join(" ");
await page.fill("#own-code", `dmr laser nxdn ${extra}`); await button("Use this code").click();
check("a word it doesn't know is told", /laser/.test(await said()) && await on("nxdn") && !await on("p25"), await said());
// building: stopped, then done, then found again
await button("Get this firmware").click(); await page.waitForTimeout(1500); await button("Stop").click();
await page.waitForSelector("text=You stopped it", { timeout: 20000 });
check("stopped", true);
await button("Back to the choices").click(); await button("Get this firmware").click(); await page.waitForTimeout(1200);
await page.screenshot({ path: out("own-6.png") });
await page.waitForSelector("text=Your firmware is ready", { timeout: 240000 });
check("built here", /Built on this computer/.test(await page.locator(".own-build").innerText()), await page.locator(".own-build").innerText());
await page.screenshot({ path: out("own-7.png") });
const files = []; page.on("download", (d) => files.push(d));
await button("Save as a file").click(); await page.waitForTimeout(800);
const bin = readFileSync(await files.find((d) => d.suggestedFilename().endsWith(".bin")).path()), manifest = JSON.parse(readFileSync(await files.find((d) => d.suggestedFilename().endsWith(".json")).path(), "utf8"));
check("saved with its description", manifest.image.size === bin.length && ["SCAN", "SCAN_ZONES", "UNITS", "VFO_AUTO", "NXDN_RX_FILTER", "DMR_EMERGENCY"].every((x) => manifest.features.split(",").includes(x)) && !manifest.features.includes("P25") && !manifest.features.includes("FIRE_VOICE") && !manifest.dev_build, JSON.stringify(manifest).slice(0, 300));
await button("Change the choices").click(); await button("Get this firmware").click();
await page.waitForSelector("text=You made it before", { timeout: 15000 });
check("the same choices are built once", true);
check("nothing about little space with plenty free", !/little program space/.test(await page.locator(".own-build").innerText()));
// little program space left, and too big: of both memories, with what to turn off
await page.route("**/sm00z-builder/build*", async (r) => { const x = await r.fetch({ headers: { ...r.request().headers(), "sec-fetch-site": "same-origin" } }), t = await x.text(); await r.fulfill({ response: x, body: t.replace(/("flash":\{[^}]*"used":)\d+/, "$1889000") }); });
await button("Change the choices").click(); await button("Get this firmware").click();
await page.waitForSelector("text=little program space is left", { timeout: 15000 });
check("under 16 KB free is told", /Your firmware is ready/.test(await page.locator(".own-build").innerText()), await page.locator(".own-build").innerText());
await page.screenshot({ path: out("own-7b.png") });
await page.unroute("**/sm00z-builder/build*");
await page.route("**/sm00z-builder/build*", (r) => r.fulfill({ body: JSON.stringify({ error: "too_big", over: { FLASH: 1500, RAM: 100 } }) + "\n" }));
await button("Change the choices").click(); await button("Get this firmware").click();
await page.waitForSelector("text=too big for the radio", { timeout: 15000 });
const big = await page.locator(".own-build").innerText();
check("too big: each memory by itself, nothing sent", /Program space: 2 KB too few/.test(big) && /Working memory: 1 KB too few/.test(big) && /Nothing was sent/.test(big) && await button("Put it on the radio").count() === 0, big);
check("... and what would make room", await page.locator(".own-off li").count() > 0 && !/builder\./.test(big), big);
await page.screenshot({ path: out("own-7c.png") });
await page.unroute("**/sm00z-builder/build*");
await button("Back to the choices").click(); await button("Get this firmware").click();
await page.waitForSelector("text=You made it before", { timeout: 15000 });
await button("Put it on the radio").click(); await page.waitForTimeout(400);
check("on to the installation with it", /your own firmware/.test(await page.locator("main").innerText()), (await page.locator("main").innerText()).slice(0, 500));
await page.screenshot({ path: out("own-8.png") });
await page.close();
// room: a radio with less of it
await c.route("**/data/picker.json", async (r) => { const j = await (await r.fetch()).json(); j.table.size.flash = 640000; await r.fulfill({ json: j }); });
await open(c);
await page.click("#own-preset-small");
for (const id of ["nxdn", "rec", "gps", "styles", "sms", "roam", "dmrt", "fmdata"]) { await group(id); if (!await page.locator(`#own-${id}`).isDisabled()) await page.click(`#own-${id}`); }
const no = await page.locator(".own-no").count();
await page.screenshot({ path: out("own-9.png"), fullPage: true });
check(`grayed out where there's no room (${no})`, no > 0);
if (no) {
	const first = page.locator(".own-no").first(), id = await first.locator("input").getAttribute("id");
	await group(id.slice(4)); await first.getByRole("button", { name: "Make room" }).click();
	await page.screenshot({ path: out("own-10.png") });
	for (let n = 0; n < 12 && await page.locator("dialog[open] .own-room button").count(); n++) await page.locator("dialog[open] .own-room button").first().click();
	await page.waitForTimeout(400);
	check("room is made and it comes on", await page.locator(`#${id}`).isChecked());
}
await c.close();
// a phone's width, dark, and in Spanish
c = await context({ viewport: { width: 390, height: 844 }, colorScheme: "dark", hasTouch: true });
await open(c, "es/");
check("no sideways scrolling", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await page.locator('[aria-controls="own-tip-p25t"]').tap();
const r = await page.locator("#own-tip-p25t").boundingBox();
check("the explanation fits the screen", r && r.x >= 0 && r.x + r.width <= 390, JSON.stringify(r));
await page.screenshot({ path: out("own-11.png") });
check("nothing left untranslated", !/builder\./.test(await page.locator("main").innerText()));
await c.close();
// a browser: no building there, GitHub's way open
c = await browser.newContext(); await open(c);
check("in a browser GitHub's way is shown", await page.locator("#own-github").evaluate((x) => x.open) && await button("Get this firmware").count() === 0);
await page.screenshot({ path: out("own-12.png"), fullPage: true });
await browser.close();
for (const x of issues) console.log("issue:", x);
console.log(failed || issues.length ? `${failed} failed, ${issues.length} issues` : "all passed");
process.exit(failed || issues.length ? 1 : 0);
