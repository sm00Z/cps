// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// sm00Z Rescue: the Windows program around app/index.html. It serves its own files on 127.0.0.1 (Web Serial needs a
// secure context) and offers the programming cable's port. The backups and the list of known radios are host.js and
// files.js, which sm00Z CPS uses too: the same page is its Recovery page
const { app, BrowserWindow, Menu, dialog, session } = require("electron");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { register } = require("./host.js");

// Programming cables: FTDI, CH340, CP210x, Prolific, RT Systems, and the AIOC by its product id too (static/js/flasher/adapter.js CABLES)
const CABLES = [0x0403, 0x1A86, 0x10C4, 0x067B, 0x2100], AIOC = { vid: 0x1209, pid: 0x7388 };
const PORT_WAIT_MS = 8000;
const PACKED = path.join(__dirname, "site");
const SITE = fs.existsSync(PACKED) ? PACKED : path.join(__dirname, "..");
const PAGE = "/rescue/app/";
// The version, the same as sm00Z CPS's (sm00z/set_build.py): "3.6.9", with a number while it's a test build
const BUILD = JSON.parse(fs.readFileSync(path.join(SITE, "data", "build.json"), "utf8"));
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json" };

let win = null, origin = null;

function serve(req, res) {
	let p;
	try { p = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { return void res.writeHead(400).end(); }
	if (p.endsWith("/")) p += "index.html";
	const f = path.normalize(path.join(SITE, p));
	if (!f.startsWith(SITE + path.sep)) return void res.writeHead(403).end();
	fs.readFile(f, (e, data) => {
		if (e) return void res.writeHead(404).end();
		res.writeHead(200, { "Content-Type": MIME[path.extname(f).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-cache" });
		res.end(data);
	});
}
const listen = (ports) => new Promise((resolve, reject) => {
	const srv = http.createServer(serve);
	srv.once("error", (e) => (ports.length > 1 ? listen(ports.slice(1)).then(resolve, reject) : reject(e)));
	srv.listen(ports[0], "127.0.0.1", () => resolve(`http://127.0.0.1:${srv.address().port}`));
});

function ports(ses) {
	const id = (v) => (/^[0-9]+$/.test(String(v ?? "")) ? parseInt(v, 10) : parseInt(String(v ?? ""), 16) || 0);
	const isCable = (p) => CABLES.includes(id(p.vendorId)) || (id(p.vendorId) === AIOC.vid && id(p.productId) === AIOC.pid);
	ses.setPermissionCheckHandler((wc, permission) => permission === "serial");
	ses.setPermissionRequestHandler((wc, permission, cb) => cb(permission === "serial"));
	ses.setDevicePermissionHandler((d) => d.deviceType === "serial");
	ses.on("select-serial-port", (event, list, wc, callback) => {
		event.preventDefault();
		let done = false, asking = false;
		const seen = list.filter(isCable);
		const finish = (portId) => {
			if (done) return;
			done = true;
			ses.removeListener("serial-port-added", added);
			clearTimeout(timer);
			callback(portId || "");
		};
		const choose = async () => {
			if (seen.length === 1) return finish(seen[0].portId);
			if (asking) return;
			asking = true;
			const r = await dialog.showMessageBox(win, { type: "question", title: "Choose the cable", message: "More than one programming cable is connected. Which one is the radio's?",
				buttons: [...seen.map((p) => `${p.displayName || "Cable"} (${p.portName})`), "Cancel"], cancelId: seen.length, noLink: true });
			finish(seen[r.response]?.portId);
		};
		const added = (e, port) => { if (isCable(port)) { seen.push(port); choose(); } };
		ses.on("serial-port-added", added);
		const timer = setTimeout(() => { if (!seen.length) finish(""); }, PORT_WAIT_MS);
		if (seen.length) choose();
	});
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
	app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
	app.whenReady().then(async () => {
		try {
			origin = await listen([47335, 38335, 0]);
		} catch (e) {
			dialog.showErrorBox("sm00Z Rescue can't start", `It couldn't open its local web server on this PC (${e.message}). Restart the PC and try again.`);
			return app.quit();
		}
		const guard = register({ win: () => win, origin: () => origin });
		ports(session.defaultSession);
		Menu.setApplicationMenu(null);
		win = new BrowserWindow({ width: 1000, height: 860, show: false, title: `sm00Z Rescue, v${BUILD.version}${BUILD.build ? ` build ${BUILD.build}` : ""}`, icon: path.join(__dirname, "icon.png"),
			webPreferences: { preload: path.join(__dirname, "preload.js"), backgroundThrottling: false, additionalArguments: ["--sm00z-program=rescue"] } });
		win.on("page-title-updated", (e) => e.preventDefault());
		win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
		win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(origin + "/")) e.preventDefault(); });
		guard(win, "sm00Z Rescue");
		win.once("ready-to-show", () => win.show());
		win.loadURL(origin + PAGE);
	});
	app.on("window-all-closed", () => app.quit());
}
