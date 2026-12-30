// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The real programs (Electron) with a home folder of their own: sm00Z CPS with its Recovery page, and sm00Z Rescue. No
// radio: the file side, the menu, names, folders, adding older backups, and asking before a job is left. Needs the sites
// the builds make (electron/build-windows.sh, rescue/build-windows.sh):
//   xvfb-run -a node sm00z/qa/programs.mjs cps|rescue [screenshot folder]
// PROGRAM=<.../resources/app.asar> runs a packaged one instead
import { _electron } from "playwright";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// never on the screen of the person at the computer: a hidden one (xvfb-run) or nothing
if (!process.env.XAUTHORITY?.includes("xvfb-run")) { console.log("run it with xvfb-run -a"); process.exit(2); }
const [which, out] = process.argv.slice(2), root = path.resolve(import.meta.dirname, "../..");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "sm00z-program-")), docs = path.join(home, "Documents"), older = path.join(home, "Older");
for (const d of [docs, older, path.join(home, "Downloads"), path.join(home, ".config")]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(home, ".config", "user-dirs.dirs"), 'XDG_DOCUMENTS_DIR="$HOME/Documents"\nXDG_DOWNLOAD_DIR="$HOME/Downloads"\n');
const app = await _electron.launch({ executablePath: path.join(root, "electron/node_modules/electron/dist/electron"), args: ["--no-sandbox", "--ozone-platform=x11", process.env.PROGRAM || path.join(root, which === "cps" ? "electron" : "rescue")],
	env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, ".config") } });
const page = await app.firstWindow(), issues = [];
page.on("pageerror", (e) => issues.push(e.message));
page.on("console", (m) => { if (m.type() === "error" && !/sm00z-backup/.test(m.location().url)) issues.push(`${m.text()} ${m.location().url}`); });
const click = (t) => page.getByRole("button", { name: t, exact: true }).first().click();
const sees = (t) => page.getByText(t).first().waitFor({ timeout: 20000 }).catch(async (e) => { console.log(`NOT SEEN: ${t}\n${await page.locator("main").innerText()}`); throw e; });
const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${which}-${n}.png`, fullPage: true }); };
// the next dialogs' answers, in place of the system's
const answer = (o) => app.evaluate(({ dialog }, a) => {
	globalThis.asked = [];
	dialog.showOpenDialog = async () => (a.paths ? { canceled: false, filePaths: a.paths } : { canceled: true, filePaths: [] });
	dialog.showMessageBox = async (w, x) => { globalThis.asked.push(x.message); return { response: a.button ?? 0 }; };
	dialog.showMessageBoxSync = (w, x) => { globalThis.asked.push(x.message); return a.button ?? 0; };
}, o);
const quiet = async () => { await page.waitForTimeout(800); await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close())); };	// first-visit notices
const ES = JSON.parse(fs.readFileSync(path.join(root, "sm00z/texts/es.json")));
const asked = () => app.evaluate(() => globalThis.asked);
await page.waitForLoadState("networkidle");
// the right-click menu of a text box, in either program: what it offers, without opening it
const rightClick = async (box) => {
	await app.evaluate(({ Menu }) => { globalThis.menus = []; globalThis.build ||= Menu.buildFromTemplate; Menu.buildFromTemplate = (x) => { globalThis.menus.push(x.map((i) => i.role || i.type)); return { popup() {} }; }; });
	await box.click({ button: "right" }); await page.waitForTimeout(400);
	const got = await app.evaluate(({ Menu }) => { Menu.buildFromTemplate = globalThis.build; return globalThis.menus; });
	return got;
};
{
	await quiet();
	await page.evaluate(() => { const i = document.createElement("input"); i.id = "qa-text"; i.value = "text"; i.style.cssText = "position:fixed;left:40px;top:40px;z-index:99999"; document.body.append(i); });
	assert.deepEqual(await rightClick(page.locator("#qa-text")), [["cut", "copy", "paste", "separator", "selectAll"]], "a text box's menu");
	await page.evaluate(() => document.getElementById("qa-text").remove());
}
const made_as = JSON.parse(fs.readFileSync(path.join(root, "data/build.json"))), title = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle());
assert.equal(title, `${which === "cps" ? "sm00Z CPS - Scanner Version" : "sm00Z Rescue"}, v${made_as.version}${made_as.build ? ` build ${made_as.build}` : ""}`);
if (which === "cps") {
	assert.equal(await page.evaluate(() => window.rescue), undefined, "the editor's page gets none of the files");
	// Save First: a save window closed without saving replaces nothing; a saved file lets it go on
	{
		await page.goto(new URL("/codeplug/index.html#sim", page.url()).href, { waitUntil: "networkidle" }); await quiet();
		const bar = (t) => page.locator(".ed-toolbar button", { hasText: t }).first(), dialogs = page.locator("dialog[open]");
		const how = (end, to) => app.evaluate(({ session }, [end, to]) => { session.defaultSession.once("will-download", (e, item) => { if (end === "cancel") item.cancel(); else item.setSavePath(to); }); }, [end, to]);
		await page.locator(".ed-actions button", { hasText: /^Add/ }).click(); await page.waitForTimeout(400); await quiet();
		await how("cancel"); await bar("Read from Radio").click(); await dialogs.getByText("Save First").click(); await sees("The codeplug was not saved. Your changes are still here.");
		assert.equal(await page.locator('[data-tab="channels"] .ed-count').innerText(), "1", "nothing replaced");
		const kept = path.join(home, "Downloads", "kept.bin");
		await how("save", kept); await bar("Read from Radio").click(); await dialogs.getByText("Save First").click(); await sees(/^Read from the/);
		assert.ok(fs.statSync(kept).size > 1000, "the file is there"); await shot("saved-first");
		// the table's Paste reaches the clipboard
		await page.locator(".ed-actions button", { hasText: /^Add/ }).click(); await page.waitForTimeout(400); await quiet();
		await app.evaluate(({ clipboard }) => clipboard.writeText("Pasted")); const cell = page.locator('table.grid tr[data-i="0"] td[data-key="name"]');
		await cell.click({ button: "right" }); await page.locator(".grid-menu button", { hasText: "Paste" }).click(); await page.waitForTimeout(400);
		assert.equal(await cell.innerText(), "Pasted"); await shot("pasted");
	}
	for (const at of ["flash/index.html", "guides/index.html", "index.html", "codeplug/index.html"]) {
		await page.goto(new URL(`/${at}`, page.url()).href, { waitUntil: "networkidle" });
		assert.equal(await page.locator("#site-nav .nav-recovery").count(), 1, at);
	}
	// a backup the flasher makes: into its radio's folder, never over another one, and only from the program's own page
	const post = (q) => page.evaluate(async (q) => { const r = await fetch(`/sm00z-backup?${q}`, { method: "POST", body: new Uint8Array(3e6).fill(7) }); return [r.status, await r.json()]; }, q);
	const uid = "ffeeddccbbaa99887766554433221100", [a, first] = await post(`name=DM32UV_Backup_2026-12-25.zip&uid=${uid}`), [b, second] = await post(`name=DM32UV_Backup_2026-12-25.zip&uid=${uid}`);
	assert.deepEqual([a, b], [200, 200]); assert.notEqual(first.path, second.path);
	const sum = (x) => createHash("sha256").update(x).digest("hex");
	for (const x of [first, second]) { assert.equal(path.dirname(path.dirname(x.path)), path.join(docs, "sm00Z Backups")); assert.equal(sum(fs.readFileSync(x.path)), x.sha256); assert.equal(x.sha256, sum(Buffer.alloc(3e6, 7))); }
	for (const q of ["name=..%2F..%2Fx.exe", "name=x.zip&uid=../..", "name=..%5C..%5C.zip"]) assert.equal((await post(q))[0], 400, q);
	assert.equal((await fetch(new URL("/sm00z-backup?name=x.zip", page.url()), { method: "POST", body: "x" })).status, 403);
	fs.rmSync(path.join(docs, "sm00Z Backups"), { recursive: true }); fs.rmSync(path.join(home, ".config", "sm00Z", "radios.json"), { force: true });
	await page.goto(new URL("/es/flash/index.html", page.url()).href, { waitUntil: "networkidle" });
	assert.equal(await page.locator(".choice", { hasText: "Recuperación y copia completa" }).count(), 1); await shot("flasher");
	await quiet();
	await page.locator("#site-nav .nav-recovery").click(); await sees(ES["rescue.folder.title"]); await sees(ES["rescue.unchecked"]);
	assert.equal(await page.locator("#lang select").inputValue(), "es"); assert.equal(await page.locator("h1").innerText(), "Recuperaci\u00F3n y copia completa"); await shot("recovery-es");
	// the program's own dialogs speak it too, and an error from the files
	fs.mkdirSync(path.join(docs, "sm00Z Backups"), { recursive: true }); fs.writeFileSync(path.join(docs, "sm00Z Backups", "one.zip"), "x");
	await answer({ paths: [path.join(home, "New")], button: 2 }); await click(ES["rescue.folder.change"]); await page.waitForTimeout(500); assert.deepEqual(await asked(), [ES["rescue.host.copy_one"]]);
	fs.writeFileSync(path.join(home, "file"), ""); await answer({ paths: [path.join(home, "file", "x")], button: 1 }); await click(ES["rescue.folder.change"]); await sees(ES["rescue.err.folder_no_write"].split(" (")[0]); assert.ok(!(await page.locator("main").innerText()).includes("\u0001"));
	fs.rmSync(path.join(docs, "sm00Z Backups"), { recursive: true });
	assert.match(await page.locator("#site-nav a").first().getAttribute("href"), /\/es\/index\.html$/, "the menu stays in its language");
	assert.equal(await page.locator("#site-nav [aria-current]").innerText(), "Recuperación");
	await page.goto(new URL("/codeplug/index.html", page.url()).href, { waitUntil: "networkidle" });
	await quiet(); await page.locator("#site-nav .nav-recovery").click();
	await page.locator("h1", { hasText: "Recovery and full backup" }).waitFor();
}
if (which === "rescue") {	// every language by the choice at the top, kept for the next start, and back to English
	const langs = await page.locator("#lang option").evaluateAll((o) => o.map((x) => x.value)); assert.equal(langs.length, 12);
	for (const l of [...langs.filter((x) => x !== "en"), "en"]) {
		const T = JSON.parse(fs.readFileSync(path.join(root, `sm00z/texts/${l}.json`)));
		await page.locator("#lang select").selectOption(l); await sees(T["rescue.folder.title"]);
		assert.equal(await page.evaluate(() => document.documentElement.lang), l); await shot(l);
		await page.reload({ waitUntil: "networkidle" }); await sees(T["rescue.folder.title"]);
	}
}
await sees("Backups folder"); await shot("recovery");
assert.equal(await page.locator("section code").last().innerText(), path.join(docs, "sm00Z Backups"));
// two older backups: a zip, and one unpacked
const made = await page.evaluate(async () => {
	const { makeBundle } = await import("/static/js/flasher/backup.js"), out = [];
	for (const n of [1, 2]) {
		const prog = new Uint8Array(0x100000).fill(n), data = new Uint8Array(0x1000000).fill(0xFF);
		data.fill(n, 0x7C000, 0x7CFFF); data[0x7CFFF] = 2;	// a calibration page
		const z = await makeBundle({ created: `2026-12-1${n}T01:02:03.004Z`, radio: { board: "dm32", name: "DM-32UV", chip: n === 1 ? { uid: "00112233445566778899aabbccddeeff" } : null }, firmware_now: { kind: "stock", version: null } },
			[{ file: "program-memory.bin", what: "c7000-progmem", addr: 0, data: prog, complete: true }, { file: "data-memory.bin", what: "c7000-data", addr: 0, data, complete: true }]);
		out.push(z);
	}
	const { unzip } = await import("/static/js/flasher/zip.js");
	const b64 = (u) => { let s = ""; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
	return { zip: b64(out[0]), files: [...(await unzip(out[1]))].filter(([n]) => n !== "README.txt").map(([n, d]) => [n, b64(d)]) };
});
fs.writeFileSync(path.join(older, "first.zip"), Buffer.from(made.zip, "base64"));
fs.mkdirSync(path.join(older, "second"));
for (const [n, d] of made.files) fs.writeFileSync(path.join(older, "second", n), Buffer.from(d, "base64"));
await answer({ paths: null }); await click("Add older backups"); await click("Choose a folder"); await sees("Add older backups");	// canceled: stays
await answer({ paths: [older] }); await click("Choose a folder"); await sees("2 backups found"); await shot("found");
await click("Copy all 2"); await sees("2 backups were copied"); await click("Back to start"); await sees("Your radios");
await page.waitForFunction(() => document.querySelectorAll(".radios li").length === 2);
await page.locator(".radios li", { hasText: "ddeeff" }).getByRole("button", { name: "Rename" }).click();
await page.getByLabel("The radio's name").fill("Radio 1"); await click("Save"); await sees("Radio 1");
assert.equal(fs.readdirSync(path.join(docs, "sm00Z Backups", "Radio 1")).length, 1);
assert.deepEqual(fs.readFileSync(path.join(docs, "sm00Z Backups", "Radio 1", fs.readdirSync(path.join(docs, "sm00Z Backups", "Radio 1"))[0])), fs.readFileSync(path.join(older, "first.zip")));
// a name that's taken: the reason in plain words
await page.locator(".radios li").filter({ hasNotText: "Radio 1" }).getByRole("button", { name: "Rename" }).click();
await page.getByLabel("The radio's name").fill("radio 1"); await click("Save"); await sees("There's already a radio or a folder called");
assert.doesNotMatch(await page.locator("main").innerText(), /remote method/); await click("Cancel");
const moved = path.join(home, "USB");
await answer({ paths: [moved], button: 0 }); await click("Change folder"); await sees("2 backups were copied"); await click("Back to start"); await sees(moved);
assert.ok(fs.existsSync(path.join(moved, "Radio 1")) && fs.existsSync(path.join(docs, "sm00Z Backups", "Radio 1")));
await shot("home");
// a job is running: leaving is asked, and stays or goes as answered
const url = page.url();
await page.evaluate(() => { window.addEventListener("beforeunload", (e) => { e.preventDefault(); e.returnValue = ""; }); return window.rescue.busy("restore"); });
await answer({ button: 0 });
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); await page.waitForTimeout(700);
assert.match((await asked()).join(), /A restore is running/); assert.equal(page.url(), url);
if (which === "cps") {
	const link = () => page.evaluate(() => setTimeout(() => document.querySelector("#site-nav a").click()));
	await link(); await page.waitForTimeout(700); assert.equal(page.url(), url, "a link doesn't leave a restore");
	assert.equal((await asked()).length, 2);
	await answer({ button: 1 }); await link(); await page.waitForURL((u) => !u.pathname.startsWith("/rescue/"));
	assert.equal(await page.evaluate(() => window.rescue), undefined);
}
console.log(`PROGRAM ${which} ok, issues`, JSON.stringify(issues));
await answer({ button: 1 });
await app.close();
process.exit(issues.length ? 1 : 0);
