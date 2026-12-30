// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// steps.mjs <example codeplug.bin> [firmware source]: what the owner does, on the computer's page, with a radio that runs the
// firmware's own code (its tests/host/cpsSimStore) and tells what the real one tells: read it, change the newest settings, write,
// and read it back into an empty page
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { decode, encode } from "../../static/js/codeplug/model.js";
import { CodeplugImage } from "../../static/js/codeplug/image.js";
const root = new URL("../../", import.meta.url).pathname, base = process.env.QA_BASE || "http://127.0.0.1:47325";
const fw = process.argv[3] ?? ["firmware", "sm00Z-firmware"].map((d) => `${root}../${d}`).find((d) => existsSync(`${d}/core/hostlink/build_info.c`));
const built = new Set(readFileSync(`${fw}/sm00z/features.txt`, "utf8").trim().split(",").concat("TRACE_LOG"));	// (and what only a build of one's own has)
const told = [...new Set([...readFileSync(`${fw}/core/hostlink/build_info.c`, "utf8").matchAll(/"([A-Z0-9_,]+)"/g)].flatMap((m) => m[1].split(",")))].filter((f) => built.has(f)).join(",");
const dir = process.env.QA_OUT || mkdtempSync(`${tmpdir()}/steps-`), chip = `${dir}/chip.bin`, done = `${dir}/done.bin`;
// Three pages the radio learned: on an FM channel, in P25 voice, and as touch tones on the VFO
const example = decode(new CodeplugImage(new Uint8Array(readFileSync(process.argv[2])))), fm = example.channels.find((c) => c.mode === "fm" && !c.kind);
example.learnedTones = [{ name: "", a: 1006.9, b: 1251.4, aS: 1, bS: 3, dtmf: "", voice: false, count: 4, channel: fm, group: 0 },
	{ name: "", a: 1000.1, b: 0, aS: 8, bS: 0, dtmf: "", voice: true, count: 1, channel: fm, group: 1201 },
	{ name: "", a: 0, b: 0, aS: 0, bS: 0, dtmf: "5678", voice: false, count: 1, channel: null, group: 0 }];
const flash = Buffer.alloc(0x1000000, 0xFF), v1 = Buffer.from(encode(example).bytes.slice(0, readFileSync(process.argv[2]).length));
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
const radio = (image) => {
	sim = spawn(`${fw}/tests/host/cpsSimStore`, ["--image", image, "--moved", "--board", "DM-32UV", "--dump", done, "--features", told], { stdio: ["pipe", "pipe", "inherit"] });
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
const read = async () => {
	await page.getByRole("button", { name: "Read from Radio" }).first().click();
	const discard = page.locator("dialog[open]").getByRole("button", { name: /Discard/ });
	await page.waitForTimeout(400);
	if (await discard.count()) await discard.click();
	await page.waitForFunction(() => Number(document.querySelector('[data-tab="channels"] .ed-count')?.textContent) > 0, null, { timeout: 25000 });
	await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
};
const go = (tab) => page.locator(`[data-tab="${tab}"]`).first().click();
const heard2 = () => page.locator("#g-learned .learned").first();
const row = () => page.locator("table.grid tbody tr").last(), tones = () => row().locator('td[data-key="dtmf"]');
// [setting, a value it doesn't start with], on whichever page it is
const late = [["rs-17", "On"], ["rs-56", "On"], ["rs-57", "Thorough"], ["rs-58", "On"], ["rs-95", "On"], ["rs-9", "Auto level"], ["rs-18", "Click"], ["rs-19", "Low"], ["rs-36", "Off"], ["rs-37", "Warble"], ["rs-38", "On"],
	["rs-22", "Red on black"], ["rs-81", "MGRS"], ["rs-98", "On"], ["rs-99", "On"], ["rs-39", "15 s"], ["rs-59", "Green"], ["rs-63", "Off"], ["rs-64", "Black"], ["rs-65", "10 min"], ["rs-66", "Red"], ["rs-67", "1 min"], ["rs-68", "White"], ["rs-69", "5 min"], ["rs-70", "Off"], ["rs-30", "Pink"]];
const PAGES = ["rListen", "rAlerts", "rScan", "rSound", "rPower", "rDisplay", "rLocation"];
const find = async (id) => { for (const p of PAGES) { await go(p); if (await page.locator(`#${id}`).count()) return page.locator(`#${id}`); } throw new Error(`no setting ${id} with a radio connected`); };
const set = async (id, label) => (await find(id)).selectOption({ label });
const get = async (id) => (await find(id)).locator("option:checked").textContent();
try {
	radio(chip); await open(); await read(); await shot("read");
	await go("rStart"); check("the radio is connected", await page.getByText("Connected radio").count() === 1);
	await go("rAlerts");
	check("Alerts > Weather alert places is there after a read", await page.locator("#g-weatherPlaces").count() === 1);
	await page.locator("#rs-16").selectOption({ label: "All" });
	await page.locator("#wx-state").selectOption({ label: "DE" });
	await page.locator("#wx-county").selectOption({ label: "Kent" });
	await shot("places");
	// The newest settings, each at a value it doesn't start with; the owner's codes, typed and from a spreadsheet
	for (const [id, label] of late) await set(id, label);
	const own = await find("rs-96"); await own.fill("145.825"); await own.blur();
	await go("rListen");
	const [saved] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save as a spreadsheet" }).click()]);
	const xlsx = `${dir}/codes.xlsx`;
	await saved.saveAs(xlsx);
	await page.locator("#local-kind").selectOption({ label: "Locations" });
	await page.locator("#ten-codes").fill("10-50 Crash\n10-4 = Understood\nnothing"); await page.locator("#ten-codes").blur();
	await page.locator("#local-codes").fill("Code 3 = Harbor Hospital\nCode 12 = Mesa High School"); await page.locator("#local-codes").blur();
	check("the codes typed, the line left out told", await page.locator("#ten-codes").inputValue() === "10-4 = Understood\n10-50 = Crash" && await page.locator("#g-tenCodes").getByText("Line 1 was left out").count() + await page.locator("#g-tenCodes").getByText("Line 3 was left out").count() === 1);
	await page.locator("#g-tenCodes").scrollIntoViewIfNeeded(); await shot("codes");
	await page.locator("#codes-file").setInputFiles({ name: "Cedar.csv", mimeType: "text/csv", buffer: Buffer.from("Kind,Code,Meaning\n10-code,4-Oct,Got it\nLocation,1,Station One\nLocation,Code 3,Harbor Hospital\n") });
	await page.getByText("Cedar.csv was read. 10-codes: 1. Location or response codes: 2.").waitFor(); await shot("codes-file");
	check("a file's lists take the place of the ones there", await page.locator("#ten-codes").inputValue() === "10-4 = Got it" && await page.locator("#local-codes").inputValue() === "Code 1 = Station One\nCode 3 = Harbor Hospital");
	await page.locator("#codes-file").setInputFiles(xlsx);
	await page.getByText("codes.xlsx was read. 10-codes: 0. Location or response codes: 0.").waitFor();
	check("the empty template changes nothing", await page.locator("#ten-codes").inputValue() === "10-4 = Got it");
	// The owner's pagers, and a department paged with touch tones
	await go("rAlerts");
	await page.locator("#own-pagers").fill("1234567 = Station 4\n98764 Pine Office\nHarbor"); await page.locator("#own-pagers").blur();
	check("the pagers typed, the line left out told", await page.locator("#own-pagers").inputValue() === "1234567 = Station 4\n98764 = Pine Office" && await page.locator("#g-pagers").getByText("Line 3 was left out").count() === 1);
	await page.locator("#own-pagers-only").check(); await page.locator("#g-pagers").scrollIntoViewIfNeeded(); await shot("pagers");
	// FM and AM channels recorded: chosen on the page, one of them in its own form, and the space they have
	await go("record"); check("none is chosen", await page.locator("#rec-fm input:checked").count() === 0 && await page.locator("#rec-fm input").count() > 1);
	const recName = (await page.locator("#rec-fm label").nth(0).innerText()).trim();
	await page.locator("#rec-fm input").nth(0).check(); check("chosen, but the radio decides about space", await page.getByText("The channels chosen are recorded when").count() === 1);
	await page.locator("#rec-space").selectOption({ label: "0%" }); check("no space: told", await page.getByText("aren\u2019t recorded yet").count() === 1);
	await page.locator("#rec-space").selectOption({ label: "35%" }); check("with space nothing is left to say", await page.locator(".ed-scanner .notice").count() === 0);
	await page.locator("#rec-fm").scrollIntoViewIfNeeded(); await shot("fm-record");
	await go("channels"); await page.locator("tr", { has: page.getByText(recName.replace(/ \(.*$/, ""), { exact: true }) }).first().getByRole("button", { name: "Edit" }).click();
	const recBox = page.locator("dialog[open]").getByLabel("Record its calls"); check("its form has it ticked", await recBox.isChecked()); await recBox.scrollIntoViewIfNeeded(); await shot("fm-form"); await page.keyboard.press("Escape");
	await go("rListen"); check("the same setting on Listening", await page.locator("#rs-49 option:checked").textContent() === "35%");
	// Zones scanned together: the first tick turns the set on; a second set, named
	await go("rScan"); await page.locator("#g-scansets .scan-set-zones input").nth(0).check(); await page.locator("#g-scansets .scan-set-zones input").nth(2).check();
	check("the first set is in use with its first zone", await page.locator("#scan-set-used").inputValue() === "1");
	await page.locator("#scan-set-edit").selectOption("1"); await page.locator("#scan-set-name").fill("Weekend"); await page.locator("#scan-set-name").blur();
	await page.locator("#g-scansets .scan-set-zones input").nth(1).check(); await page.locator("#scan-set-used").selectOption({ label: "Weekend" });
	await page.locator("#g-scansets").scrollIntoViewIfNeeded(); await shot("scan-sets");
	// a System Fusion channel that plays one DG-ID
	await go("channels"); await page.getByRole("button", { name: "Add", exact: true }).first().click(); await page.waitForTimeout(400);
	await row().getByRole("button", { name: "Edit" }).click();
	const fus = page.locator("dialog[open]");
	await fus.getByLabel("Name", { exact: true }).fill("Pine Fusion"); await fus.getByLabel("Mode", { exact: true }).selectOption({ label: "YSF" });
	await fus.getByLabel("RX MHz", { exact: true }).fill("446.525"); await fus.getByLabel("DG-ID", { exact: true }).fill("12"); await shot("fusion"); await fus.getByRole("button", { name: "Save", exact: true }).click();
	await page.waitForTimeout(400); check("a System Fusion channel", await page.locator("dialog[open]").count() === 0);
	await go("fireTones"); await page.getByRole("button", { name: "Add", exact: true }).first().click();
	await page.waitForTimeout(300); await tones().click(); await page.keyboard.type("12-a#"); await page.keyboard.press("Enter"); await shot("touch-tones");
	check("touch tones take the place of the tones", await row().innerText().then((x) => /12A#/.test(x) && !/349/.test(x)), await row().innerText());
	// The pages it learned: one named and put into the table, one named with the closest standard tone, one removed
	const heard = (i) => page.locator("#g-learned .learned").nth(i);
	check("the pages it learned", await page.locator("#g-learned .learned").count() === 3 && /1006\.9 \/ 1251\.4 Hz, 1\.0 s \+ 3\.0 s/.test(await heard(0).innerText()) && (await heard(0).innerText()).includes(`${fm.name}. Heard 4×`) &&
		/TG 1201/.test(await heard(1).innerText()) && /5678/.test(await heard(2).innerText()) && /No channel/.test(await heard(2).innerText()), await page.locator("#g-learned").innerText());
	check("a page without a name can't go into the table yet", await heard(0).getByRole("button", { name: "Add to the table" }).isDisabled());
	await heard(2).getByRole("button", { name: "Remove" }).click(); await heard(1).locator("input").fill("Harbor"); await heard(1).locator("input").blur();
	await heard(1).getByRole("button", { name: "Use these" }).click(); await heard(0).locator("input").fill("Cedar 4"); await heard(0).locator("input").blur();
	await page.locator("#g-learned").scrollIntoViewIfNeeded(); await shot("learned");
	await heard(0).getByRole("button", { name: "Add to the table" }).click(); await page.waitForTimeout(300);
	check("in the table, listened for on its channel", /CEDAR 4[\s\S]*1006\.9[\s\S]*1251\.4/.test(await row().innerText()) && /1\s*$/.test(await row().innerText()) && await page.locator("#g-learned .learned").count() === 1, await row().innerText());
	await shot("learned-table");
	// a DMR system the radio can't follow, as channels that hear everything
	await go("systems"); await page.getByRole("button", { name: /Import from RadioReference/ }).click();
	await page.locator("dialog[open] textarea").fill(readFileSync(new URL("./pages/linked.txt", import.meta.url), "utf8")); await shot("plain-import");
	await page.locator("dialog[open]").getByRole("button", { name: "Import", exact: true }).click();
	// ... one of its channels waits for a page sent as touch tones; a two-tone department there is warned about
	await go("channels"); await page.getByRole("row", { name: /464\.5875/ }).first().getByRole("button", { name: "Edit" }).click();
	const dlg = page.locator("dialog[open]"), dept = (n) => dlg.locator("label", { hasText: n }).locator("input[type=checkbox]").first();
	await dlg.locator(".fire-grp summary").first().click();
	await dept(/12A#/).check(); await dept(/CEDAR 4/i).check();
	await dlg.getByLabel("Speaker", { exact: true }).selectOption({ label: "Quiet until paged (30 s)" });
	await dept(/12A#/).scrollIntoViewIfNeeded(); await shot("dmr-page"); await dlg.getByRole("button", { name: "Save" }).click();
	await page.getByRole("row", { name: /464\.5875/ }).first().waitFor();
	await go("rAlerts");
	for (const id of ["rs-4", "rs-12", "rs-13", "rs-14", "rs-15", "rs-16", "rs-17", "rs-37", "rs-39", "rs-59", "rs-63", "rs-64", "rs-65", "rs-66", "rs-67", "rs-68", "rs-69"]) check(`Alerts: setting ${id}`, await page.locator(`#${id}`).count() === 1);
	await page.locator("#rs-14").selectOption({ label: "Urgent" });
	await go("rDisplay"); await page.locator("#rs-34").selectOption({ label: "Imperial" });
	await page.getByRole("button", { name: "Write to Radio" }).first().click();
	await page.locator("dialog[open]").getByRole("button", { name: "Write to Radio" }).waitFor({ timeout: 40000 }); await shot("confirm");
	await page.locator("dialog[open]").getByRole("button", { name: "Write to Radio" }).click();
	await page.getByText("now holds this codeplug").first().waitFor({ timeout: 60000 }); await shot("written");
	sim.stdin.end(); await sim.ended;
	radio(done); await page.evaluate(() => localStorage.clear()); await open(); await read();
	await go("rAlerts"); await shot("back");
	check("the county comes back from the radio", await page.locator(".wx-places tbody tr").evaluateAll((r) => r.map((x) => `${x.cells[0].textContent} ${x.querySelector("input").value}`).join()) === "010001 Kent, DE");
	check("and which alerts sound", await page.locator("#rs-16 option:checked").textContent() === "All");
	await go("rListen"); check("the 10-codes", await page.locator("#ten-codes").inputValue() === "10-4 = Got it");
	check("the locations", await page.locator("#local-kind option:checked").textContent() === "Locations" && await page.locator("#local-codes").inputValue() === "Code 1 = Station One\nCode 3 = Harbor Hospital");
	await go("rAlerts"); check("the pagers, theirs alone", await page.locator("#own-pagers").inputValue() === "1234567 = Station 4\n98764 = Pine Office" && await page.locator("#own-pagers-only").isChecked());
	await go("rScan"); const ticks = () => page.locator("#g-scansets .scan-set-zones input").evaluateAll((l) => l.flatMap((x, i) => (x.checked ? [i] : [])).join());
	check("the zones to scan, and the set in use", await page.locator("#scan-set-used option:checked").innerText() === "Weekend" && await ticks() === "1", await ticks());
	await page.locator("#scan-set-edit").selectOption("0"); check("the other set", await ticks() === "0,2", await ticks());
	await go("record"); check("the FM channel recorded, and its space", await page.locator("#rec-space option:checked").textContent() === "35%" && await page.locator("#rec-fm input:checked").count() === 1 && (await page.locator("#rec-fm label").nth(0).innerText()).trim() === recName && await page.locator("#rec-fm input").nth(0).isChecked()); await shot("fm-back");
	await go("fireTones"); check("the touch tones", /12A#/.test(await page.locator("table.grid").innerText()), await page.locator("table.grid").innerText());
	check("the learned page in the table, the other with its name and tone", /CEDAR 4/.test(await row().innerText()) && await page.locator("#g-learned .learned").count() === 1 && await heard2().locator("input").inputValue() === "Harbor" && /1006\.9 Hz, 8\.0 s/.test(await heard2().innerText()), await page.locator("#g-learned").innerText());
	const fusion = () => page.getByRole("row", { name: /Pine Fusion/ }).first();
	await go("channels"); check("the System Fusion channel", /Pine Fusion[\s\S]*(YSF|System Fusion)[\s\S]*446\.525/.test(await fusion().innerText()), await fusion().innerText());
	await fusion().getByRole("button", { name: "Edit" }).click(); await shot("fusion-back");
	check("and its DG-ID", await page.locator("dialog[open]").getByLabel("DG-ID", { exact: true }).inputValue() === "12"); await page.keyboard.press("Escape");
	await go("rListen");
	check("setting rs-96: 145.825", await (await find("rs-96")).inputValue() === "145.825");
	for (const [id, label] of late) check(`setting ${id}: ${label}`, await get(id) === label, await get(id).catch(() => "not there"));
	await go("rAlerts"); check("and the weather sound", await page.locator("#rs-14 option:checked").textContent() === "Urgent");
	await go("channels"); await page.getByRole("row", { name: /464\.5875/ }).first().getByRole("button", { name: "Edit" }).click();
	check("the imported channel hears everything", await page.locator("dialog[open]").getByLabel("Hear everything").isChecked());
	check("and waits for its page", await dept(/12A#/).isChecked() && await dept(/CEDAR 4/i).isChecked() && await dlg.getByLabel("Speaker", { exact: true }).locator("option:checked").innerText() === "Quiet until paged (30 s)"); await shot("plain-back"); await page.keyboard.press("Escape");
	await go("rDisplay"); check("and Units", await page.locator("#rs-34 option:checked").textContent() === "Imperial");
} catch (e) { failed++; console.log("FAIL", e.message.split("\n").slice(0, 4).join(" ")); await shot("failed"); }
if (errors.length) { failed++; console.log("FAIL page errors:", errors[0]); }
console.log(failed ? `${failed} failed` : "all passed");
sim?.stdin.end();
await browser.close();
process.exit(failed ? 1 : 0);
