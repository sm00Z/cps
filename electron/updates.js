// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// Whether a newer sm00Z CPS is out, without Electron in it (sm00z/qa/updates.mjs runs it with made-up answers). The user
// is asked once. After a yes, the program reads one small public file at most once a day (package.json "updates" has its
// address; without one, nothing of this is shown). It sends nothing about the user, the radio or the codeplug, and it
// downloads and installs nothing: the page only gets a link. The file (the website's build.mjs writes it):
//   {"format": "sm00z-updates/1", "cps": {"version": "2.2", "page": "https://…", "withdrawn": ["2.1"]}, "android": {…}}
const fs = require("fs");
const path = require("path");

const DAY = 24 * 3600 * 1000, BIGGEST = 65536;
const VERSION = /^\d{1,4}(\.\d{1,4}){1,3}$/;

// Versions as numbers: 2.10 is newer than 2.9
function compare(a, b) {
	const x = a.split(".").map(Number), y = b.split(".").map(Number);
	for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
	return 0;
}

// Only sm00Z's own pages: a wrong file can't send anybody elsewhere
function ownPage(url) {
	try {
		const u = new URL(url);
		return u.protocol === "https:" && !u.username && !u.port && (/^([\w-]+\.)*sm00z\.org$/.test(u.hostname) || (u.hostname === "github.com" && u.pathname.startsWith("/sm00z/")));
	} catch { return false; }
}

function parse(text) {
	if (text.length > BIGGEST) throw new Error("too long");
	const j = JSON.parse(text), c = j?.cps;
	if (j?.format !== "sm00z-updates/1" || !VERSION.test(c?.version) || !ownPage(c.page)) throw new Error("not an update file");
	return { version: c.version, page: c.page, withdrawn: (Array.isArray(c.withdrawn) ? c.withdrawn : []).filter((v) => typeof v === "string" && VERSION.test(v)) };
}

// file: where the answer is kept, null to forget it when the program ends (practice). read(address): the file's text
// build: the number of a test build, which is older than the release of the same version
function createUpdates({ version, build = 0, address, file, read, practice = false, now = Date.now }) {
	let kept = {}, busy = null, error = false;
	try { kept = (file && JSON.parse(fs.readFileSync(file, "utf8"))) || {}; } catch { /* the first time */ }
	const keep = (more) => {
		kept = { ...kept, ...more };
		if (!file) return;
		try {
			fs.mkdirSync(path.dirname(file), { recursive: true });
			fs.writeFileSync(file + ".new", JSON.stringify(kept));
			fs.renameSync(file + ".new", file);
		} catch { /* asked again at the next start */ }
	};
	const state = () => {
		const f = kept.found || null, newer = !!f && (compare(f.version, version) || (build ? 1 : 0)) > 0;
		return { ready: !!address, practice, version: build ? `${version} build ${build}` : version, ask: !!address && typeof kept.on !== "boolean", on: kept.on === true, checked: kept.checked || 0, error,
			newer: newer ? f.version : "", page: f ? f.page : "", hidden: newer && kept.skip === f.version, withdrawn: !!f && f.withdrawn.some((v) => compare(v, version) === 0) };
	};
	// one at a time
	const look = () => (busy ||= (async () => {
		try {
			keep({ found: parse(await read(address)), checked: now() });
			error = false;
		} catch { error = true; }
		busy = null;
	})());
	async function act(what) {
		if (address) {
			const since = Math.abs(now() - (kept.checked || 0));	// a clock corrected by seconds is no new day; one set back by days is
			if (what === "on") { keep({ on: true }); await look(); }
			else if (what === "off") keep({ on: false });
			else if (what === "check") await look();	// a click on Check now, also when it's off
			else if (what === "daily") {
				if (kept.on === true && since >= DAY) { await look(); error = false; }	// no network: no message for that
			} else if (what === "skip") keep({ skip: kept.found?.version });
			else throw new Error("unknown");
		}
		return state();
	}
	return { state, act };
}

module.exports = { createUpdates, compare, parse, ownPage, BIGGEST };
