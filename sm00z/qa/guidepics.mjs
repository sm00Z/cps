// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The pictures of the site's guides (static/img/guides): the flasher with a simulated radio, the editor with the example codeplug, and
// the radio's screens from the manual's pictures:
//   node sm00z/qa/server.cjs . &      node sm00z/qa/guidepics.mjs ../firmware/docs/sm00z/manual/img static/img/guides [splash.png]
// Run sm00z/make-screens.py and sm00z/qa/pictures.mjs first. Look at every one afterwards. Needs Python's Pillow
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const [manual, folder, splash = ""] = process.argv.slice(2), base = process.env.QA_BASE || "http://127.0.0.1:47325", tmp = mkdtempSync(join(tmpdir(), "sm00z-guidepics-"));
if (!folder) throw new Error("node sm00z/qa/guidepics.mjs <manual's pictures> <folder> [splash.png]");
const codeplug = join(tmp, "sm00Z-Example.bin"), made = [];
execFileSync("node", [new URL("../example/build.mjs", import.meta.url).pathname, codeplug]);
const browser = await chromium.launch({ args: ["--no-sandbox"] });
const start = async (path, height, theme = "light") => {
	const ctx = await browser.newContext({ viewport: { width: 1280, height }, acceptDownloads: true });
	await ctx.addInitScript((t) => { Object.defineProperty(window, "sm00zProgram", { value: "cps" }); localStorage.setItem("rfoundry-theme", t);
		Object.defineProperty(navigator, "platform", { value: "Win32" }); Object.defineProperty(navigator, "userAgentData", { value: { platform: "Windows" } }); }, theme);
	const p = await ctx.newPage(); p.setDefaultTimeout(20000);
	return p;
};
const closeAll = (p) => p.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
// what only the practice mode shows is hidden for the picture
const shot = async (p, name) => {
	await p.evaluate(() => { for (const x of document.querySelectorAll("button, a, p, span, .notice")) if (/^(Practice|Leave practice|This is practice)/i.test(x.textContent.trim())) { x.dataset.was = x.style.display; x.style.display = "none"; } scrollTo(0, 0); });
	await p.mouse.move(1, 1); await p.waitForTimeout(250); await p.screenshot({ path: join(tmp, `${name}.png`) }); made.push(name);
	await p.evaluate(() => { for (const x of document.querySelectorAll("[data-was]")) { x.style.display = x.dataset.was; delete x.dataset.was; } });
};
async function flasher() {
	const p = await start("", 720), tall = () => p.setViewportSize({ width: 1280, height: 920 }), fw = JSON.parse(readFileSync(new URL("../../data/releases.json", import.meta.url)));
	const firmware = JSON.stringify(fw).match(/sm00Z-(v[\d.]+)/)[1];
	await p.route("**/flasher/fakec7000.js*", async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace('q128: { jedec: "c84018", uid: null }', 'q128: { jedec: "852018", uid: "00112233445566778899aabbccddeeff" }').replace("this.open = false;", "this.open = false; globalThis.__radio = this;") }); });
	await p.route("**/flasher/app.js*", async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace("speed: 8, stubEntry", "speed: 60, stubEntry") }); });
	await p.goto(`${base}/flash/#sim=dm32-stock`, { waitUntil: "networkidle" });
	const next = () => p.locator(".nav-forward button").last(), see = (x) => p.getByText(x).first().waitFor();
	if (await p.locator("dialog[open]").count()) await shot(p, "flash-warning");
	await closeAll(p); await shot(p, "flash-tasks");
	await p.locator("button.choice").filter({ has: p.locator("strong", { hasText: "Install" }) }).first().click();
	await p.locator("button.choice", { hasText: "DM-32UV" }).click(); await p.waitForTimeout(500); await shot(p, "flash-firmware");
	await tall(); await next().click(); await p.getByRole("button", { name: "Choose Cable" }).waitFor(); await shot(p, "flash-connect"); await p.getByRole("button", { name: "Choose Cable" }).click();
	const off = p.getByRole("button", { name: /Radio Is Off/ });
	for (let i = 0; i < 40 && !(await off.count()); i++) { if (await next().count() && await next().isEnabled()) await next().click({ timeout: 1000 }).catch(() => {}); await p.waitForTimeout(300); }
	await p.evaluate(() => window.__radio.powerOff()); await off.click(); await p.waitForTimeout(500); await shot(p, "flash-power"); await p.evaluate(() => window.__radio.powerOn());
	const back = p.getByRole("button", { name: "Back Up and Verify" }); await back.waitFor();
	const d = p.waitForEvent("download", { timeout: 60000 }); await back.click(); await p.waitForTimeout(1500); await shot(p, "flash-backup");
	const zip = readFileSync(await (await d).path());
	if (await p.locator("#first-file").waitFor({ timeout: 4000 }).then(() => true, () => false)) { await p.locator("#first-file input").setInputFiles({ name: "x.zip", mimeType: "application/zip", buffer: zip }); await p.waitForFunction(() => !document.querySelector("#first-file")); }
	await next().click(); await p.locator("#first-agree").waitFor(); for (const k of ["tx", "warranty", "law"]) await p.locator(`[data-agree=${k}]`).check();
	await next().click();
	await p.getByText(/complete and verified/).first().waitFor();
	await p.evaluate((v) => { const w = document.createTreeWalker(document.querySelector("#flasher"), NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) n.data = n.data.replace(/practice firmware( \(\d+ KB\))?/, `sm00Z ${v}`); }, firmware); await p.setViewportSize({ width: 1280, height: 1000 }); await shot(p, "flash-install"); await tall();
	await p.getByRole("button", { name: "Check Again" }).waitFor({ timeout: 60000 }); await shot(p, "flash-check");
}
async function editor(theme) {
	const p = await start("", 800, theme);
	await p.goto(`${base}/codeplug/index.html#sim`, { waitUntil: "networkidle" }); await closeAll(p);
	await p.locator(".ed-toolbar input[type=file]").setInputFiles(codeplug); await p.getByText(/^Opened/).waitFor(); await p.locator(".ed-dismiss").first().click().catch(() => {});
	await closeAll(p); await p.locator('[data-tab="channels"]').click(); await shot(p, `editor-${theme}`);
	if (theme === "light") { await p.locator("main tbody tr", { hasText: "Cedar Local" }).first().getByRole("button", { name: /^Edit/ }).first().click(); await p.locator("dialog[open]").waitFor(); await shot(p, "channel-dialog"); }
}
const problems = [];
await Promise.all([["flasher", flasher], ["dark", () => editor("dark")], ["light", () => editor("light")]].map(([n, f]) => f().catch((e) => problems.push(`${n}: ${e.message.slice(0, 400)}`))));
await browser.close();
execFileSync("python3", ["-c", `
import sys
from PIL import Image
tmp, manual, to, splash, *made = sys.argv[1:]
save = lambda im, n: (im.save(f'{to}/{n}.webp', quality=84, method=6), print(n, im.size))
for n in made: save(Image.open(f'{tmp}/{n}.png').convert('RGB'), n)
def row(name, screens, h=560, gap=16):
	ims = [Image.open(f'{manual}/{s}.webp').convert('RGB') for s in screens]
	ims = [i.resize((round(i.width * h / i.height), h), Image.LANCZOS) for i in ims]
	out = Image.new('RGB', (sum(i.width for i in ims) + gap * (len(ims) + 1), h + 2 * gap), '#1b2733'); x = gap
	for i in ims: out.paste(i, (x, gap)); x += i.width + gap
	save(out, name)
row('radio-screens', ['radio-home-idle', 'radio-home-call', 'radio-hub', 'radio-recordings-list', 'radio-aprs-radar'], 460)
row('trunk-screens', ['radio-home-idle', 'radio-home-finding', 'radio-home-nosite', 'radio-home-patch'], 460)
row('fire-page', ['radio-home-fire'], 560)
save(Image.open(f'{manual}/cps-aprsmap.webp').convert('RGB'), 'aprs-map-tab')
if splash: save(Image.open(splash).convert('RGB').crop((0, 0, 440, 375)), 'boot-screen')`, tmp, manual, folder, splash, ...made], { stdio: "inherit" });
for (const x of problems) console.log(`PROBLEM ${x}`);
process.exit(problems.length ? 1 : 0);
