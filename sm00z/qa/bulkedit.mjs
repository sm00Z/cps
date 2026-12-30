// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// Bulk Edit with a value one of the rows can't take: nothing changes, not even the rows before it, and Undo has nothing to do.
//   node sm00z/qa/server.cjs . &      node sm00z/qa/bulkedit.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { empty, encode } from "../../static/js/codeplug/model.js";

const m = empty();
const dept = (name, more) => ({ name, group: "", a: 349, b: 600.9, aS: 1, bS: 3, ...more });
m.fireTones = [dept("CEDAR FD"), dept("MESA FD"), dept("HARBOR FD", { a: 0, b: 0, aS: 0, bS: 0, dtmf: "1234" })];
const browser = await chromium.launch({ args: ["--no-sandbox"] }), page = await browser.newPage(), errors = [];
page.setDefaultTimeout(15000);
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/codeplug/index.html`, { waitUntil: "networkidle" });
const shut = () => page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
await shut();
await page.locator("input[type=file]").first().setInputFiles({ name: "bulk.bin", mimeType: "application/octet-stream", buffer: Buffer.from(encode(m).bytes) });
await page.locator('[data-tab="fireTones"]').first().click();
const tones = () => page.locator('table.grid td[data-key="a"]').allInnerTexts();
await page.waitForFunction(() => document.querySelectorAll('table.grid td[data-key="a"]').length === 3);
const before = await tones();
const bulk = async (value) => {
	await page.locator("table.grid thead input[type=checkbox]").first().check();
	await page.getByRole("button", { name: "Bulk Edit" }).first().click();
	const c = await page.locator("#bulk-field option").evaluateAll((o) => o.findIndex((x) => /first tone|tone 1|tone a/i.test(x.text)));
	assert.ok(c >= 0, "the first tone's field");
	await page.locator("#bulk-field").selectOption({ index: c });
	await page.locator("#bulk-value").fill(value);
	await page.locator("dialog[open]").getByRole("button", { name: "Apply" }).click();
};
await bulk("1000");
await page.locator("dialog[open] .notice.bad").waitFor();
await shut();
await page.locator('[data-tab="channels"]').first().click();
await page.locator('[data-tab="fireTones"]').first().click();
assert.deepEqual(await tones(), before, "no row changed");
assert.ok(await page.getByRole("button", { name: "Undo", exact: true }).first().isDisabled(), "nothing to undo");
assert.deepEqual(errors, []);
console.log("ok   a value one row refuses changes none");
await browser.close();
