// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// password.mjs <example codeplug.bin> [firmware source]: a radio with a codeplug password (the firmware's own code in
// tests/host/cpsSimStore) and the page: asked for when it is needed, wrong ones told, once for a connection
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const root = new URL("../../", import.meta.url).pathname, base = process.env.QA_BASE || "http://127.0.0.1:47325";
const fw = process.argv[3] ?? ["firmware", "sm00Z-firmware"].map((d) => `${root}../${d}`).find((d) => existsSync(`${d}/core/hostlink/build_info.c`));
const built = new Set(readFileSync(`${fw}/sm00z/features.txt`, "utf8").trim().split(","));
const told = [...new Set([...readFileSync(`${fw}/core/hostlink/build_info.c`, "utf8").matchAll(/"([A-Z0-9_,]+)"/g)].flatMap((m) => m[1].split(",")))].filter((f) => built.has(f)).join(",");
const dir = process.env.QA_OUT || mkdtempSync(`${tmpdir()}/steps-`), chip = `${dir}/chip.bin`, done = `${dir}/done.bin`;
const flash = Buffer.alloc(0x1000000, 0xFF), v1 = readFileSync(process.argv[2]);
v1.copy(flash, 0x700000);	// where the radio keeps a codeplug of v1.2
writeFileSync(chip, flash);
const browser = await chromium.launch(), page = await (await browser.newContext({ viewport: { width: 1300, height: 1000 } })).newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
let sim, failed = 0;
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
const radio = (image, covers) => {
	sim = spawn(`${fw}/tests/host/cpsSimStore`, ["--image", image, "--moved", "--board", "DM-32UV", "--dump", done, "--features", told, "--password", "012345", String(covers)], { stdio: ["pipe", "pipe", "inherit"] });
	sim.ended = new Promise((r) => sim.on("close", r));
	sim.stdout.on("data", (d) => page.evaluate((s) => window.__qaIn?.(s), d.toString("base64")).catch(() => {}));
};
let n = 0;
const shot = (name) => page.screenshot({ path: `${dir}/${++n}-${name}.png` });
const open = async () => {
	await page.goto("about:blank");
	await page.goto(`${base}/codeplug/index.html`, { waitUntil: "networkidle" });
	await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
};
const ask = page.locator("#cp-password"), press = (name) => page.getByRole("button", { name }).first().click();
const type = async (digits) => { await ask.waitFor(); await ask.fill(digits); await page.locator("dialog[open]").getByRole("button", { name: "Unlock" }).click(); };
const count = () => page.evaluate(() => Number(document.querySelector('[data-tab="channels"] .ed-count')?.textContent));
const channels = () => page.getByText(/^Read from the Baofeng/).first().waitFor({ timeout: 25000 });
const readIt = async () => {
	await press("Read from Radio"); await page.waitForTimeout(400);
	const discard = page.locator("dialog[open]").getByRole("button", { name: /Discard/ });
	if (await discard.count()) await discard.click();
};
const go = (tab) => page.locator(`[data-tab="${tab}"]`).first().click();
const closeAll = () => page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
const units = async (label) => { await go("rDisplay"); await page.locator("#rs-34").selectOption({ label }); };
const write = async () => { await press("Write to Radio"); };
const confirm = async () => {
	const yes = page.locator("dialog[open]").getByRole("button", { name: "Write to Radio" });
	await yes.waitFor({ timeout: 40000 }); return () => yes.click();
};
const held = () => page.getByText("now holds this codeplug").first().waitFor({ timeout: 60000 });
const stop = async () => { sim.stdin.end(); await sim.ended; };
try {
	// Both: reading asks, a wrong one is told, the right one reads; the write after it isn't asked again, not even when the
	// radio locked itself in the meantime
	radio(chip, 3); await open(); await readIt(); await ask.waitFor(); await shot("asked");
	await type("999999"); await page.locator("#cp-password-wrong").waitFor(); await shot("wrong");
	check("nothing is read before the password", !(await count()));
	await type("012345"); await channels(); await closeAll();
	check("the right one reads", await count() > 0);
	await units("Imperial"); sim.kill("SIGUSR1"); await write(); const yes = await confirm();
	check("the same connection isn't asked twice", !(await ask.count()));
	sim.kill("SIGUSR1"); await page.waitForTimeout(200); await yes(); await held(); await stop();
	await go("rStart"); check("Radio > Start screen says how it is set", await page.locator("#g-lock").count() === 1); await page.locator("#g-lock").scrollIntoViewIfNeeded(); await shot("where");
	// Writing only: anyone reads, what was written is there; a write asks, Cancel leaves the radio as it was
	radio(done, 2); await page.evaluate(() => localStorage.clear()); await open(); await readIt(); await channels(); await closeAll();
	check("writing only: read without a question", !(await ask.count()));
	await go("rDisplay"); check("the write went through", await page.locator("#rs-34 option:checked").textContent() === "Imperial");
	await units("Metric"); await write(); await ask.waitFor(); await page.keyboard.press("Escape"); await page.waitForTimeout(300);
	check("Cancel: no window left", !(await page.locator("dialog[open]").count()));
	await write(); await type("012345"); await (await confirm())(); await held(); await stop();
	// Reading only: reading asks; an empty page's write asks too, as it compares with the radio first
	radio(done, 1); await page.evaluate(() => localStorage.clear()); await open(); await readIt(); await type("012345"); await channels(); await closeAll();
	await go("rDisplay"); check("reading only: read with it, the last write is there", await page.locator("#rs-34 option:checked").textContent() === "Metric");
	await stop();
} catch (e) { failed++; console.log("FAIL", e.message.split("\n").slice(0, 4).join(" "), e.stack.match(/password.mjs:\d+/g)?.join()); await shot("failed"); }
if (errors.length) { failed++; console.log("FAIL page errors:", errors[0]); }
console.log(failed ? `${failed} failed` : "all passed");
sim?.stdin.end();
await browser.close();
process.exit(failed ? 1 : 0);
