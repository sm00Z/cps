// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// waiting.mjs [example codeplug.bin]: the window of a radio action (static/js/editor/workwindow.js): there at the click, says the step, helps when
// the radio is quiet, and Cancel ends every step. The ports are made up in the page; nothing reaches a radio. QA_OUT: pictures
import { chromium } from "playwright";
const base = process.env.QA_BASE || "http://127.0.0.1:47325", browser = await chromium.launch({ args: ["--no-sandbox"] });
let failed = 0, n = 0;
const check = (what, ok, more = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${more}`}`); failed += !ok; };
const open = async (hash, init) => {
	const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
	page.setDefaultTimeout(15000);
	page.on("pageerror", (e) => check("no page error", false, e.message));
	if (init) await page.addInitScript(init);
	await page.goto(`${base}/codeplug/index.html${hash}`, { waitUntil: "networkidle" });
	await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
	return page;
};
const shot = (page, name) => process.env.QA_OUT && page.screenshot({ path: `${process.env.QA_OUT}/${++n}-${name}.png` });
const win = (page) => page.locator(".work-window[open]");
// Is the window there as soon as the click is dealt with?
const click = (page, name) => page.evaluate(async (x) => {
	let seen = false;
	const watch = new MutationObserver((l) => { seen ||= l.some((m) => [...m.addedNodes].some((e) => e.classList?.contains("work-window"))); });
	watch.observe(document.body, { childList: true });
	[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === x && b.offsetParent).click();
	await new Promise((r) => setTimeout(r, 20));
	watch.disconnect();
	return seen;
}, name);

// A port that opens and never answers; chosen in the browser's list after 1 s (window.choose: "none" closes the list)
const dead = () => {
	window.log = [];
	const port = { getInfo: () => ({ usbVendorId: 0x067B, usbProductId: 0x2303 }), readable: null, writable: null, addEventListener() {}, removeEventListener() {},
		async open() { log.push("open"); this.readable = new ReadableStream({ start: (c) => { this.c = c; } }); this.writable = new WritableStream({ write() {} }); },
		async close() { log.push("close"); }, async setSignals() {}, async getSignals() { return {}; }, async forget() {} };
	Object.defineProperty(navigator, "serial", { value: { getPorts: async () => [], addEventListener() {}, removeEventListener() {},
		requestPort: () => new Promise((ok, no) => setTimeout(() => (window.choose === "none" ? no(new DOMException("none", "NotFoundError")) : ok(port)), 1000)) } });
};
for (const what of ["Read from Radio", "Write to Radio"]) {
	const page = await open("", dead);
	check(`${what}: the window is there at the click`, await click(page, what));
	await win(page).getByText("Pick the radio").waitFor();
	await shot(page, "choose");
	await win(page).getByText("Asking the radio").waitFor();
	const quiet = win(page).getByText("The radio is quiet");
	check("no help at once", !await quiet.isVisible());
	const failedFirst = await Promise.race([quiet.waitFor({ timeout: 14000 }).then(() => false), win(page).waitFor({ state: "detached", timeout: 14000 }).then(() => true)]);
	if (failedFirst) console.log("     (the radio's silence was reported before the help was due)");
	else {
		await shot(page, "quiet");
		await page.waitForTimeout(500);
		const t0 = Date.now();
		await win(page).getByRole("button", { name: "Cancel" }).click();
		await win(page).waitFor({ state: "detached" });
		check(`Cancel ends it in ${Date.now() - t0} ms`, Date.now() - t0 < 4000);
		await page.getByText("Canceled. Nothing was written").waitFor();
	}
	await page.waitForTimeout(300);
	check("the port is let go", (await page.evaluate(() => log.join())) .endsWith("close"), await page.evaluate(() => log.join()));
	check("and it can be tried again", await click(page, "Read from Radio"));
	await page.keyboard.press("Escape");
	await win(page).waitFor({ state: "detached" });
	await shot(page, "canceled");
	await page.close();
}
{	// The browser's list closed without a choice
	const page = await open("", dead);
	await page.evaluate(() => { window.choose = "none"; });
	await click(page, "Read from Radio");
	await win(page).waitFor({ state: "detached" });
	check("no choice: the window goes, a message says so", await page.locator(".notice, .msg, [role=status], [role=alert]").count() > 0);
	await page.close();
}
{	// A radio that answers: read, change, write; the question takes the window's place
	const page = await open("#sim-scanner");
	check("a read: the window is there at the click", await click(page, "Read from Radio"));
	await page.getByText(/^Read from the/).first().waitFor();
	check("and gone after it", await win(page).count() === 0);
	if (process.argv[2]) {
		await page.locator(".ed-toolbar input[type=file]").setInputFiles(process.argv[2]);
		await page.getByText(/^Opened/).first().waitFor();
		await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
	}
	check("a write: the window is there at the click", await click(page, "Write to Radio"));
	const ask = page.locator("dialog[open]:not(.work-window)");
	await ask.waitFor();
	check("the question alone is open", await win(page).count() === 0);
	await shot(page, "question");
	const parts = ask.locator("input[type=radio]");	// what this older radio can't use: the question about it (missing.mjs checks its answers)
	if (await parts.count()) await parts.first().check();
	await ask.getByRole("button", { name: "Write to Radio" }).click();
	await page.getByText(/now holds this codeplug/).first().waitFor();
	check("written, nothing left open", await page.locator("dialog[open]").count() === 0);
	await page.close();
}
console.log(failed ? `${failed} failed` : "all passed");
await browser.close();
process.exit(failed ? 1 : 0);
