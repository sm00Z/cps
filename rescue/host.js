// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// What the Recovery page may ask of the program it runs in, sm00Z Rescue (main.js) or sm00Z CPS (electron/main.js): the
// files (files.js), the file dialogs, keeping the computer awake, and asking before a window with a job running closes.
const { app, dialog, ipcMain, Menu, powerSaveBlocker, shell } = require("electron");
const fs = require("fs");
const path = require("path");
const { createFiles } = require("./files.js");

const PAGE = "/rescue/app/";
// The words of the dialogs: the page gives them in its language (rescue.host.*)
const ENGLISH = {
	open_title: "Choose a full backup",
	zip_kind: "Radio backups",
	folder_title: "Where to keep backups",
	move_title: "Backups folder",
	copy_one: "Copy your backup to the new folder too?",
	copy_many: "Copy your {n} backups to the new folder too?",
	copy_note: "The ones in the old folder stay there either way.",
	copy_yes: "Copy",
	copy_no: "Don't copy",
	cancel: "Cancel",
	older_folder: "Choose the folder your older backups are in",
	older_files: "Choose older backups",
	working: "{name} is working",
	keep_going: "Keep going",
	leave: "Stop and leave",
	leave_backup: "A backup is running. Leaving now stops it. Nothing on the radio is changed.",
	leave_check: "A check is running. Leaving now stops it. Nothing on the radio is changed.",
	leave_import: "A copy is running. Leaving now stops it. Nothing on the radio is changed.",
	leave_restore: "A restore is running. If you leave now, the radio may not start until it's restored again.",
	leave_job: "The radio is being worked on. If you leave now, it may not start until you do this again.",
};
const files = () => (files.made ||= createFiles({ dataDir: path.join(app.getPath("appData"), "sm00Z"), documents: app.getPath("documents") }));

// win, origin: functions, as both are made later
function register({ win, origin }) {
	let working = null, awake = null, words = ENGLISH;
	const f = files();
	// only the Recovery page: the programs' other pages have no use for it
	const handle = (name, fn) => ipcMain.handle(name, (e, ...args) => {
		const from = new URL(e.senderFrame.url);
		if (from.origin !== origin() || !from.pathname.startsWith(PAGE)) throw new Error("not allowed");
		return fn(...args);
	});
	const existing = (dir) => (fs.existsSync(dir) ? dir : app.getPath("documents"));
	const busy = (what) => {
		working = what;
		if (what && awake === null) awake = powerSaveBlocker.start("prevent-app-suspension");
		else if (!what && awake !== null) { powerSaveBlocker.stop(awake); awake = null; }
	};
	handle("radios", f.radios);
	handle("save-radios", f.saveRadios);
	handle("library", () => ({ folder: f.root(), there: fs.existsSync(f.root()), files: f.list() }));
	handle("save", f.save);
	handle("move", f.move);
	handle("rename", f.rename);
	// key: the connected radio's folder is where the choosing starts
	handle("open", async (key) => {
		const own = key && f.radios()[key]?.folder ? path.join(f.root(), f.radios()[key].folder) : null;
		const r = await dialog.showOpenDialog(win(), { title: words.open_title, defaultPath: own && fs.existsSync(own) ? own : existing(f.root()),
			properties: ["openFile"], filters: [{ name: words.zip_kind, extensions: ["zip"] }] });
		if (r.canceled) return null;
		return { name: path.basename(r.filePaths[0]), bytes: new Uint8Array(fs.readFileSync(r.filePaths[0])) };
	});
	// a backup on record, from the backups folder only: null when it isn't there
	handle("read-backup", (name) => {
		const p = f.find(name);
		return p ? new Uint8Array(fs.readFileSync(p)) : null;
	});
	// what: a backup's path (shown in its folder), {radio} for a radio's folder, or nothing for the backups folder
	handle("open-folder", (what) => {
		if (typeof what === "string" && f.find(what) === what) return shell.showItemInFolder(what);
		const own = what?.radio && f.radios()[what.radio]?.folder;
		if (own && fs.existsSync(path.join(f.root(), own))) return shell.openPath(path.join(f.root(), own));
		fs.mkdirSync(f.root(), { recursive: true });
		return shell.openPath(f.root());
	});
	// null when canceled, else {folder, copied}
	handle("choose-folder", async () => {
		const r = await dialog.showOpenDialog(win(), { title: words.folder_title, defaultPath: existing(f.root()), properties: ["openDirectory", "createDirectory"] });
		if (r.canceled || path.resolve(r.filePaths[0]) === path.resolve(f.root())) return null;
		const n = f.list().length;
		let copy = false;
		if (n) {
			const a = await dialog.showMessageBox(win(), { type: "question", title: words.move_title, noLink: true, defaultId: 0, cancelId: 2,
				message: n === 1 ? words.copy_one : words.copy_many.replace("{n}", n),
				detail: words.copy_note, buttons: [words.copy_yes, words.copy_no, words.cancel] });
			if (a.response === 2) return null;
			copy = a.response === 0;
		}
		return f.setRoot(r.filePaths[0], { copy });
	});
	// kind: "folder" or "files". null when canceled
	handle("find-backups", async (kind) => {
		const r = await dialog.showOpenDialog(win(), { title: kind === "folder" ? words.older_folder : words.older_files, defaultPath: app.getPath("downloads"),
			properties: kind === "folder" ? ["openDirectory"] : ["openFile", "multiSelections"], ...(kind === "folder" ? {} : { filters: [{ name: words.zip_kind, extensions: ["zip"] }] }) });
		return r.canceled ? null : f.scan(r.filePaths);
	});
	handle("read-found", f.readFound);
	handle("busy", busy);
	handle("words", (w) => { words = Object.fromEntries(Object.entries(ENGLISH).map(([k, v]) => [k, typeof w?.[k] === "string" ? w[k].slice(0, 300) : v])); });

	// The page says it shouldn't be left (beforeunload): closing the window, a link, or going back. Electron asks nothing
	// by itself then, it just stays
	return function guard(w, name) {
		// the right-click menu of a text box, and Copy for text marked on a page
		w.webContents.on("context-menu", (e, p) => {
			const can = p.editFlags, items = p.isEditable ? [{ role: "cut", enabled: can.canCut }, { role: "copy", enabled: can.canCopy }, { role: "paste", enabled: can.canPaste },
				{ type: "separator" }, { role: "selectAll", enabled: can.canSelectAll }] : p.selectionText.trim() ? [{ role: "copy" }] : [];
			if (items.length) Menu.buildFromTemplate(items).popup({ window: w });
		});
		w.webContents.on("will-prevent-unload", (e) => {
			const job = working || "job";
			const stop = dialog.showMessageBoxSync(w, { type: "warning", title: words.working.replace("{name}", name), buttons: [words.keep_going, words.leave], defaultId: 0, cancelId: 0, noLink: true,
				message: ["backup", "check", "import"].includes(job) ? words[`leave_${job}`]
					: job === "restore" ? words.leave_restore
						: words.leave_job });
			if (stop === 1) e.preventDefault();	// here: leave after all
		});
		w.webContents.on("did-navigate", () => { busy(null); words = ENGLISH; });
	};
}
module.exports = { register, files };
