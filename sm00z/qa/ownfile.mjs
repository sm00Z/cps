// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The flasher offers sm00Z and nothing else, and lets a person pick any firmware file by hand (static/js/flasher/ownfile.js):
// what counts as firmware, the warning and its box, and the way back to sm00Z. In practice mode; nothing reaches a radio.
//   node sm00z/qa/server.cjs . &      node sm00z/qa/ownfile.mjs [a real firmware .bin to try too...]
import { chromium } from "playwright";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { out } from "./out.mjs";
import { fileKind } from "../../static/js/flasher/ownfile.js";

const ROOT = new URL("../../", import.meta.url).pathname, base = (process.env.QA_BASE || "http://127.0.0.1:47325");
const releases = JSON.parse(readFileSync(`${ROOT}data/releases.json`, "utf8")).releases;
assert.deepEqual(releases.map((r) => r.variant), ["scanner"], "the catalog holds sm00Z only");
assert.deepEqual(readdirSync(`${ROOT}firmware/dm32`).filter((f) => !/^(SHA256SUMS|sm00z-dm32-scanner-.*\.(bin|json))$/.test(f)), [], "only sm00Z's files are packed");
assert(!readdirSync(`${ROOT}data`).includes("thirdparty.json"));

const own = readFileSync(ROOT + releases[0].image), other = Buffer.from(own.toString("latin1").replaceAll("sm00Z", "Cedar"), "latin1");
const plain = Buffer.from(own.map((b, i) => (i < 64 ? b ^ 0x55 : 0x11)));
const none = { empty: Buffer.alloc(4096, 0xFF), zeros: Buffer.alloc(4096), zip: Buffer.concat([Buffer.from("PK\x03\x04"), other.subarray(0, 4096)]), text: Buffer.from("name,frequency\n".repeat(300)), short: own.subarray(0, 8) };
assert.equal(fileKind(own), "sm00z"); assert.equal(fileKind(other), "other"); assert.equal(fileKind(plain), "unknown");
for (const [k, b] of Object.entries(none)) assert.equal(fileKind(b), null, k);
for (const f of process.argv.slice(2)) { const k = fileKind(readFileSync(f)); console.log(`     ${f.split("/").pop()}: ${k}`); assert.equal(k, "other"); }
console.log("ok   rules");

const browser = await chromium.launch({ args: ["--no-sandbox"] });
await Promise.all([["dm32", "", ""], ["dm32-n2ugs", "", ""], ["dm32-stock", "es/", "-es"]].map(async ([sim, dir, tag]) => {
	const page = await (await browser.newContext({ viewport: { width: 1100, height: 1100 } })).newPage(), issues = [], alerts = [];
	page.setDefaultTimeout(20000);
	page.on("pageerror", (e) => issues.push(e.message));
	page.on("console", (m) => { if (m.type() === "error" && !/install\/build failed: (Error: \w+\.bin (isn.t|no es)|ManifestError)/.test(m.text())) issues.push(m.text()); });	// a refused file is noted for the problem report
	page.on("request", (r) => { if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) issues.push(`outside: ${r.url()}`); if (/firmware\/.*\.bin/.test(r.url()) && !/sm00z-dm32-scanner/.test(r.url())) issues.push(r.url()); });
	page.on("dialog", (d) => { alerts.push(d.message()); d.accept(); });
	await page.goto(`${base}/${dir}flash/#sim=${sim}`, { waitUntil: "networkidle" });
	const es = !!dir, forward = page.locator(".nav-forward button").last();
	assert.equal(await page.getByText(/N2UGS build|WaveX|GitHub/).filter({ visible: true }).count(), 0);
	const notice = page.locator("#beta-notice button").last(), pick = page.locator("#own-file");
	await notice.click();
	await page.locator("button.choice").nth(1).click();
	await page.locator("button:visible").filter({ hasText: "Baofeng DM-32UV" }).first().click();
	await pick.waitFor();
	assert.equal(await page.locator("#flasher select").count(), 0, "no firmware menu");
	assert.equal(await page.locator(".other-projects a").last().getAttribute("href").then((h) => /compare\/index\.html$/.test(h)), true);
	await page.screenshot({ path: out(`ownfile-${sim}-1.png`), fullPage: true });
	await pick.locator("summary").click();
	const file = () => pick.locator('input[type="file"]').first();
	for (const [k, buffer] of Object.entries(none)) { const n = alerts.length; await file().setInputFiles({ name: `${k}.bin`, mimeType: "application/octet-stream", buffer }); for (let i = 0; i < 40 && alerts.length === n; i++) await page.waitForTimeout(50); assert.match(alerts.at(-1) || "", es ? /no es un archivo de firmware/ : /isn't a firmware file/, k); }
	assert.equal(await page.locator("#other-firmware").count(), 0);
	for (const [name, buffer, text] of [["unknown.bin", plain, es ? /no reconoce este archivo/ : /doesn't recognize this file/], ["other.bin", other, es ? /Puede transmitir/ : /may transmit/]]) {
		if (!(await file().isVisible())) await pick.locator("summary").click();
		await file().setInputFiles({ name, mimeType: "application/octet-stream", buffer });
		await page.locator("#other-firmware").filter({ hasText: text }).waitFor();
		assert.equal(await forward.isDisabled(), true, `${name}: went on without the box`);
	}
	await page.locator("#other-firmware input").check();
	assert.equal(await forward.isDisabled(), false);
	await page.screenshot({ path: out(`ownfile-${sim}-2.png`), fullPage: true });
	// a manifest that isn't one, and one of another file: said, and never installed with
	const manifest = pick.locator('input[type="file"]').nth(1);
	for (const [buffer, text] of [[other, es ? /no es un manifiesto/ : /isn't a manifest/], [readFileSync(ROOT + releases[0].manifest), /SHA-256|bytes/]]) {
		const n = alerts.length;
		await manifest.setInputFiles({ name: "m.json", mimeType: "application/json", buffer });
		for (let i = 0; i < 40 && alerts.length === n; i++) await page.waitForTimeout(50);
		assert.match(alerts.at(-1), text);
	}
	await page.getByRole("button", { name: es ? "Usar sm00Z en su lugar" : "Use sm00Z instead" }).click();
	assert.equal(await page.locator("#other-firmware").count(), 0);
	if (!(await file().isVisible())) await pick.locator("summary").click();
	await file().setInputFiles({ name: "mine.bin", mimeType: "application/octet-stream", buffer: own });
	await page.waitForTimeout(800);
	assert.equal(await page.locator("#other-firmware").count(), 0, "an sm00Z file needs no box");
	assert.equal(await forward.isDisabled(), false);
	assert.deepEqual(issues, []);
	console.log(`ok   ${sim}${tag}`);
}));
await browser.close();
