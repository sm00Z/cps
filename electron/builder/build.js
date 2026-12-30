// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// Builds the firmware with someone's own choice of features, on this computer: the commands make would run (the kit's
// recipe, sm00z/firmware sm00z/make-kit.py), the compiler that comes with the program, and the stack check. Everything
// stays in one work folder, nothing is ever removed from it: a file is only written again
"use strict";
const { spawn } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), zlib = require("node:zlib");
const { stackCheck } = require("./stackcheck.js");

const OUT = "b";	// the build directory in the work folder: @ in the recipe's words

const holds = (rule, on) => rule !== null && rule.every((some) => some.some((s) => on.has(s)));

// --- The table of choices (config/picker.json) ---
class Choices {
	constructor(table) {
		this.table = table;
		this.items = table.groups.flatMap((g) => g.items);
		this.always = new Set(Object.keys(table.core).filter((s) => !(s in table.follows)));	// in every build
		this.placed = this.items.flatMap((i) => [...i.main, ...i.parts]);
	}
	unmet(on, s) { return (this.table.needs[s] ?? []).filter((n) => ![n].flat().some((x) => on.has(x) || this.always.has(x))); }
	// Why a set can't be built: null, or a sentence for the log
	fault(on) {
		for (const s of on) {
			if (!this.placed.includes(s)) return `${s} is not a choice`;
			const no = this.unmet(on, s);
			if (no.length) return `${s} needs ${no.flat().join(" or ")}`;
			if (on.has(this.table.instead[s])) return `${s} is only for firmware without ${this.table.instead[s]}`;
		}
		return null;
	}
	switches(on) { return new Set([...on, ...Object.keys(this.table.follows).filter((s) => this.table.follows[s].every((n) => on.has(n)))]); }
}

// The commands of a build, in order: [{ args, source, object }], then the link's and the image's
function commands(recipe, on, stacks = []) {
	const off = recipe.off.filter((x) => !on.has(x)).join(",");
	const word = (w) => w.replace("@", OUT).replace("%", off);
	const words = (line) => line.flatMap(([w, rule]) => (rule === "switch" ? [`-DCONFIG_${w}=${holds(recipe.switches[w], on) ? 1 : 0}`] : holds(rule, on) ? [word(w)] : []));
	const kinds = {};
	for (const k in recipe.kinds) {
		kinds[k] = words(recipe.kinds[k]).slice(1);	// without the program's name
		kinds[k].splice(kinds[k].findLastIndex((w) => w.startsWith("-DCONFIG_")) + 1, 0, ...stacks);
	}
	const units = recipe.units.filter((u) => holds(u.when, on)).map((u) => ({ source: u.source, object: word(u.object), args: [...kinds[u.kind], ...words(u.more), "-c", u.source, "-o", word(u.object)] }));
	return { units, link: recipe.link.slice(1).flatMap((w) => (w === "*" ? units.map((u) => u.object) : [word(w)])), image: recipe.image.slice(1).map(word) };
}

// Files in the order the firmware's own check reads them: a folder's files, then its folders, by name
function walkOrder(files) {
	const key = (f) => { const p = f.split("/"); return p.map((x, i) => (i === p.length - 1 ? "0" : "1") + x).join("\0"); };
	return files.map((f) => [key(f), f]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map((x) => x[1]);
}

// Defines that enlarge the stacks a build needs larger: [] when all are fine, null when it can't be done
function stackDefines(table, figures) {
	const s = table.stacks, out = [];
	let extra = 0;
	for (const t of [...figures.tasks, figures.irq]) {
		const own = s.tasks[t?.name];
		if (!t || t.free === null) return null;
		if (t.free >= (own ? s.free : 0)) continue;
		if (!own) return null;
		const more = Math.ceil((s.free - t.free) / (4 * s.step)) * s.step;
		out.push(`-D${own[0]}=${own[1] + more}`);
		extra += 4 * more;
	}
	return out.length ? [...out, `-D${s.heap}=${extra}`] : [];
}

class BuildError extends Error {
	constructor(code, detail = "") { super(`${code} ${detail}`.trim()); this.code = code; this.detail = detail; }
}

// What a tool that failed says when the fault is the computer's, not the set's: a full disk, files it may not write, a part
// of the compiler gone or blocked
function toolError(code, text) {
	const why = /No space left on device|not enough space on the disk/i.test(text) ? "disk_full" : /cannot execute|CreateProcess|error while loading shared|cannot find -lgcc|installation problem/i.test(text) ? "no_compiler" :
		/Permission denied|Access is denied/i.test(text) ? "no_access" : code;
	return new BuildError(why, text.slice(-1500));
}

function createBuilder({ kitFile, compiler, work }) {
	let kit = null;
	const load = () => (kit ??= JSON.parse(zlib.gunzipSync(fs.readFileSync(kitFile)).toString("utf8")));
	const program = (name) => path.join(compiler, "bin", `csky-elf-${name}${process.platform === "win32" ? ".exe" : ""}`);
	let busy = false;

	function run(name, args, live) {
		return new Promise((ok, no) => {
			// the paths in a command are all relative to the work folder, so its own name never reaches the compiler
			const p = spawn(program(name), args, { cwd: work, windowsHide: true, env: { ...process.env, SOURCE_DATE_EPOCH: String(kit.git_time), LC_ALL: "C", TMP: "tmp", TEMP: "tmp", TMPDIR: "tmp" } });
			const out = [];
			live.add(p);
			for (const s of [p.stdout, p.stderr]) s.on("data", (d) => out.push(d));
			p.on("error", (e) => { live.delete(p); no(new BuildError("no_compiler", e.message)); });
			p.on("close", (code) => { live.delete(p); ok({ code, text: Buffer.concat(out).toString("utf8") }); });
		});
	}
	const at = (f) => path.join(work, ...f.split("/"));
	function write(f, text) {
		const file = at(f);
		let old = null;
		try { old = fs.readFileSync(file, "utf8"); } catch { /* not there yet */ }
		if (old === text) return;
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, text);
	}
	const read = (f) => { try { return fs.readFileSync(at(f), "utf8"); } catch { return null; } };

	async function once(on, stacks, step, live, signal) {
		const c = commands(kit.recipe, on, stacks), elf = c.link[c.link.indexOf("-o") + 1], bin = c.image.at(-1);
		for (const d of new Set([...c.units.map((u) => path.posix.dirname(u.object)), "tmp"])) fs.mkdirSync(at(d), { recursive: true });
		// what an earlier link left for the stack check: emptied, as this one may write fewer
		for (const f of fs.readdirSync(at(OUT))) if (/\.ltrans\d+\.ltrans\.ci$/.test(f)) fs.writeFileSync(at(`${OUT}/${f}`), "");
		let next = 0, done = 0, failed = null;
		const stop = () => { if (signal?.aborted) throw new BuildError("stopped"); if (failed) throw failed; };
		await Promise.all(Array.from({ length: Math.max(1, Math.min(16, os.availableParallelism())) }, async () => {
			while (next < c.units.length && !failed && !signal?.aborted) {
				const u = c.units[next++], r = await run("gcc", u.args, live).catch((e) => { failed = e; });
				if (!r) return;
				if (r.code) failed ??= toolError("compile", `${u.source}: ${r.text}`);
				step("compile", ++done / c.units.length);
			}
		}));
		stop();
		step("link", 0);
		const l = await run("gcc", c.link, live);
		stop();
		const over = [...l.text.matchAll(/region [`'"](\w+)' overflowed by (\d+) bytes/g)].map((m) => [m[1], Number(m[2])]);
		if (over.length) throw Object.assign(new BuildError("too_big", over.map((o) => o.join(" ")).join(", ")), { over: Object.fromEntries(over) });
		if (l.code) throw toolError("link", l.text);
		const o = await run("objcopy", c.image, live);
		stop();
		if (o.code) throw toolError("image", o.text);
		step("check", 0);
		const [dis, sym] = [await run("objdump", ["-d", "--no-show-raw-insn", elf], live), await run("objdump", ["-t", elf], live)];
		stop();
		if (dis.code || sym.code) throw toolError("check", (dis.code ? dis.text : "") + (sym.code ? sym.text : ""));
		const headers = new Set(), macros = new Map(), sources = c.units.map((u) => u.source).filter((s) => /\.[cS]$/.test(s) && s.endsWith(".c")).sort();
		for (const u of c.units) for (const w of (read(u.object.replace(/o$/, "d")) ?? "").replaceAll("\\\n", " ").replaceAll("\\\r\n", " ").split(/\s+/)) if (w.endsWith(".h") && !path.isAbsolute(w)) headers.add(path.posix.normalize(w));
		for (const u of c.units) {
			if (!sources.includes(u.source) || !read(u.source)?.includes("xTaskCreate")) continue;
			const f = u.args.slice(0, u.args.indexOf("-c")).filter((w) => !/^-(MMD|MP|flto|fcallgraph)/.test(w)), m = await run("gcc", [...f, "-E", "-dM", u.source], live);
			stop();
			if (m.code) throw toolError("check", m.text);
			macros.set(u.source, m.text);
		}
		const ci = walkOrder([...fs.readdirSync(at(OUT)).filter((f) => f.endsWith(".ci")).map((f) => `${OUT}/${f}`), ...c.units.map((u) => u.object.replace(/o$/, "ci"))]).map(read).filter(Boolean);
		const figures = stackCheck({ ci, sources, headers: [...headers].sort(), read, macros: (f) => macros.get(f) ?? "", disassembly: dis.text, symbols: sym.text, edges: read("tools/stack_check_edges.txt"), ...kit.recipe.stack_check });
		const mem = {};
		for (const m of l.text.matchAll(/^\s*(\w+):\s+(\d+) (B|KB|MB|GB)\s+(\d+) (B|KB|MB|GB)/gm)) {
			const n = (v, u) => Number(v) * { B: 1, KB: 1024, MB: 1048576, GB: 1073741824 }[u];
			mem[m[1]] = { used: n(m[2], m[3]), size: n(m[4], m[5]) };
		}
		return { image: new Uint8Array(fs.readFileSync(at(bin))), figures, mem, text: l.text };
	}

	return {
		about() { const { id, label, table, git, git_time } = load(); return { id, label, table, git, git_time }; },
		// Builds it. choices: the switches that are on (all their needs among them). progress(what, part) with what compile,
		// link or check and, for a second round, again true. Gives { image, sha256, features, preset, flash, ram, tasks, stacks }
		async build(choices, { progress = () => {}, signal } = {}) {
			if (busy) throw new BuildError("busy");
			busy = true;
			const live = new Set(), stopAll = () => { for (const p of live) p.kill(); };
			signal?.addEventListener("abort", stopAll);
			try {
				load();
				const chosen = new Choices(kit.table), want = new Set(choices), fault = chosen.fault(want);
				if (fault) throw new BuildError("choices", fault);
				const on = chosen.switches(want);
				for (const [f, text] of Object.entries(kit.files)) write(f, text);
				for (const [f, texts] of Object.entries(kit.recipe.headers)) write(`${OUT}/${f}`, texts.find(([, rule]) => holds(rule, on))[0]);
				let stacks = [], r;
				for (let round = 0; ; round++) {
					r = await once(on, stacks, (what, part) => progress(what, part, round > 0), live, signal);
					const more = stackDefines(kit.table, r.figures);
					if (more?.length === 0) break;
					if (!more || round) throw new BuildError("stacks", r.figures.tasks.filter((t) => t.free < 0).map((t) => t.name).join(", "));
					stacks = more;
				}
				const room = kit.table.room, over = {};
				for (const [n, least] of [["FLASH", room.flash], ["RAM", room.ram]]) if (r.mem[n].size - r.mem[n].used < least) over[n] = least - (r.mem[n].size - r.mem[n].used);
				if (Object.keys(over).length) throw Object.assign(new BuildError("too_big", JSON.stringify(over)), { over });
				return { image: r.image, sha256: createHash("sha256").update(r.image).digest("hex"), on: [...on, ...Object.keys(kit.table.core).filter((s) => !(s in kit.table.follows))],
					label: `${kit.label}-custom`, git: kit.git, git_time: kit.git_time, flash: r.mem.FLASH, ram: r.mem.RAM, tasks: r.figures.tasks, stacks };
			} catch (e) {
				if (signal?.aborted) throw new BuildError("stopped");
				if (e.code === "ENOSPC") throw new BuildError("disk_full");
				throw e;
			} finally {
				signal?.removeEventListener("abort", stopAll);
				stopAll();
				busy = false;
			}
		},
	};
}

module.exports = { createBuilder, Choices, BuildError, commands, stackDefines, holds };
