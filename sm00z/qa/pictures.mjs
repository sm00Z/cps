// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The manual's pictures of the editor and the app, with the example codeplug (sm00z/example/build.mjs), as WebP:
//   node sm00z/qa/server.cjs . &      node sm00z/qa/pictures.mjs ../firmware/docs/sm00z/manual/img
// Look at every one afterwards. The radio's own screens come from sm00z/firmware's sm00z/make-screens.py. Needs Python's Pillow.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appSide } from "./appside.mjs";
const folder = process.argv[2], base = (process.env.QA_BASE || "http://127.0.0.1:47325"), tmp = mkdtempSync(join(tmpdir(), "sm00z-pictures-"));
if (!folder) throw new Error("node sm00z/qa/pictures.mjs <folder>");
const codeplug = join(tmp, "sm00Z-Example.bin");
execFileSync("node", [new URL("../example/build.mjs", import.meta.url).pathname, codeplug]);
const browser = await chromium.launch({ args: ["--no-sandbox"] }), made = [], problems = [];
const shot = async (name, what) => { const path = join(tmp, `${name}.png`); await what.screenshot({ path }); made.push(name); };
const part = (name, f) => f().catch((e) => problems.push(`${name}: ${e.message.split("\n")[0]}`));
const closeAll = (p) => p.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));

async function editor(hash) {
	const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
	await ctx.addInitScript(() => { Object.defineProperty(window, "sm00zProgram", { value: "cps" }); localStorage.setItem("rfoundry-theme", "light"); });
	const p = await ctx.newPage();
	p.setDefaultTimeout(8000);
	await p.goto(`${base}/${hash}`, { waitUntil: "networkidle" });
	await p.waitForTimeout(400);
	await closeAll(p);
	return p;
}
async function opened(hash) {
	const p = await editor(hash);
	await p.locator(".ed-toolbar input[type=file]").setInputFiles(codeplug);
	await p.getByText(/^Opened/).waitFor();
	await p.locator(".ed-dismiss").first().click().catch(() => {});
	p.tab = async (t) => { await closeAll(p); await p.locator(`[data-tab="${t}"]`).click(); await p.mouse.move(1, 1); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(250); };
	p.form = async (name, button) => { await button.click(); const d = p.locator("dialog[open]").last(); await d.waitFor(); await p.waitForTimeout(300); if (name) await shot(name, d); return d; };
	return p;
}

const TABS = { sound: "rSound", display: "rDisplay", keys: "rKeys", listening: "rListen", alerts: "rAlerts", location: "rLocation", channels: "channels", zones: "zones",
	scan: "w2scan", talkgroups: "talkgroups", contacts: "contacts", systems: "systems", followed: "followed", priorities: "priorities", record: "record",
	aprsmap: "aprsMap", problems: "problems", room: "room" };
await part("cps-first", async () => { const p = await opened("codeplug/index.html#sim-first"); await shot("cps-first", p); });
// the fixer, after its look at a radio whose installation stopped
await part("cps-fix", async () => {
	const p = await editor("flash/#sim=dm32-halfway"), press = (n) => p.getByRole("button", { name: n }).last().click({ timeout: 60000 });
	await p.setViewportSize({ width: 1280, height: 1000 });
	await p.locator("button.choice", { hasText: "Troubleshooting" }).click(); await p.locator("[data-fix=partway]").click(); await press(/check the radio/); await press(/Choose Cable/);
	await p.getByRole("button", { name: /Radio Is Off/ }).waitFor({ timeout: 60000 }); await press(/Turn Radio Off/); await press(/Radio Is Off/); await press(/Turn Radio On/);
	await p.locator("#fix-best").waitFor({ timeout: 120000 }); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(400); await shot("cps-fix", p);
});
const tabs = async (names) => { const p = await opened("codeplug/index.html#sim"); for (const n of names) await part(n, async () => { await p.tab(TABS[n]); await shot(`cps-${n}`, p); }); };
const forms = async () => {
	const p = await opened("codeplug/index.html#sim"), row = (name) => p.locator("main tbody tr", { hasText: name }).first().getByRole("button", { name: /^Edit/ }).first();
	for (const [name, channel] of [["fm", "Cedar Fire Page"], ["dmr", "Fairview Ops"], ["p25t", "Cedar Local"]]) await part(name, async () => { await p.tab("channels"); await p.form(`cps-form-${name}`, row(channel)); });
	for (const [name, tab, entry] of [["zone", "zones", "Cedar Conv"], ["rxlist", "rxLists", "Cedar Local"], ["system", "systems", "ValleyNet Cedar"]]) await part(name, async () => { await p.tab(tab); await p.form(`cps-form-${name}`, row(entry)); });
	await part("rr", async () => { await p.tab("talkgroups"); await p.form("cps-form-rr", p.getByRole("button", { name: /RadioReference/ }).first()); });
};
const recordings = async () => {
	const p = await opened("codeplug/index.html#sim-calls");
	await p.tab("calls");
	await p.getByRole("button", { name: "Get the list from the radio" }).click();
	await p.locator(".calls-table tbody tr").first().waitFor();
	await p.evaluate(() => scrollTo(0, 0));
	await shot("cps-recordings", p);
};
// A radio whose firmware has satellites and SSTV pictures. celestrak.org is never asked: the answer is made up
const heard = async () => {
	const p = await opened("codeplug/index.html#sim-calls");
	const epoch = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 23) + "000";
	const orbits = ["OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT",
		...[25544, 27607, 67291].map((n) => `SAT ${n},2026-001A,${epoch},15.5,.0006,51.6,52.6,180.8,179.2,0,U,${n},999,1,0,.65E-4,0`)].join("\n");
	await p.context().route("https://celestrak.org/**", (r) => r.fulfill({ status: 200, body: orbits, contentType: "text/plain", headers: { "access-control-allow-origin": "*" } }));
	await p.tab("calls"); await p.getByRole("button", { name: "Get the list from the radio" }).click(); await p.locator(".calls-table tbody tr").first().waitFor();	// connects
	await p.tab("satellites"); for (const n of [25544, 27607, 67291]) { await p.locator(`tr[data-sat="${n}"] input`).click(); await p.waitForTimeout(150); }
	await p.getByRole("button", { name: "Update the orbit data" }).click(); await p.getByText(/2 days old/).waitFor(); await p.locator(".ed-dismiss").first().click().catch(() => {});
	await p.mouse.move(1, 1); await p.waitForTimeout(250); await shot("cps-satellites", p);
	await p.tab("sstv"); await p.getByRole("button", { name: "Get the pictures from the radio" }).click(); await p.locator(".pic").first().waitFor(); await p.mouse.move(1, 1); await p.waitForTimeout(400); await shot("cps-sstv", p);
};
const flasher = async () => {
	const p = await editor("flash/index.html#sim=dm32");
	await p.locator(".choice").first().click();
	for (let k = 0; k < 60 && !(await p.locator("progress, .bar-percent, [role=progressbar]").first().isVisible().catch(() => false)); k++) {
		if (await p.getByRole("button", { name: /^Update$/ }).last().isVisible().catch(() => false) && await p.getByText(/→ sm00Z/).count()) { await shot("cps-flash-update", p); return; }
		await p.getByRole("button", { name: "Connect", exact: true }).click({ timeout: 500 }).catch(() => {});
		await p.waitForTimeout(250);
	}
	throw new Error("the update's page didn't come");
};
const builder = async () => {	// Build your own firmware, with a preset chosen
	const p = await editor("flash/index.html");	// (not in practice mode, which has no builder)
	await shot("cps-flash-start", p);
	await p.setViewportSize({ width: 1280, height: 1000 });
	await p.click("#own-firmware"); await p.waitForSelector(".own-list"); await p.click("#own-preset-safety");
	await p.waitForTimeout(500); await p.evaluate(() => scrollTo(0, 0)); await shot("cps-builder", p);
};
const phone = async () => {
	const ctx = await browser.newContext({ viewport: { width: 384, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), p = await ctx.newPage();
	p.setDefaultTimeout(15000);
	for (const f of ["qaFrame", "qaSaved", "qaBusy"]) await p.exposeFunction(f, () => {});
	await p.addInitScript(appSide);
	const go = async (u) => { await p.goto(`${base}/${u}`, { waitUntil: "networkidle" }); await p.waitForTimeout(300); }, tap = (x) => p.getByRole("button", { name: x }).first().click();
	const see = (x) => p.getByText(x).first().waitFor();
	await go("phone/index.html"); await shot("phone-home", p);
	const [file] = await Promise.all([p.waitForEvent("filechooser"), tap("Open a codeplug file")]);
	await file.setFiles(codeplug); await p.waitForURL(/codeplug/); await see(/Opened/); await p.waitForTimeout(300); await shot("phone-codeplug", p);
	for (const [name, tab] of [["zones", "zones"], ["priorities", "priorities"], ["display", "rDisplay"]]) {
		if (await p.evaluate(() => document.documentElement.dataset.place) !== "menu") await p.evaluate(() => window.__appBack());
		await p.locator(`[data-tab="${tab}"]`).click(); await p.waitForTimeout(300); await shot(`phone-${name}`, p);
	}
	await go("phone/radio.html"); await shot("phone-radio", p);
	await go("phone/more.html"); await shot("phone-more", p);
	const set = (s) => p.evaluate((x) => window.__qa.update(x), s);
	await set({ on: true, checked: Date.now(), newer: "0.6", size: 26e6, notes: "What's new\n- Each change in one line" }); await see(/Version 0\.6/); await shot("phone-update-new", p);
	await set({ newer: "", on: false });
	await go("codeplug/index.html#sim-calls"); await p.locator(".ed-toolbar input[type=file]").setInputFiles(codeplug); await see(/Opened/); await p.locator(".ed-dismiss").first().click();
	await tap("Get the list from the radio"); await see(/Cedar Sheriff/); await p.waitForTimeout(300); await shot("phone-calls", p);
	await go("rescue/app/index.html#sim"); await shot("phone-recovery", p);
	await tap("Connect the radio"); await tap("The radio is off and plugged in"); await see("Radio connected"); await tap("Back up"); await see("Backup complete"); await shot("phone-backup-done", p);
};
const names = Object.keys(TABS), half = Math.ceil(names.length / 2);
await Promise.all([part("tabs", () => tabs(names.slice(0, half))), part("tabs", () => tabs(names.slice(half))), part("forms", forms), part("recordings", recordings), part("heard", heard), part("flasher", flasher), part("builder", builder), part("phone", phone)]);
await browser.close();
execFileSync("python3", ["-c", `
import sys
from PIL import Image
for n in sys.argv[3:]:
	im = Image.open(f'{sys.argv[1]}/{n}.png').convert('RGB')
	if im.width > 720 and n.startswith('phone'): im = im.resize((720, im.height * 720 // im.width), Image.LANCZOS)
	im.save(f'{sys.argv[2]}/{n}.webp', quality=84, method=6)`, tmp, folder, ...made]);
console.log(`${made.length} pictures`);
for (const x of problems) console.log(`PROBLEM ${x}`);
process.exit(problems.length ? 1 : 0);
