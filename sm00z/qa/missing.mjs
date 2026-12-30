// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// missing.mjs <example codeplug.bin> [firmware source]: a radio whose firmware was built without some features (the
// firmware's own code in tests/host/cpsSimStore) and the page: the lists mark what it can't use, a write asks, the answer is
// remembered and changed under Problems, and what was left off comes back with a firmware that has it
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const root = new URL("../../", import.meta.url).pathname, base = process.env.QA_BASE || "http://127.0.0.1:47325";
const fw = process.argv[3] ?? ["firmware", "sm00Z-firmware"].map((d) => `${root}../${d}`).find((d) => existsSync(`${d}/core/hostlink/build_info.c`));
const built = new Set(readFileSync(`${fw}/sm00z/features.txt`, "utf8").trim().split(","));
const all = [...new Set([...readFileSync(`${fw}/core/hostlink/build_info.c`, "utf8").matchAll(/"([A-Z0-9_,]+)"/g)].flatMap((m) => m[1].split(",")))].filter((f) => built.has(f));
const GONE = ["P25_TRUNK", "P25_PHASE2", "P25_SITES", "P25_ZONE_FOLLOW", "FIRE_TONES", "DTMF_PAGES", "DTMF_VOICE", "TONE_LEARN", "FIRE_VOICE", "PAGERS", "PAGERS_OWN", "WEATHER"];
const PAGES = Number(process.env.QA_PAGES ?? 2);	// the pages in the codeplug given
const less = all.filter((f) => !GONE.includes(f));
const dir = process.env.QA_OUT || mkdtempSync(`${tmpdir()}/missing-`), chip = `${dir}/chip.bin`, done = `${dir}/done.bin`;
const flash = Buffer.alloc(0x1000000, 0xFF);
readFileSync(process.argv[2]).copy(flash, 0x700000);
writeFileSync(chip, flash);
const browser = await chromium.launch(), page = await (await browser.newContext({ viewport: { width: 1300, height: 1000 } })).newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
let sim, failed = 0, n = 0;
const check = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${more}`}`); };
await page.exposeFunction("qaWrite", (b64) => void sim.stdin.write(Buffer.from(b64, "base64")));
await page.addInitScript(() => {
	const b64 = (d) => btoa(String.fromCharCode(...d));
	const port = { getInfo: () => ({ usbVendorId: 0x1A86, usbProductId: 0x7523 }), connected: true,
		async open() {
			this.readable = new ReadableStream({ start: (c) => { window.__qaIn = (s) => c.enqueue(Uint8Array.from(atob(s), (x) => x.charCodeAt(0))); } });
			this.writable = new WritableStream({ write: (d) => window.qaWrite(b64(d)) });
		},
		async close() {}, async setSignals() {}, async getSignals() { return {}; }, async forget() {}, addEventListener() {}, removeEventListener() {} };
	const serial = new EventTarget();
	Object.assign(serial, { getPorts: async () => [], requestPort: async () => port });
	Object.defineProperty(navigator, "serial", { value: serial });
});
const radio = (image, features) => {
	sim = spawn(`${fw}/tests/host/cpsSimStore`, ["--image", image, "--moved", "--board", "DM-32UV", "--dump", done, "--features", `${features.join(",")}\nlacks=1000`], { stdio: ["pipe", "pipe", "ignore"] });
	sim.ended = new Promise((r) => sim.on("close", r));
	sim.stdout.on("data", (d) => page.evaluate((s) => window.__qaIn?.(s), d.toString("base64")).catch(() => {}));
};
const stop = async () => { sim.stdin.end(); await sim.ended; };
const shot = (name) => page.screenshot({ path: `${dir}/${++n}-${name}.png` });
const open = async () => {
	await page.goto("about:blank");
	await page.goto(`${base}/codeplug/index.html`, { waitUntil: "networkidle" });
	await closeAll();
};
const closeAll = () => page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
const press = (name) => page.getByRole("button", { name }).first().click();
const go = (tab) => page.locator(`[data-tab="${tab}"]`).first().click();
const count = (tab) => page.evaluate((t) => Number(document.querySelector(`[data-tab="${t}"] .ed-count`)?.textContent), tab);
const readIt = async () => {
	await press("Read from Radio"); await page.waitForTimeout(400);
	const discard = page.locator("dialog[open]").getByRole("button", { name: /Discard/ });
	if (await discard.count()) await discard.click();
	await page.getByText(/^Read from the Baofeng/).first().waitFor({ timeout: 25000 });
	await closeAll();
};
const yes = page.locator("dialog[open]").getByRole("button", { name: "Write to Radio" });
const write = async () => {	// (the last write's message away first: held() waits for this one's)
	await page.evaluate(() => document.querySelector("#ed-messages, .ed-messages, #messages")?.replaceChildren());
	await press("Write to Radio"); await yes.waitFor({ timeout: 40000 }); };
const held = async () => { await page.getByText("now holds this codeplug").first().waitFor({ timeout: 60000 }); };
const lacking = () => page.locator(".mode-tag.is-lacking").count();
const units = async (label) => { await go("rDisplay"); await page.locator("#rs-34").selectOption({ label }); };
try {
	// A radio that can't use part of what it holds: marked
	radio(chip, less); await open(); await readIt();
	const total = await count("channels"), pages = PAGES;	// (a radio without the pages doesn't show the PC those it holds)
	await go("channels"); const marked = await lacking(); await shot("channels");
	check("the lists mark the channels it can't receive", marked > 0 && marked < total, `${marked} of ${total}`);
	check("a line above the list says so", await page.locator(".missing-note").count() === 1);
	await go("rAlerts"); check("pagers and weather places stay on their page, with the line", await page.locator(".missing-note").count() === 1); await shot("listening");
	await go("zones"); check("a page with nothing of it says nothing", await page.locator(".missing-note").count() === 0);
	await go("problems"); await shot("problems");
	check("Problems lists them and has the setting", await page.locator("#missing li").count() >= 2 && await page.locator("#missing-choice").inputValue() === "ask");
	// A write asks, and can't go on without an answer
	await units("Imperial"); await write(); await shot("asked");
	check("the write asks", await page.locator("#write-missing input[type=radio]:checked").count() === 0 && await yes.isDisabled());
	await page.keyboard.press("Escape"); await page.waitForTimeout(200);
	// Write anyway: all of it is on the radio
	await write(); await page.locator("#missing-write").check(); check("an answer lets it go on", !(await yes.isDisabled())); await yes.click(); await held(); await stop();
	radio(done, all); await open(); await readIt();
	check("written anyway: everything is there", await count("channels") === total && await count("fireTones") === pages);
	await go("channels"); check("a firmware that has it all marks nothing", !(await lacking()) && !(await page.locator(".missing-note").count())); await stop();
	// Leave off, remembered: gone from the radio, still in the page
	radio(done, less); await open(); await readIt(); await units("Metric"); await write();
	await page.locator("#missing-leave").check(); await page.locator("#missing-remember").check(); await shot("leave"); await yes.click(); await held(); await shot("left");
	await go("fireTones"); check("the pages' own page says so", await page.locator(".missing-note").count() === 1); await go("rDisplay");
	check("the page keeps them all", await count("channels") === total && await count("fireTones") === pages);
	check("and says they are only here", await page.getByText("Left off the radio, only in this codeplug").count() > 0);
	check("not saved yet: said so", await page.locator(".ed-state.is-dirty").count() > 0);
	await go("problems"); check("the answer is remembered under Problems", await page.locator("#missing-choice").inputValue() === "leave");
	// Nothing to send the second time; no question any more
	await press("Write to Radio"); await page.getByText(/already holds|nothing to write|same codeplug/i).first().waitFor({ timeout: 20000 }); check("written again: nothing to send", true);
	await units("Imperial"); await write(); await shot("remembered");
	check("no question any more, and where to change it", !(await yes.isDisabled()) && await page.locator("#missing-leave").isChecked() && await page.locator("#missing-remember").count() === 0);
	await yes.click(); await held();
	// The same page, the radio with a firmware that has everything: what was left off goes back
	await stop(); radio(done, all); await page.waitForTimeout(500);
	await write(); check("a firmware that has it: no question", await page.locator("#write-missing").count() === 0); await yes.click(); await held(); await stop();
	radio(done, all); await open(); await readIt();
	check("what was left off is back on the radio", await count("channels") === total && await count("fireTones") === pages, `${await count("channels")} ${await count("fireTones")}`);
	await go("channels"); const p25t = await page.locator('.mode-tag:text("P25")').count(); check("as what it was", p25t >= marked, `${p25t} ${marked}`); await stop();
	// The setting back to ask, from a radio that holds only what it can use
	radio(done, less); await open(); await go("problems"); await page.locator("#missing-choice").selectOption("ask"); await readIt(); await write().catch(() => {});
	await stop();
} catch (e) { failed++; console.log("FAIL", e.message.split("\n").slice(0, 4).join(" "), e.stack.match(/missing.mjs:\d+/g)?.join()); await shot("failed"); }
if (errors.length) { failed++; console.log("FAIL page errors:", errors[0]); }
console.log(failed ? `${failed} failed` : "all passed", dir);
sim?.stdin.end();
await browser.close();
process.exit(failed ? 1 : 0);
