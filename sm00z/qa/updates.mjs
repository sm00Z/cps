// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The program's look for a newer version. No address outside this computer is asked: the answers are made up.
//   node sm00z/qa/updates.mjs rules                                     electron/updates.js by itself
//   xvfb-run -a node sm00z/qa/updates.mjs newer|withdrawn|newest|down|off|es [screenshot folder]     the real program
// PROGRAM=<.../resources/app.asar> runs a packaged one instead of electron/
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
// never on the screen of the person at the computer: a hidden one (xvfb-run) or nothing
if (process.argv[2] !== "rules" && !process.env.XAUTHORITY?.includes("xvfb-run")) { console.log("run it with xvfb-run -a"); process.exit(2); }
const [which, out] = process.argv.slice(2), root = path.resolve(import.meta.dirname, "../.."), dir = fs.mkdtempSync(path.join(os.tmpdir(), "sm00z-updates-"));
const PAGE = "https://scanner.sm00z.org/downloads.html", file = (cps) => JSON.stringify({ format: "sm00z-updates/1", cps: { version: "99.0", page: PAGE, withdrawn: [], ...cps }, android: {} });

if (which === "rules") {
	const { createUpdates, compare, parse, ownPage, BIGGEST } = createRequire(import.meta.url)(path.join(root, "electron/updates.js"));
	assert.ok(compare("2.10", "2.9") > 0 && compare("2.1", "2.0.3") > 0 && compare("2.1", "2.1.0") === 0 && compare("2.0.3", "2.1") < 0);
	for (const bad of ["", "[]", "null", "{}", file({ version: "x" }), file({ version: 2 }), file({ page: "http://scanner.sm00z.org/" }), file({ page: "javascript:alert(1)" }), file({ page: "https://example.com/" }), " ".repeat(BIGGEST) + file({})]) assert.throws(() => parse(bad), undefined, bad.slice(0, 90));
	for (const p of ["https://sm00z.org.example.com/", "https://evilsm00z.org/", "https://github.com/other/x", "https://sm00z.org:444/", "https://a@sm00z.org/"]) assert.equal(ownPage(p), false, p);
	for (const p of ["https://sm00z.org/", PAGE, "https://github.com/sm00z/scanner/releases"]) assert.equal(ownPage(p), true, p);
	let time = 1e12, reads = 0, text = file({});
	const kept = path.join(dir, "new", "updates.json"), make = (more = {}) => createUpdates({ version: "2.1", address: "https://scanner.sm00z.org/updates.json", file: kept, now: () => time, read: async () => { reads++; if (text === null) throw new Error("no network"); return text; }, ...more });
	let u = make();
	assert.ok(u.state().ask); await u.act("daily"); assert.equal(reads, 0, "nothing is asked before a yes");
	await u.act("off"); await u.act("daily"); assert.equal(reads, 0, "nor after a no"); u = make(); assert.equal(u.state().ask, false, "asked once");
	let s = await u.act("on"); assert.equal(reads, 1); assert.equal(s.newer, "99.0"); assert.equal(s.page, PAGE);
	await u.act("daily"); u = make(); await u.act("daily"); assert.equal(reads, 1, "once a day, over restarts too");
	time -= 5000; await u.act("daily"); assert.equal(reads, 1, "a clock corrected by seconds"); time += 5000;
	time += 24 * 3600e3; await Promise.all([u.act("daily"), u.act("daily")]); assert.equal(reads, 2);
	time -= 90 * 24 * 3600e3; await u.act("daily"); assert.equal(reads, 3, "a clock set back doesn't stop it");
	s = await u.act("skip"); assert.ok(s.hidden); text = file({ version: "99.1" }); s = await u.act("check"); assert.equal(s.hidden, false, "the next version shows again");
	text = null; time += 2 * 24 * 3600e3; s = await u.act("daily"); assert.equal(s.error, false); assert.equal(s.newer, "99.1", "what was known stays"); s = await u.act("check"); assert.equal(s.error, true);
	text = file({ version: "2.1" }); s = await u.act("check"); assert.equal(s.newer, ""); assert.equal(s.error, false);
	text = file({ version: "2.0", withdrawn: ["2.1", 5, "x"] }); s = await u.act("check"); assert.ok(s.withdrawn); assert.equal(s.newer, "");
	// a test build: older than its own release, newer than the one before
	text = file({ version: "2.1" }); let b = make({ build: 8, file: path.join(dir, "test", "updates.json") }); s = await b.act("on"); assert.equal(s.newer, "2.1"); assert.equal(s.version, "2.1 build 8");
	text = file({ version: "2.0.3" }); s = await b.act("check"); assert.equal(s.newer, "");
	await assert.rejects(u.act("format")); const none = make({ address: "" }); assert.equal(none.state().ready, false); reads = 0; for (const x of ["on", "check", "daily"]) await none.act(x); assert.equal(reads, 0, "no address, nothing asked");
	const main = fs.readFileSync(path.join(root, "electron/package.json"), "utf8"), address = JSON.parse(main).updates; assert.ok(address === "" || ownPage(address));
	console.log("UPDATES rules ok, address", JSON.stringify(address)); process.exit(0);
}

const { _electron } = await import("playwright");
const { version } = JSON.parse(fs.readFileSync(path.join(root, "data/build.json"))), asked = [];
const answer = { newer: file({}), withdrawn: file({ withdrawn: [version] }), newest: file({ version: "2.0.3" }), es: file({}) }[which];
const site = http.createServer((q, r) => { asked.push(q); if (which === "down") r.writeHead(503).end(); else r.end(answer); });
await new Promise((ok) => site.listen(0, "127.0.0.1", ok));
const app = await _electron.launch({ executablePath: path.join(root, "electron/node_modules/electron/dist/electron"),
	args: ["--no-sandbox", "--ozone-platform=x11", process.env.PROGRAM || path.join(root, "electron"), ...(which === "off" ? [] : [`--sm00z-updates=http://127.0.0.1:${site.address().port}/updates.json`])], env: { ...process.env, HOME: dir, XDG_CONFIG_HOME: path.join(dir, ".config") } });
const page = await app.firstWindow(), issues = []; page.setDefaultTimeout(20000);
page.on("pageerror", (e) => issues.push(e.message)); page.on("console", (m) => { if (m.type() === "error" && !/Refused to apply inline style/.test(m.text())) issues.push(m.text()); });
await app.evaluate(({ shell }) => { globalThis.opened = []; shell.openExternal = async (u) => { globalThis.opened.push(u); }; });
const news = page.locator(".program-news"), line = page.locator(".program-updates"), shot = async (n) => { if (out) await page.screenshot({ path: `${out}/updates-${which}-${n}.png` }); };
const go = async (at) => { await page.goto(new URL(at, page.url()).href, { waitUntil: "networkidle" }); await page.waitForTimeout(700); await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close())); };
const press = (where, name) => where.getByRole("button", { name, exact: true }).click(), sees = (where, text) => where.getByText(text).first().waitFor();
await page.waitForLoadState("networkidle"); await go("/codeplug/index.html");
if (which === "off") {
	assert.equal(await news.count() + await line.count(), 0, "an unreleased program shows nothing of it");
	assert.equal(await page.evaluate(async () => (await (await fetch("/sm00z-update?do=on", { method: "POST" })).json()).ready), false);
} else if (which === "es") {
	await go("/es/codeplug/index.html"); await press(news, "Sí, buscar versiones nuevas"); await sees(news, "Ya está disponible sm00Z CPS 99.0"); await shot("newer");
	await go("/de/index.html"); await sees(news, "sm00Z CPS 99.0 ist da"); assert.equal(await news.getAttribute("lang"), null);
} else {
	await sees(news, "May sm00Z CPS look for new versions?"); await shot("ask"); assert.equal(asked.length, 0, "nothing is asked before a yes");
	if (which === "newer") {
		await press(news, "No"); await news.getByText("May sm00Z CPS").waitFor({ state: "detached" }); await go("/index.html"); assert.equal(await news.getByText("May sm00Z CPS").count(), 0); assert.equal(asked.length, 0);
		await line.scrollIntoViewIfNeeded(); await shot("line"); await press(line, "Turn on");
	} else await press(news, "Yes, look for new versions");
	if (which === "newer") {
		await sees(news, "sm00Z CPS 99.0 is out"); await page.evaluate(() => scrollTo(0, 0)); await shot("newer");
		await news.getByRole("link", { name: "Open the download page" }).click(); await page.waitForTimeout(400); assert.deepEqual(await app.evaluate(() => globalThis.opened), [PAGE]);
		await press(news, "Not now"); await news.getByText("is out").waitFor({ state: "detached" }); await go("/codeplug/index.html"); assert.equal(await news.getByText("is out").count(), 0); await sees(line, "sm00Z CPS 99.0 is out");
		await press(line, "Check now"); await sees(news, "sm00Z CPS 99.0 is out"); await press(line, "Turn off"); await sees(line, "Turn on");
		assert.equal(asked.length, 2); await go("/rescue/app/index.html"); assert.equal(await news.count(), 0, "Recovery stays as it is");
	} else if (which === "withdrawn") {
		await sees(news, "Don't use this version of sm00Z CPS"); await shot("bad"); assert.equal(await news.getByRole("button", { name: "Not now" }).count(), 0); await go("/flash/index.html"); await sees(news, "was withdrawn"); await shot("flasher");
	} else if (which === "newest") await sees(line, "You have the newest version");
	else await sees(line, "The website couldn't be reached");
	// what the website gets to see
	for (const q of asked) { assert.equal(q.method, "GET"); assert.equal(q.headers["user-agent"], "sm00Z"); for (const h of ["cookie", "referer", "authorization", "origin"]) assert.equal(q.headers[h], undefined, h); }
	console.log("sent:", JSON.stringify(asked[0].headers));
	assert.equal((await fetch(new URL("/sm00z-update?do=on", page.url()), { method: "POST" })).status, 403, "another page can't answer for the user");
	assert.equal(fs.existsSync(path.join(dir, ".config/sm00Z/updates.json")), false, "practice keeps nothing");
}
assert.deepEqual(which === "down" ? [] : issues, []);
console.log("UPDATES", which, "ok"); await app.close(); process.exit(0);
