// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// What the uninstaller removes: exactly the files the installer puts there, then the folders that are empty after it.
// Anything else in the folder is the user's and stays.   node uninstall-list.mjs <program folder> <list.nsh>
import fs from "node:fs";
import path from "node:path";

const [from, to] = process.argv.slice(2), files = [], dirs = [];
(function walk(rel) {
	for (const e of fs.readdirSync(path.join(from, rel), { withFileTypes: true })) {
		const p = rel ? `${rel}\\${e.name}` : e.name;
		if (e.isDirectory()) {
			walk(p.replaceAll("\\", "/"));
			dirs.push(p);		// after what is in it
		} else files.push(p);
	}
})("");
const nsis = (p) => `"$INSTDIR\\${p.replaceAll("/", "\\").replaceAll("$", "$$$$")}"`;
if (!files.length) throw new Error("no files in " + from);
fs.writeFileSync(to, [...files.map((p) => `  Delete ${nsis(p)}`), ...dirs.map((p) => `  RMDir ${nsis(p)}`), ""].join("\n"));
console.log(`uninstall list: ${files.length} files, ${dirs.length} folders`);
