// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// What the pages may ask of the program they run in (host.js): nothing else of the computer reaches them. The Recovery
// page gets the files; the other pages of sm00Z CPS only learn that they are in it (static/js/program.js).
const { contextBridge, ipcRenderer } = require("electron");
const ask = (name) => async (...args) => {
	try {
		return await ipcRenderer.invoke(name, ...args);
	} catch (e) {	// without Electron's own words around it
		throw new Error(String(e?.message || e).replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, ""));
	}
};
const program = process.argv.find((a) => a.startsWith("--sm00z-program="))?.split("=")[1];
contextBridge.exposeInMainWorld("sm00zProgram", program);
ipcRenderer.on("download-done", (e, state) => window.postMessage({ sm00zDownload: state }, location.origin));
if (location.pathname.startsWith("/rescue/app/")) contextBridge.exposeInMainWorld("rescue", { radios: ask("radios"), saveRadios: ask("save-radios"), library: ask("library"),
	save: ask("save"), move: ask("move"), rename: ask("rename"), open: ask("open"), readBackup: ask("read-backup"), openFolder: ask("open-folder"),
	chooseFolder: ask("choose-folder"), findBackups: ask("find-backups"), readFound: ask("read-found"), busy: ask("busy"), words: ask("words") });
