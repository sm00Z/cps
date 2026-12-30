// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// Two radios on one cable, one after the other (practice radios with IDs of their own; no radio): a codeplug read from the first
// goes to the second whole, with the warning; Undo after a write is written; what the radio changed itself stays, what was
// changed in its menus is said before a write.
//   node sm00z/qa/server.cjs . &      node sm00z/qa/radios.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { out } from "./out.mjs";
import { CodeplugImage } from "../../static/js/codeplug/image.js";
import { empty, encode, decode, newChannel } from "../../static/js/codeplug/model.js";
import { setKind } from "../../static/js/codeplug/channelmodes.js";
import { decodeArea, dedupe, putArea } from "../../static/js/codeplug/kv.js";

const base = process.env.QA_BASE || "http://127.0.0.1:47325";
const plug = (place, n, kind) => {
	const m = empty();
	for (let i = 0; i < n; i++) {
		const c = newChannel({ name: `${place} ${i + 1}`, number: i + 1, rxHz: 154e6 + i * 12500, txHz: 154e6 + i * 12500, rxOnly: true });
		m.channels.push(c);
		if (kind) setKind(m, c, kind);
	}
	m.zones.push({ name: place, channels: [...m.channels], channelsB: [] });
	return encode(m).bytes;
};
const LEARNED = 0x810B, tone = Uint8Array.from({ length: 24 }, (_, i) => (i < 4 ? i + 1 : i === 8 ? 1 : i > 9 ? 0 : 65));
const entries = (b) => new Map(dedupe(decodeArea(b).entries).map((e) => [e.key, [...e.value].join()]));

const browser = await chromium.launch({ args: ["--no-sandbox"] });
let failed = 0;
async function run(name, steps) {
	const ctx = await browser.newContext({ viewport: { width: 1300, height: 950 } }), page = await ctx.newPage(), issues = [];
	page.setDefaultTimeout(15000);
	page.on("pageerror", (e) => issues.push(e.message));
	await page.route("**/codeplug/fakecps.js*", async (r) => {
		const a = await r.fetch();
		await r.fulfill({ response: a, body: (await a.text()).replace("this.writes = [];", "this.writes = []; globalThis.qaRadio = this;") });
	});
	const yes = page.locator("dialog[open]").getByRole("button", { name: "Write to Radio" }), press = (n) => page.getByRole("button", { name: n, exact: true }).first().click();
	const t = { page,
		plugIn: (uid, bytes) => page.evaluate(([uid, b]) => { qaRadio.uid = uid; qaRadio.spi.fill(0xFF); qaRadio.spi.set(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)), qaRadio.base); }, [uid, Buffer.from(bytes).toString("base64")]),
		holds: async () => CodeplugImage.from(new Uint8Array(Buffer.from(await page.evaluate(() => { let s = ""; for (let i = 0; i < 0x120000; i += 8192) s += String.fromCharCode(...qaRadio.spi.subarray(qaRadio.base + i, qaRadio.base + i + 8192)); return btoa(s); }), "base64"))),
		read: async () => {
			await press("Read from Radio");
			await page.waitForTimeout(500);
			const d = page.locator("dialog[open]").getByRole("button", { name: /Discard/ });
			if (await d.count()) await d.click();
			await page.getByText(/^Read from the /).first().waitFor();
			await t.clear();
		},
		clear: () => page.evaluate(() => { document.querySelectorAll("dialog[open]").forEach((d) => d.close()); document.querySelector("#ed-messages, .ed-messages, #messages")?.replaceChildren(); }),
		ask: async () => { await t.clear(); await press("Write to Radio"); await yes.waitFor(); },
		write: async () => { await yes.click(); await page.getByText(/now holds this codeplug/).first().waitFor({ timeout: 30000 }); },
		large: async (v) => { await page.locator('[data-tab="rDisplay"]').first().click(); await page.locator("#rs-25").selectOption(String(v)); },
		undo: () => press("Undo") };
	try {
		await page.goto(`${base}/codeplug/index.html#sim-map&features=FM,DMR,P25,P25_TRUNK,NXDN,SIG_TONES,SPLASH_COLOR`, { waitUntil: "networkidle" });
		await t.clear();
		await t.read();	// the practice radio is made at the first connection
		await steps(t);
		assert.deepEqual(issues, []);
		console.log(`ok   ${name}`);
	} catch (e) {
		failed++;
		console.log(`FAIL ${name}: ${e.message.split("\n").slice(0, 8).join(" | ")}`, issues, (await page.locator("dialog[open], .ed-messages").allInnerTexts().catch(() => [])).join(" / ").slice(0, 500));
		await page.screenshot({ path: out(`radios-fail-${failed}.png`) }).catch(() => {});
	}
	await ctx.close();
}

const A = plug("Cedar", 3, 2), B = plug("Mesa", 5, 4);
await run("a codeplug of one radio written to another goes whole, and says what goes", async (t) => {
	await t.plugIn(0x11, A);
	await t.read();
	await t.plugIn(0x22, B);
	await t.ask();
	assert.equal(await t.page.locator("#write-lost").count(), 1, "the warning");
	assert.match(await t.page.locator("#write-lost").innerText(), /5 of the 5/);
	await t.page.screenshot({ path: out("radios-lost.png") });
	await t.write();
	const now = decode(await t.holds());
	assert.deepEqual(now.channels.map((c) => [c.name, c.kind]), [["Cedar 1", 2], ["Cedar 2", 2], ["Cedar 3", 2]], "names and kinds");
});
await run("a change undone after a write is written too", async (t) => {
	await t.plugIn(0x11, A);
	await t.read();
	await t.large(1);
	await t.ask();
	await t.write();
	const with1 = entries((await t.holds()).bytes);
	await t.undo();
	await t.ask();
	await t.write();
	const after = entries((await t.holds()).bytes);
	assert.notDeepEqual(with1, entries(A), "the first write changed the settings");
	assert.deepEqual(after, entries(A), "the second put them back");
});
await run("what the radio wrote itself stays through a second write", async (t) => {
	const own = CodeplugImage.from(A.slice());
	await t.plugIn(0x11, A);
	await t.read();
	putArea(own.bytes, [...dedupe(decodeArea(A).entries), { key: LEARNED, value: tone }]);
	await t.plugIn(0x11, own.bytes);
	for (const v of [1, 0, 1]) {
		await t.large(v);
		await t.ask();
		assert.equal(await t.page.locator("#write-changed").count(), 0, "nothing to warn about");
		await t.write();
		assert.equal(entries((await t.holds()).bytes).get(LEARNED), [...tone].join(), "the tone it learned");
	}
});
await run("a channel changed in the radio's menus is said before a write", async (t) => {
	await t.plugIn(0x11, A);
	await t.read();
	const m = decode(CodeplugImage.from(A.slice()));
	m.channels[1].name = "Harbor";
	await t.plugIn(0x11, encode(m).bytes);
	await t.large(1);
	await t.ask();
	assert.match(await t.page.locator("#write-changed").innerText(), /Channels: 1/);
	assert.equal(await t.page.locator("#write-lost").count(), 0);
	await t.page.screenshot({ path: out("radios-changed.png") });
});
await browser.close();
if (failed) process.exitCode = 1;
