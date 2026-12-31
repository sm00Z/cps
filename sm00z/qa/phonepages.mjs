// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The codeplug editor's sections inside the Android app: every one drawn at a phone's or tablet's size and none wider than
// the screen, records changed, added, moved and deleted through the app's lists and forms, Back a step at a time, and the
// recordings of a simulated radio.
//   node sm00z/qa/server.cjs . &      node sm00z/qa/phonepages.mjs <codeplug.bin> [phone|tablet|sideways]
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { out } from "./out.mjs";
import { appSide } from "./appside.mjs";
const [codeplug, size = "phone", only = ""] = process.argv.slice(2);
const viewport = size === "tablet" ? { width: 1200, height: 800 } : size === "sideways" ? { width: 915, height: 400 } : { width: 384, height: 780 }, phone = size !== "tablet";
const browser = await chromium.launch({ args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });	// (sound without a tap: as MainActivity.kt sets it)
const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.setDefaultTimeout(8000);
const issues = [], saved = [];
page.on("pageerror", (e) => issues.push(e.stack));
page.on("console", (m) => { if (m.type() === "error") issues.push(`${m.text()} ${m.location().url}`); });
const frames = new Set();
await page.exposeFunction("qaFrame", (hex) => { frames.add(hex); });
await page.exposeFunction("qaBusy", () => {});
await page.exposeFunction("qaSaved", (name, b64) => { saved.push({ name, bytes: Buffer.from(b64, "base64") }); });
await page.addInitScript(appSide);
const base = (process.env.QA_BASE || "http://127.0.0.1:47325");
let n = 0;
const shot = async (name) => { await page.waitForTimeout(250); await page.screenshot({ path: out(`${size}p-${String(++n).padStart(2, "0")}-${name}.png`) }); };
const wide = [];
const fits = async (what) => {
	const over = await page.evaluate(() => {
		const list = [...document.querySelectorAll(".ed-view *, dialog[open], dialog[open] *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.closest(".app-chips"); });
		return list.slice(0, 2).map((e) => `${e.tagName}.${e.className}`.slice(0, 60));
	});
	if (over.length || await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) wide.push(`${what}: ${over.join(", ")}`);
};
const button = (name) => page.getByRole("button", { name, exact: true });
const top = () => page.locator("dialog[open]").last();
const back = async () => { const r = await page.evaluate(() => window.__appBack()); await page.waitForTimeout(120); return r; };
const title = () => page.locator(".app-title").innerText();
const go = async (tab) => { if (phone && await page.evaluate(() => document.documentElement.dataset.place) !== "menu" && !await back()) await page.locator(".app-nav a[data-place=codeplug]").click(); await page.locator(`[data-tab="${tab}"]`).click(); };
const row = (text) => page.locator(".row", { hasText: text }).first();
const field = (label) => top().getByLabel(label, { exact: true }).first();
const find = (text) => page.locator(".ed-view .ed-filter").first().fill(text);

async function open(hash = "") {
	await page.goto(`${base}/phone/index.html`);
	await page.goto(`${base}/codeplug/index.html${hash}`, { waitUntil: "networkidle" });
}
async function load() {
	await open();
	await page.locator(".ed-toolbar input[type=file]").setInputFiles(codeplug);
	await page.getByText(/^Opened/).waitFor();
}

async function sections() {
	await load(); await shot("menu"); await fits("menu");
	for (const tab of await page.locator(".ed-tabs [data-tab]").evaluateAll((l) => l.map((x) => x.dataset.tab))) {
		await go(tab); await shot(tab); await fits(tab);
		if (tab === "talkgroups") {
			await button("More").click(); await top().getByText("Folders and import").click(); await shot("tg-tree"); await fits("tree");
			assert.equal(await back(), true);
		}
	}
}
// Records through the lists and forms. The model itself is read from the saved draft's file, so what is checked is what a write would send
const model = async () => {
	if (phone && await page.evaluate(() => document.documentElement.dataset.place) !== "menu") await page.locator(".app-nav a[data-place=codeplug]").click();
	const before = saved.length;
	await page.locator(".ed-menu > summary").click();
	await button("Codeplug File (.bin)").click();
	for (let k = 0; k < 40 && saved.length === before; k++) await page.waitForTimeout(100);
	const { decode } = await import("../../static/js/codeplug/model.js");
	const { openFile } = await import("../../static/js/editor/files.js");
	return decode((await openFile("x.bin", new Uint8Array(saved.at(-1).bytes))).image);
};
async function records() {
	await load();
	const first = await model(), zone = first.zones[0], c0 = first.channels.find((c) => c.mode === "fm");	// one with a frequency of its own
	// a channel: filters, its form, a wrong value, Back that asks
	await go("channels");
	assert.equal(await page.locator(".app-chip-btn").first().innerText(), `All ${first.channels.length}`);
	await button("FM").click(); await page.waitForTimeout(100);
	assert.equal(await page.locator('.rows .mode-tag:not([data-mode="fm"])').count(), 0, "only FM");
	await button("FM").click();
	await find(c0.name); await row(c0.name).locator(".row-main").click(); await shot("channel"); await fits("channel form");
	await field("Name").fill("PHONE EDIT 1");
	assert.equal(await back(), true); await shot("ask");
	await button("Keep editing").click();
	const rx = top().locator("#f-rxHz"); await rx.fill("nonsense"); await button("Done").click();
	assert.ok(await top().locator(".notice.bad").isVisible(), "a wrong frequency is refused"); await shot("channel-wrong");
	await rx.fill("155.7525");
	await top().locator("#f-zones").click(); await shot("channel-zones");
	const last = first.zones.at(-1);
	if (await top().locator(".ed-filter").isVisible()) await top().locator(".ed-filter").fill(last.name);	// (a short list has none)
	 await top().locator(".app-sheet-item", { hasText: last.name }).first().click();
	await top().getByRole("button", { name: "Done" }).click(); await button("Done").click();
	assert.equal(await page.locator("dialog[open]").count(), 0, "the form closed");
	let m = await model();
	let c = m.channels.find((x) => x.number === c0.number);
	assert.equal(c.name, "PHONE EDIT 1"); assert.equal(c.rxHz, 155752500);
	assert.ok(m.zones.at(-1).channels.includes(c), "the channel is in the zone chosen");
	assert.equal(m.channels.length, first.channels.length);
	// Back without a change asks nothing; Drop the changes keeps none
	await go("channels"); await find(""); await row("PHONE EDIT 1").locator(".row-main").click(); await back();
	assert.equal(await page.locator("dialog[open]").count(), 0);
	await row("PHONE EDIT 1").locator(".row-main").click(); await field("Name").fill("DROPPED"); await back(); await button("Drop the changes").click();
	assert.equal(await page.locator("dialog[open]").count(), 0);
	assert.equal(await page.getByText("DROPPED").count(), 0);
	// one added and not kept, one added and kept, one deleted and brought back, one deleted
	const count = () => page.locator(".app-chip-btn").first().innerText();
	await button("Add").click(); await shot("channel-new"); await back(); assert.equal(await count(), `All ${first.channels.length}`, "not kept");
	await button("Add").click(); await field("Name").fill("PHONE NEW"); await top().locator("#f-rxHz").fill("154.28"); await button("Done").click();
	assert.equal(await count(), `All ${first.channels.length + 1}`); await shot("channel-added");
	await row("PHONE NEW").locator(".row-main").click(); await button("Delete").click(); await shot("deleted");
	assert.equal(await count(), `All ${first.channels.length}`);
	await page.locator(".app-undo").getByRole("button").click(); assert.equal(await count(), `All ${first.channels.length + 1}`, "brought back");
	await page.waitForTimeout(100);
	// several at once: held down, two chosen, moved, bulk edited
	await page.locator(".rows").evaluate((e) => { e.scrollTop = 0; }); await page.waitForTimeout(100);
	const held = page.locator(".rows .row-main").nth(1), box = await held.boundingBox();
	await page.mouse.move(box.x + 100, box.y + 30); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up();
	assert.equal(await title(), "1 chosen");
	await page.locator(".rows .row-main").nth(2).click(); assert.equal(await title(), "2 chosen"); await shot("choosing"); await fits("choosing");
	const names = await page.locator(".rows .row.is-on strong").allInnerTexts();
	await page.locator(".rows-picks").getByRole("button", { name: "Move Down" }).click();
	assert.deepEqual(await page.locator(".rows .row.is-on strong").allInnerTexts(), names);
	await page.locator(".rows-picks").getByRole("button", { name: /Bulk Edit/ }).click(); await shot("bulk"); await fits("bulk");
	await button("Cancel").click();
	assert.equal(await back(), true); assert.equal(await title(), phone ? "Channels" : "Codeplug");
	// a zone: named, a channel taken out, one added, one moved
	await go("zones"); await find(zone.name); await page.locator(".rows .row-main").first().click(); await shot("zone"); await fits("zone form");
	await top().locator("#m-name").fill("PHONE ZONE");
	await top().locator(".app-member").first().click(); await shot("member"); await button("Remove").click();
	await button("Add channels").click(); if (await top().locator(".ed-filter").isVisible()) await top().locator(".ed-filter").fill("PHONE NEW"); await top().locator(".app-sheet-item").first().click(); await shot("add-channels"); await top().getByRole("button", { name: "Done" }).click();
	await top().locator(".app-member").last().click(); await button("Move to the top").click(); await button("Done").click();
	m = await model();
	assert.equal(m.zones[0].name, "PHONE ZONE");
	assert.deepEqual(m.zones[0].channels.map((x) => x.name), ["PHONE NEW", ...zone.channels.slice(1).map((x) => x.name)]);
	assert.equal(m.channels.length, first.channels.length + 1);
	// the other tables' forms, made from their columns
	await go("idRanges"); await button("Add").click(); await field("Name").fill("PHONE IDS"); await top().locator("#f-lo").fill("5000"); await top().locator("#f-hi").fill("5099"); await shot("id-range"); await fits("id range"); await button("Done").click();
	await go("fireTones"); await button("Add").click(); await field("Name").fill("PHONE FD"); await shot("fire-tone"); await fits("fire tone"); await button("Done").click();
	await go("contacts"); await find(first.contacts[3].name); await page.locator(".rows .row-main").first().click(); await shot("contact"); await field("Name").fill("PHONE TG"); await button("Done").click();
	m = await model();
	assert.deepEqual([m.idRanges.at(-1).name, m.idRanges.at(-1).lo, m.idRanges.at(-1).hi], ["PHONE IDS", 5000, 5099]);
	assert.equal(m.fireTones.at(-1).name, "PHONE FD");
	assert.equal(m.contacts.find((x) => x.name === "PHONE TG").id, first.contacts[3].id);
	assert.deepEqual(m.channels.filter((x) => x.contact).length, first.channels.filter((x) => x.contact).length, "the channels keep their contacts");
	// a system's form
	await go("systems"); await button("Edit").first().click(); await shot("system"); await fits("system form");
	const hunt = top().locator("table.data input").first(), was = await hunt.inputValue();
	await hunt.scrollIntoViewIfNeeded(); await shot("system-channels"); await hunt.fill("155.4900"); await button("Done").click();
	const had = (x) => (x.systems[0].entries || []).map((e) => JSON.stringify([e.cls, e.rxHz, e.raw && [...e.raw]])), before = had(m);
	m = await model();
	assert.equal(had(m).length, before.length, `the same number of entries (${was} changed)`); const now = had(m);	// (saving puts the control channels last, as on a computer)
	assert.deepEqual([before.filter((x) => !now.includes(x)).length, now.filter((x) => !before.includes(x)).map((x) => JSON.parse(x)[1])], [1, [155490000]], "one entry changed");
	await go("systems"); await button("Edit").first().click(); await top().locator("table.data tbody tr:visible").last().scrollIntoViewIfNeeded(); await shot("system-end"); await back();
	// what a sheet's search box must not do: bring up the keyboard before it is tapped
	await go("channels"); await page.locator(".app-chip-btn").last().click(); assert.equal(await page.evaluate(() => document.activeElement.tagName), "H2"); await back();
}

async function talkgroups() {
	await load();
	const { policyOf } = await import("../../static/js/editor/scannerpart.js");
	const first = await model(), sys = first.systems[0], tgs = first.contacts.filter((c) => c.type === "group" && (!c.mode || c.mode === "any" || c.mode === "p25"));
	const c = tgs.find((x) => !policyOf(sys).get(x.id) && tgs.filter((y) => y.name.includes(x.name)).length === 1);
	await go("talkgroups"); await find(c.name);
	await row(c.name).locator(".row-prio").click(); await shot("priority"); await fits("priority");
	await top().getByRole("button", { name: /^Priority 2/ }).click();
	assert.equal(await row(c.name).locator(".row-prio").innerText(), "P2");
	await row(c.name).locator(".row-prio").click(); await top().getByRole("button", { name: /^Locked out/ }).click();
	assert.equal(await row(c.name).locator(".row-prio").innerText(), "Off");
	let m = await model();
	assert.equal(policyOf(m.systems[0]).get(c.id), 0x02 | (policyOf(m.systems[0]).get(c.id) & ~3), "priority 2 and locked out"); assert.ok(policyOf(m.systems[0]).get(c.id) > 3);
	assert.deepEqual([...policyOf(m.systems[1])], [...policyOf(first.systems[1])], "the other systems are as they were");
	await go("talkgroups"); await row(c.name).locator(".row-prio").click(); await top().getByRole("button", { name: /^Locked out/ }).click();
	await row(c.name).locator(".row-prio").click(); await top().getByRole("button", { name: /^Use this in the/ }).click();
	m = await model();
	for (const s of m.systems.filter((x) => policyOf(x).size)) assert.equal(policyOf(s).get(c.id), 2, `${s.name} has it`);
	// its form: renamed, another ID, recorded, priority 1; the priority moves with the ID
	await go("talkgroups"); await row(c.name).locator(".row-main").click(); await shot("talkgroup"); await fits("talk group form");
	await field("Name").fill("PHONE TG"); await top().locator("#f-id").fill("65001"); await top().locator("#f-_prio").selectOption({ label: "1 (highest)" }); await top().locator("#f-rec").check(); await button("Done").click();
	await find("PHONE TG"); await shot("tg-edited");
	m = await model();
	const x = m.contacts.find((y) => y.name === "PHONE TG");
	assert.deepEqual([x.id, !!x.rec, policyOf(m.systems[0]).get(65001), policyOf(m.systems[0]).get(c.id)], [65001, true, 1, undefined]);
	assert.deepEqual(Object.keys(x).filter((k) => k.startsWith("_")), []);
	assert.equal(m.contacts.length, first.contacts.length);
	// filters, one added, several at once, another system
	await go("talkgroups"); await find(""); await button("Recorded").click(); await page.waitForTimeout(100); assert.equal(await page.locator(".rows .row").count(), m.contacts.filter((y) => y.rec).length); await button("Recorded").click();
	await button("Priority").click(); await shot("tg-priority"); assert.equal(await page.locator(".rows .row-prio.p1").first().innerText(), "P1"); await button("Priority").click();
	await page.locator(".app-chip-btn").first().click(); await shot("tg-groups"); await fits("groups"); await top().locator(".app-sheet-item").nth(1).click(); await shot("tg-group"); await page.locator(".app-chip-btn").first().click(); await top().locator(".app-sheet-item").first().click();
	await button("New talkgroup").or(button("New Talkgroup")).first().click(); await field("Name").fill("PHONE NEW"); await top().locator("#f-id").fill("65002"); await button("Done").click();
	await page.locator(".app-line").click(); await top().locator(".app-sheet-item").nth(1).click(); assert.ok((await page.locator(".app-line").innerText()).includes(first.systems.filter((y) => y.type === 3)[1].name));
	await button("More").click(); await top().getByText("Choose several").click(); await page.locator(".rows .row-main").nth(0).click(); await page.locator(".rows .row-main").nth(1).click(); assert.equal(await title(), "2 chosen"); await shot("tg-choosing");
	await page.locator(".rows-picks").getByRole("button", { name: "Record" }).click(); await top().getByText("Record when Manual", { exact: true }).click();
	assert.equal(await back(), true);
	m = await model();
	assert.equal(m.contacts.filter((y) => y.rec).length, 3); assert.equal(m.contacts.find((y) => y.name === "PHONE NEW").id, 65002);
	// the old page is still there
	await go("priorities"); await shot("priorities-list"); await page.locator(".ed-scanner-table").scrollIntoViewIfNeeded(); await shot("priorities-table"); await fits("priorities");
}

async function calls() {
	await open("#sim-calls");
	await shot("calls-start"); assert.equal(await title(), "Recordings"); await fits("calls start");
	await button("Get the list from the radio").click(); await page.locator(".phone-calls .row").first().waitFor(); await shot("calls-list"); await fits("calls");
	const rows = () => page.locator(".phone-calls .row").count();
	assert.equal(await rows(), 60);
	await page.locator(".phone-calls .row-main").nth(0).click(); await page.locator(".calls-card").waitFor(); await page.waitForTimeout(600); await shot("calls-playing"); await fits("player");
	const sound = () => page.locator(".calls-card .small").first().innerText();
	await page.waitForTimeout(1300); console.log("player", await sound(), await page.locator(".calls-card .calls-play").getAttribute("aria-label"));
	assert.ok(!(await sound()).startsWith("0:00 /"), `it plays: ${await sound()}`);
	const card = (name) => page.locator(".calls-card").getByRole("button", { name, exact: true });
	await card("Share").click(); await page.waitForFunction(() => window.__qa.shared); const wav = saved.at(-1);
	assert.match(wav.name, /\.wav$/); assert.equal(wav.bytes.subarray(0, 4).toString(), "RIFF");
	const had = saved.length; await card("Share").click(); await page.waitForTimeout(300); assert.equal(saved.length, had, "shared again without another copy");
	await card("Save").click(); await page.waitForTimeout(800); assert.equal(saved.length, had + 1);
	await card("Lock").click(); await card("Unlock").waitFor(); assert.equal(await page.locator(".phone-calls .calls-lock").count() >= 1, true); await shot("calls-locked");
	await card("Delete").click(); await top().getByRole("button", { name: "Delete" }).click(); await page.waitForTimeout(500); assert.equal(await rows(), 59); assert.equal(await page.locator(".calls-card").count(), 0, "the player goes with it");
	// several
	await button("More").click(); await shot("calls-menu"); await top().getByText("Choose several").click(); await page.locator(".phone-calls .row-main").nth(0).click(); await page.locator(".phone-calls .row-main").nth(1).click();
	assert.equal(await title(), "2 chosen"); await shot("calls-choosing"); await fits("calls choosing");
	await page.evaluate(() => { window.__qa.shared = null; }); await page.locator(".rows-picks").getByRole("button", { name: "Share" }).click(); await page.waitForFunction(() => window.__qa.shared); assert.match(saved.at(-1).name, /^Recordings 2 calls\.zip$/);
	await page.locator(".rows-picks").getByRole("button", { name: "Delete" }).click(); await top().getByRole("button", { name: "Delete" }).click(); await page.waitForTimeout(600); assert.equal(await rows(), 57);
	assert.equal(await back(), true); assert.equal(await title(), "Recordings");
	// the search, the log, Back out
	await button("Call log").click(); await button("Get the call log").click(); await page.locator(".phone-calls .row").first().waitFor(); await shot("calls-log"); await fits("log");
	await button("More").click(); await button("Save as CSV").click(); await page.waitForTimeout(500); assert.match(saved.at(-1).name, /\.csv$/);
	assert.equal(await back(), true); assert.equal(await rows(), 57); assert.equal(await back(), false, "Back leaves for the start page");
	await page.locator(".app-nav a[data-place=codeplug]").click(); await shot("calls-to-codeplug");
	await page.locator(".app-nav a[data-place=calls]").click(); assert.equal(await rows(), 57, "still listed");
	await button("More").click(); assert.equal(await top().getByText("debugging log").count(), 0, "no debugging log with a radio that keeps none"); await back();
	// a radio whose firmware keeps a debugging log
	await open("#sim-calls&features=FM,DMR,P25,P25_TRUNK,CALL_RECORD,TRACE_LOG");
	await button("Get the list from the radio").click(); await page.locator(".phone-calls .row").first().waitFor();
	await button("More").click(); await shot("calls-menu-log"); await top().getByText("Save the debugging log").click(); await page.waitForTimeout(800);
	assert.match(saved.at(-1).name, /^Debugging log .*\.txt$/); assert.match(saved.at(-1).bytes.toString(), /call group 1001 from 1000 on 1-7/);
	await button("More").click(); await top().getByText("Clear the debugging log").click(); await top().getByRole("button", { name: "Clear", exact: true }).click(); await page.waitForTimeout(500);
	await button("More").click(); await top().getByText("Save the debugging log").click(); await page.getByText(/The debugging log is empty\. Turn it on first/).waitFor(); await shot("calls-log-empty");
}
// Callers' names (DMR, MDC-1200) aren't written from the phone: their pages aren't offered, and a file keeps what it has
async function names() {
	await load();
	for (const tab of ["iddb", "mdcUnits", "aprsMap"]) assert.equal(await page.locator(`[data-tab="${tab}"]`).count(), 0, `${tab} is not in the app`);
	const named = process.env.NAMED;	// a codeplug with names, as names.mjs saves it (names.bin)
	if (!named) return;
	await open(); await page.locator(".ed-toolbar input[type=file]").setInputFiles(named); await page.getByText(/^Opened/).waitFor();
	const count = (await model()).iddb.count; assert.ok(count > 0, `the file's names are kept (${count})`);
}
// Satellites and SSTV pictures, with a radio that has them: the app gets the orbit data, a picture is saved, one deleted
async function space() {
	await open("#sim-calls");
	await button("Get the list from the radio").click(); await page.locator(".phone-calls .row").first().waitFor();	// connects
	await page.locator(".app-nav a[data-place=codeplug]").click();
	await go("satellites"); await shot("satellites"); await fits("satellites");
	const text = () => page.locator(".satellites").innerText(), tick = async (n) => { await page.locator(`tr[data-sat="${n}"] input`).click(); await page.waitForTimeout(200); };
	await tick(25544); await tick(67291);
	const answers = (a) => page.evaluate((x) => { window.__qa.orbits = x; }, a), asked = () => page.evaluate(() => window.__qa.orbitsAsked);
	const HEAD = "OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT";
	const line = (name, n) => `${name},2026-001A,${new Date(Date.now() - 2.2 * 864e5).toISOString().slice(0, 23)}000,15.5,.0006,51.6,52.6,180.8,179.2,0,U,${n},999,1,0,.65E-4,0`;
	await button("Update the orbit data").click(); await page.getByText(/didn.t answer/).first().waitFor();
	await answers([403, ""]); await button("Update the orbit data").click(); await page.getByText(/celestrak\.org refused/).first().waitFor();
	await answers([200, [HEAD, line("ISS (ZARYA)", 25544), line("SO-50", 27607)].join("\r\n")]); await button("Update the orbit data").click(); await page.getByText(/Not in this file: RS95S/).first().waitFor();
	assert.match(await text(), /2 days old/); await shot("satellites-data"); await fits("satellites with data");
	await answers([200, [HEAD, line("RS95S", 67291)].join("\r\n")]); await button("Get RS95S by itself").click(); await page.waitForTimeout(400);
	assert.deepEqual(await asked(), ["amateur", "amateur", "amateur", "67291"]); assert.ok(!/No data yet/.test(await text()));
	await button("Update the orbit data").click(); await page.getByText(/can be asked for again from/).first().waitFor(); assert.equal((await asked()).length, 4, "not asked again");
	await page.locator('tr[data-sat="25544"]').getByRole("button", { name: "Edit" }).click(); await shot("satellite"); await fits("satellite form"); await back();
	const m = await model(); assert.deepEqual(m.satellites.map((s) => [s.catalog, !!s.orbit]), [[25544, true], [67291, true]]);
	// the pictures
	await go("sstv"); await fits("pictures empty"); await button("Get the pictures from the radio").click(); await page.locator(".pic").nth(2).waitFor(); await shot("pictures"); await fits("pictures");
	const pic = page.locator(".pic"), had = saved.length;
	await pic.nth(0).getByRole("button", { name: "Save" }).click(); await page.waitForTimeout(500);
	assert.equal(saved.length, had + 1); assert.match(saved.at(-1).name, /^SSTV .*PD120\.png$/); assert.equal(saved.at(-1).bytes.subarray(1, 4).toString(), "PNG");
	await button("Save all").click(); await page.waitForTimeout(500); assert.equal(saved.at(-1).name, "SSTV 3 pictures.zip");
	await pic.nth(1).getByRole("button", { name: "Delete" }).click(); await shot("picture-delete"); await top().getByRole("button", { name: "Delete" }).click(); await page.waitForTimeout(500); assert.equal(await pic.count(), 2);
	await button("Get them again").click(); await page.waitForTimeout(500); assert.equal(await pic.count(), 2, "gone from the radio too");
}
const runs = { space, sections, records, talkgroups, calls, names };
await runs[only || "sections"]().catch(async (e) => { await shot("failed"); console.log(issues.join("\n")); throw e; });
assert.ok(await page.evaluate(() => [...document.querySelectorAll(".app-nav a")].every((x) => x.getBoundingClientRect().bottom <= innerHeight)), "all of the navigation is on the screen");
assert.deepEqual([wide, issues], [[], []]);
console.log("too wide:", wide.join("\n") || "none"); console.log("issues:", issues.join("\n") || "none");
await browser.close();
