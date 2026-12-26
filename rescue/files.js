// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The files of sm00Z Rescue, without Electron (rescue/test/files.test.mjs runs it in a folder of its own). Both programs
// use it, sm00Z Rescue and sm00Z CPS, so both show the same backups:
//   <backups folder>/<radio's folder>/*.zip   the full backups. Documents\sm00Z Backups unless another was chosen
//   %APPDATA%\sm00Z\rescue.json               {folder}: the backups folder chosen
//   %APPDATA%\sm00Z\radios.json               {radio: {name, folder, cal: [sha256], seen: [sha256], backups: [{date, file}]}}
// A radio is its data chip's unique ID, or "cal-<sha256 of its calibration>" for backups that don't hold the ID.
// No backup is ever overwritten or deleted.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const MAX_ZIP = 64 << 20;	// a full backup is under 18 MB even when nothing in it compresses
const MAX_FOUND = 500, MAX_FOLDERS = 5000, MAX_DEPTH = 6;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

const sum = (b) => crypto.createHash("sha256").update(b).digest("hex");
const isZip = (name) => /\.zip$/i.test(name);

// An error the page has a text for (rescue.err.<key>, ui.js): only the message gets through to the page, so the key goes in it
const fault = (key, message, fmt = {}) => new Error(`${message}\u0001${JSON.stringify({ key, fmt })}`);

// A name for a radio that Windows takes as a folder name too
function cleanName(name) {
	const n = String(name ?? "").replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40).replace(/[. ]+$/, "");
	if (!n) throw fault("name_empty", "Type a name for the radio.");
	if (RESERVED.test(n.split(".")[0])) throw fault("name_reserved", "Windows doesn't allow this name. Choose another one.");
	return n;
}

function createFiles({ dataDir, documents }) {
	const at = (name) => path.join(dataDir, name);
	const readJson = (name, otherwise) => { try { return JSON.parse(fs.readFileSync(at(name), "utf8")); } catch { return otherwise; } };
	// Written whole under another name first: a crash never leaves half a list
	function writeJson(name, value) {
		fs.mkdirSync(dataDir, { recursive: true });
		fs.writeFileSync(at(name) + ".new", JSON.stringify(value, null, 1));
		fs.renameSync(at(name) + ".new", at(name));
	}
	const root = () => readJson("rescue.json", {}).folder || path.join(documents, "sm00Z Backups");
	const radios = () => readJson("radios.json", {});
	const saveRadios = (r) => { writeJson("radios.json", r); return r; };

	// {name, folder ("" when it lies in the backups folder itself)} of every zip in the backups folder and its folders
	function list() {
		const out = [], dir = root();
		if (!fs.existsSync(dir)) return out;
		for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
			if (e.isFile() && isZip(e.name)) out.push({ name: e.name, folder: "" });
			if (!e.isDirectory()) continue;
			let inside = [];
			try { inside = fs.readdirSync(path.join(dir, e.name), { withFileTypes: true }); } catch { /* not ours to read */ }
			for (const f of inside) if (f.isFile() && isZip(f.name)) out.push({ name: f.name, folder: e.name });
		}
		return out;
	}
	const find = (name) => {
		const f = list().find((x) => x.name === path.basename(String(name)));
		return f ? path.join(root(), f.folder, f.name) : null;
	};
	// A radio's folder name: the one on record, else one from its name or ID. Never another radio's
	function folderOf(key) {
		const all = radios(), r = all[key];
		if (r?.folder) return r.folder;
		const taken = new Set(Object.entries(all).filter(([k]) => k !== key).map(([, x]) => x.folder?.toLowerCase()));
		const base = r?.name ? cleanName(r.name) : `Radio ${key.slice(-6)}`;
		let folder = base;
		for (let n = 2; taken.has(folder.toLowerCase()); n++) folder = `${base} (${n})`;
		all[key] = { ...r, folder };
		saveRadios(all);
		return folder;
	}
	const checkKey = (key) => { if (!/^(cal-)?[0-9a-f]{16,64}$/.test(String(key))) throw new Error("the radio isn't known"); };

	// A backup is only saved once what is on the disk is what was read. Its path
	function save(name, bytes, key) {
		if (key) checkKey(key);
		const dir = key ? path.join(root(), folderOf(key)) : root(), data = Buffer.from(bytes), { name: base, ext } = path.parse(path.basename(name));
		fs.mkdirSync(dir, { recursive: true });
		let to, fd;
		for (let n = 1; fd === undefined; n++) {
			to = path.join(dir, n === 1 ? base + ext : `${base} (${n})${ext}`);
			try { fd = fs.openSync(to, "wx"); } catch (e) { if (e.code !== "EEXIST" || n > 99) throw e; }	// never over another backup
		}
		try {
			fs.writeFileSync(fd, data);
			fs.fsyncSync(fd);
		} finally {
			fs.closeSync(fd);
		}
		if (sum(fs.readFileSync(to)) !== sum(data)) throw fault("not_saved_right", `the backup file didn't save correctly: ${to}`, { file: to });
		return to;
	}
	// A backup lying in the backups folder itself goes into its radio's folder. False when one of that name is there
	function move(name, key) {
		checkKey(key);
		const from = path.join(root(), path.basename(name)), dir = path.join(root(), folderOf(key)), to = path.join(dir, path.basename(name));
		if (fs.existsSync(to)) return false;
		fs.mkdirSync(dir, { recursive: true });
		fs.renameSync(from, to);
		return true;
	}
	function rename(key, wanted) {
		checkKey(key);
		const name = cleanName(wanted), all = radios(), old = folderOf(key), was = path.join(root(), old), to = path.join(root(), name);
		const other = Object.entries(all).some(([k, r]) => k !== key && [r.folder, r.name].some((x) => x?.toLowerCase() === name.toLowerCase()));
		if (other || (old.toLowerCase() !== name.toLowerCase() && fs.existsSync(to))) throw fault("name_taken", `There's already a radio or a folder called "${name}". Choose another name.`, { name });
		if (old !== name && fs.existsSync(was)) {
			try { fs.renameSync(was, to); } catch (e) { throw fault("folder_in_use", `Its folder couldn't be renamed. Close any window or file that's open in it, and try again. (${e.code || e.message})`, { error: e.code || e.message }); }
		}
		const now = radios();
		now[key] = { ...now[key], name, folder: name };
		return saveRadios(now);
	}

	// ── Another backups folder ──
	const inside = (dir, parent) => { const r = path.relative(parent, dir); return !r || (!r.startsWith("..") && !path.isAbsolute(r)); };
	// copy: the backups there are go along, each compared after; the old ones stay. {folder, copied}
	function setRoot(dir, { copy = false } = {}) {
		const from = root(), files = copy ? list() : [];
		const probe = path.join(dir, `.sm00z-${process.pid}`);
		try {
			fs.mkdirSync(dir, { recursive: true });
			fs.writeFileSync(probe, "");
			fs.unlinkSync(probe);
		} catch (e) {
			throw fault("folder_no_write", `Nothing can be saved in that folder (${e.code || e.message}). Choose another one.`, { error: e.code || e.message });
		}
		let copied = 0;
		if (path.resolve(from) !== path.resolve(dir)) for (const f of files) {
			const a = path.join(from, f.folder, f.name), b = path.join(dir, f.folder, f.name);
			if (fs.existsSync(b)) continue;
			fs.mkdirSync(path.dirname(b), { recursive: true });
			fs.copyFileSync(a, b, fs.constants.COPYFILE_EXCL);
			if (sum(fs.readFileSync(a)) !== sum(fs.readFileSync(b))) throw fault("copy_wrong", `${f.name} didn't copy correctly. The backups folder wasn't changed.`, { file: f.name });
			copied++;
		}
		writeJson("rescue.json", { ...readJson("rescue.json", {}), folder: dir });
		return { folder: dir, copied };
	}

	// ── Backups from elsewhere ──
	// What could be a backup in the files and folders given: zips, and folders a backup was unpacked into. The backups
	// folder itself is left out. {found: [{path, name}], all (false: there was more than it looks through)}
	let offered = new Map();
	function scan(paths) {
		offered = new Map();
		let folders = 0, all = true;
		const add = (p, unpacked) => { if (offered.size >= MAX_FOUND) all = false; else offered.set(p, unpacked); };
		const look = (dir, depth) => {
			if (inside(dir, root())) return;
			if (depth > MAX_DEPTH || ++folders > MAX_FOLDERS) return void (all = false);
			let inIt;
			try { inIt = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
			if (inIt.some((e) => e.isFile() && e.name === "backup.json")) return add(dir, true);
			for (const e of inIt) {
				const p = path.join(dir, e.name);
				if (e.isFile() && isZip(e.name)) { try { if (fs.statSync(p).size <= MAX_ZIP) add(p, false); } catch { /* gone */ } }
				else if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules") look(p, depth + 1);
			}
		};
		for (const p of paths) {
			let st;
			try { st = fs.statSync(p); } catch { continue; }
			if (st.isDirectory()) look(p, 0);
			else if (isZip(p) && !inside(p, root())) add(p, false);
		}
		return { found: [...offered.keys()].map((p) => ({ path: p, name: path.basename(p) })), all };
	}
	// One that scan() found, nothing else: a zip's bytes, or the files of an unpacked backup
	function readFound(p) {
		if (!offered.has(p)) throw new Error("that file wasn't chosen");
		if (!offered.get(p)) return { bytes: new Uint8Array(fs.readFileSync(p)) };
		const files = [];
		for (const e of fs.readdirSync(p, { withFileTypes: true })) {
			const f = path.join(p, e.name);
			if (e.isFile() && /\.(json|txt|bin)$/i.test(e.name) && fs.statSync(f).size <= MAX_ZIP) files.push({ name: e.name, data: new Uint8Array(fs.readFileSync(f)) });
		}
		return { files };
	}

	// A full backup made with the CPS's flasher, which is in Downloads: on the radio's record, so it counts as the last one
	function noteBackup(uid, name, date) {
		if (!/^[0-9a-f]{16,32}$/.test(uid) || typeof name !== "string" || Number.isNaN(Date.parse(date))) throw new Error("not a backup's record");
		const all = radios(), r = (all[uid] ||= {});
		r.backups = [...(r.backups || []), { date, file: name }];
		saveRadios(all);
	}
	return { root, radios, saveRadios, list, find, folderOf, save, move, rename, setRoot, scan, readFound, noteBackup };
}
module.exports = { createFiles, cleanName };
