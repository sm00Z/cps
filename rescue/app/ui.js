// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// sm00Z Rescue's page: connect, then back up, check or restore. What each does is in rescue.js; the files, the backups
// folder and the list of known radios are the program's (main.js, through window.rescue from preload.js).
// #sim (rescue/test/sim.js, not in the packaged program): a simulated radio, for the browser check.

import { SerialStream } from "../../static/js/flasher/link.js?v=20c2d8d6ad";
import { Stub, StubError, ROM_REPEAT, SECTOR, stubImages } from "../../static/js/flasher/stub.js?v=283276bb1b";
import { usbSerialChip } from "../../static/js/flasher/adapter.js?v=d8f3b5cc29";
import { serialApi } from "../../static/js/flasher/usbserial.js?v=576cbf4bc4";
import { inApp, mayWrite, appInfo, rescueHost } from "../../static/js/flasher/phoneapp.js?v=c8dfc01679";
import { zip } from "../../static/js/flasher/zip.js?v=1a8b14e683";
import { inCps, siteTop, recoveryWords } from "../../static/js/program.js?v=e6fda6b9c6";
import { LANG, LANGS, t, choose } from "./words.js?v=5cea13341f";
import * as L from "./library.js?v=27e7ea01bc";
import * as R from "./rescue.js?v=c624deba2b";

const CABLES = [0x0403, 0x1A86, 0x10C4, 0x067B].map((usbVendorId) => ({ usbVendorId }));
const ROM_WAIT = 120000;
const main = document.getElementById("main"), logEl = document.getElementById("log");
const sim = location.hash.startsWith("#sim") ? await import("../test/sim.js").then((m) => m.start(location.hash)) : null;
// inside the sm00Z Android app (static/js/flasher/phoneapp.js): the app's frame, files and words
if (inApp) {
	document.body.classList.add("app-rescue");
	(await import("../../static/js/phone/shell.js?v=710f9ebe9c")).shell("radio", "rescue.app.title", "phone/radio.html", t);
}
// inside sm00Z CPS: its top with the menu, and its words
if (inCps) {
	document.title = document.getElementById("title").textContent = recoveryWords().title;
	await siteTop(LANG).catch(() => {});
}
document.getElementById("tagline").textContent = t("rescue.tagline");
document.getElementById("log-title").textContent = t("rescue.log");
const PRACTICE = ` (${t("rescue.app.practice_file")})`;
const host = sim?.host ? { ...sim.host, ...(inApp ? { busy: rescueHost(t).busy, save: async (name, bytes) => { await sim.host.save(name, bytes); return name + PRACTICE; },
		readBackup: (name) => sim.host.readBackup(name.replace(PRACTICE, "")), openFolder: () => rescueHost().openFolder() } : {}) }
	: inApp ? rescueHost(t) : window.rescue;

const [boards, stubJson] = await Promise.all(["flash-boards.json", "c7000-stub.json"].map((f) => fetch(`../../data/${f}`).then((r) => r.json())));
const conf = sim?.conf || boards.c7000, image = stubImages(stubJson);
let known = host ? await host.radios() : {};	// {radio: {name, cal: [sha], backups: [{date, file}]}}: ../files.js
let library = null;	// on the computer: {folder, there, files: [{name, folder}]}
const desk = !inApp && !!host?.library;	// the computer's programs keep a folder of backups; the phone doesn't
let link = null;	// {stream, stub, radio}
let next = null;	// in the app: the job that was tapped before the radio was connected, {title, text, label, fn}

// The page's language, where the radio isn't connected: choosing one loads the page again. Not in the app, which has the choice under More
const langBox = inApp ? null : document.getElementById("lang");
if (langBox) {
	const pick = h("select", { "aria-label": t("rescue.language"), onchange: () => choose(pick.value) }, Object.entries(LANGS).map(([l, name]) => h("option", { value: l, lang: l }, name)));
	pick.value = LANG;
	langBox.append(h("span", { "aria-hidden": "true" }, t("rescue.language")), pick);
	if (LANG !== "en") langBox.after(h("p", { class: "unchecked" }, t("rescue.unchecked")));
}
// the program's own dialogs (host.js) in the same language
const HOST_WORDS = ["open_title", "zip_kind", "folder_title", "move_title", "copy_one", "copy_many", "copy_note", "copy_yes", "copy_no", "cancel", "older_folder", "older_files",
	"working", "keep_going", "leave", "leave_backup", "leave_check", "leave_import", "leave_restore", "leave_job"];
host?.words?.(Object.fromEntries(HOST_WORDS.map((k) => [k, t(`rescue.host.${k}`)])));

// ── Small parts ──
function h(tag, props = {}, ...kids) {
	const el = document.createElement(tag);
	for (const [k, v] of Object.entries(props)) {
		if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
		else if (k === "class") el.className = v;
		else if (v === true) el.setAttribute(k, "");
		else if (v !== false && v !== null && v !== undefined) el.setAttribute(k, v);
	}
	el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
	return el;
}
const button = (text, onclick, cls = "") => h("button", { type: "button", class: cls, onclick }, text);
const note = (kind, ...kids) => h("div", { class: `note ${kind}`, role: kind === "bad" ? "alert" : null }, kids.map((k) => (typeof k === "string" ? h("p", {}, k) : k)));
const card = (title, ...kids) => h("section", { class: "card" }, h("h2", {}, title), kids);
const show = (...cards) => { if (langBox) langBox.hidden = true; main.replaceChildren(...cards.filter(Boolean)); window.scrollTo(0, 0); };
const log = (line) => { logEl.textContent += `${new Date().toLocaleTimeString()}  ${line}\n`; logEl.scrollTop = logEl.scrollHeight; };
const when = (iso) => new Date(iso).toLocaleString(LANG === "en" ? [] : LANG, { dateStyle: "medium", timeStyle: "short" });
const minutes = (s) => (s < 60 ? t("rescue.time.under") : t("rescue.time.about", { n: Math.round(s / 60) }));
const kb = (sectors) => `${(sectors * 4).toLocaleString(LANG === "en" ? [] : LANG)} KB`;
const firmwareName = (f) => (f?.kind === "rfoundry" ? `${t("rescue.fw.ours")}${f.git ? ` ${f.git}` : ""}` : f?.kind === "stock" ? t("rescue.fw.stock") : t("rescue.fw.unknown"));

function bar() {
	const p = h("progress", { max: 1000, value: 0 }), text = h("p", { class: "small" }), big = inApp ? h("p", { class: "bar-percent", "aria-hidden": "true" }) : null;
	let t0 = Date.now(), from = 0, name = null;
	return { el: h("div", {}, big, p, text), set(label, done, total) {
		if (label !== name) { name = label; t0 = Date.now(); from = done; }
		p.value = total ? Math.round((done / total) * 1000) : 0;
		if (big) big.textContent = `${total ? Math.floor((done / total) * 100) : 0}%`;
		const gone = (Date.now() - t0) / 1000, rate = (done - from) / Math.max(gone, 0.1);
		const left = gone > 10 && rate > 0 ? ` · ${t("rescue.time.left", { time: minutes((total - done) / rate) })}` : "";
		text.textContent = `${label}: ${total ? Math.floor((done / total) * 100) : 0}%${left}`;
	} };
}

// The list as it is on the computer now, changed and saved: both programs may be open, and the flasher adds to it too
async function update(change) {
	const now = await host.radios();
	const res = change(now);
	known = await host.saveRadios(now);
	return res;
}

// What the radio not answering looks like to the loader (stub.js): said plainly here, in full in the log
const SILENT = /no clean reply|no clean read|does not answer|flash still busy|device has been lost/;
const errorText = (e) => {
	if (typeof e === "string") return e;
	if (SILENT.test(e?.message)) return t("rescue.err.silent");
	if (e instanceof R.RescueError) return t(`rescue.err.${e.key}`, e.fmt);
	if (e?.name === "NetworkError") return t("rescue.err.cable");
	const [said, more] = String(e?.message || e).split("\u0001");	// files.js puts its key after the English
	if (more) { const { key, fmt } = JSON.parse(more); return t(`rescue.err.${key}`, fmt); }
	return t("rescue.err.other", { error: said });
};
// For the log, which stays in English
const plain = (e) => String(e?.message || e).split("\u0001")[0];

// ── The radio ──
async function drop() {
	const l = link;
	link = null;
	try { await l?.stream.close(); } catch { /* the cable is gone */ }
}

function connectStart(problem = null) {
	show(card(t("rescue.connect.title"),
		problem ? note("bad", problem) : null,
		h("ol", { class: "big" },
			h("li", {}, t("rescue.connect.off")),
			h("li", {}, t(inApp ? "rescue.app.cable" : "rescue.connect.cable")),
			inApp ? null : h("li", {}, inCps ? t("rescue.connect.close_rescue") : t("rescue.connect.close_cps")),
			h("li", {}, t(inApp ? "rescue.app.tap" : "rescue.connect.click"))),
		inApp && !sim ? batteryNote() : null,
		h("div", { class: "row" }, button(t("rescue.connect.ready"), connect, "main"), button(t("rescue.back"), home))));
}

// The phone powers the cable, and a backup takes up to 25 minutes
const LOW_BATTERY = 30;
function batteryLow() {
	const { battery, charging } = appInfo();
	return battery !== null && battery < LOW_BATTERY && !charging;
}
function batteryNote() {
	const { battery } = appInfo();
	return batteryLow() ? note("warn", t("rescue.app.battery", { battery })) : null;
}

async function connect() {
	let stream, stop = new AbortController();
	try {
		await drop();
		stream = sim ? sim.stream() : await SerialStream.open(await serialApi().requestPort({ filters: CABLES }));
	} catch (e) {
		return connectStart(e?.name === "NotFoundError" ? t(inApp ? "rescue.app.no_cable" : "rescue.connect.none") : errorText(e));
	}
	const b = bar();
	const cable = usbSerialChip(stream.port?.getInfo?.()) ? "USB programming cable" : "";
	try {
		const stub = new Stub(stream, { log, cable, dataWrites: true });
		// a loader still running from before (the program was closed without restarting the radio)
		show(card(t("rescue.connect.looking"), h("p", {}, t("rescue.connect.moment"))));
		if (!(await stub.attach())) {
			show(card(t("rescue.connect.on"), h("ol", { class: "big" }, h("li", {}, t("rescue.connect.on_how"))),
				h("p", {}, t("rescue.connect.dark")),
				h("div", { class: "row" }, button(t("rescue.cancel"), () => stop.abort()))));
			sim?.powerOn();
			const { answered } = await stub.waitForRom(ROM_WAIT, { signal: stop.signal, repeat: ROM_REPEAT });
			show(card(t("rescue.connect.now"), h("p", {}, t("rescue.connect.answered")), b.el));
			await stub.loadThroughRom(image.image, image.load, (d, n) => b.set(t("rescue.connect.loader"), d, n), { answered });
		}
		const board = conf.boards[R.BOARD];
		await stub.configure({ ...board.stub_board, protect: board.protect });
		await stub.setupLed(board.stub_board.led.red, board.stub_board.led.green);
		show(card(t("rescue.connect.now"), b.el));
		const boot = await stub.dump("progmem", 0, R.APP_START, { progress: (d, n) => b.set(t("rescue.connect.model"), d, n) });
		if (!R.isDm32(conf, boot)) throw new R.RescueError("This isn't a DM-32UV. Nothing was changed.", "model", "not_dm32");
		const radio = await R.identify(stub, (d, n) => b.set(t("rescue.identifying"), d, n));
		log(`radio: chips ${radio.jedec.progmem} ${radio.jedec.q128}, unique ID ${radio.uid || "none"}, calibration ${radio.cal.at === null ? "not found" : `at 0x${radio.cal.at.toString(16)}`}`);
		link = { stream, stub, radio };
		await update((k) => { L.adopt(k, radio.uid, radio.cal.sha); R.remember(k, radio); });
		if (next) onward(next);
		else home();
	} catch (e) {
		log(`connect: ${plain(e)}`);
		try { await stream.close(); } catch { /* gone */ }
		if (stop.signal.aborted) return connectStart();
		connectStart(`${errorText(e)}${e?.code === "rom-booted" ? ` ${t("rescue.connect.too_soon")}` : ""}`);
	}
}

// The radio is connected: on with the job that was tapped. It takes one more tap, which Android wants before it shows files
function onward({ title, text, label, fn }) {
	show(card(title, note("ok", t("rescue.app.connected")), h("p", {}, text), h("div", { class: "row" }, button(label, fn, "main"), button(t("rescue.to_start"), home))));
}

async function restart() {
	try { await link.stub.resetChip(); } catch { /* it may be gone */ }
	await drop();
	show(card(t("rescue.restart.title"), note("ok", t("rescue.restart.text")),
		h("p", {}, t("rescue.restart.dark")), h("div", { class: "row" }, button(t("rescue.done"), home, "main"))));
}

const lastBackup = (uid) => (known[uid]?.backups || []).at(-1);
function radioCard() {
	const r = link.radio, last = r.uid ? lastBackup(r.uid) : null;
	return card(t("rescue.radio.title"),
		h("dl", {}, desk && r.uid ? [h("dt", {}, t("rescue.radio.name")), h("dd", {}, L.nameOf(known, r.uid))] : null, h("dt", {}, t("rescue.radio.id")), h("dd", {}, r.uid ? h("code", {}, r.uid) : t("rescue.radio.no_id")),
			h("dt", {}, t("rescue.radio.cal")), h("dd", {}, r.cal.at === null ? t("rescue.not_found") : t("rescue.radio.found")),
			h("dt", {}, t("rescue.radio.last")), h("dd", {}, last ? `${when(last.date)} (${last.file})` : t("rescue.radio.last_none"))),
		r.cal.at === null ? note("warn", t("rescue.radio.no_cal")) : null,
		h("div", { class: "row" }, button(t("rescue.radio.finish"), restart), desk && r.uid ? button(t("rescue.name.title"), () => rename(r.uid)) : null));
}

const mayChoose = () => { if (langBox) langBox.hidden = !!link; };
async function home() {
	if (desk) {
		try { library = await host.library(); } catch (e) { log(`backups folder: ${plain(e)}`); }
	}
	const need = (fn, job = null) => () => {
		if (link) return fn();
		next = inApp && job ? { ...job, fn } : null;
		connectStart();
	};
	const lead = inApp ? "main" : "";	// all of them can be used: none looks as if it couldn't
	next = null;
	show(inApp ? h("p", { class: "app-lead" }, t("rescue.app.lead")) : null, wholeRadio(), link ? radioCard() : card(t("rescue.home.title"), h("p", {}, t(mayWrite("restore") ? "rescue.home.text" : "rescue.home.text_reads")),
			h("div", { class: "row" }, button(t("rescue.connect.title"), () => connectStart(), "main"))),
		h("div", { class: "actions" }, [
			card(t("rescue.home.backup"), h("p", {}, t(inApp ? "rescue.app.backup_text" : "rescue.home.backup_text")), button(t("rescue.home.backup"), need(backUp, { title: t("rescue.app.job_backup"), text: t("rescue.app.job_backup_text"), label: t("rescue.app.job_backup_go") }), link ? "main" : lead)),
			card(t("rescue.home.check"), h("p", {}, t("rescue.home.check_text")), button(t("rescue.home.check"), need(() => pick("check"), { title: t("rescue.app.job_check"), text: t("rescue.app.job_check_text"), label: t("rescue.app.job_choose") }), lead)),
			!mayWrite("restore") ? null : card(t("rescue.home.restore"), h("p", {}, t("rescue.home.restore_text")), button(t("rescue.home.restore"), need(() => pick("restore"), { title: t("rescue.app.job_restore"), text: t("rescue.app.job_restore_text"), label: t("rescue.app.job_choose") }), lead))].filter(Boolean)),
		...(library ? libraryCards() : [h("div", { class: "row" }, button(t(inApp ? "rescue.app.downloads" : "rescue.home.folder"), () => host.openFolder()))]));
	mayChoose();
}

// What sets this backup apart from a codeplug file or the flasher's Back Up
const wholeRadio = () => note("info", h("p", {}, h("b", {}, t("rescue.home.whole")),
	" " + t("rescue.home.whole_text")));

// ── On the computer: the radios, their backups and the backups folder ──
const plainName = (path) => String(path).split(/[\\/]/).pop();
function libraryCards() {
	const there = new Set(library.files.map((f) => f.name)), loose = library.files.filter((f) => !f.folder);
	const radios = Object.entries(known).filter(([key, r]) => r.backups?.length || r.name || key === link?.radio.uid);
	const line = ([key, r]) => {
		const kept = (r.backups || []).filter((b) => there.has(b.file)), last = kept.at(-1);
		return h("li", {}, h("span", { class: "who" }, h("b", {}, L.nameOf(known, key)), key === link?.radio.uid ? ` ${t("rescue.lib.connected")}` : "", h("br"),
			h("span", { class: "small" }, last ? t("rescue.lib.count", { n: kept.length, when: when(last.date) }) : t("rescue.lib.none_here"))),
		button(t("rescue.lib.rename"), () => rename(key)), kept.length ? button(t("rescue.lib.show"), () => host.openFolder({ radio: key })) : null);
	};
	return [card(t("rescue.lib.radios"), radios.length ? h("ul", { class: "radios" }, radios.map(line)) : h("p", {}, t("rescue.lib.none")),
		loose.length ? note("info", h("p", {}, t("rescue.lib.loose", { n: loose.length })), h("div", { class: "row" }, button(t("rescue.lib.sort"), sortLoose))) : null,
		h("div", { class: "row" }, button(t("rescue.add.title"), addStart))),
	card(t("rescue.folder.title"), h("p", {}, h("code", {}, library.folder)), library.there ? null : h("p", { class: "small" }, t("rescue.folder.gone")),
		h("div", { class: "row" }, button(t("rescue.folder.open"), () => tryTo(t("rescue.folder.not_opened"), () => host.openFolder())), button(t("rescue.folder.change"), changeFolder)))];
}

async function tryTo(title, fn) {
	try {
		return await fn();
	} catch (e) {
		log(`${title}: ${plain(e)}`);
		show(card(title, note("bad", errorText(e)), h("div", { class: "row" }, button(t("rescue.to_start"), home, "main"))));
		return undefined;
	}
}

async function changeFolder() {
	const r = await tryTo(t("rescue.folder.not_changed"), () => host.chooseFolder());
	if (!r) return;
	log(`backups folder: ${r.folder}`);
	show(card(t("rescue.folder.changed"), note("ok", r.copied ? t("rescue.folder.copied", { n: r.copied }) : t("rescue.folder.from_now")),
		h("p", {}, h("code", {}, r.folder)), h("div", { class: "row" }, button(t("rescue.to_start"), home, "main"))));
}

function rename(key) {
	const box = h("input", { type: "text", class: "name", "aria-label": t("rescue.name.label"), maxlength: 40, spellcheck: "false" }), problem = h("div");
	box.value = known[key]?.name || "";
	const save = async (e) => {
		e?.preventDefault();
		try {
			known = await host.rename(key, box.value);
			home();
		} catch (err) { problem.replaceChildren(note("bad", errorText(err))); }
	};
	show(card(t("rescue.name.title"), h("p", {}, t("rescue.name.text")), problem,
		h("form", { class: "row", onsubmit: save }, box, h("button", { type: "submit", class: "main" }, t("rescue.name.save")), button(t("rescue.cancel"), home))));
	box.focus();
}

// Every backup opened: its radio, or why it can't be used. A backup unpacked into a folder is packed again
async function look(items, read, b, stop) {
	const out = [];
	for (const [i, it] of items.entries()) {
		if (stop?.signal.aborted) break;
		b.set(t("rescue.add.looking"), i, items.length);
		try {
			const bytes = await read(it), backup = await R.openBackup(bytes);
			out.push({ ...it, created: backup.created, firmware: backup.firmware, uid: backup.uid, sha: backup.cal.sha });
		} catch (e) { out.push({ ...it, error: e }); }
	}
	// those that name their radio first: they tell whose the others are
	const learned = structuredClone(known);
	for (const x of out) if (x.uid && x.sha) ((learned[x.uid] ||= {}).seen ||= []).push(x.sha);
	for (const x of out) if (!x.error) x.key = L.radioKey(learned, { uid: x.uid, cal: { sha: x.sha } });
	return out;
}
const record = (x, file) => update((k) => {
	const key = known[x.key] || k[x.key] ? x.key : L.radioKey(k, { uid: x.uid, cal: { sha: x.sha } }) || x.key;
	L.addRecord(k, key, { date: x.created, file }, { uid: x.uid, sha: x.sha });
	if (x.uid) L.adopt(k, x.uid, x.sha);
});

async function sortLoose() {
	const b = bar();
	show(card(t("rescue.sort.now"), b.el));
	await tryTo(t("rescue.sort.failed"), async () => {
		const found = await busy("import", () => look(library.files.filter((f) => !f.folder), (f) => host.readBackup(f.name), b));
		let done = 0;
		const left = [];
		for (const x of found) {
			if (x.key && await host.move(x.name, x.key)) { await record(x, x.name); done++; } else left.push(x);
		}
		show(card(t("rescue.sort.done"), note("ok", t("rescue.sort.count", { n: done })),
			left.length ? note("info", h("p", {}, t("rescue.sort.left")), h("ul", {}, left.map((x) => h("li", {}, `${x.name}: ${x.error ? errorText(x.error) : x.key ? t("rescue.sort.same_name") : t("rescue.add.no_radio")}`)))) : null,
			h("div", { class: "row" }, button(t("rescue.to_start"), home, "main"))));
	});
}

function addStart() {
	show(card(t("rescue.add.title"), h("p", {}, t("rescue.add.text")),
		h("div", { class: "row" }, button(t("rescue.add.folder"), () => addFrom("folder"), "main"), button(t("rescue.add.files"), () => addFrom("files")), button(t("rescue.to_start"), home)),
		h("p", { class: "small" }, t("rescue.add.deep"))));
}

async function addFrom(kind) {
	const b = bar(), stop = new AbortController();
	const scanned = await tryTo(t("rescue.add.failed"), () => host.findBackups(kind));
	if (!scanned) return;
	show(card(t("rescue.add.search"), h("p", {}, t("rescue.add.only_read")), b.el, h("div", { class: "row" }, button(t("rescue.stop"), () => stop.abort()))));
	const read = async (it) => { const f = await host.readFound(it.path); return f.bytes || zip(f.files); };
	const got = await busy("import", () => look(scanned.found, read, b, stop));
	if (stop.signal.aborted) return home();
	library = await host.library();
	const there = new Set(library.files.map((f) => f.name)), times = new Set();
	const fresh = [], other = [];
	for (const x of got.sort((p, q) => Date.parse(p.created || 0) - Date.parse(q.created || 0))) {
		if (x.error) { if (x.error.key !== "not_backup") other.push([x, errorText(x.error)]); }
		else if (!x.key) other.push([x, t("rescue.add.no_radio")]);
		else if (L.have(known, there, x.created) || times.has(x.created)) other.push([x, times.has(x.created) ? t("rescue.add.same") : t("rescue.add.have")]);
		else { times.add(x.created); fresh.push(x); }
	}
	log(`looked through ${got.length}: ${fresh.length} new, ${other.length} left out`);
	const some = scanned.all ? null : note("warn", t("rescue.add.too_many"));
	const rest = other.length ? h("details", { class: "small", open: !fresh.length }, h("summary", {}, t("rescue.add.left_out", { n: other.length })), h("ul", {}, other.map(([x, why]) => h("li", { title: x.path }, `${x.name}: ${why}`)))) : null;
	if (!fresh.length) return show(card(t("rescue.add.none"), h("p", {}, other.length ? t("rescue.add.none_usable") : t("rescue.add.none_here")), some, rest,
		h("div", { class: "row" }, button(t("rescue.add.elsewhere"), addStart, "main"), button(t("rescue.to_start"), home))));
	const name = (key) => (known[key] ? L.nameOf(known, key) : t("rescue.add.new_radio", { id: key.slice(-6) }));
	show(card(t("rescue.add.found", { n: fresh.length }), some,
		h("div", { class: "found" }, h("table", {}, h("thead", {}, h("tr", {}, ["radio", "made", "firmware", "file"].map((x) => h("th", {}, t(`rescue.word.${x}`))))),
			h("tbody", {}, fresh.map((x) => h("tr", {}, h("td", {}, name(x.key)), h("td", {}, when(x.created)), h("td", {}, firmwareName(x.firmware)), h("td", { title: x.path }, x.name)))))),
		rest, h("p", {}, t("rescue.add.name_later")),
		h("div", { class: "row" }, button(fresh.length === 1 ? t("rescue.add.copy_one") : t("rescue.add.copy_all", { n: fresh.length }), () => addAll(fresh, read), "main"), button(t("rescue.cancel"), home))));
}

async function addAll(list, read) {
	const b = bar();
	let done = 0;
	show(card(t("rescue.add.copying"), b.el));
	const ok = await tryTo(t("rescue.add.copy_failed"), () => busy("import", async () => {
		for (const x of list) {
			b.set(t("rescue.add.copying"), done, list.length);
			const bytes = await read(x);
			const saved = await host.save(R.backupName({ uid: x.key }, new Date(x.created)), bytes, x.key);
			await record(x, plainName(saved));
			done++;
		}
		return true;
	}));
	if (ok) show(card(t("rescue.add.done"), note("ok", t("rescue.add.copied", { n: done })),
		h("p", {}, t("rescue.add.originals")), h("div", { class: "row" }, button(t("rescue.to_start"), home, "main"))));
}

const stay = (e) => { e.preventDefault(); e.returnValue = ""; };	// the program asks then (host.js)
// Run something that uses the radio: the computer stays awake, closing the window asks first
async function busy(what, fn) {
	host.busy(what);
	if (!inApp) window.addEventListener("beforeunload", stay);
	try {
		return await fn();
	} finally {
		window.removeEventListener("beforeunload", stay);
		host.busy(null);
	}
}

// Whether the loader still answers after a failure. When it doesn't, the radio has to be connected again
async function failed(title, e, again) {
	log(`${title}: ${plain(e)}`);
	const alive = link && !link.stream.lost && await link.stub.attach().catch(() => null);
	if (!alive) await drop();
	show(card(title, note("bad", errorText(e)), again,
		h("div", { class: "row" }, alive ? null : button(t("rescue.connect.again"), () => connectStart(), "main"), button(t("rescue.to_start"), home, alive ? "main" : ""))));
}

// ── Back up ──
async function backUp() {
	const b = bar(), stop = new AbortController();
	show(card(t("rescue.backup.now"), h("p", {}, t("rescue.backup.wait")), b.el, h("div", { class: "row" }, button(t("rescue.stop"), () => stop.abort()))));
	const names = { progmem: t("rescue.backup.prog"), q128: t("rescue.backup.data") };
	try {
		const { file, backup } = await busy("backup", async () => {
			const got = await R.backUp(link.stub, link.radio, conf, { signal: stop.signal, progress: (m, d, n) => b.set(names[m], d, n) });
			b.set(t("rescue.backup.saving"), 1, 1);
			const saved = await host.save(got.name, got.bytes, link.radio.uid || (link.radio.cal.sha ? `cal-${link.radio.cal.sha}` : null));	// written, then read back and compared
			return { ...got, file: saved };
		});
		const uid = link.radio.uid;
		const key = uid || (!inApp && link.radio.cal.sha ? `cal-${link.radio.cal.sha}` : null);
		if (key) await update((k) => L.addRecord(k, key, { date: backup.created, file: inApp ? file : plainName(file) }));
		log(`backup saved: ${file}`);
		if (inApp && sim) sim.change();
		show(card(t("rescue.backup.done"), note("ok", t("rescue.backup.done_text")),
			h("dl", {}, h("dt", {}, t("rescue.word.file")), h("dd", {}, file), h("dt", {}, t("rescue.word.firmware")), h("dd", {}, firmwareName(backup.firmware)),
				h("dt", {}, t("rescue.backup.cal")), h("dd", {}, backup.cal.at === null ? t("rescue.not_found") : t("rescue.backup.included"))),
			inApp && sim ? null : note("warn", t(inApp ? "rescue.app.copy_it" : "rescue.backup.copy_it")),
			inApp && sim ? note("info", t("rescue.app.practice_changed")) : null,
			h("div", { class: "row" }, inApp && sim ? null : button(t(inApp ? "rescue.app.share" : "rescue.backup.show"), () => host.openFolder(file)), button(t("rescue.to_start"), home, "main"))));
	} catch (e) {
		await failed(stop.signal.aborted ? t("rescue.backup.stopped") : t("rescue.backup.failed"), stop.signal.aborted ? t("rescue.backup.stopped_text") : e,
			h("p", {}, t("rescue.backup.again")));
	}
}

// ── Check and restore ──
async function pick(task) {
	const back = h("div", { class: "row" }, button(t("rescue.pick.other"), () => pick(task), "main"), button(t("rescue.to_start"), home));
	let file, backup;
	try {
		file = await host.open(link.radio.uid);
		if (!file && inApp) {	// nothing was chosen: the page stays as it is
			if (sim) show(card(t("rescue.app.practice_first"), h("p", {}, t("rescue.app.practice_none")), h("div", { class: "row" }, button(t("rescue.app.practice_make"), backUp, "main"), button(t("rescue.to_start"), home))));
			return;
		}
		if (!file) return home();
		show(card(t("rescue.pick.reading"), h("p", {}, file.name)));
		backup = await R.openBackup(file.bytes);
	} catch (e) {
		return show(card(t("rescue.pick.bad"), note("bad", errorText(e)), back));
	}
	const b = bar();
	show(card(t("rescue.identifying"), b.el));
	try {	// as it is now, not as it was when it was connected
		link.radio = await busy("check", () => R.identify(link.stub, (d, n) => b.set(t("rescue.pick.place"), d, n)));
	} catch (e) {
		return failed(t("rescue.pick.no_id"), e, h("p", {}, t("rescue.unchanged")));
	}
	const last = link.radio.uid ? lastBackup(link.radio.uid) : null;
	let list;
	try {
		const boot = await busy("check", () => R.sameBoot(link.stub, backup));
		list = R.checks(link.radio, backup, { known, conf, boot, last: last && { ...last, opens: await opens(last.file) } });
	} catch (e) {
		return failed(t("rescue.pick.no_check"), e, h("p", {}, t("rescue.unchanged")));
	}
	log(`backup ${file.name}: ${backup.created}, ${list.map((c) => `${c.id} ${c.state}`).join(", ")}`);
	confirmFile(task, file, backup, list);
}

// Whether a backup on record is still in the backups folder, opens, and is this radio's
async function opens(name) {
	try {
		const bytes = await host.readBackup(name);
		return !!bytes && R.sameRadio(link.radio, await R.openBackup(bytes), known).same === true;
	} catch {
		return false;
	}
}

// The file chosen, and what is known about it. Nothing is compared or written until its button is clicked
const STATE = { pass: "\u2713", warn: "!", fail: "\u2717" };
function confirmFile(task, file, backup, list) {
	const bad = list.some((c) => c.state === "fail");
	show(card(bad ? t("rescue.pick.not_this") : t("rescue.pick.right"),
		h("dl", {}, h("dt", {}, t("rescue.word.file")), h("dd", {}, file.name), h("dt", {}, t("rescue.word.made")), h("dd", {}, when(backup.created)),
			h("dt", {}, t("rescue.pick.firmware")), h("dd", {}, h("b", {}, firmwareName(backup.firmware))),
			h("dt", {}, t("rescue.pick.from")), h("dd", {}, backup.uid ? h("code", {}, backup.uid) : t("rescue.pick.from_none")),
			h("dt", {}, t("rescue.pick.connected")), h("dd", {}, link.radio.uid ? h("code", {}, link.radio.uid) : t("rescue.pick.connected_none"))),
		h("ul", { class: "checks" }, list.map((c) => h("li", { class: c.state }, h("b", {}, h("span", { "aria-hidden": "true" }, STATE[c.state]), ` ${t(`rescue.state.${c.state}`)}`), h("span", {}, t(`rescue.check.${c.key}`, c.fmt))))),
		bad ? null : h("p", {}, task === "check" ? t("rescue.pick.only_reads") : t("rescue.pick.next")),
		h("div", { class: "row" }, bad ? null : button(task === "check" ? t("rescue.pick.start") : t("rescue.pick.compare"), () => comparing(task, file, backup), "main"),
			button(t("rescue.pick.other"), () => pick(task), bad ? "main" : ""), button(t("rescue.to_start"), home))));
}

async function comparing(task, file, backup) {
	const b = bar();
	show(card(task === "check" ? t("rescue.check.now") : t("rescue.check.comparing"), h("p", {}, t("rescue.check.reads")), b.el));
	try {
		const diff = await busy("check", () => R.compare(link.stub, backup, { progress: (m, d, n) => b.set(m === "progmem" ? t("rescue.prog") : t("rescue.data"), d, n) }));
		review(task, file, backup, diff);
	} catch (e) {
		await failed(t("rescue.check.failed"), e, h("p", {}, t("rescue.unchanged")));
	}
}

function review(task, file, backup, diff) {
	const plan = R.restorePlan(link.radio, backup, diff);
	const total = plan.prog.length + plan.data.length, kept = plan.kept;
	const about = h("dl", {}, h("dt", {}, t("rescue.word.backup")), h("dd", {}, file.name), h("dt", {}, t("rescue.word.made")), h("dd", {}, when(backup.created)),
		h("dt", {}, t("rescue.pick.firmware")), h("dd", {}, firmwareName(backup.firmware)),
		h("dt", {}, t("rescue.prog")), h("dd", {}, plan.prog.length ? t("rescue.check.different", { size: kb(plan.prog.length) }) : t("rescue.check.same")),
		h("dt", {}, t("rescue.data")), h("dd", {}, plan.data.length ? t("rescue.check.different", { size: kb(plan.data.length) }) : t("rescue.check.same")));
	const left = [
		kept.boot.length ? t("rescue.kept.boot") : null,
		kept.cal.length ? t("rescue.kept.cal") : null,
		kept.area.length ? t("rescue.kept.area", { size: kb(kept.area.length) }) : null].filter(Boolean);
	const places = [...R.ranges([...plan.prog, ...kept.boot]).map((x) => `program ${x}`), ...R.ranges(diff.data).map((x) => `data ${x}`)];
	log(`differs: ${places.join(", ") || "nothing"}`);
	const repair = mayWrite("restore") && R.repairAllowed(link.radio, backup, known).ok ? repairCard(file, backup, diff) : null;
	if (!total) {
		return show(card(left.length ? t("rescue.check.almost") : t("rescue.check.none"), left.length ? null : note("ok", t("rescue.check.exact")), about,
			left.length ? note("warn", ...left) : null, h("div", { class: "row" }, button(t("rescue.to_start"), home, "main"))), repair);
	}
	const time = minutes(R.writeSeconds(total));
	const details = h("details", { class: "small" }, h("summary", {}, t("rescue.check.where")), h("p", {}, places.join(", ")));
	if (task === "check") {
		return show(card(t("rescue.check.differs"), about, left.length ? note("warn", ...left) : null, details,
			h("div", { class: "row" }, !mayWrite("restore") ? null : button(t("rescue.check.restore"), () => review("restore", file, backup, diff)), button(t("rescue.to_start"), home, "main"))), repair);
	}
	const last = link.radio.uid ? lastBackup(link.radio.uid) : null;
	const go = button(t("rescue.restore.go"), () => write(file, backup, plan), "danger");
	go.disabled = true;
	const ok = h("input", { type: "checkbox", id: "sure", onchange: (e) => { go.disabled = !e.target.checked; } });
	show(card(t("rescue.restore.ready"), about, h("p", {}, t("rescue.restore.size", { size: kb(total), time })),
		left.length ? note("warn", ...left) : null,
		note("info", last ? t("rescue.restore.last", { when: when(last.date) }) : t("rescue.restore.no_last")),
		h("label", { class: "check" }, ok, h("span", {}, t("rescue.restore.sure"))),
		h("p", {}, t("rescue.restore.keep_on")), details,
		h("div", { class: "row" }, go, button(t("rescue.restore.first"), backUp), button(t("rescue.cancel"), home))), repair);
}

function repairCard(file, backup, diff) {
	const word = h("input", { type: "text", "aria-label": t("rescue.repair.type", { word: "REPAIR" }), autocomplete: "off", spellcheck: "false",
		oninput: () => { go.disabled = word.value.trim() !== "REPAIR"; } });
	const go = button(t("rescue.repair.go"), () => write(file, backup, R.restorePlan(link.radio, backup, diff, { repair: true })), "danger");
	go.disabled = true;
	return h("section", { class: "card" }, h("details", {}, h("summary", {}, t("rescue.repair.title")),
		h("p", {}, t("rescue.repair.text")),
		note("warn", t("rescue.repair.first")),
		h("div", { class: "row" }, h("span", {}, `${t("rescue.repair.type", { word: "REPAIR" })}:`), word, go)));
}

async function write(file, backup, plan) {
	if (inApp && !sim) {
		if (batteryLow()) return show(card(t("rescue.app.charge"), note("warn", t("rescue.app.charge_text", { battery: appInfo().battery })),
			h("div", { class: "row" }, button(t("rescue.app.again"), () => write(file, backup, plan), "main"), button(t("rescue.to_start"), home))));
		// the app's lock knows by itself where the calibration is; whether there's also an old copy of it, it learns here
		try { await link.stub.spi("q128", new Uint8Array([0x03, R.COPY_AT >> 16, 0, 0]), R.COPY_MAGIC.length); } catch (e) { return failed(t("rescue.app.not_started"), e, h("p", {}, t("rescue.unchanged"))); }
		if (!(await host.allowRestore(plan.repair))) return;	// canceled: this page stays as it is
	}
	const b = bar(), total = plan.prog.length + plan.data.length;
	let done = 0;
	show(card(plan.repair ? t("rescue.restore.now_cal") : t("rescue.restore.now"), note("warn", t("rescue.restore.dont")), b.el));
	try {
		const res = await busy("restore", () => R.restore(link.stub, link.radio, backup, plan, { known, conf,
			onSector: (m, a, st) => { if (st === "written") b.set(t("rescue.restore.writing"), ++done, total); },
			progress: (m, d, n) => b.set(m === "progmem" ? t("rescue.restore.check_prog") : t("rescue.restore.check_data"), d, n) }));
		log(`restored ${file.name}: ${res.written} sectors`);
		if (plan.repair) link.radio = await R.identify(link.stub);
		const stays = res.kept.boot.length + res.kept.cal.length + res.kept.area.length;
		show(card(t("rescue.restore.done"), note("ok", t("rescue.restore.done_text", { size: kb(res.written) })),
			stays ? note("warn", t("rescue.restore.stays", { size: kb(stays), list: [res.kept.boot.length ? t("rescue.stays.boot") : "", res.kept.cal.length ? t("rescue.stays.cal") : "", res.kept.area.length ? t("rescue.stays.area") : ""].filter(Boolean).join(", ") })) : null,
			h("p", {}, t("rescue.restore.restart")), h("div", { class: "row" }, button(t("rescue.restart.go"), restart, "main"), button(t("rescue.to_start"), home))));
	} catch (e) {
		await failed(t("rescue.restore.failed"), e, note("warn", t("rescue.restore.failed_text", { done, total })));
	} finally {
		if (inApp && !sim) host.endRestore();
	}
}

window.addEventListener("unhandledrejection", (e) => log(`error: ${e.reason?.message || e.reason}`));
if (host) home();
else show(card(t("rescue.browser.title"), h("p", {}, t("rescue.browser.text"))));
