// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The rules of a first installation (static/js/flasher/firstinstall.js) alone, then in the flasher's page on simulated
// radios (nothing reaches a real one): the classic radio, a newer one, one with other firmware, one nobody knows, and
// Baofeng's file for the wrong kind of radio. After every run the radio's memory is compared with what it was.
//   node sm00z/qa/server.cjs . &      [KEEP_BACKUP=a.zip] node sm00z/qa/firstinstall.mjs [names of runs...]
// KEEP_BACKUP keeps the simulated radio's backup, for firstchannels.mjs (STOCK_BACKUP)
import { chromium } from "playwright";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { out } from "./out.mjs";
import * as f from "../../static/js/flasher/firstinstall.js";
import { stockHeader } from "./stockfile.mjs";

const only = process.argv.slice(2), want = (n) => !only.length || only.includes(n);
const bytes = (s, n = 0x8000) => { const b = new Uint8Array(n); b.set(new TextEncoder().encode(s), 0x100); return b; };
const kind = (s, o = {}) => f.radioKind(bytes(s), { appStart: 0, slot: 0x8000, codec: true, ...o }).kind;
if (want("rules")) {
	for (const [s, k] of [["DM32.NRF.01.049\0", "classic"], ["DM32.01.L01.048\0", "classic"], ["DM32.01.01.032\0", "classic"], ["DM32.NRFB.01.050\0", "newer"],
		["DM32.NRFB.01.047\0", "newer"], ["DM32.NRFC.01.051\0", "unknown"], ["DM32.01.01.050\0", "unknown"], ["", "unknown"], ["RadioFoundry", "open"], ["WaveX 1.7", "open"],
		["RadioFoundry sm00Z", "sm00z"]]) assert.equal(kind(s), k, s);
	assert.equal(kind("DM32.NRF.01.049\0", { codec: false }), "unknown", "a known name with an unknown codec isn't a known firmware");
	const image = Uint8Array.from({ length: 0x7000 }, (_, i) => (i * 7 + (i >> 8) * 31) & 255), part = new Uint8Array(0x8000).fill(255);
	part.set(image.subarray(0, 0x5000));
	assert.equal(f.radioKind(part, { appStart: 0, slot: 0x8000, image }).kind, "sm00z", "an installation that stopped");
	assert.equal(kind("", { was: { kind: "newer", version: "x" } }), "newer", "known from before");
	assert.equal(kind("RadioFoundry", { was: { kind: "newer" } }), "newer");
	assert.equal(kind("DM32.NRFB.01.050\0", { was: { kind: "classic" } }), "newer", "its own firmware counts before a note");
	const yes = { tx: true, warranty: true, law: true };
	assert.deepEqual(f.blockers(null), ["unknown"]);
	assert.deepEqual(f.blockers({ kind: "unknown", checked: true, full: true, agreed: yes, typed: f.SENTENCE }), ["unknown"]);
	assert.deepEqual(f.blockers({ kind: "classic" }), ["backup", "tx", "warranty", "law"]);
	assert.deepEqual(f.blockers({ kind: "classic", checked: true, agreed: yes }), []);
	assert.deepEqual(f.blockers({ kind: "newer", checked: true, agreed: yes }), ["full", "sentence"]);
	assert.deepEqual(f.blockers({ kind: "newer", checked: true, full: true, agreed: yes, typed: " i can live with losing THIS radio. " }), []);
	assert.deepEqual(f.blockers({ kind: "open", checked: true, agreed: yes }), ["open"]);
	assert.deepEqual([f.stockFits("newer", "classic"), f.stockFits("classic", "newer"), f.stockFits("newer", "newer"), f.stockFits("open", "newer"), f.stockFits("classic", null)], ["wrong", "wrong", "ok", "ask", "ask"]);
	assert.equal(f.runsSm00z({ features: "FM,RX_ONLY" }), true);
	assert.equal(f.runsSm00z({ features: ["FM"], version: { preset: "full" } }), false);
	console.log("ok   rules");
}

const base = process.env.QA_BASE || "http://127.0.0.1:47325", UID = "00112233445566778899aabbccddeeff";
const browser = await chromium.launch({ args: ["--no-sandbox"] });
let failed = 0;
async function run(name, hash, steps, { note = null, platform = null, cps = null, uid = UID } = {}) {
	if (!want(name)) return;
	const ctx = await browser.newContext({ viewport: { width: 1100, height: 1000 }, acceptDownloads: true });
	const page = await ctx.newPage(), issues = [];
	page.setDefaultTimeout(15000);
	page.on("pageerror", (e) => issues.push(e.message));
	page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|disk full|did not take the loader|boot ROM stopped waiting|did not respond/.test(m.text())) issues.push(m.text()); });
	if (platform) await page.addInitScript((p) => { Object.defineProperty(navigator, "platform", { value: p }); Object.defineProperty(navigator, "userAgentData", { value: { platform: p } }); }, platform);
	const kept = [];
	if (cps) {	// as in sm00Z CPS, whose own program saves the backup (sm00z/qa/programs.mjs checks that side)
		await page.addInitScript(() => { window.sm00zProgram = "cps"; });
		await page.route("**/flasher/c7000ui.js*", async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace("if (inCps && !S().sim)", "if (inCps)") }); });
		await page.route("**/sm00z-backup?*", (r) => { const b = r.request().postDataBuffer(); kept.push(b); const name = new URL(r.request().url()).searchParams.get("name");
			return r.fulfill(cps(kept.length) ? { json: { name, path: `/Backups/${name}`, sha256: createHash("sha256").update(b).digest("hex") } } : { status: 500, json: { error: "disk full" } }); });
	}
	// the simulated radio has an ID, answers fast, and is in reach of this check
	await page.route("**/flasher/fakec7000.js*", async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text())
		.replace('q128: { jedec: "c84018", uid: null }', `q128: { jedec: "852018", uid: ${JSON.stringify(uid)} }`).replace("this.open = false;", "this.open = false; globalThis.__radio = this;") }); });
	await page.route("**/flasher/app.js*", async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text())
		.replace("speed: 8, stubEntry", "speed: 300, stubEntry").replace("S.backupParts = [];\n\tconst m =", `S.backupParts = [];\n\t${note ? `S.simNotes = { v: { "sm00z-radio-kinds": ${JSON.stringify(JSON.stringify({ [UID]: note }))} }, getItem(k) { return this.v[k] ?? null; }, setItem(k, x) { this.v[k] = x; } };` : ""}\n\tconst m =`) }); });
	await page.goto(`${base}/flash/${hash}`, { waitUntil: "networkidle" });
	await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
	await page.evaluate(() => { window.__was = { p: window.__radio.progmem.slice(), d: window.__radio.q128.slice() }; });
	const next = () => page.locator(".nav-forward button").last();
	const t = { page, next, kept, text: () => page.locator("#flasher").innerText(),
		shot: (what) => page.screenshot({ path: out(`first-${name}-${what}.png`), fullPage: true }),
		has: (sel, ms = 30000) => page.locator(sel).waitFor({ timeout: ms }),
		written: () => page.evaluate(() => window.__radio.writes),
		// what changed: nothing, or the firmware alone
		same: async () => assert.deepEqual(await page.evaluate(() => { const r = window.__radio, w = window.__was; return [r.progmem.every((v, i) => v === w.p[i]), r.q128.every((v, i) => v === w.d[i]), r.writes]; }), [true, true, 0], "the radio changed"),
		done: async () => {
			await page.waitForFunction(() => /Verify Installation|complete and verified|sm00Z is installed|installed/i.test(document.querySelector("#flasher").innerText) && window.__radio.writes > 30, null, { timeout: 30000 });
			if (process.env.V) console.log(name, await page.evaluate(() => [window.__radio.writes, window.__radio.events.slice(-5).join()]));
			assert.deepEqual(await page.evaluate(() => { const r = window.__radio, w = window.__was; return [r.progmem.subarray(0, 0xC000).every((v, i) => v === w.p[i]), r.q128.every((v, i) => v === w.d[i])]; }), [true, true], "bootloader or data memory changed");
		},
		tick: (k) => page.locator(`[data-agree=${k}]`).check(),
		connect: async () => {	// the Update task, once the radio has started
			await page.waitForTimeout(2000);
			await page.locator("button.choice", { hasText: "Update" }).first().click();
			await page.getByRole("button", { name: "Connect" }).last().click();
			await page.getByText("Baofeng DM-32UV", { exact: true }).waitFor();
			t.first = await page.locator("#update-first").count() === 1;
			if (t.first) await t.shot("other");
		},
		// Install a radio by its kind, up to the check step
		toCheck: async (there = false) => {
			const on = () => next().filter({ hasNotText: "Back Up and Verify" });	// that one is pressed by read(): on a busy computer it came up just before this click
			if (!there) await page.locator("button.choice").filter({ has: page.locator("strong", { hasText: "Install" }) }).first().click();
			await page.locator("button.choice", { hasText: "DM-32UV" }).click();
			for (let i = 0; i < 150 && !(await page.getByRole("button", { name: "Back Up and Verify" }).count()); i++) {
				const off = page.getByRole("button", { name: /Radio Is Off/ });
				if (await off.count()) { await page.evaluate(() => window.__radio.powerOff()); await off.click(); await page.waitForTimeout(400); await page.evaluate(() => window.__radio.powerOn()); }
				else if (await on().count() && await on().isEnabled()) await on().click({ timeout: 1000 }).catch(() => {});
				await page.waitForTimeout(200);
			}
		},
		// the last step answers after a power cycle: until sel is there
		on: async (sel) => {
			for (let i = 0; i < 40 && !(await page.locator(sel).count()); i++) {
				for (const n of ["Practice: Turn Radio Off", "Practice: Turn Radio On"]) { const x = page.getByRole("button", { name: n }); if (await x.count()) { await x.click({ timeout: 1000 }).catch(() => {}); await page.waitForTimeout(400); } }
				if (await next().count() && await next().innerText().catch(() => "") === "Check Again") { await page.waitForTimeout(1500); await next().click({ timeout: 1000 }).catch(() => {}); }
				await page.waitForTimeout(500);
			}
		},
		read: async () => {
			const d = page.waitForEvent("download", { timeout: 30000 });
			await page.getByRole("button", { name: "Back Up and Verify" }).click();
			const got = await d;
			t.file = got.suggestedFilename();
			return readFileSync(await got.path());
		},
		pick: (data, file = "x.zip", sel = "#first-file input") => page.locator(sel).setInputFiles({ name: file, mimeType: "application/zip", buffer: Buffer.from(data) }),
	};
	try {
		await steps(t);
		assert.doesNotMatch(await t.text().catch(() => ""), /\b(flash|first)\.\w+\.\w+/, "a text's key instead of the text");
		assert.deepEqual(issues, []);
		console.log(`ok   ${name}`);
	} catch (e) {
		failed++;
		console.log(`FAIL ${name}: ${e.message.slice(0, 500)}\n     ${(await t.text().catch(() => "")).replace(/\n+/g, " | ").slice(0, 1500)}\n     ${issues.join("; ").slice(0, 500)}`);
		await t.shot("FAIL").catch(() => {});
	}
	await ctx.close();
}
let copyDone;	// a backup of the classic radio, for the runs that restore it on another
const copyOfClassic = new Promise((r) => { copyDone = r; });
const three = async (t) => { for (const k of ["tx", "warranty", "law"]) { assert.equal(await t.next().isEnabled(), false); await t.tick(k); } };

await Promise.all([
	run("classic", "#sim=dm32-stock", async (t) => {
		await t.toCheck();
		assert.equal(await t.page.locator("#first-recovery").count(), 0, "on Windows Recovery is here");
		assert.doesNotMatch(await t.text(), /Skip the read|Use a Stock File/);
		await t.shot("before");
		const zip = await t.read();
		await t.has("#first-file"); await t.shot("file");
		assert.equal(await t.next().isEnabled(), false, "on without the file checked");
		const bad = Buffer.from(zip); bad[bad.length >> 1] ^= 1;
		await t.pick(bad); await t.page.getByText("That isn't the file just saved").waitFor();
		assert.equal(await t.next().isEnabled(), false);
		await t.pick(zip); await t.page.waitForFunction(() => !document.querySelector("#first-file"));
		await t.next().click(); await t.has("#first-agree"); await t.shot("agree");
		await t.page.waitForTimeout(500);
		await t.same();
		await three(t);
		await t.page.locator("[data-agree=law]").uncheck();
		assert.equal(await t.next().isEnabled(), false, "a box taken back");
		await t.tick("law"); await t.next().click(); await t.done();
		await t.on("#first-channels"); await t.shot("channels");
		if (process.env.KEEP_BACKUP) writeFileSync(process.env.KEEP_BACKUP, zip);
		await t.page.getByRole("link", { name: "Get Your First Channels" }).click();
		await t.page.getByRole("heading", { name: "Get your first channels" }).waitFor();
	}, { platform: "Windows" }),
	run("newer", "#sim=dm32-newer", async (t) => {
		await t.toCheck();
		await t.has("#first-recovery"); await t.shot("mac");
		await t.read();
		await t.has("#first-newer"); await t.shot("warning");
		assert.match(await t.text(), /DM32\.NRFB\.01\.050/);
		assert.equal(await t.next().isEnabled(), false, "on without a full backup");
		const d = t.page.waitForEvent("download", { timeout: 30000 });
		await t.page.getByRole("button", { name: "Make the Full Backup" }).click();
		const got = await d, zip = readFileSync(await got.path());
		assert.match(got.suggestedFilename(), /Full-Backup/); assert.doesNotMatch(t.file, /Full/); assert.match(await t.text(), new RegExp(got.suggestedFilename()));
		await t.has("#first-file"); await t.pick(zip); await t.page.waitForFunction(() => !document.querySelector("#first-file"));
		await t.next().click(); await t.has("#first-sentence");
		await three(t);
		assert.equal(await t.next().isEnabled(), false, "on without the sentence");
		await t.page.locator("#first-sentence").fill("yes"); assert.equal(await t.next().isEnabled(), false);
		await t.same();
		await t.page.locator("#first-sentence").fill("i can live with losing this radio"); await t.shot("agree");
		await t.next().click(); await t.page.getByText(/to write|written/).first().waitFor(); await t.shot("writing"); await t.done();
		// the full backup is one Recovery takes
		const { openBackup } = await import("../../rescue/app/rescue.js"), b = await openBackup(new Uint8Array(zip));
		assert.deepEqual([b.uid, b.progmem.length, b.data.length], [UID, 0x100000, 0x1000000]);
		await t.on("#newer-next");
		await t.has("#newer-next", 1000); await t.shot("after");
	}, { platform: "macOS" }),
	run("unknown", "#sim=dm32-unknown", async (t) => {
		await t.toCheck(); await t.read();
		await t.has("#first-stop"); await t.shot("stop");
		assert.match(await t.text(), /DM32\.NRFC\.01\.051/);
		assert.equal(await t.next().count(), 0, "no way on");
		await t.same();
	}),
	run("other-firmware", "#sim=dm32-n2ugs", async (t) => {	// through Update: still sm00Z's first installation
		await t.connect();
		for (let i = 0; i < 100 && !(await t.page.getByRole("button", { name: "Back Up and Verify" }).count()); i++) {
			if (await t.next().count() && await t.next().isEnabled()) await t.next().click({ timeout: 1000 }).catch(() => {});
			await t.page.waitForTimeout(200);
		}
		assert.equal(t.first, true, "it said this is a first installation");
		const zip = await t.read();
		await t.has("#first-open"); await t.shot("open");
		await t.pick(zip); await t.page.waitForFunction(() => !document.querySelector("#first-file"));
		await t.next().click(); await t.has("#first-agree"); await three(t);
		assert.equal(await t.next().isEnabled(), false);
		await t.same();
		await t.tick("open"); await t.next().click(); await t.done();
	}),
	...["stock", "newer", "unknown"].map((m) => run(`update-${m}`, `#sim=dm32-${m}`, async (t) => {	// Update on a radio with Baofeng's firmware leads to Install
		await t.page.waitForTimeout(2000);
		await t.page.locator("button.choice", { hasText: "Update" }).first().click();
		await t.page.getByRole("button", { name: "Connect" }).last().click();
		await t.has("#update-stock"); if (m === "newer") await t.shot("stock"); await t.same();
		await t.page.getByRole("button", { name: "Go to Install" }).click();
		await t.page.locator("button.choice", { hasText: "DM-32UV" }).waitFor();
		await t.toCheck(true); await t.read();
		await t.has({ stock: "#first-file", newer: "#first-newer", unknown: "#first-stop" }[m]); await t.same();
	})),
	// the radio changed for another one after the check: everything again, the backup too
	run("swapped", "#sim=dm32-stock", async (t) => {
		await t.toCheck();
		const zip = await t.read(), first = t.file;
		copyDone(zip);
		await t.has("#first-file"); await t.pick(zip); await t.page.waitForFunction(() => !document.querySelector("#first-file"));
		await t.next().click(); await three(t);
		await t.page.evaluate(() => { const r = window.__radio; r.powerOff(); r.ids.q128.uid = "ffeeddccbbaa99887766554433221100"; });
		for (let i = 0; i < 4 && !/^Connect/.test(await t.page.locator("#flasher h2").first().innerText()); i++) { await t.page.locator(".nav-back button").first().click(); await t.page.waitForTimeout(300); }
		await t.page.evaluate(() => window.__radio.powerOn());
		for (let i = 0; i < 100 && !(await t.page.getByRole("button", { name: "Back Up and Verify" }).count()) && !/First, a backup|Back up and check/i.test(await t.page.locator("#flasher h2").first().innerText()); i++) {
			const off = t.page.getByRole("button", { name: /Radio Is Off/ });
			if (await off.count()) { await t.page.evaluate(() => window.__radio.powerOff()); await off.click(); await t.page.waitForTimeout(400); await t.page.evaluate(() => window.__radio.powerOn()); }
			else {	// (never the button of the step it leads to, which may be drawn by now)
				const on = t.page.locator(".nav-forward button").filter({ hasNotText: "Back Up" }).last();
				if (await on.count()) await on.click({ timeout: 1000 }).catch(() => {});
			}
			await t.page.waitForTimeout(200);
		}
		await t.page.waitForTimeout(500); await t.shot("again");
		assert.doesNotMatch(await t.text(), new RegExp(first.slice(0, 30)), "the other radio's backup isn't named");
		assert.ok(await t.page.getByRole("button", { name: "Back Up and Verify" }).isEnabled(), "a backup of this one is asked for");
		await t.same();
	}),
	...[["restore-own", UID, "", 0], ["restore-other", "ffeeddccbbaa99887766554433221100", "", 2], ["restore-noid", null, "", 2], ["restore-wrong", "ffeeddccbbaa99887766554433221100", "newer", 1]].map(([name, uid, kind, what]) =>
		run(name, `#sim=dm32${kind && `-${kind}`}`, async (t) => {	// a backup of the classic radio, on that radio and on others
			const zip = want("swapped") ? await copyOfClassic : assert.fail("needs the run swapped");
			await t.page.locator("button.choice", { hasText: "Restore" }).first().click();
			await t.pick(zip, "Mine.zip", "input[type=file]");
			await t.page.waitForTimeout(500);
			const end = async () => await t.page.locator("#stock-wrong, #stock-sure").count() || (await t.next().count() && (await t.next().innerText().catch(() => "")) === "Restore" && await t.next().isEnabled());
			for (let i = 0; i < 100 && !await end(); i++) {
				const b = t.next(), off = t.page.getByRole("button", { name: /Radio Is Off/ });
				if (await off.count()) { await t.page.evaluate(() => window.__radio.powerOff()); await off.click(); await t.page.waitForTimeout(400); await t.page.evaluate(() => window.__radio.powerOn()); }
				else if (await b.count() && await b.isEnabled() && !/^(Restore|Select a Firmware File)$/.test(await b.innerText())) await b.click({ timeout: 1000 }).catch(() => {});	// the second comes with the refusal, and leaves it
				await t.page.waitForTimeout(200);
			}
			await t.shot("asked"); await t.same();
			assert.deepEqual([await t.page.locator("#stock-wrong").count(), await t.page.locator("#stock-sure").count()], [what === 1 ? 1 : 0, what === 2 ? 1 : 0]);
			if (what === 2) { assert.equal(await t.next().isEnabled(), false); await t.tick("stock"); await t.next().click(); await t.page.waitForTimeout(300); assert.equal(await t.next().isEnabled(), true); }
			if (what === 1) assert.doesNotMatch(await t.next().innerText(), /^Restore$/);
		}, { uid })),
	run("cps", "#sim=dm32-stock", async (t) => {
		await t.toCheck();
		await t.page.getByRole("button", { name: "Back Up and Verify" }).click();
		await t.page.getByText("disk full").waitFor(); await t.shot("not-saved"); await t.same();
		assert.equal(await t.next().isEnabled() && /Next/.test(await t.next().innerText()), false, "on without a saved backup");
		await t.page.getByRole("button", { name: "Back Up and Verify" }).click();
		await t.page.getByText("saved and compared: /Backups/").waitFor(); await t.shot("saved");
		assert.equal(await t.page.locator("#first-file").count(), 0, "the program compared it already");
		assert.equal(t.kept.length, 2);
		await t.next().click(); await t.has("#first-agree"); await three(t); await t.next().click(); await t.done();
	}, { cps: (n) => n > 1 }),
	...[["blind", null], ["blind-known", { kind: "classic", file: "Mine.zip", date: "2026-12-20T10:00:00Z" }]].map(([name, note]) => run(name, "#sim=dm32-romfail", async (t) => {
		await t.page.locator("button.choice").filter({ has: t.page.locator("strong", { hasText: "Install" }) }).first().click();
		await t.page.locator("button.choice", { hasText: "DM-32UV" }).click();
		for (let i = 0; i < 100 && !/Which Radio Is This/.test(await t.text()); i++) {
			const off = t.page.getByRole("button", { name: /Radio Is Off/ }), mode = t.page.locator("button:visible, a:visible").filter({ hasText: /update mode/i });
			if (await mode.count()) await mode.first().click({ timeout: 1000 }).catch(() => {});
			else if (await off.count()) { await t.page.evaluate(() => window.__radio.powerOff()); await off.click(); await t.page.waitForTimeout(300); await t.page.evaluate(() => window.__radio.powerOn()); }
			else if (await t.next().count() && await t.next().isEnabled()) await t.next().click({ timeout: 1000 }).catch(() => {});
			await t.page.waitForTimeout(250);
		}
		assert.match(await t.text(), /Which Radio Is This/); await t.shot("mode"); await t.same();
		if (!note) return assert.equal(await t.next().count(), 0);
		assert.match(await t.text(), /Mine\.zip/);
		await three(t); assert.equal(await t.next().isEnabled(), false); await t.tick("same");
		await t.next().click(); await t.page.waitForTimeout(500); await t.shot("on"); assert.doesNotMatch(await t.text(), /Which Radio Is This/); await t.same();
	}, { note })),
	run("update", "#sim=dm32", async (t) => {	// a radio on sm00Z: as quick as before
		await t.connect();
		await t.next().click();
		await t.done();
		assert.equal(await t.page.locator("#first-agree").count(), 0); assert.equal(t.first, false);
	}),
	...[["stock-wrong", "newer", 1], ["stock-right", "classic", 0], ["stock-unsure", null, 2]].map(([name, k, what]) => run(name, "#sim=dm32", async (t) => {
		const file = await stockHeader();
		await t.page.locator("button.choice", { hasText: "Restore" }).first().click();
		await t.pick(file, "DM32.01.01.049.bin", "input[type=file]");
		await t.page.waitForTimeout(500);
		for (let i = 0; i < 80 && !(await t.page.locator("#stock-wrong, #stock-sure").count()); i++) {
			if (what === 0 && (await t.next().innerText().catch(() => "")) === "Restore" && await t.next().isEnabled()) break;
			const b = t.next();
			if (await b.count() && await b.isEnabled() && !/^Restore$/.test(await b.innerText())) await b.click({ timeout: 1000 }).catch(() => {});
			await t.page.waitForTimeout(200);
		}
		await t.shot("file"); await t.same();
		if (what === 1) { await t.has("#stock-wrong", 1000); assert.doesNotMatch(await t.next().innerText(), /^Restore$/); }
		if (what === 0) { assert.equal(await t.page.locator("#stock-sure, #stock-wrong").count(), 0); await t.next().click(); await t.done(); }
		if (what === 2) { await t.has("#stock-sure", 1000); assert.equal(await t.next().isEnabled(), false); await t.tick("stock"); await t.next().click();
			await t.page.waitForFunction(() => { const b = [...document.querySelectorAll(".nav-forward button")].at(-1); return b?.innerText === "Restore" && !b.disabled; }); await t.next().click(); await t.done(); }
	}, { note: k && { kind: k } })),
]);
await browser.close();
process.exit(failed ? 1 : 0);
