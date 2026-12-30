// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The RadioFoundry Authors
// The desktop codeplug editor: the site's offline one-file editor (tools/offline_zip.py builds it) in an Electron
// window, with Web Serial enabled so a radio on the programming cable can be read and written with no browser.
//
// Scanner fork fixes:
// - the port choice is the session's "select-serial-port" event (Electron has no app-level one, so the radio's port
//   was never offered and Read/Write said no radio was found): the radio's own USB port first, then a programming
//   cable, a short wait when none is there yet, a list to pick from when there are several;
// - the radio's "switch to serial" page (a radio in USB network mode) is asked in the background, not in a blank
//   window; other links open in the browser;
// - one copy of the program at a time;
// - the whole site (editor, flasher, guides) served from the program's own copy, so every page works;
// - sm00Z 1.1.1: a port that can't be had falls back to others, last any free one; when none works the program says
//   so and closes (it used to wait forever with no window: WSL's mirrored networking reserves Linux's temporary
//   port range on Windows, 44620-48715 on one PC, which holds 47325-47328).
const { app, BrowserWindow, Menu, session, dialog, shell, net } = require("electron");
const path = require("path");
const http = require("http");
const fs = require("fs");
const crypto = require("crypto");
// sm00Z Rescue inside this program: its page is Recovery in the menu, its files the same ones (rescue/, copied here by the build)
const RESCUE = path.join(__dirname, fs.existsSync(path.join(__dirname, "rescue")) ? "rescue" : "../rescue");
const rescue = require(path.join(RESCUE, "host.js"));
const { createUpdates, BIGGEST } = require("./updates.js");
const { createBuilderServer, place } = require("./builder/server.js");

const RADIO = { vid: 0x1FC9, pid: 0x0094 };		// the N2UGS firmware's own USB serial port (flasher/link.js N2UGS_USB)
// Programming cables: FTDI, CH340, CP210x, Prolific, RT Systems, and the AIOC by its product id too (static/js/flasher/adapter.js CABLES)
const CABLES = [0x0403, 0x1A86, 0x10C4, 0x067B, 0x2100], AIOC = { vid: 0x1209, pid: 0x7388 };
const SERIAL_MODE = "http://12.255.255.254/api/usb?mode=serial";
const PORT_WAIT_MS = 8000;

// The whole N2UGS site (editor, flasher, guides) is served from the program's own copy on 127.0.0.1: a secure context
// for Web Serial and WebUSB that nothing on the network reaches. A fixed port first, so the editor's saved draft (kept
// per address) is there at the next start; then two below the ranges Windows and WSL reserve; 0 last (any free port)
const SITE = path.join(__dirname, "site");
const PORTS = [47325, 47326, 38325, 38326, 0];
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
	".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2", ".bin": "application/octet-stream", ".zip": "application/zip",
	".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".pdf": "application/pdf", ".jpg": "image/jpeg", ".webp": "image/webp" };
let origin = null;

// sm00Z: the radios sm00Z Rescue knows and when each was last backed up in full (static/js/flasher/lastbackup.js). A
// full backup made with the flasher is added to it. Only this program's own page may ask (another site's page in a
// browser can't: its requests aren't same-origin)
function radios(req, res) {
	const answer = (code, value) => res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(value));
	if (req.headers["sec-fetch-site"] !== "same-origin") return answer(403, {});
	if (req.method !== "POST") return answer(200, rescue.files().radios());
	let body = "";
	req.on("data", (d) => { if ((body += d).length > 4096) req.destroy(); });
	req.on("end", () => {
		try {
			const { uid, file, date } = JSON.parse(body);
			rescue.files().noteBackup(uid, file, date);
			answer(200, {});
		} catch { answer(400, {}); }
	});
}

// sm00Z: a backup the flasher made goes into the backups folder (rescue/files.js: never over another one, and read back
// and compared after it's written), not through a save dialog somebody may close. Only this program's own page may ask
const BACKUP_MAX = 64 * 1024 * 1024;
function backup(req, res) {
	const answer = (code, value) => res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(value));
	if (req.headers["sec-fetch-site"] !== "same-origin" || req.method !== "POST") return answer(403, {});
	const q = new URL(req.url, "http://x").searchParams, name = path.win32.basename(path.basename(q.get("name") || "")), uid = q.get("uid");
	if (!/^[\w][\w .()-]{0,150}\.zip$/.test(name) || (uid && !/^[0-9a-f]{16,32}$/.test(uid))) return answer(400, { error: "not a backup's name" });
	const parts = [];
	let size = 0;
	req.on("data", (d) => { if ((size += d.length) > BACKUP_MAX) req.destroy(); else parts.push(d); });
	req.on("end", () => {
		try {
			const to = rescue.files().save(name, Buffer.concat(parts), uid || null);
			answer(200, { name: path.basename(to), path: to, sha256: crypto.createHash("sha256").update(fs.readFileSync(to)).digest("hex") });
		} catch (e) { answer(500, { error: e.message }); }
	});
}

// sm00Z: whether a newer version is out (updates.js), for static/js/programupdate.js. Only this program's own page may ask.
// --sm00z-updates=<file, or an address on this computer> practices with a made-up answer, and nothing of it is kept
// The version this program says it is (sm00z/set_build.py): "3.6.9", with a number while it's a test build
const BUILD = JSON.parse(fs.readFileSync([path.join(__dirname, "site", "data", "build.json"), path.join(__dirname, "../data/build.json")].find((f) => fs.existsSync(f)), "utf8"));
const NAME = require("./package.json").productName;
// Settings, the draft and what the pages keep stay in the folder they have always been in, whatever the program is called.
// Another sm00Z version's program has a folder of its own
if (!app.commandLine.hasSwitch("user-data-dir")) app.setPath("userData", path.join(app.getPath("appData"), "sm00Z CPS"));

const PRACTICE = process.argv.find((a) => a.startsWith("--sm00z-updates="))?.slice(16) || "";
const onHere = (a) => /^http:\/\/127\.0\.0\.1:\d+\//.test(a);
async function readUpdates(address) {
	if (PRACTICE && !onHere(address)) return fs.promises.readFile(address, "utf8");
	const r = await net.fetch(address, { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(15000), headers: { "User-Agent": "sm00Z", "Accept-Language": "en" } });
	if (!r.ok) throw new Error(`answered ${r.status}`);
	let text = "";
	const from = r.body.getReader(), as = new TextDecoder();
	for (let x; !(x = await from.read()).done;) if ((text += as.decode(x.value, { stream: true })).length > BIGGEST) throw new Error("too long");
	return text;
}
let updates = null;
const news = () => (updates ||= createUpdates({ version: BUILD.version, build: BUILD.build, address: PRACTICE || require("./package.json").updates,
	file: PRACTICE ? null : path.join(app.getPath("appData"), "sm00Z", "updates.json"), practice: !!PRACTICE, read: readUpdates }));
async function update(req, res) {
	const answer = (code, value) => res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(value));
	if (req.headers["sec-fetch-site"] !== "same-origin") return answer(403, {});
	if (req.method !== "POST") return answer(200, news().state());
	try {
		answer(200, await news().act(new URL(req.url, "http://x").searchParams.get("do")));
	} catch { answer(400, {}); }
}

// sm00Z: firmware with one's own choice of features, built here (builder/, static/js/flasher/ownbuild.js). The kit and
// the packed compiler lie beside the program's archive; what is unpacked and built goes with the settings
const PARTS = [path.join(process.resourcesPath, "builder"), path.join(__dirname, "builder/parts")].find((d) => fs.existsSync(d)) || __dirname;
let builder = null;
const build = (req, res) => (builder ||= createBuilderServer({ kit: path.join(PARTS, "kit.json.gz"), compilerFile: path.join(PARTS, "compiler.br"), data: place([path.join(app.getPath("userData"), "builder"), process.env.ProgramData && path.join(process.env.ProgramData, "sm00Z", "builder"), path.join(app.getPath("temp"), "sm00z-builder")]) }))(req, res);

function serve(req, res) {
	let p;
	try {
		p = decodeURIComponent(new URL(req.url, "http://x").pathname);
	} catch {
		res.writeHead(400).end();
		return;
	}
	if (p === "/sm00z-radios.json") return void radios(req, res);
	if (p === "/sm00z-backup") return void backup(req, res);
	if (p === "/sm00z-update") return void update(req, res);
	if (p.startsWith("/sm00z-builder/")) return void build(req, res);
	// no service worker: the program's files are its own and change only with the program
	if (p === "/sw.js") return void res.writeHead(404).end();
	let file = path.normalize(path.join(SITE, p));
	if (!file.startsWith(SITE)) return void res.writeHead(403).end();
	fs.stat(file, (err, st) => {
		if (!err && st.isDirectory()) file = path.join(file, "index.html");
		fs.readFile(file, (e, data) => {
			if (e) {
				fs.readFile(path.join(SITE, "404.html"), (e2, d2) => res.writeHead(404, { "Content-Type": MIME[".html"] }).end(e2 ? "" : d2));
				return;
			}
			res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-cache" });
			res.end(data);
		});
	});
}

function listen(i = 0) {
	return new Promise((resolve, reject) => {
		const srv = http.createServer(serve);
		srv.once("error", (e) => (i + 1 < PORTS.length ? listen(i + 1).then(resolve, reject) : reject(e)));
		srv.listen(PORTS[i], "127.0.0.1", () => resolve(`http://127.0.0.1:${srv.address().port}`));
	});
}
const page = () => `${origin}/${app.getLocale().startsWith("es") ? "es/" : ""}codeplug/`;
const ours = (url) => origin && url.startsWith(origin + "/");
// Electron gives the IDs as decimal strings (some versions hex): either way, a number
const id = (v) => (typeof v === "number" ? v : /^[0-9]+$/.test(String(v ?? "")) ? parseInt(v, 10) : parseInt(String(v ?? ""), 16) || 0);
const isRadio = (p) => id(p.vendorId) === RADIO.vid && id(p.productId) === RADIO.pid;
const isCable = (p) => CABLES.includes(id(p.vendorId)) || (id(p.vendorId) === AIOC.vid && id(p.productId) === AIOC.pid);
const label = (p) => `${p.displayName || p.portName || "Serial port"}${p.portName && p.displayName ? ` (${p.portName})` : ""}` +
	(isRadio(p) ? " — radio" : isCable(p) ? " — programming cable" : "");

let win = null;

if (!app.requestSingleInstanceLock()) {
	app.quit();
} else {
	app.on("second-instance", () => {
		if (win) {
			if (win.isMinimized()) win.restore();
			win.focus();
		}
	});
	app.whenReady().then(async () => {
		try {
			origin = await listen();
		} catch (e) {
			dialog.showErrorBox("sm00Z CPS can't start",
				`It couldn't open its local web server on this PC (${e && e.message ? e.message : e}). ` +
				"Close other copies of sm00Z CPS and try again, or use the offline editor (dm32-codeplug-editor-offline.zip) in a browser.");
			app.quit();
			return;
		}
		start();
	});
}

function start() {
	const ses = session.defaultSession;
	ses.setPermissionCheckHandler((wc, permission) => ["serial", "usb", "hid"].includes(permission) || permission === "clipboard-sanitized-write" ||
		permission === "clipboard-read" && !!wc?.getURL().startsWith(`${origin}/`));	// Paste in a table's menu, on our own pages
	// a page that saves a file learns whether it was: the person can cancel the save window (static/js/editor/app.js saveFile)
	ses.on("will-download", (e, item, wc) => item.once("done", (e2, state) => { if (!wc.isDestroyed()) wc.send("download-done", state); }));
	ses.setDevicePermissionHandler((d) => ["serial", "usb", "hid"].includes(d.deviceType));

	// The page asked for a port (navigator.serial.requestPort)
	ses.on("select-serial-port", (event, offered, webContents, callback) => {
		event.preventDefault();
		// Recovery talks to the radio's loader, which only the programming cable reaches
		const cableOnly = webContents.getURL().startsWith(`${origin}/rescue/`), portList = cableOnly ? offered.filter(isCable) : offered;
		let done = false;
		const finish = (portId) => {
			if (done) return;
			done = true;
			ses.removeListener("serial-port-added", added);
			clearTimeout(timer);
			callback(portId || "");
		};
		const choose = async (list) => {
			const radio = list.filter(isRadio), cables = list.filter((p) => !isRadio(p) && isCable(p));
			if (radio.length === 1) return finish(radio[0].portId);
			const pick = radio.length ? radio : cables.length ? cables : list;
			if (pick.length === 1) return finish(pick[0].portId);
			const r = await dialog.showMessageBox(win, {
				type: "question", title: "Choose the radio's port", message: "More than one serial port is connected. Which one is the radio?",
				buttons: [...pick.map(label), "Cancel"], cancelId: pick.length, noLink: true,
			});
			finish(r.response < pick.length ? pick[r.response].portId : "");
		};
		const seen = portList.slice();
		const added = (e, port) => {
			if (cableOnly && !isCable(port)) return;
			seen.push(port);
			if (isRadio(port) || isCable(port)) choose(seen.filter((p) => isRadio(p) || isCable(p)));
		};
		let timer = null;
		const usable = portList.filter((p) => isRadio(p) || isCable(p));
		if (usable.length) return void choose(usable);
		// none yet: the radio may be coming back from network mode or still enumerating
		ses.on("serial-port-added", added);
		timer = setTimeout(async () => {
			if (done) return;
			if (seen.length) return choose(seen);
			finish("");
			await dialog.showMessageBox(win, {
				type: "warning", title: "No radio found",
				message: "No radio or programming cable showed up on USB.",
				detail: "Check that the radio is on and its USB cable is plugged in, and that no other program or browser tab has it connected (close the sm00Z or N2UGS site's editor or flasher if it is open). Then try again.",
			});
		}, PORT_WAIT_MS);
	});

	// The flasher's USB device (WebUSB, navigator.usb.requestDevice): the one offered, or a list to pick from
	ses.on("select-usb-device", async (event, details, callback) => {
		event.preventDefault();
		const list = details.deviceList || [];
		if (list.length <= 1) return callback(list[0]?.deviceId);
		const r = await dialog.showMessageBox(win, { type: "question", title: "Choose the radio", message: "More than one device matches. Which one is the radio?",
			buttons: [...list.map((d) => d.productName || `USB ${d.vendorId}:${d.productId}`), "Cancel"], cancelId: list.length, noLink: true });
		callback(r.response < list.length ? list[r.response].deviceId : undefined);
	});
	ses.on("select-hid-device", (event, details, callback) => {
		event.preventDefault();
		callback(details.deviceList?.[0]?.deviceId);
	});

	const guard = rescue.register({ win: () => win, origin: () => origin });
	Menu.setApplicationMenu(null);
	win = new BrowserWindow({
		width: 1280, height: 840, show: false,
		icon: path.join(__dirname, "icon.png"),
		title: `${NAME}, v${BUILD.version}${BUILD.build ? ` build ${BUILD.build}` : ""}`,
		webPreferences: { preload: path.join(RESCUE, "preload.js"), backgroundThrottling: false, additionalArguments: ["--sm00z-program=cps"] },
	});
	guard(win, "sm00Z CPS");
	// keep our own name in the title bar, not the web page's
	win.on("page-title-updated", (e) => e.preventDefault());

	// window.open: the radio's switch page asked in the background; anything else in the user's browser
	win.webContents.setWindowOpenHandler(({ url }) => {
		if (url.startsWith("http://12.255.255.254/")) {
			try {
				const req = net.request(SERIAL_MODE);
				req.on("response", (res) => res.on("data", () => {}));
				req.on("error", () => {});
				req.end();
			} catch { /* the link isn't up: the editor says what to do */ }
		} else if (ours(url)) {
			win.loadURL(url);	// one window: a link the site opens in a new tab opens here
		} else if (/^https?:/.test(url)) {
			shell.openExternal(url);
		}
		return { action: "deny" };
	});
	win.webContents.on("will-navigate", (e, url) => {
		if (!ours(url)) {
			e.preventDefault();
			if (/^https?:/.test(url)) shell.openExternal(url);
		}
	});

	win.once("ready-to-show", () => win.show());
	win.loadURL(page());
}

app.on("window-all-closed", () => app.quit());
