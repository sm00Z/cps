// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The fixer (Flasher > Troubleshooting): its rules alone (static/js/flasher/fixrules.js), then every fault the simulated
// radio can have, looked at in the page. The look must change nothing on the radio. Then the way from one repair to the
// next, a whole repair, the practice pages it leads to, and the problem report, which must hold no private data.
//   node sm00z/qa/server.cjs . &      node sm00z/qa/fixer.mjs [names of runs...]
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { out } from "./out.mjs";
import { state, ways, recommend, mayInstall, SEES } from "../../static/js/flasher/fixrules.js";
import * as diag from "../../static/js/diag.js";

const only = process.argv.slice(2), want = (n) => !only.length || only.includes(n);
const F = (o = {}) => ({ running: false, boot: true, same: 180, total: 180, kind: "sm00z", noted: false, now: null, empty: false, codec: true, cal: true, newer: false, ...o });
if (want("rules")) {
	for (const [o, st] of [[{}, "whole"], [{ codec: false }, "nocodec"], [{ cal: false }, "nocal"], [{ cal: null }, "whole"], [{ same: 90 }, "part"], [{ same: 3 }, "other"],
		[{ same: 90, running: true }, "other"], [{ same: 0, empty: true, kind: "unknown" }, "empty"], [{ same: 0, kind: "classic" }, "stock"], [{ same: 0, kind: "newer" }, "stock"],
		[{ same: 0, kind: "open" }, "open"], [{ same: 0, kind: "unknown" }, "unknown"], [{ same: 0, kind: "classic", noted: true }, "unknown"],
		[{ same: 0, kind: "classic", noted: true, now: "WaveX" }, "open"], [{ boot: false }, "boot"], [{ total: 0, same: 0 }, "other"]]) assert.equal(state(F(o)), st, JSON.stringify(o));
	assert.equal(state(null), "noreach");
	const can = { stock: true, factory: false };
	assert.deepEqual(ways("dark", F(), can), ["restart", "recovery", "stock", "report"]);
	assert.deepEqual(ways("partway", F({ same: 90 }), can), ["install", "recovery", "stock", "report"]);
	assert.deepEqual(ways("partway", F({ same: 90 }), {}), ["install", "recovery", "report"], "the app can't put Baofeng's back");
	assert.deepEqual(ways("dark", F({ same: 0, kind: "unknown", empty: true }), can), ["recovery", "stock", "report"], "no installation on a radio of unknown kind");
	assert.deepEqual(ways("dark", F({ boot: false }), can), ["report"], "nothing that writes");
	assert.deepEqual(ways("novoice", F({ codec: false }), can)[0], "install");
	assert.deepEqual(ways("deaf", F({ newer: true }), can), ["recovery", "stock", "report"]);
	assert.deepEqual(ways("dark", null, can), ["report"]);
	assert.deepEqual(ways("dark", null, { factory: true }), ["factory", "report"]);
	for (const see of SEES) for (const o of [{}, { same: 9 }, { boot: false }, { kind: "unknown", same: 0 }, { cal: false }, null]) {
		const f = o && F(o), w = ways(see, f, can);
		assert.equal(w.at(-1), "report");
		if (!["channels", "back"].includes(see) && w.includes("install")) assert(mayInstall(f));
		// one after the other, it always ends at the report
		const tried = []; for (let r; (r = recommend(w, tried)) !== "report";) tried.push(r);
		assert.deepEqual([...tried, "report"], w);
		assert.equal(recommend(w, [...w]), "report");
	}
	console.log("ok   rules");
}
if (want("clean")) {
	diag.reset();
	diag.configure({ tool: "editor", version: "v2.1", context: () => ({ radio: { git: "0e1f2a3", uid: "00112233445566778899aabbccddeeff", flash: 1048576 }, vendor: { name: "my own radio.zip", size: 1048576 }, lat: 44.12 }) });
	diag.hide("my own radio.zip");
	diag.note("radio found", { serial: "FT1234AB", uid: "0011223344556677", bytes: 1048576 });
	diag.note("shown: Channel Pine Dispatch has no tone");
	diag.note("restore file my own radio.zip, then other.bin and DM32.NRF.01.049.bin");
	diag.note("at 44.12345, -110.54321 from W1ABC 3101234 a@b.org on 5C:F3:70:11:22:33");
	const e = new Error('Pine Dispatch in C:\\Users\\someone\\My Files\\x.zip is bad'); e.stack = `Error: x\n    at f (https://example.org/a/static/js/editor/app.js?v=1:2:3)\n    at g (file:///C:/Users/someone/site/static/js/diag.js:4:5)\n    at /home/someone/x/y.js:1:1`;
	diag.error("write", e);
	const text = diag.reportText("Pine Dispatch is silent", ["Pine Dispatch", "Harbor"]), [own, rest] = [text.slice(0, text.indexOf("PROGRAM")), text.slice(text.indexOf("PROGRAM"))];
	assert.match(own, /Pine Dispatch is silent/, "the person's own words stay");
	for (const bad of ["Pine", "someone", "my own", "other.bin", "44.12", "110.54", "W1ABC", "3101234", "a@b.org", "5C:F3", "0011223344", "FT1234AB", "example.org", "My Files"]) assert(!rest.includes(bad), `${bad} in:\n${rest}`);
	for (const good of ["DM32.NRF.01.049.bin", "0e1f2a3", "editor/app.js", "1048576", "a message was shown"]) assert(rest.includes(good), `${good} missing:\n${rest}`);
	console.log("ok   clean");
}

const base = (process.env.QA_BASE || "http://127.0.0.1:47325"), UID = "00112233445566778899aabbccddeeff";
const browser = await chromium.launch({ args: ["--no-sandbox"] });
let failed = 0;
async function run(name, hash, steps, { cps = false } = {}) {
	if (!want(name)) return;
	const ctx = await browser.newContext({ viewport: { width: 1100, height: 1000 }, acceptDownloads: true });
	const page = await ctx.newPage(), issues = [];
	page.setDefaultTimeout(20000);
	page.on("pageerror", (e) => issues.push(e.message));
	page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|did not take the loader|boot ROM stopped waiting|did not respond|did not answer|no clean re/.test(m.text())) issues.push(m.text()); });
	if (cps) await page.addInitScript(() => { window.sm00zProgram = "cps"; });
	await page.route("**/flasher/fakec7000.js*", async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text())
		.replace('q128: { jedec: "c84018", uid: null }', `q128: { jedec: "852018", uid: "${UID}" }`).replace("this.open = false;", "this.open = false; globalThis.__radio = this;") }); });
	await page.route("**/flasher/app.js*", async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace("speed: 8, stubEntry", "speed: 300, stubEntry") }); });
	const b = (re) => page.getByRole("button", { name: re }).last();
	const t = { page, b, text: () => page.locator("#flasher").innerText(), shot: (w) => page.screenshot({ path: out(`fixer-${name}-${w}.png`), fullPage: true }),
		open: async () => { await page.goto(`${base}/flash/${hash}`, { waitUntil: "networkidle" }); await page.evaluate(() => { document.querySelectorAll("dialog[open]").forEach((d) => d.close()); window.__was = { p: window.__radio.progmem.slice(), d: window.__radio.q128.slice() }; });
			await page.waitForTimeout(700); },
		help: () => page.locator("button.choice", { hasText: "Troubleshooting" }).click(),
		see: (id) => page.locator(`[data-fix=${id}]`).click(),
		// the cable, the radio off and on, until sel shows
		connect: async (sel = "#fix-best") => {
			for (let i = 0; i < 300 && !(await page.locator(sel).count()); i++) {
				for (const n of [/Choose Cable/, /Radio Is Off/]) if (await b(n).count()) {
					if (/Off/.test(n.source)) await page.evaluate(() => window.__radio.powerOff());
					await b(n).click({ timeout: 1000 }).catch(() => {});
					if (/Off/.test(n.source)) { await page.waitForTimeout(300); await page.evaluate(() => window.__radio.powerOn()); }
				}
				if (await b(/^Continue$/).count()) await b(/^Continue$/).click({ timeout: 1000 }).catch(() => {});
				await page.waitForTimeout(150);
			}
			await page.locator(sel).waitFor({ timeout: 1000 });
		},
		look: async (see) => { await t.help(); await t.see(see); await b(/check the radio/).click(); await t.connect(); },
		is: async (st, best) => { assert.deepEqual([await page.locator("#fix-state").getAttribute("data-state"), await page.locator("#fix-best").getAttribute("data-fix")], [st, best]); },
		same: async () => assert.deepEqual(await page.evaluate(() => { const r = window.__radio, w = window.__was; return [r.progmem.every((v, i) => v === w.p[i]), r.q128.every((v, i) => v === w.d[i]), r.writes]; }), [true, true, 0], "the look changed the radio") };
	try {
		await t.open();
		await steps(t);
		assert(!/flash\.fix\.|report\.\w+/.test(await page.locator("body").innerText()), "a text without words");
		assert(!/^(null|undefined)$/m.test(await page.locator("body").innerText()), "a null on the page");
		assert.deepEqual(issues, []);
		console.log(`ok   ${name}`);
	} catch (e) {
		failed++;
		console.log(`FAIL ${name}: ${e.message.slice(0, 600)}\n     ${(await t.text().catch(() => "")).replace(/\n+/g, " | ").slice(0, 1200)}\n     ${issues.join("; ").slice(0, 500)}`);
		await t.shot("FAIL").catch(() => {});
	}
	await ctx.close();
}
const fault = (name, hash, see, st, best, more = null, opt = {}) => () => run(name, hash, async (t) => { await t.look(see); await t.is(st, best); await t.same(); await t.shot("found"); await more?.(t); }, opt);
const cps = { cps: true };
const jobs = [
	fault("dead", "#sim=dm32-dead", "dark", "whole", "restart", async (t) => {
		// restart, no help, then Recovery
		await t.b(/^Restart the Radio$/).click(); await t.page.locator("#fix-restarted").waitFor();
		assert.match(await t.page.evaluate(() => window.__radio.events.join()), /reset|rom/);
		await t.b(/still not right/).click(); await t.is("whole", "recovery"); await t.shot("next");
		await t.b(/^Open Recovery$/).click(); await t.page.waitForURL(/rescue\/app\/index\.html#sim/);
		await t.open(); await t.help(); await t.page.locator("#fix-last").waitFor(); await t.shot("last");
		await t.b(/still not right/).click(); await t.connect(); await t.is("whole", "stock");
	}, cps),
	fault("halfway", "#sim=dm32-halfway", "partway", "part", "install", async (t) => {
		await t.b(/^Install sm00Z$/).click();
		for (let i = 0; i < 200 && !(await t.b(/^Back Up and Verify$/).count()); i++) { const n = t.page.locator(".nav-forward button").last(); if (await n.count() && await n.isEnabled()) await n.click({ timeout: 1000 }).catch(() => {}); await t.page.waitForTimeout(200); }
		const got = t.page.waitForEvent("download"); await t.b(/^Back Up and Verify$/).click();
		const zip = readFileSync(await (await got).path());
		if (await t.page.locator("#first-file").waitFor({ timeout: 15000 }).then(() => true, () => false)) await t.page.locator("#first-file input").setInputFiles({ name: "x.zip", mimeType: "application/zip", buffer: zip });
		for (let i = 0; i < 300 && !(await t.page.evaluate(() => window.__radio.writes > 30)); i++) {
			for (const x of await t.page.locator("[data-agree]").all()) if (!(await x.isChecked())) await x.check();
			const n = t.page.locator(".nav-forward button").last(); if (await n.count() && await n.isEnabled()) await n.click({ timeout: 1000 }).catch(() => {}); await t.page.waitForTimeout(200);
		}
		for (let i = 0; i < 80 && !(await t.page.locator("#first-channels").count()); i++) {
			for (const n of ["Practice: Turn Radio Off", "Practice: Turn Radio On"]) if (await t.b(n).count()) { await t.b(n).click({ timeout: 1000 }).catch(() => {}); await t.page.waitForTimeout(400); }
			if (await t.b(/^Check Again$/).count()) { await t.page.waitForTimeout(1200); await t.b(/^Check Again$/).click({ timeout: 1000 }).catch(() => {}); }
			await t.page.waitForTimeout(400);
		}
		await t.page.locator("#first-channels").waitFor();
		assert.deepEqual(await t.page.evaluate(() => { const r = window.__radio, w = window.__was; return [r.progmem.subarray(0, 0xC000).every((v, i) => v === w.p[i]), r.q128.every((v, i) => v === w.d[i])]; }), [true, true], "the start-up area and the data memory stay");
		await t.b(/^Finish$/).click(); await t.help(); await t.b(/^It works now$/).click(); await t.page.locator("#fix-done").waitFor();
		await t.b(/^Finish$/).click(); await t.help(); await t.page.locator("[data-fix=dark]").waitFor();
	}, cps),
	fault("erased", "#sim=dm32-erased", "dark", "empty", "recovery", async (t) => assert.equal(await t.page.locator("button[data-fix=install]").count(), 0), cps),
	fault("web", "#sim=dm32-erased", "dark", "empty", "recovery", async (t) => {
		assert.match(await t.text(), /not on this page/); assert.equal(await t.b(/^Open Recovery$/).count(), 0);
		await t.b(/still not right/).click(); await t.is("empty", "stock"); await t.b(/^Choose the Backup or File$/).click(); await t.page.locator("input[type=file]").waitFor({ state: "attached" });
	}),
	fault("nocodec", "#sim=dm32-nocodec", "novoice", "nocodec", "install", null, cps),
	fault("nocal", "#sim=dm32-nocal", "deaf", "nocal", "recovery", null, cps),
	fault("badstart", "#sim=dm32-badstart", "dark", "boot", "report", async (t) => assert.equal(await t.page.locator("button[data-fix]").count(), 0), cps),
	fault("running", "#sim=dm32", "deaf", "other", "install", null, cps),
	fault("stock", "#sim=dm32-stock", "stopped", "stock", "restart", null, cps),
	fault("stock-partway", "#sim=dm32-stock", "partway", "stock", "install", null, cps),
	fault("newer", "#sim=dm32-newer", "deaf", "stock", "restart", null, cps),
	fault("unknown", "#sim=dm32-unknown", "stopped", "unknown", "recovery", null, cps),
	fault("n2ugs", "#sim=dm32-n2ugs", "stopped", "open", "install", null, cps),
	fault("slowcable", "#sim=dm32-slowcable", "partway", "stock", "install", null, cps),
	() => run("deafcable", "#sim=dm32-deafcable", async (t) => {
		await t.help(); await t.see("dark"); await t.b(/check the radio/).click(); await t.connect("#flasher .flasher .notice.bad:not(.progress-stay)"); await t.shot("cable");
		await t.page.locator("#fix-cant a").click(); await t.is("noreach", "report"); await t.shot("noreach"); await t.same();
		await t.b(/^Try the check again$/).click(); await t.page.locator("#fix-cant").waitFor();
	}, cps),
	() => run("romfail", "#sim=dm32-romfail", async (t) => {
		await t.help(); await t.see("light"); await t.b(/check the radio/).click(); await t.connect("#flasher .flasher .notice.bad:not(.progress-stay)");
		await t.page.locator("#fix-cant a").click(); await t.is("noreach", "report"); await t.same();
	}, cps),
	() => run("unplugged", "#sim=dm32-dead", async (t) => {
		await t.help(); await t.see("dark"); await t.b(/check the radio/).click();
		await t.page.evaluate(() => { const r = window.__radio, send = r.send.bind(r); r.send = (x) => { if (!document.querySelector("#flasher").innerText.includes("start-up area, the firmware")) send(x); }; });
		await t.connect("#flasher .flasher .notice.bad:not(.progress-stay)"); assert.match(await t.text(), /The radio stopped answering/); await t.same(); await t.shot("lost");
		await t.b(/^Go on without it$/).click(); await t.is("noreach", "report");
	}, cps),
	() => run("unchecked", "#sim=dm32", async (t) => {
		await t.help(); await t.shot("see"); await t.see("channels"); assert.equal(await t.page.locator("#fix-best").getAttribute("data-fix"), "codeplug");
		await t.b(/^← Back$/).click(); await t.see("back"); assert.equal(await t.page.locator("#fix-best").getAttribute("data-fix"), "recovery");
		await t.page.locator("button[data-fix=stock]").click(); await t.page.locator("input[type=file]").waitFor({ state: "attached" }); await t.same();
	}, cps),
	() => run("report", "#sim=dm32-badstart", async (t) => {
		await t.look("dark"); await t.b(/^See the Report$/).click();
		await t.page.locator(".report-text").fill("My words"); const shown = await t.page.locator(".report-preview").textContent(); await t.shot("preview");
		const got = t.page.waitForEvent("download"); await t.b(/^Save This Report$/).click(); const d = await got;
		assert.match(d.suggestedFilename(), /^sm00z-report-[\d-]+\.txt$/);
		assert.equal(readFileSync(await d.path(), "utf8"), shown, "the file is what was shown");
		assert.match(shown, /My words/); assert.match(shown, /"state": "boot"/); assert(!shown.includes(UID.slice(0, 14)) && !shown.includes("127.0.0.1"), "private data");
	}, cps),
	() => run("spanish", "#sim=dm32", async (t) => {
		await t.page.goto(`${base}/es/flash/#sim=dm32-dead`, { waitUntil: "networkidle" }); await t.page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
		await t.page.locator("button.choice").nth(5).click(); await t.page.getByText("¿Qué ve?").waitFor(); await t.see("dark"); await t.page.getByText("Primero, lo sencillo").waitFor();
	}, cps),
];
// four at a time
await Promise.all([0, 1, 2, 3].map(async () => { for (let j; (j = jobs.shift());) await j(); }));
await browser.close();
console.log(failed ? `${failed} FAILED` : "FIXER all passed");
process.exit(failed ? 1 : 0);
