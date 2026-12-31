// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// sm00Z: the updater's "Move my codeplug" step (static/js/flasher/storemove.js) in the page, on the firmware's own transfer
// code (tests/host/cpsSimStore; nothing reaches a real radio): moved; not now; the cable out and again.
// node sm00z/qa/server.cjs . &  then  node sm00z/qa/move.mjs codeplug.bin <out prefix>
import { chromium } from "playwright";
import { OUT } from "./out.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const [file, out = join(OUT, "move")] = process.argv.slice(2);
const SIM = new URL("../../../firmware/tests/host/cpsSimStore", import.meta.url).pathname, dir = mkdtempSync(join(tmpdir(), "sm00z-qa-"));
const flash = Buffer.alloc(0x1000000, 0xFF), bytes = readFileSync(file);
bytes.copy(flash, 0x700000, 0, 0x10000), bytes.copy(flash, 0x720000, 0x20000);
const chip = join(dir, "chip.bin");
writeFileSync(chip, flash);
const browser = await chromium.launch({ args: ["--no-sandbox"] });
const issues = [];
let failed = 0;
const check = (what, ok, more = "") => (console.log(`${ok ? "ok  " : "FAIL"} ${what} ${ok ? "" : more}`), ok || failed++);
async function run(name, die, steps) {
	const page = await (await browser.newContext({ viewport: { width: 1000, height: 700 }, acceptDownloads: true })).newPage();
	page.on("pageerror", (e) => issues.push(e.message));
	let sim = null, left = die;
	const start = () => {
		sim = spawn(SIM, ["--image", chip, "--moved"], { stdio: ["pipe", "pipe", "inherit"] });
		sim.stdout.on("data", (d) => page.evaluate((b) => window.simData(b), d.toString("base64")).catch(() => {}));
	};
	start();
	await page.exposeFunction("simWrite", (b) => {
		if (left-- <= 0) throw new Error("cable out");
		sim.stdin.write(Buffer.from(b, "base64"));
	});
	await page.goto(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/flash/`, { waitUntil: "networkidle" });
	const html = await (await fetch(`${process.env.QA_BASE || "http://127.0.0.1:47325"}/static/js/flasher/c7000ui.js`)).text();
	const url = (n) => html.match(new RegExp(`import\\("([^"]*${n}\\.js[^"]*)"\\)`))[1].replace("../", "/static/js/").replace("./", "/static/js/flasher/");
	await page.evaluate(async ([tp, mv]) => {
		document.querySelectorAll("dialog[open]").forEach((d) => d.close());
		const { CpsSerial } = await import(tp), { offerMove } = await import(mv);
		const s = { buf: new Uint8Array(0), clear() { s.buf = new Uint8Array(0); }, take(n) { const o = s.buf.slice(0, n); s.buf = s.buf.slice(n); return o; },
			write: (d) => window.simWrite(btoa(String.fromCharCode(...d))), close() {} };
		window.simData = (b) => {
			const d = Uint8Array.from(atob(b), (c) => c.charCodeAt(0)), n = new Uint8Array(s.buf.length + d.length);
			n.set(s.buf), n.set(d, s.buf.length), s.buf = n;
		};
		const tr = new CpsSerial(s, { cable: true });
		tr.knownRadios = [{ id: "sim", name: "sim", codeplug: { names: ["sim"], base: 0x700000, end: 0xF00000 } }];
		await tr.identify(tr.knownRadios);
		const box = document.createElement("section"), bar = document.createElement("div");
		box.className = "panel", bar.className = "actions";
		document.querySelector("main").replaceChildren(box, bar);
		window.over = false;
		offerMove(tr, { box, forward: (x) => bar.replaceChildren(...(x ? [x].flat() : [])) }).then(() => { window.over = true; });
	}, [url("transport"), url("storemove")]);
	const text = () => page.locator("main").innerText();
	const press = (b) => page.locator("main button", { hasText: b }).click();
	await steps({ page, text, press, mend: () => { left = Infinity; }, over: () => page.waitForFunction(() => window.over, null, { timeout: 60000 }) });
	await page.screenshot({ path: `${out}-${name}.png` });
	sim.kill();
	await page.context().close();
}
await Promise.all([
	run("moved", Infinity, async ({ page, text, press, over }) => {
		check("it is offered", /move your codeplug/.test(await text()));
		await page.screenshot({ path: `${out}-offer.png` });
		const [d] = await Promise.all([page.waitForEvent("download"), press("Move my codeplug")]);
		check("the copy is saved first", /^dm32-codeplug-before-move-[\d-]+\.bin$/.test(d.suggestedFilename()));
		await over();
		check("moved and checked", /moved and checked \(channels: \d+/.test(await text()), await text());
	}),
	run("later", Infinity, async ({ text, press, over }) => {
		await press("Not now");
		await over();
		check("not now: what to do later", /was not moved/.test(await text()));
	}),
	run("again", 400, async ({ page, text, press, mend, over }) => {
		await press("Move my codeplug");
		await page.waitForFunction(() => /Nothing is lost/.test(document.querySelector("main").innerText), null, { timeout: 60000 });
		await page.screenshot({ path: `${out}-stopped.png` });
		mend();
		await press("Move my codeplug");
		await over();
		check("the cable out, then again", /moved and checked/.test(await text()), await text());
	}),
]);
check("no page errors", issues.length === 0, issues.join("; "));
await browser.close();
process.exit(failed ? 1 : 0);
