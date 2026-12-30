// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The firmware builder behind the program's own pages: what static/js/flasher/ownbuild.js asks for, at /sm00z-builder/.
// Finished firmware is kept by its key (choices.js buildKey), so the same choices are built only once.
"use strict";
const { createHash } = require("node:crypto");
const fs = require("node:fs"), path = require("node:path"), zlib = require("node:zlib");
const { createBuilder } = require("./build.js");

const KEY = /^[0-9a-f]{24}$/;
const sha = (d) => createHash("sha256").update(d).digest("hex");

// The compiler comes in one file (tools/pack_compiler.mjs) and is unpacked once: a folder that lacks its last file,
// "ready", was left half done and is written again, and so is one that has since lost a file or had one cut short (a
// security program, a full disk)
function unpack(file, to) {
	const bad = (e) => { throw Object.assign(new Error(`the compiler's file is damaged: ${e.message}`), { code: "no_compiler" }); };
	let id = "";
	try { id = fs.readFileSync(`${file}.id`, "utf8").trim(); } catch (e) { bad(e); }
	const ready = path.join(to, "ready");
	try {
		const was = JSON.parse(fs.readFileSync(ready, "utf8"));
		if (was.id === id && was.files.every(([name, size]) => fs.statSync(path.join(to, ...name.split("/"))).size === size)) return to;
	} catch { /* first time, or half done */ }
	fs.mkdirSync(to, { recursive: true });
	fs.writeFileSync(ready, "");
	let all;
	try { all = zlib.brotliDecompressSync(fs.readFileSync(file)); } catch (e) { bad(e); }
	if (sha(all) !== id) bad(new Error("its checksum"));
	const n = all.readUInt32LE(0), list = JSON.parse(all.subarray(4, 4 + n).toString("utf8"));
	let at = 4 + n;
	for (const [name, size, mode] of list) {
		const f = path.join(to, ...name.split("/"));
		fs.mkdirSync(path.dirname(f), { recursive: true });
		fs.writeFileSync(f, all.subarray(at, at += size));
		if (mode) fs.chmodSync(f, 0o755);
	}
	fs.writeFileSync(ready, JSON.stringify({ id, files: list.map(([name, size]) => [name, size]) }));
	return to;
}

// Where to work: the compiler can't open its own temporary files below a folder whose name has letters beyond plain ones
// (a Windows user name like that), so then the first of the others that has none and can be written
function place(folders) {
	for (const f of folders.filter((x) => x && /^[\x20-\x7e]+$/.test(x))) {
		try { fs.mkdirSync(f, { recursive: true }); fs.accessSync(f, fs.constants.W_OK); return f; } catch { /* the next */ }
	}
	return folders[0];
}

// kit: the kit's file; compiler: its folder, or its packed file (compilerFile); data: where to work and keep firmware;
// ready: the ready-made firmware this version knows ({ key, url, sha256, size, ... }); get(url): its bytes
function createBuilderServer({ kit, compiler, compilerFile, data, ready = () => [], get = null }) {
	const has = fs.existsSync(kit) && fs.existsSync(compiler || compilerFile);
	const made = path.join(data, "made"), at = (key, ext) => path.join(made, `${key}.${ext}`);
	let builder = null, stop = null;
	const tool = () => {	// (looked at before each build: what a security program took since is put back)
		const folder = compiler || unpack(compilerFile, path.join(data, "compiler"));
		return builder ??= createBuilder({ kitFile: kit, work: path.join(data, "work"), compiler: folder });
	};

	function kept(key) {
		try {
			const about = JSON.parse(fs.readFileSync(at(key, "json"), "utf8"));
			return sha(fs.readFileSync(at(key, "bin"))) === about.sha256 ? about : null;	// damaged: built again
		} catch { return null; }
	}
	function keep(key, about, image) {	// the description last: without it the firmware isn't found
		fs.mkdirSync(made, { recursive: true });
		fs.writeFileSync(at(key, "bin"), image);
		fs.writeFileSync(at(key, "json"), JSON.stringify(about));
		return about;
	}

	async function run(key, on, say) {
		const have = kept(key);
		if (have) return { ...have, from: "kept" };
		const known = get && ready().find((r) => r.key === key);
		if (known) {
			say({ what: "download" });
			try {
				const image = await get(known.url, stop.signal);
				if (image.length === known.size && sha(image) === known.sha256) return { ...keep(key, known, image), from: "ready" };
			} catch { /* offline, or gone: built here */ }
			if (stop.signal.aborted) throw Object.assign(new Error(), { code: "stopped" });
		}
		say({ what: "prepare" });
		await new Promise((r) => setTimeout(r, 20));	// the page shows it before the unpacking
		const { image, ...r } = await tool().build(on, { signal: stop.signal, progress: (what, part, again) => say({ what, part, again }) });
		return { ...keep(key, { ...r, size: image.length }, image), from: "built" };
	}

	// true when the request was for the builder
	return function handle(req, res) {
		const url = new URL(req.url, "http://x");
		if (!url.pathname.startsWith("/sm00z-builder/")) return false;
		const what = url.pathname.slice(15), answer = (code, value) => res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(value));
		if (req.headers["sec-fetch-site"] !== "same-origin") return answer(403, {}), true;
		if (what === "about" && req.method === "GET") return answer(200, { can: has }), true;
		const key = url.searchParams.get("key") || "";
		if (what === "image" && req.method === "GET") {
			if (!KEY.test(key) || !kept(key)) return answer(404, {}), true;
			res.writeHead(200, { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" }).end(fs.readFileSync(at(key, "bin")));
			return true;
		}
		if (req.method !== "POST") return answer(405, {}), true;
		if (what === "stop") { stop?.abort(); return answer(200, {}), true; }
		if (what !== "build" || !has) return answer(404, {}), true;
		let body = "";
		req.on("data", (d) => { if ((body += d).length > 16384) req.destroy(); });
		req.on("end", async () => {
			let on;
			try { on = JSON.parse(body).on; if (!KEY.test(key) || !Array.isArray(on) || on.some((s) => !/^[A-Z0-9_]{1,40}$/.test(s))) throw 0; } catch { return answer(400, {}); }
			if (stop) return answer(409, {});
			const mine = stop = new AbortController();
			res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" });
			const say = (o) => { if (!res.destroyed) res.write(`${JSON.stringify(o)}\n`); };
			res.on("close", () => mine.abort());	// the page left: nobody waits for it
			try {
				say({ done: await run(key, on, say) });
			} catch (e) {
				say({ error: e.code === "ENOSPC" ? "disk_full" : ["EACCES", "EPERM", "EROFS"].includes(e.code) ? "no_access" : /^[a-z_]+$/.test(e.code || "") ? e.code : "other", detail: String(e.detail || e.message || "").slice(0, 3000), over: e.over });
			}
			stop = null;
			res.end();
		});
		return true;
	};
}
module.exports = { createBuilderServer, place, unpack };
