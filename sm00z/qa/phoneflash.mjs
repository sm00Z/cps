// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The Android app's firmware page in a browser, at a phone's size, on a simulated radio (static/js/flasher/fakec7000.js; nothing
// reaches a real one): an update, an install on a radio with its original firmware, another project's firmware, and firmware
// writes stopped at several places (the radio's power, the cable, the app closed), each finished again afterwards. After every
// run: the program memory holds exactly the chosen firmware, the bootloader and the data memory are as they were.
//   node sm00z/qa/server.cjs . &      node sm00z/qa/phoneflash.mjs [names of runs...]
// Every request sent is kept in flash-frames.json (hex) for the app's lock (requests.mjs, sm00z/android RadioGuardTest).
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { out } from "./out.mjs";
import { appSide } from "./appside.mjs";
import { FakeC7000, c7000Simulation } from "../../static/js/flasher/fakec7000.js";
import { slotBytes, locateCodec } from "../../static/js/flasher/c7000.js";

const base = (process.env.QA_BASE || "http://127.0.0.1:47325"), ROOT = new URL("../../", import.meta.url).pathname;
const json = (f) => JSON.parse(readFileSync(ROOT + f, "utf8"));
const only = process.argv.slice(2), frames = new Set();
const own = json("data/releases.json").releases.find((r) => r.variant === "scanner");
// the site's data as the app's build makes it, with the simulated radio's codec among the known ones
const boards = json("data/flash-boards.json");
boards.c7000 = (await c7000Simulation(boards.c7000, "dm32", 7000)).c;
const NAME = own.name.split(" (")[0];	// such as "sm00Z v2.0.3"
const site = { ...json("data/site.json"), reports: { sentry_dsn: "", api: "" }, community: "", repo: "" };
// another project's firmware, as someone picks it by hand: the packed image without sm00Z's name. OTHER=<file.bin> tries a real one
const OTHER = process.env.OTHER || out("other-project.bin");
if (!process.env.OTHER) writeFileSync(OTHER, Buffer.from(readFileSync(ROOT + own.image).toString("latin1").replaceAll("sm00Z", "Cedar"), "latin1"));

const browser = await chromium.launch({ args: ["--no-sandbox"] });
const failed = [];

async function run(name, { stock = false, text, image = own.image, kept = !stock, viewport = { width: 384, height: 780 }, battery, speed = 400 }, steps) {
	if (only.length && !only.includes(name)) return;
	const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
	const page = await ctx.newPage(), issues = [], busy = [], saved = [];
	page.setDefaultTimeout(9000);
	page.on("pageerror", (e) => { if (!/cable was disconnected/.test(e.message)) issues.push(e.message); });
	page.on("console", (m) => { if (m.type() === "error" && !/write failed|unhandled failed: .*cable was disconnected/.test(m.text())) issues.push(`${m.text()} ${m.location().url}`); });
	page.on("request", (r) => { if (!r.url().startsWith(`${base}/`)) issues.push(`outside: ${r.url()}`); });
	await page.route("**/data/site.json*", (r) => r.fulfill({ json: site }));
	await page.route("**/data/flash-boards.json*", (r) => r.fulfill({ json: boards }));
	await page.exposeFunction("qaFrame", (hex) => { frames.add(hex); });
	await page.exposeFunction("qaSaved", (file, b64) => { saved.push({ file, size: b64.length * 3 / 4 }); });
	await page.exposeFunction("qaBusy", (what) => { busy.push(what); });
	await page.addInitScript(appSide);
	// the radio runs here, so it outlasts the page (which may be closed in the middle)
	const sim = await c7000Simulation(json("data/flash-boards.json").c7000, "dm32", 7000, null, text), slotAt = sim.c.boards.dm32.slot[0];
	if (!stock) {
		const slot = slotBytes(sim.c, "dm32", await locateCodec(sim.progmem, sim.c, "dm32"));
		const old = Uint8Array.from({ length: 0xC0000 }, (_, i) => (i * 7 + (i >> 8) * 13) & 0xFF);
		old.set(new TextEncoder().encode("RadioFoundry"), 0x1000);
		sim.progmem.fill(0xFF, sim.c.app_start);
		sim.progmem.set(old, sim.c.app_start);
		sim.progmem.set(slot, slotAt);
	}
	const radio = new FakeC7000({ progmem: sim.progmem, speed, romWindow: 2500, board: "DM-32UV",
		ids: { progmem: { jedec: "c84014", uid: null }, q128: { jedec: "852018", uid: "00112233445566778899aabbccddeeff" } } });
	const before = { prog: Buffer.from(radio.progmem), data: Buffer.from(radio.q128) };
	const pump = setInterval(() => {
		const st = radio.stream;
		if (st?.buf.length) page.evaluate((b) => window.__qaIn?.(b), Buffer.from(st.take(st.buf.length)).toString("base64")).catch(() => {});
	}, 2);
	await page.exposeFunction("qaRadioOpen", () => { radio.stream = radio.makeStream(); });
	await page.exposeFunction("qaRadioWrite", (b64) => radio.stream.write(new Uint8Array(Buffer.from(b64, "base64"))));
	await page.addInitScript((battery) => {
		const s = { buf: new Uint8Array(0), take(n) { const o = s.buf.slice(0, n); s.buf = s.buf.slice(n); return o; },
			write: (d) => { let t = ""; for (const x of d) t += String.fromCharCode(x); if (window.__qa.out) throw new Error("NetworkError|The cable was disconnected."); return window.qaRadioWrite(btoa(t)); } };
		window.__qaIn = (b64) => { const d = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), n = new Uint8Array(s.buf.length + d.length); n.set(s.buf); n.set(d, s.buf.length); s.buf = n; };
		window.__qa.radio = async () => { s.buf = new Uint8Array(0); await window.qaRadioOpen(); return s; };
		window.__qa.plug("USB2.0-Serial");
		if (battery) { const info = window.AndroidApp.info; window.AndroidApp.info = () => JSON.stringify({ ...JSON.parse(info()), battery }); }
	}, battery);
	let n = 0;
	const t = {
		page, radio, busy, saved,
		shot: async (what) => { await page.waitForTimeout(150); await page.screenshot({ path: out(`flash-${name}-${++n}-${what}.png`) }); },
		sees: (x, timeout = 15000) => page.locator("body").getByText(x).filter({ visible: true }).first().waitFor({ timeout }),
		tap: (x) => page.locator("button:visible, a:visible").filter({ hasText: x }).last().click(),
		on: () => radio.powerOn(), off: () => radio.powerOff(), cut: (k) => { radio.cutAfter = k; }, written: () => radio.writes,
		fits: async (what) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${what} is wider than the screen`),
	};
	t.firmware = async () => {
		const img = readFileSync(image.startsWith("/") ? image : ROOT + image), now = Buffer.from(radio.progmem);
		const r = { image: now.subarray(0xC000, 0xC000 + img.length).equals(img), boot: now.subarray(0, 0xC000).equals(before.prog.subarray(0, 0xC000)),
			codec: now.subarray(slotAt).equals(before.prog.subarray(slotAt)) === kept, data: before.data.equals(Buffer.from(radio.q128)) };
		assert.deepEqual(r, { image: true, boot: true, codec: true, data: true });
	};
	const from = Date.now();
	try {
		await steps(t);
		assert.deepEqual(issues, []);
		assert.equal(busy.at(-1) || "", "", "still busy");
		console.log(`ok   ${name} (${Math.round((Date.now() - from) / 1000)} s; ${await t.written()} sectors written; busy: ${[...new Set(busy)].filter(Boolean).join(", ")})`);
	} catch (e) {
		failed.push(name);
		console.log(`FAIL ${name}: ${e.message.split("\n").slice(0, 6).join(" ").slice(0, 400)}\n     issues: ${issues.map((x) => x.split("\n")[0]).join("; ").slice(0, 900)}\n     page: ${(await page.locator("#flasher").innerText().catch(() => "")).replace(/\n+/g, " | ").slice(0, 700)}`);
		await page.screenshot({ path: out(`flash-${name}-FAIL.png`), fullPage: true }).catch(() => {});
	}
	clearInterval(pump);
	radio.powerOff();
	await ctx.close();
}

// The notice before the first installation
async function understood(page, shot) {
	const ok = page.getByRole("button", { name: "I Understand, Continue" });
	await ok.waitFor();
	await shot("notice");
	await ok.click();
}
// From the start page to the first sector written
async function startUpdate({ page, tap, sees, on, shot, fits }, more = async () => {}, instead = null) {
	await on();
	await page.waitForTimeout(2800);	// it starts its firmware
	await page.goto(`${base}/phone/index.html`, { waitUntil: "networkidle" });
	await sees(`This app has ${NAME}`);
	await page.getByRole("link", { name: /Update radio/ }).click();
	await sees("Plug the programming cable into the radio, and into this phone"); await shot("update"); await fits("update");
	await understood(page, shot);
	await tap("Connect"); await sees(`Installing ${NAME}`); await shot("found"); await fits("found");
	await more();
	await page.locator(".nav-forward button").last().click();
	await sees("No full backup of this radio was made with this phone"); await shot("reminder"); await fits("reminder");
	if (instead) return instead();
	await tap(/^Install$/);
}
const wroteAll = async ({ sees, firmware, shot, fits, on, off, page, tap }) => {
	await sees(/sectors? written|Restarting|restarted|restarts/i, 60000);
	await page.waitForTimeout(500);
	await firmware();
	await fits("done");
};
// after a stop: the radio is found again through its boot ROM, which no failed write can harm
async function again(t, first) {
	await t.sees(/Try again|Install Again|Resume/i, 90000);	// it asks a silent radio several times and waits for it first
	await t.shot("stopped"); await t.fits("stopped");
	assert.equal(await t.page.locator(".app-nav").isVisible(), true, "the navigation is back after a stop");
	await first();
}

// Install with a file picked by hand, up to the step after the firmware's
async function pickOther(t) {
	await t.page.goto(`${base}/phone/index.html`, { waitUntil: "networkidle" });
	await t.page.getByRole("link", { name: /Install or repair/ }).click();
	await understood(t.page, t.shot);
	await t.tap("Install: first time");
	const pick = t.page.locator("#own-file");
	await t.tap("Baofeng DM-32UV");
	await pick.waitFor();
	await pick.locator("summary").click();
	await pick.locator('input[type="file"]').first().setInputFiles(OTHER);
	await t.sees("This isn't sm00Z"); await t.shot("other"); await t.fits("other");
	assert.equal(await t.page.locator(".nav-forward button").last().isDisabled(), true, "went on without the box");
	await t.page.locator("#other-firmware input").check();
	t.agree = true;
}
// until that many sectors are written
const sectors = async (t, n) => { for (let i = 0; i < 2000 && t.written() < n; i++) await t.page.waitForTimeout(5); assert.ok(t.written() >= n && t.written() < 190, `${t.written()} written`); };

const cut = (k) => async (t) => {
	await t.cut(k);
	await startUpdate(t);
	await again(t, async () => {
		await t.tap(/Again/);
		await t.page.waitForTimeout(1500); await t.shot("again");
		await finish(t);
	});
};
// from wherever the page is, on to the end, switching the radio on when it waits for that
async function finish(t, ms = 40000) {
	let last = "";
	const until = Date.now() + ms;
	while (Date.now() < until) {
		const text = await t.page.locator("#flasher").innerText();
		last = `radio ${t.radio.state}, ${t.radio.events.slice(-6).join(" ")}`;
		if (/restarting|restarted|Finish/i.test(text) && await t.page.locator(".stepper [aria-current=step]").innerText().then((x) => /Verify|Finish|Done/i.test(x)).catch(() => false)) return wroteAll(t);
		const off = t.page.getByRole("button", { name: "Radio Is Off" });
		if (await off.count()) { t.off(); await t.shot("radio-off"); await off.click(); await t.page.waitForTimeout(300); continue; }
		if (/turn (the radio|it) on/i.test(text) && t.radio.state === "off") { await t.on(); await t.page.waitForTimeout(400); continue; }
		const radio = t.page.locator(".choice:visible", { hasText: "Baofeng DM-32UV" });
		if (await radio.count()) { await radio.click(); continue; }
		if (t.agree) for (const x of await t.page.locator("[data-agree]:visible").all()) await x.check({ timeout: 2000 }).catch(() => {});
		if (t.agree && await t.page.locator("#first-sentence:visible").count()) await t.page.locator("#first-sentence").fill("I can live with losing this radio", { timeout: 2000 }).catch(() => {});
		const full = t.page.getByRole("button", { name: "Make the Full Backup" });
		if (await full.count()) { await t.shot("newer"); await t.fits("newer"); await full.click({ timeout: 2000 }).catch(() => {}); await t.page.waitForTimeout(400); continue; }
		const go = t.page.locator(".nav-forward button:visible:enabled").last();
		if (await go.count()) await go.click({ timeout: 2000 }).catch(() => {});
		await t.page.waitForTimeout(400);
	}
	throw new Error(`it never finished: ${last}`);
}

await Promise.all([
	run("update", {}, async (t) => {
		await startUpdate(t);
		await t.page.waitForTimeout(300); await t.shot("running");
		await finish(t); await t.shot("done");
		assert.ok(t.busy.includes("Installing the firmware"));
	}),
	run("first-sector", {}, cut(0)),
	run("middle", {}, cut(60)),
	run("cable", {}, async (t) => {	// pulled in the middle, and plugged in again
		await startUpdate(t);
		await sectors(t, 50);
		await t.page.evaluate(() => { window.__qa.out = true; window.__androidSerial.error(7, "The cable was disconnected."); window.__qa.plug(""); });
		await again(t, async () => {
			await t.page.evaluate(() => { window.__qa.out = false; window.__qa.plug("USB2.0-Serial"); });
			await t.page.locator(".nav-forward button").last().dblclick();	// an impatient tap is no harm
			await finish(t);
		});
	}),
	run("app-closed", {}, async (t) => {	// in the middle; the radio, half written, was switched off
		await startUpdate(t);
		await sectors(t, 90);
		t.page.on("dialog", (d) => d.accept());
		await t.page.goto(`${base}/phone/index.html`, { waitUntil: "networkidle" });
		t.off();
		t.busy.push("");	// the app clears it with the page (MainActivity onPageStarted)
		await t.page.getByRole("link", { name: /Install or repair/ }).click();
		await t.tap("Install: first time");
		await finish(t);
	}),
	run("backup-first", { speed: 100000 }, async (t) => {	// the reminder's own button; the phone then remembers it
		await startUpdate(t, async () => {}, async () => {
			await t.tap("Make a full backup first"); await t.page.waitForTimeout(500); await t.shot("backup"); await t.fits("backup");
			await t.page.locator(".nav-forward button:visible:enabled").last().click();
			await t.sees(/Downloads\/sm00Z as|backup is saved|Backup saved|Restart Radio/i, 45000); await t.shot("backed-up");
		});
		assert.equal(t.saved.length, 1);
		assert.ok(t.busy.includes("Reading the radio"));
		const radios = JSON.parse(await t.page.evaluate(() => window.AndroidApp.radios()));
		assert.equal(radios["00112233445566778899aabbccddeeff"].backups[0].file, t.saved[0].file);
		assert.equal(t.written(), 0);
	}),
	run("practice", {}, async (t) => {
		await t.page.goto(`${base}/phone/more.html`, { waitUntil: "networkidle" });
		await t.page.getByRole("link", { name: /Practice an update/ }).click();
		await understood(t.page, t.shot);
		await t.sees("Practice mode"); await t.page.waitForTimeout(1500);	// the simulated radio starts
		await t.tap("Connect"); await t.sees(`Installing ${NAME}`);
		await t.page.locator(".nav-forward button").last().click();
		await t.sees(/Verify Installation/, 40000); await t.shot("done");
		assert.equal(t.written(), 0, "practice never reaches the radio");
	}),
	run("other", { image: OTHER }, async (t) => {	// over a radio that runs something else
		await t.on(); await t.page.waitForTimeout(2800);
		await pickOther(t); await finish(t); await t.shot("done");
	}),
	run("other-stock", { image: OTHER, stock: true }, async (t) => {
		await pickOther(t); await finish(t); await t.shot("done");
		assert.equal(await t.page.locator('[data-agree="tx"]').count(), 0, "it doesn't say this radio can't transmit");
		assert.equal(t.saved.length, 1, "the original firmware is saved first");
	}),
	run("last-sector", {}, cut(193)),
	run("low-battery", { battery: 12 }, async (t) => {
		await startUpdate(t);
		await t.sees("battery is at 12%"); await t.shot("battery");
		assert.equal(await t.written(), 0);
	}),
	run("install", { stock: true }, async (t) => {
		await t.page.goto(`${base}/phone/index.html`, { waitUntil: "networkidle" });
		await t.page.getByRole("link", { name: /Install or repair/ }).click();
		await t.sees("Choose a Task"); await t.shot("start"); await t.fits("start");
		assert.equal(await t.page.getByText("Restore a radio").count(), 0, "no restore in this version");
		await understood(t.page, t.shot);
		await t.tap("Install: first time"); await t.page.waitForTimeout(800); await t.shot("radio");
		await assert.rejects(finish(t, 12000), /never finished/, "installed without the three boxes");
		assert.equal(await t.written(), 0); await t.shot("agree"); await t.fits("agree");
		assert.equal(t.saved.length, 1, "the original firmware is saved first");
		t.agree = true;
		await finish(t); await t.shot("done");
	}),
	run("install-newer", { stock: true, text: "DM32.NRFB.01.050", speed: 100000 }, async (t) => {
		await t.page.goto(`${base}/phone/index.html`, { waitUntil: "networkidle" });
		await t.page.getByRole("link", { name: /Install or repair/ }).click();
		await understood(t.page, t.shot);
		await t.tap("Install: first time");
		t.agree = true;
		await finish(t); await t.shot("done");
		assert.equal(t.saved.length, 2, "the program memory, then the full backup");
	}),
	run("install-unknown", { stock: true, text: "DM32.NRFC.01.051" }, async (t) => {
		await t.page.goto(`${base}/phone/index.html`, { waitUntil: "networkidle" });
		await t.page.getByRole("link", { name: /Install or repair/ }).click();
		await understood(t.page, t.shot);
		await t.tap("Install: first time");
		t.agree = true;
		await assert.rejects(finish(t, 15000), /never finished/);
		await t.sees("doesn't know this radio"); await t.shot("stop"); await t.fits("stop");
		assert.equal(await t.written(), 0);
	}),
	run("fixer", {}, async (t) => {
		await t.on(); await t.page.waitForTimeout(2800);
		await t.page.goto(`${base}/phone/index.html`, { waitUntil: "networkidle" });
		await t.page.getByRole("link", { name: /Install or repair/ }).click();
		await understood(t.page, t.shot);
		await t.tap("Troubleshooting"); await t.shot("see"); await t.fits("see");
		await t.tap("An installation or update stopped"); await t.sees("USB adapter in the phone"); await t.shot("simple"); await t.fits("simple");
		await t.tap("check the radio"); await t.shot("connect"); await t.tap("Choose Cable");
		await t.page.locator("#fix-best").waitFor({ timeout: 60000 }); await t.shot("found"); await t.fits("found");
		assert.equal(await t.page.locator("#fix-best").getAttribute("data-fix"), "install");
		assert.equal(await t.page.locator("button[data-fix=stock]").count(), 0, "the app can't put Baofeng's firmware back");
		await t.tap("Save a problem report"); await t.shot("report"); await t.fits("report");
		await t.tap("Save This Report"); for (let i = 0; i < 100 && !t.saved.length; i++) await t.page.waitForTimeout(100); assert.match(t.saved.at(-1)?.file || "", /^sm00z-report-.*\.txt$/);
		await t.tap("Close"); assert.equal(await t.written(), 0);
		await t.tap("Restore a full backup"); await t.page.waitForURL(/rescue\/app\/index\.html/); await t.shot("recovery");
	}),
]);
writeFileSync(out("flash-frames.json"), JSON.stringify([...frames]));
console.log(failed.length ? `FAILED: ${failed.join(", ")}` : "all passed", frames.size, "requests");
await browser.close();
process.exit(failed.length ? 1 : 0);
