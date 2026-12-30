// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The RadioFoundry Authors
// Copyright (c) 2026 The sm00Z Authors
// The firmware's stack check (sm00z/firmware tools/stack_check.py, docs/dev/stack-check.md), for a build made here: the
// deepest call chain of every task against its stack. A port, function by function: tools/check_builder.mjs compares the
// two over many builds, so a change there is made here too.
"use strict";

const INDIRECT = "__indirect_call", IDENT = "[A-Za-z_]\\w*";
const FIELD = /(\w+)\s*:\s*"((?:[^"\\]|\\.)*)"/g;
const FRAME = /^(\d+) bytes \(([\w,]+)\)$/, LOC = /^(.*):(\d+):(\d+)$/, LTRANS = /^.*\.ltrans\d+\.o:/;
const TASK = new RegExp(`\\bxTaskCreate(?:Static)?\\s*\\(\\s*&?\\s*(${IDENT})\\s*,\\s*("(?:[^"\\\\]|\\\\.)*"|[^,]+?)\\s*,\\s*([^,]+?)\\s*,`, "g");
const CHAIN = `${IDENT}(?:\\s*(?:\\.|->)\\s*${IDENT}|\\s*\\[[^\\]]*\\])*`;
const CALLEE = new RegExp(`^\\(?\\s*\\*?\\s*(${CHAIN})\\s*\\)?\\s*\\(`);
const CALLBASE = new RegExp(`^\\(?\\s*(${IDENT})\\s*\\(\\s*\\)\\s*\\)?\\s*(?:\\.|->)\\s*(${CHAIN})\\s*\\(`);
const ASSIGN = new RegExp(`(?<![\\w.>\\]])(${CHAIN})\\s*=(?!=)\\s*([^;{}]+?)\\s*;`, "gd");
const DECL_FNPTR = new RegExp(`\\(\\s*\\*\\s*(${IDENT})\\s*\\)\\s*\\([^()]*\\)\\s*=\\s*([^;{}]+?)\\s*[;,]`, "gd");
const CALL = new RegExp(`\\b(${IDENT})\\s*\\(`, "g");
const ATOMIC_STORE = new RegExp(`__atomic_store_n\\s*\\(\\s*&?\\s*\\(?\\s*(${CHAIN})\\s*\\)?\\s*,\\s*([^,]+?)\\s*,`, "g");
const DEFINE = new RegExp(`^[ \\t]*#[ \\t]*define[ \\t]+(${IDENT})(\\([^)]*\\))?[ \\t]*(.*)$`, "gm");
const IDENTS = new RegExp(IDENT, "g"), IS_IDENT = new RegExp(`^${IDENT}$`), IS_CHAIN = new RegExp(`^${CHAIN}$`);
const KEYWORDS = new Set(["if", "while", "for", "switch", "return", "sizeof", "do", "else", "case", "goto", "typeof", "__typeof__",
	"_Static_assert", "__attribute__", "__asm__", "asm", "alignof", "_Alignof", "offsetof", "defined"]);
const QUALIFIERS = new Set(["const", "volatile", "struct", "union", "enum", "unsigned", "signed", "register", "restrict", "static",
	"extern", "inline", "__restrict", "__inline", "__volatile__"]);
const LIB_BYTES = 64;

const words = (s) => s.match(IDENTS) ?? [];
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const noIndex = (s) => s.replace(/\[[^\]]*\]/g, "");
const matches = (re, s, from = 0, to = s.length) => {	// Python's finditer(s, from, to)
	const r = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"), t = to < s.length ? s.slice(0, to) : s, out = [];
	r.lastIndex = from;
	for (let m; (m = r.exec(t)); ) {
		out.push(m);
		if (!m[0]) r.lastIndex++;
	}
	return out;
};
const put = (map, key, make) => map.get(key) ?? (map.set(key, make()), map.get(key));

// --- The call graph ---
const baseName = (n) => n.split(".", 1)[0];

function parseLabel(label) {
	const parts = label.replaceAll("\\n", "\n").split("\n");
	let name = baseName(parts[0]), file = null, line = null, frame = null, qual = null;
	if (name.startsWith("__builtin_")) name = name.slice(10);
	for (const p of parts.slice(1)) {
		let m = FRAME.exec(p);
		if (m) { frame = Number(m[1]); qual = m[2]; continue; }
		if ((m = LOC.exec(p))) { file = m[1]; line = Number(m[2]); }
	}
	return { name, file, line, frame, qual };
}

class Graph {
	constructor() {
		this.funcs = new Map();
		this.edges = new Map();
		this.byName = new Map();
	}
	parse(text) {
		for (let line of text.split("\n")) {
			line = line.trim();
			const kind = line.split(":", 1)[0];
			if (kind !== "node" && kind !== "edge") continue;
			const f = {};
			for (const m of line.matchAll(FIELD)) f[m[1]] = m[2];
			if (kind === "node") {
				if (f.title == null || f.title === INDIRECT) continue;
				const n = { title: f.title, ...parseLabel(f.label ?? f.title) }, old = this.funcs.get(f.title);
				if (!old || (old.frame === null && n.frame !== null)) this.funcs.set(f.title, n);
			} else if (f.sourcename != null && f.targetname != null) put(this.edges, f.sourcename, () => []).push([f.targetname, f.label ?? null]);
		}
	}
	index() {
		const stripped = new Map();
		for (const [t, f] of this.funcs) {
			if (f.frame === null) continue;
			put(this.byName, f.name, () => []).push(t);
			put(stripped, t.replace(LTRANS, ""), () => []).push(t);
		}
		for (const list of this.edges.values()) {
			for (const e of list) {
				if (e[0] === INDIRECT || this.defined(e[0])) continue;
				let cand = stripped.get(e[0].replace(LTRANS, "")) ?? [];
				const decl = this.funcs.get(e[0]);
				if (cand.length !== 1 && decl?.file != null && e[0].includes("lto_priv"))
					cand = (this.byName.get(decl.name) ?? []).filter((t) => this.funcs.get(t).file === decl.file).sort((a, b) => this.funcs.get(b).frame - this.funcs.get(a).frame).slice(0, 1);
				if (cand.length === 1) e[0] = cand[0];
			}
		}
	}
	defined(t) { return (this.funcs.get(t)?.frame ?? null) !== null; }
	lookup(name, file = null) {
		const ts = this.byName.get(baseName(name)) ?? [];
		if (file !== null && ts.length > 1) {
			const local = ts.filter((t) => this.funcs.get(t).file === file);
			if (local.length) return local;
		}
		return ts;
	}
	visible(name, file) {
		const ts = this.byName.get(name) ?? [], local = ts.filter((t) => this.funcs.get(t).file === file);
		return local.length ? local : ts.filter((t) => !t.includes(":") && !t.includes("."));
	}
	lookupSpec(spec) {
		const i = spec.lastIndexOf(":");
		if (i < 0) return this.byName.get(spec) ?? [];
		const file = spec.slice(0, i);
		return (this.byName.get(spec.slice(i + 1)) ?? []).filter((t) => {
			const f = this.funcs.get(t).file;
			return f && (f === file || f.endsWith("/" + file));
		});
	}
	display(t) { return this.funcs.get(t)?.name ?? t; }
}

// --- The hand-kept table (the firmware's tools/stack_check_edges.txt) ---
class Table {
	constructor(text = "") {
		Object.assign(this, { ptr: new Map(), call: new Map(), file: new Map(), lib: new Map(), extern: new Map(), task: [], notask: new Set() });
		for (const raw of text.split("\n")) {
			const w = raw.split("#", 1)[0].trim().split(/\s+/).filter(Boolean);
			if (!w.length) continue;
			if (["ptr", "call", "file"].includes(w[0])) put(this[w[0]], w[1].replace(/:+$/, ""), () => []).push(...w.slice(2));
			else if (w[0] === "lib" || w[0] === "extern") this[w[0]].set(w[1], Number(w[2]));
			else if (w[0] === "task") this.task.push([w[1], w.slice(2).join(" ")]);
			else if (w[0] === "notask") this.notask.add(w[1]);
			else if (w[0] !== "recursion") throw new Error(`stack check: can't read "${raw}"`);
		}
	}
}

// --- C sources ---
function stripComments(src, keepStrings = false) {
	const out = src.split(""), n = src.length;
	let i = 0;
	while (i < n) {
		const c = src[i];
		let j;
		if (c === "/" && src[i + 1] === "/") {
			j = src.indexOf("\n", i);
			if (j < 0) j = n;
		} else if (c === "/" && src[i + 1] === "*") {
			j = src.indexOf("*/", i + 2);
			j = j < 0 ? n : j + 2;
		} else if (c === '"' || c === "'") {
			j = i + 1;
			while (j < n && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
			if (!keepStrings) for (let k = i + 1; k < Math.min(j, n); k++) out[k] = " ";
			i = j + 1;
			continue;
		} else {
			i++;
			continue;
		}
		for (let k = i; k < j; k++) if (out[k] !== "\n") out[k] = " ";
		i = j;
	}
	return out.join("");
}

function matchClose(t, i) {
	let depth = 0;
	for (let j = i; j < t.length; j++) {
		const c = t[j];
		if (c === "(" || c === "[" || c === "{") depth++;
		else if ((c === ")" || c === "]" || c === "}") && --depth === 0) return j;
	}
	return t.length;
}

function splitTop(s, sep) {
	const out = [];
	let depth = 0, start = 0;
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (c === "(" || c === "[" || c === "{") depth++;
		else if (c === ")" || c === "]" || c === "}") depth--;
		else if (c === sep && depth === 0) {
			out.push(s.slice(start, i));
			start = i + 1;
		}
	}
	out.push(s.slice(start));
	return out;
}

const typeWord = (decl) => words(noIndex(decl)).find((w) => !QUALIFIERS.has(w)) ?? null;
const PARAM_FN = new RegExp(`\\(\\s*\\*\\s*(${IDENT})`);

function parseParams(text) {
	const out = [];
	for (let p of splitTop(text, ",")) {
		p = p.trim();
		if (p === "" || p === "void" || p === "...") continue;
		const m = PARAM_FN.exec(p);
		if (m) { out.push([m[1], null]); continue; }
		const w = words(noIndex(p));
		if (w.length) out.push([w.at(-1), w.length > 1 ? typeWord(p) : null]);
	}
	return out;
}

const FN_NAME = new RegExp(`(${IDENT})\\s*$`);
class FileText {
	constructor(path, raw) {
		this.path = path;
		this.lines = raw.split("\n");
		this.code = stripComments(raw).replace(/^[ \t]*#(?:[^\n]*\\\n)*[^\n]*/gm, (m) => m.replace(/[^\n]/g, " "));
		this.lineOff = [0];
		for (const l of this.lines) this.lineOff.push(this.lineOff.at(-1) + l.length + 1);
		this.funcs = [];	// [body start, body end, name, params]
		this.statics = new Set();
		this.macros = new Map();
		this.scan();
	}
	offset(line, col) { return line < 1 || line > this.lines.length ? null : this.lineOff[line - 1] + col - 1; }
	scan() {
		const t = this.code;
		for (let i = 0; i < t.length; ) {
			const j = t.indexOf("{", i);
			if (j < 0) break;
			const end = matchClose(t, j);
			let k = j - 1;
			while (k >= 0 && /\s/.test(t[k])) k--;
			if (k >= 0 && t[k] === ")") {
				let depth = 0, p = k;
				for (; p >= 0; p--) {
					if (t[p] === ")") depth++;
					else if (t[p] === "(" && --depth === 0) break;
				}
				const before = p < 0 ? t.slice(0, -1) : t.slice(Math.max(0, p - 200), p), m = FN_NAME.exec(before);
				if (m && !KEYWORDS.has(m[1])) {
					this.funcs.push([j, end, m[1], parseParams(t.slice(p + 1, k))]);
					const head = t.slice(Math.max(lastBefore(t, ";", p), lastBefore(t, "}", p)) + 1, p);
					if (/\bstatic\b/.test(head)) this.statics.add(m[1]);
				}
			}
			i = end + 1;
		}
		for (const m of matches(DEFINE, stripComments(this.lines.join("\n").replace(/\\\n/g, " ")))) {
			const params = m[2] === undefined ? null : m[2].slice(1, -1).split(",").map((p) => p.trim()).filter(Boolean);
			put(this.macros, m[1], () => []).push([params, m[3].trim()]);
		}
	}
	enclosing(off) {
		let lo = 0, hi = this.funcs.length;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (off < this.funcs[mid][0]) hi = mid;
			else lo = mid + 1;
		}
		const f = this.funcs[lo - 1];
		return f && f[0] <= off && off <= f[1] ? f : null;
	}
}
const lastBefore = (t, c, end) => (end <= 0 ? -1 : t.lastIndexOf(c, end - 1));	// Python's rfind(c, 0, end)

// What the sources say about function pointers: struct types, and which functions each pointer can hold. Keys are strings with
// a separator no name has: m|type|field, f|field, u|field, v|file|name, g|name, p|function|index
const KEY = (...a) => a.join("\u0001");
class CModel {
	constructor(graph, read, files, headers) {
		Object.assign(this, { g: graph, read, files: new Map(), structs: new Map(), alias: new Map(), globals: new Map(), fileVars: new Map(), binds: new Map(),
			memberArgs: [], anon: 0, params: new Map(), definedIn: new Map(), globalIn: new Map(), types: new Map(), returns: new Map() });
		for (const p of [...files, ...headers]) {
			const raw = read(p);
			if (raw != null) this.files.set(p, new FileText(p, raw));
		}
		for (const [p, ft] of this.files) {
			this.scanTypes(ft);
			for (const [, , name, params] of ft.funcs) {
				put(this.params, this.paramFn(ft, name), () => params.map((x) => x[0]));
				put(this.definedIn, name, () => new Set()).add(p);
				if (!ft.statics.has(name)) put(this.globalIn, name, () => new Set()).add(p);
			}
		}
		for (const p of [...files, ...headers]) if (this.files.has(p)) this.scanValues(this.files.get(p));
		this.resolveMemberArgs();
	}
	resolveType(name) {
		for (let i = 0; this.alias.has(name) && i < 10; i++) name = this.alias.get(name);
		return name;
	}
	struct(name) { return (name && this.structs.get(this.resolveType(name))) || null; }
	parseMembers(body, owner) {
		const st = { name: owner, members: [] };
		for (let d of splitTop(body, ";")) {
			d = d.trim();
			if (!d || d.startsWith("#")) continue;
			let m = SUBSTRUCT.exec(d);
			if (m) {
				const b = d.indexOf("{"), e = matchClose(d, b);
				this.anon++;
				const sub = m[1] || `${owner}::${this.anon}`, inner = this.parseMembers(d.slice(b + 1, e), sub);
				this.structs.set(sub, inner);
				const names = splitTop(d.slice(e + 1), ",").map((x) => [words(noIndex(x)).at(-1), x.includes("[")]).filter((x) => x[0]);
				if (names.length) for (const [nm, arr] of names) st.members.push([nm, sub, arr]);
				else st.members.push(...inner.members);
				continue;
			}
			if ((m = FNPTR_MEMBER.exec(d))) { st.members.push([m[1], null, !!m[2]]); continue; }
			const decls = splitTop(d.replace(/:\s*\w+\s*$/, ""), ","), tw = typeWord(decls[0]);
			decls.forEach((x, k) => {
				const w = words(noIndex(x));
				if (w.length && !(k === 0 && w.length < 2)) st.members.push([w.at(-1), tw, x.includes("[")]);
			});
		}
		return st;
	}
	scanTypes(ft) {
		const t = ft.code;
		for (const m of matches(TYPE_BODY, t)) {
			const b = t.indexOf("{", m.index), e = matchClose(t, b);
			let tag = m[2];
			if (!tag) tag = `<anon ${ft.path} ${++this.anon}>`;
			this.structs.set(tag, this.parseMembers(t.slice(b + 1, e), tag));
			const semi = t.indexOf(";", e);
			let tail = t.slice(e + 1, semi >= 0 ? semi : t.length);
			if (tail.includes("{")) tail = t.slice(e + 1, declEnd(t, e + 1));
			for (const d of splitTop(tail, ",")) {
				const eq = d.indexOf("="), left = eq < 0 ? d : d.slice(0, eq), w = words(noIndex(left));
				if (!w.length) continue;
				if (m[1]) put(this.alias, w.at(-1), () => tag);
				else {
					this.fileVars.set(KEY(ft.path, w.at(-1)), tag);
					const val = eq < 0 ? "" : d.slice(eq + 1).trim();
					if (val.startsWith("{")) this.parseInit(ft, val.slice(1, matchClose(val, 0)), tag, left.includes("["));
				}
			}
		}
		for (const m of matches(FNPTR_VAR, t)) {
			if (ft.funcs.some(([s, e]) => s <= m.index && m.index <= e)) continue;
			const head = t.slice(Math.max(lastBefore(t, ";", m.index), lastBefore(t, "}", m.index)) + 1, m.index);
			if (head.split("(").length === head.split(")").length && !/\btypedef\b/.test(head)) put(this.fileVars, KEY(ft.path, m[1]), () => "?");
		}
		for (const m of matches(TYPEDEF, t)) put(this.alias, m[2], () => m[1]);
		for (const m of matches(EXTERN, t)) put(this.globals, m[2], () => m[1]);
	}
	paramFn(ft, name) { return ft.statics.has(name) ? `${ft.path}:${name}` : name; }
	bind(key, ref) {
		if (key == null || ref == null) return;
		const add = (k) => put(this.binds, k, () => new Map()).set(ref[0] === "key" ? "k" + ref[1] : ref[0] === "fns" ? "f" + ref[1].join("\u0002") : "o", ref);
		const k = key.split("\u0001");
		add(key);
		if (k[0] === "m") add(KEY("f", k[2]));
		else if (k[0] === "f") add(KEY("u", k[1]));
		else if (k[0] === "v") add(KEY("g", k[2]));
	}
	nameRef(ft, off, name) {
		const key = this.chainKey(ft, off, name);
		if (IS_IDENT.test(name) && key[0] !== "p") {
			const ts = this.visible(name, ft);
			if (ts.length) return ["fns", ts];
			if (this.definedIn.get(name)?.has(ft.path)) return ["fns", [name]];
		}
		return ["key", key];
	}
	valueRefs(ft, off, val) {
		let v = val.trim().replace(/^\(\s*[\w\s*]+\)\s*(?=[&\w(])/, "").replace(/^&+/, "").trim();
		while (v.startsWith("(") && matchClose(v, 0) === v.length - 1) v = v.slice(1, -1).trim();
		if (IS_CHAIN.test(v)) return [this.nameRef(ft, off, v)];
		const refs = [];
		for (const m of matches(VALUE_NAME, v)) if (!KEYWORDS.has(m[1]) && !QUALIFIERS.has(m[1])) refs.push(this.nameRef(ft, off, m[1]));
		if (matches(CALLED, v).some((m) => !KEYWORDS.has(m[1]) && !m[1].startsWith("__atomic_load"))) refs.push(["opaque", null]);
		return refs;
	}
	parseInit(ft, inner, typ, isArray, off = 0) {
		const st = this.struct(typ), items = splitTop(inner, ",");
		if (isArray) {
			for (let it of items) {
				it = it.replace(/^\s*\[[^\]]*\]\s*=/, "").trim();
				if (it.startsWith("{")) this.parseInit(ft, it.slice(1, matchClose(it, 0)), typ, false, off);
			}
			return;
		}
		if (!st) return;
		const names = st.members.map((x) => x[0]);
		let idx = 0;
		for (const it of items) {
			const m = DESIGNATED.exec(it);
			let field, val;
			if (m) {
				[, field] = m;
				val = m[2].trim();
				if (names.includes(field)) idx = names.indexOf(field) + 1;
			} else {
				if (idx >= names.length) break;
				field = names[idx++];
				val = it.trim();
			}
			const mem = st.members[names.indexOf(field)];
			if (!mem || !val) continue;
			const key = KEY("m", this.resolveType(typ), field);
			if (!val.startsWith("{")) for (const ref of this.valueRefs(ft, off, val)) this.bind(key, ref);
			else {
				const sub = val.slice(1, matchClose(val, 0));
				if (mem[1] !== null && this.struct(mem[1])) this.parseInit(ft, sub, mem[1], mem[2], off);
				else for (const v of splitTop(sub, ",")) for (const ref of this.valueRefs(ft, off, v)) this.bind(key, ref);
			}
		}
	}
	scanValues(ft) {
		const t = ft.code;
		for (const m of matches(INIT_DECL, t)) {
			if (!this.struct(m[1])) continue;
			const b = m.index + m[0].length - 1;
			this.parseInit(ft, t.slice(b + 1, matchClose(t, b)), m[1], !!m[3], m.index);
			if (!ft.enclosing(m.index)) put(this.fileVars, KEY(ft.path, m[2]), () => m[1]);
		}
		for (const m of matches(COMPOUND, t)) {
			if (!this.struct(m[1])) continue;
			const b = m.index + m[0].length - 1;
			this.parseInit(ft, t.slice(b + 1, matchClose(t, b)), m[1], false, m.index);
		}
		for (const re of [ASSIGN, DECL_FNPTR]) for (const m of matches(re, t)) this.assign(ft, m.indices[1][0], m[1], m[2]);
		const fmacros = [...ft.macros].filter(([, defs]) => defs.some((d) => d[0] !== null)).map(([n]) => escape(n));
		if (fmacros.length) {
			for (const m of matches(new RegExp(`\\b(?:${fmacros.join("|")})\\s*\\(`, "g"), t)) {
				if (!ft.enclosing(m.index)) continue;
				for (const e of this.expand(ft, t.slice(m.index, declEnd(t, m.index))))
					for (const re of [ASSIGN, ATOMIC_STORE]) for (const a of matches(re, e)) this.assign(ft, m.index, a[1], a[2]);
			}
		}
		for (const [start, end] of ft.funcs) {
			for (const m of matches(CALL, t, start, end)) {
				const callee = m[1];
				if (KEYWORDS.has(callee)) continue;
				const fn = this.paramFn(ft, callee), stop = m.index + m[0].length;
				const v = VIA.exec(t.slice(Math.max(start, m.index - 200), stop));
				const via = v && v[1] !== callee ? this.chainKey(ft, m.index, v[1]) : null;
				if (!this.params.has(fn) && via === null) continue;
				const args = t.slice(stop, matchClose(t, stop - 1));
				if (!words(args).length) continue;
				splitTop(args, ",").forEach((a, i) => {
					for (const ref of this.valueRefs(ft, stop, a)) {
						if (this.params.has(fn)) this.bind(KEY("p", fn, i), ref);
						if (via !== null && (via[0] === "m" || via[0] === "f")) this.memberArgs.push([via, i, ref]);
					}
				});
			}
		}
	}
	resolveMemberArgs() {
		for (const [key, i, ref] of this.memberArgs) {
			const k = key.split("\u0001"), found = this.targets(key);
			if (k[0] === "m") for (const x of this.targets(KEY("u", k[2]))) found.add(x);
			for (const title of found) {
				const f = this.g.funcs.get(title);
				let fn = f?.file ? `${f.file}:${f.name}` : title;
				if (!this.params.has(fn) && f) fn = f.name;
				if (this.params.has(fn)) this.bind(KEY("p", fn, i), ref);
			}
		}
	}
	assign(ft, off, lhs, rhs) { for (const ref of this.valueRefs(ft, off, rhs)) this.bind(this.chainKey(ft, off, lhs), ref); }
	identType(ft, off, name) {
		const f = ft.enclosing(off);
		if (f) for (const [pn, pt] of f[3]) if (pn === name) return pt;
		// every declaration of the name in the file, once: [where it starts, where it ends, type]
		const all = put(this.types, KEY(ft.path, name), () => {
			const n = escape(name), out = [];
			if (!ft.code.includes(name)) return out;
			for (const m of matches(new RegExp(`\\b(?:struct\\s+|union\\s+)?(${IDENT})\\s+(?:const\\s+|volatile\\s+)*(?:\\*\\s*(?:const\\s+)?)*${n}\\s*(?:\\[[^\\]]*\\]\\s*)*[;=,)]`, "g"), ft.code))
				if (this.struct(m[1])) out.push([m.index, m.index + m[0].length, m[1]]);
			return out;
		});
		for (const from of [f ? f[0] : 0, 0]) {
			const best = all.findLast(([s, e]) => s >= from && e <= off);
			if (best) return best[2];
		}
		return this.fileVars.get(KEY(ft.path, name)) || this.globals.get(name) || null;
	}
	returnType(name) {
		return put(this.returns, name, () => {
			const pat = new RegExp(`\\b(?:struct\\s+)?(${IDENT})\\s*\\*\\s*(?:const\\s+)?${escape(name)}\\s*\\(`, "g");
			for (const ft of this.files.values()) if (ft.code.includes(name)) for (const m of matches(pat, ft.code)) if (this.struct(m[1])) return m[1];
			return false;
		}) || null;
	}
	chainKey(ft, off, chain, baseType = null) {
		let parts = noIndex(chain).trim().split(/\s*(?:\.|->)\s*/);
		if (baseType !== null) parts = ["-", ...parts];
		if (parts.length === 1) {
			const f = ft.enclosing(off), i = f ? f[3].findIndex((x) => x[0] === parts[0]) : -1;
			return i >= 0 ? KEY("p", this.paramFn(ft, f[2]), i) : KEY("v", ft.path, parts[0]);
		}
		let typ = baseType || this.identType(ft, off, parts[0]);
		for (const p of parts.slice(1, -1)) typ = this.struct(typ)?.members.find((x) => x[0] === p)?.[1] ?? null;
		return this.struct(typ)?.members.some((x) => x[0] === parts.at(-1)) ? KEY("m", this.resolveType(typ), parts.at(-1)) : KEY("f", parts.at(-1));
	}
	targets(key, opaque = null) {
		const out = new Set(), seen = new Set(), todo = [key];
		while (todo.length) {
			const k = todo.pop();
			if (seen.has(k)) continue;
			seen.add(k);
			for (const ref of this.binds.get(k)?.values() ?? []) {
				if (ref[0] === "fns") for (const x of ref[1]) out.add(x);
				else if (ref[0] === "opaque") opaque?.push(k);
				else todo.push(ref[1]);
			}
		}
		return out;
	}
	expand(ft, text) {
		for (let round = 0; round < 3; round++) {
			const m = LEADING.exec(text);
			if (!m) return [text];
			let defs = ft.macros.get(m[2]);
			if (!defs) for (const other of this.files.values()) if ((defs = other.macros.get(m[2]))) break;
			if (!defs?.length) return [text];
			const outs = [];
			for (const [params, body0] of defs) {
				let rest = text.slice(m[0].length), body = body0;
				if (params !== null) {
					rest = rest.trimStart();
					if (!rest.startsWith("(")) continue;
					const e = matchClose(rest, 0), args = splitTop(rest.slice(1, e), ",");
					params.slice(0, args.length).forEach((p, i) => { body = body.replace(new RegExp(`\\b${escape(p)}\\b`, "g"), () => args[i].trim()); });
					rest = rest.slice(e + 1);
				}
				outs.push(m[1] + body + rest);
			}
			if (outs.length !== 1) return outs.length ? outs : [text];
			text = outs[0];
		}
		return [text];
	}
	callSite(loc) {
		const m = LOC.exec(loc ?? "");
		if (!m) return [[], "?"];
		let ft = this.files.get(m[1]);
		if (!ft) {
			const raw = this.read(m[1]);
			if (raw == null) return [[], loc];
			this.files.set(m[1], ft = new FileText(m[1], raw));
		}
		const off = ft.offset(Number(m[2]), Number(m[3]));
		if (off === null) return [[], loc];
		const end = ft.code.indexOf(";", off), text = ft.code.slice(off, end >= 0 ? end : ft.code.length), keys = [], shown = [];
		for (const t of this.expand(ft, text)) this.callees(ft, off, t, keys, shown);
		return [[...new Set(keys)], (shown[0] ?? text.trim().slice(0, 60)).replace(/\s+/g, " ")];
	}
	visible(name, ft) {
		if (this.fileVars.has(KEY(ft.path, name))) return [];
		const ts = this.g.visible(name, ft.path);
		if (ts.length) return ts;
		const files = this.globalIn.get(name);
		return files ? (this.g.byName.get(name) ?? []).filter((t) => files.has(this.g.funcs.get(t).file)) : [];
	}
	isFunction(name, ft) {
		if (this.fileVars.has(KEY(ft.path, name))) return false;
		return !!this.definedIn.get(name)?.has(ft.path) || this.visible(name, ft).length > 0;
	}
	callees(ft, off, t, keys, shown, depth = 0) {
		let c = CALLBASE.exec(t);
		if (c) {
			keys.push(this.chainKey(ft, off, c[2], this.returnType(c[1]) || "?"));
			shown.push(`${c[1]}()${c[2].replace(/\s+/g, "")}`);
			return;
		}
		if (!(c = CALLEE.exec(t))) return;
		const chain = c[1];
		if (!(IS_IDENT.test(chain) && this.isFunction(chain, ft) && this.chainKey(ft, off, chain)[0] !== "p") || depth > 3) {
			keys.push(this.chainKey(ft, off, chain));
			shown.push(chain);
			return;
		}
		const b = c[0].length - 1, args = t.slice(b + 1, matchClose(t, b));
		for (const m of matches(ARG_CALL, args)) if (!KEYWORDS.has(ARG_NAME.exec(m[0])[1])) this.callees(ft, off, args.slice(m.index), keys, shown, depth + 1);
	}
}
const SUBSTRUCT = new RegExp(`^(?:struct|union)\\s*(${IDENT})?\\s*\\{`);
const FNPTR_MEMBER = new RegExp(`\\(\\s*\\*\\s*(${IDENT})\\s*(\\[[^\\]]*\\])?\\s*\\)\\s*\\(`);
const TYPE_BODY = new RegExp(`\\b(typedef\\s+)?(?:struct|union)\\s+(${IDENT})?\\s*\\{`, "g");
const FNPTR_VAR = new RegExp(`\\(\\s*\\*\\s*(${IDENT})\\s*\\)\\s*\\(`, "g");
const TYPEDEF = new RegExp(`\\btypedef\\s+(?:struct\\s+|union\\s+)?(${IDENT})\\s+\\**\\s*(${IDENT})\\s*;`, "g");
const EXTERN = new RegExp(`\\bextern\\s+(?:const\\s+)?(?:struct\\s+)?(${IDENT})\\s+(?:const\\s+)?\\**\\s*(?:const\\s+)?(${IDENT})\\s*[;\\[]`, "g");
const VALUE_NAME = new RegExp(`(?<![\\w.>])(${CHAIN})(?![\\w\\s]*\\()`, "g"), CALLED = new RegExp(`(${IDENT})\\s*\\(`, "g");
const DESIGNATED = new RegExp(`^\\s*\\.\\s*(${IDENT})\\s*=\\s*([\\s\\S]*)$`);
const INIT_DECL = new RegExp(`\\b(?:struct\\s+|union\\s+)?(${IDENT})\\s+(?:const\\s+|volatile\\s+)*\\**\\s*(?:const\\s+)?(${IDENT})\\s*((?:\\[[^\\]]*\\]\\s*)*)=\\s*\\{`, "g");
const COMPOUND = new RegExp(`\\(\\s*(?:const\\s+)?(?:struct\\s+)?(${IDENT})\\s*\\)\\s*\\{`, "g"), VIA = new RegExp(`(${CHAIN})\\s*\\($`);
const LEADING = new RegExp(`^\\s*(\\(?\\s*\\*?\\s*)(${IDENT})`);
const ARG_CALL = new RegExp(`(?<![\\w.>])\\(?\\s*\\*?\\s*${CHAIN}\\s*\\)?\\s*\\(`, "g"), ARG_NAME = new RegExp(`^\\(?\\s*\\*?\\s*(${IDENT})`);

function declEnd(t, i) {
	let depth = 0;
	for (let j = i; j < t.length; j++) {
		const c = t[j];
		if (c === "(" || c === "[" || c === "{") depth++;
		else if (c === ")" || c === "]" || c === "}") depth--;
		else if (c === ";" && depth === 0) return j;
	}
	return t.length;
}

// --- Tasks ---
const CASTS = /\(\s*(?:const\s+)?(?:unsigned\s+|signed\s+)?(?:u?int\d+_t|size_t|configSTACK_DEPTH_TYPE|UBaseType_t|BaseType_t|StackType_t|int|long|short|char)\s*\)/g;

// An integer constant expression, null when it isn't one: macros expanded, casts and suffixes dropped
function constant(expr, macros, depth = 0) {
	if (depth > 20) return null;
	const toks = expr.replace(CASTS, "").replace(/\b(0[xX][0-9A-Fa-f]+|\d+)[uUlL]+\b/g, "$1").match(/0[xX][0-9A-Fa-f]+|\d+|[A-Za-z_]\w*|<<|>>|<=|>=|\S/g) ?? [];
	let i = 0, bad = false;
	const LEVEL = { "|": 1, "&": 2, "<": 3, ">": 3, "<=": 3, ">=": 3, "<<": 4, ">>": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };
	const OP = { "|": (a, b) => a | b, "&": (a, b) => a & b, "<": (a, b) => +(a < b), ">": (a, b) => +(a > b), "<=": (a, b) => +(a <= b), ">=": (a, b) => +(a >= b), "<<": (a, b) => a * 2 ** b,
		">>": (a, b) => Math.floor(a / 2 ** b), "+": (a, b) => a + b, "-": (a, b) => a - b, "*": (a, b) => a * b, "/": (a, b) => Math.floor(a / b), "%": (a, b) => a - b * Math.floor(a / b) };
	const unary = () => {
		const t = toks[i++];
		if (t === "(") {
			const v = level(1);
			if (toks[i++] !== ")") bad = true;
			return v;
		}
		if (t === "-") return -unary();
		if (t === "+") return unary();
		if (t === "~") return ~unary();
		if (t === undefined) return (bad = true, 0);
		if (/^\d/.test(t)) return Number(t);
		const v = macros.has(t) ? constant(macros.get(t), macros, depth + 1) : null;
		return v === null ? (bad = true, 0) : v;
	};
	const level = (min) => {
		let a = unary();
		while (!bad && LEVEL[toks[i]] >= min) {
			const op = toks[i++], b = level(LEVEL[op] + 1);
			if ((op === "/" || op === "%") && b === 0) bad = true;
			a = OP[op](a, b);
		}
		return a;
	};
	const v = level(1);
	return bad || i < toks.length || !Number.isSafeInteger(v) ? null : v;
}

function parseMacros(text) {
	const out = new Map();
	for (const m of text.matchAll(/^#define\s+([A-Za-z_]\w*)[^\S\n]*(.*?)\r?$/gm)) out.set(m[1], m[2].trim());
	return out;
}

const lineOf = (t, at) => t.slice(0, at).split("\n").length;

// --- Code without a call graph: the disassembly (C-SKY: push, subi sp, bsr) ---
function regCount(text) {
	let n = 0;
	for (let r of text.split(",")) {
		r = r.trim();
		const m = /^([a-z]+)(\d+)\s*-\s*[a-z]*(\d+)$/.exec(r);
		if (m) n += Number(m[3]) - Number(m[2]) + 1;
		else if (r) n++;
	}
	return n;
}
class Disasm {
	constructor(dis, sym, fixed) {
		Object.assign(this, { funcs: new Map(), addr: new Map(), syms: new Map(), memo: new Map(), fixed });
		let cur = null;
		for (const line of dis.split(/\r?\n/)) {
			let m = /^([0-9a-f]+) <([^>]+)>:$/.exec(line);
			if (m) { this.funcs.set(parseInt(m[1], 16), cur = { name: m[2], frame: 0, calls: new Set() }); continue; }
			const at = line.indexOf(":\t");
			if (!cur || at < 0) continue;
			const full = line.slice(at + 2).replace(/\s+/g, " ").trim(), ins = line.slice(at + 2).split("//")[0].split(";")[0].replace(/\s+/g, " ").trim();
			if ((m = /^push ([r0-9, -]+)$/.exec(ins))) cur.frame += 4 * regCount(m[1]);
			else if ((m = /^subi (?:sp|r14), (?:(?:sp|r14), )?(\d+)$/.exec(ins))) cur.frame += Number(m[1]);
			else if ((m = /^(?:bsr|jbsr|jsri|jmpi|br|jbr|b|bl|blx|b\.w)\s+(?:0x)?([0-9a-f]+)\b[^<]*<([^>+]+)>$/.exec(full))) cur.calls.add(parseInt(m[1], 16));
		}
		for (const line of sym.split(/\r?\n/)) {
			const m = /^([0-9a-f]+)\s.*\s(\S+)$/.exec(line);
			if (!m) continue;
			put(this.syms, m[2], () => parseInt(m[1], 16));
			if (line.includes(" F ")) put(this.addr, m[2], () => parseInt(m[1], 16) - (parseInt(m[1], 16) & 1));
		}
	}
	depth(name) {
		const a = this.addr.get(name);
		return a === undefined || !this.funcs.has(a) ? null : this.walk(a, new Set());
	}
	walk(a, above) {
		if (this.memo.has(a)) return this.memo.get(a);
		const f = this.funcs.get(a);
		if (!f || above.has(a)) return 0;
		if (this.fixed.has(f.name)) return this.fixed.get(f.name);
		let best = 0;
		above.add(a);
		for (const c of f.calls) if (c !== a) best = Math.max(best, this.walk(c, above));
		above.delete(a);
		this.memo.set(a, f.frame + best);
		return f.frame + best;
	}
}

// --- The search ---
class Analysis {
	constructor(graph, model, table, disasm) {
		Object.assign(this, { g: graph, model, table, disasm, memo: new Map(), unresolved: new Map(), cache: new Map(), callsOf: new Map() });
	}
	frame(title) {
		const f = this.g.funcs.get(title);
		if (f && f.frame !== null) return f.frame;
		if (title.startsWith("@")) return this.table.extern.get(title.slice(1));
		const name = f ? f.name : title;
		for (const n of [name, title]) if (this.table.lib.has(n)) return this.table.lib.get(n);
		return this.disasm.depth(title.replace(LTRANS, "")) ?? (name !== title ? this.disasm.depth(name) : null) ?? LIB_BYTES;
	}
	tableTargets(spec) {
		if (!spec.startsWith("@")) return this.g.lookupSpec(spec);
		if (!this.table.extern.has(spec.slice(1))) throw new Error(`stack check: ${spec} is not in the table`);
		return [spec];
	}
	indirect(caller, loc) {
		return put(this.cache, KEY(caller, loc), () => {
			const cname = this.g.funcs.get(caller)?.name ?? caller, out = new Set(), add = (l) => { for (const x of l) out.add(x); };
			for (const spec of this.table.call.get(cname) ?? []) add(this.tableTargets(spec));
			const [keys, expr] = this.model.callSite(loc);
			let never = keys.length > 0;
			for (const key of keys) {
				const k = key.split("\u0001"), opaque = [];
				const last = k[0] === "p" ? this.model.params.get(k[1])?.[Number(k[2])] ?? null : k.at(-1);
				for (const spec of this.table.ptr.get(last) ?? []) add(this.tableTargets(spec));
				let traced = true, found;
				if (k[0] === "m") found = new Set([...this.model.targets(key, opaque), ...this.model.targets(KEY("u", k[2]), opaque)]);
				else if (k[0] === "f") {
					found = this.model.targets(key);
					traced = false;
				} else if (k[0] === "v") {
					found = this.model.targets(key, opaque);
					if (!found.size) found = this.model.targets(KEY("g", k[2]), opaque);
					traced = this.model.binds.has(key) || this.model.binds.has(KEY("g", k[2]));
				} else {
					found = this.model.targets(key, opaque);
					traced = this.model.binds.has(key);
				}
				never = never && traced && !opaque.length && !found.size;
				add(found);
			}
			if (!out.size && !never) for (const spec of this.table.file.get((loc ?? "").replace(LOC, "$1")) ?? []) add(this.tableTargets(spec));
			if (!out.size && !this.table.call.has(cname) && !never) this.unresolved.set(KEY(caller, loc), expr);
			return [...out].sort();
		});
	}
	calls(title) {
		return put(this.callsOf, title, () => (this.g.edges.get(title) ?? []).flatMap(([dst, loc]) => (dst === INDIRECT ? this.indirect(title, loc) : [dst])));
	}
	depth(root) {
		if (this.memo.has(root)) return this.memo.get(root);
		const stack = [[root, 0]], on = new Set([root]), best = new Map([[root, 0]]);
		while (stack.length) {
			const top = stack.at(-1), [title] = top, calls = this.calls(title);
			let pushed = false;
			while (top[1] < calls.length) {
				const dst = calls[top[1]++];
				if (on.has(dst)) continue;
				if (this.memo.has(dst)) { best.set(title, Math.max(best.get(title), this.memo.get(dst))); continue; }
				best.set(dst, 0);
				on.add(dst);
				stack.push([dst, 0]);
				pushed = true;
				break;
			}
			if (pushed) continue;
			stack.pop();
			on.delete(title);
			this.memo.set(title, this.frame(title) + best.get(title));
			if (stack.length) best.set(stack.at(-1)[0], Math.max(best.get(stack.at(-1)[0]), this.memo.get(title)));
		}
		return this.memo.get(root);
	}
	reachable(root, seen) {
		const todo = [root];
		seen.add(root);
		while (todo.length) for (const dst of this.calls(todo.pop())) if (!seen.has(dst)) { seen.add(dst); todo.push(dst); }
	}
}

// The check. ci: the texts of the build's .ci files, the link's before the objects', each in name order; sources, headers:
// their paths, sorted; read(path): a source's text or null; macros(path): what the preprocessor's -E -dM says for it;
// disassembly and symbols: objdump -d --no-show-raw-insn and -t of the image; edges: the firmware's table.
// Gives { tasks: [{ name, stack, deepest, free, where }], irq, unresolved }, bytes; a stack that can't be read is null
function stackCheck({ ci, sources, headers, read, macros, disassembly, symbols, edges, overhead, margin, irqSymbols, irqRegister }) {
	const g = new Graph(), table = new Table(edges);
	for (const text of ci) g.parse(text);
	g.index();
	const model = new CModel(g, read, sources, headers), dis = new Disasm(disassembly, symbols, table.lib), an = new Analysis(g, model, table, dis);
	const cache = new Map(), size = (expr, path) => {
		const v = constant(expr, put(cache, path, () => parseMacros(macros(path))));
		return v === null ? null : v * 4;
	};
	const tasks = new Map();	// entry -> { name, stack, where }
	for (const path of sources) {
		let t = read(path);
		if (!t?.includes("xTaskCreate")) continue;
		t = stripComments(t, true);
		for (const m of matches(TASK, t)) {
			const titles = g.lookup(m[1], path);
			if (!titles.length || table.notask.has(m[1])) continue;
			for (const title of titles) {
				const row = { name: m[2].startsWith('"') ? m[2].slice(1, -1) : m[1], stack: size(m[3], path), where: `${path}:${lineOf(t, m.index)}` };
				if (!tasks.has(title) || tasks.get(title).stack === null) tasks.set(title, row);
			}
		}
	}
	for (const [fn, expr] of table.task) for (const title of g.lookupSpec(fn)) if (!tasks.has(title)) tasks.set(title, { name: g.funcs.get(title).name, stack: size(expr, g.funcs.get(title).file), where: "table" });
	const reach = new Set(), out = { tasks: [], irq: null, unresolved: 0 };
	for (const [title, row] of tasks) {
		const deepest = an.depth(title);
		an.reachable(title, reach);
		out.tasks.push({ ...row, deepest, free: row.stack === null ? null : row.stack - deepest - overhead - margin });
	}
	const install = new RegExp(`\\b(?:${escape(irqRegister)})\\s*\\(`, "g");
	let deep = null;
	for (const path of sources) {
		let t = read(path);
		if (!t?.includes(irqRegister)) continue;
		t = stripComments(t);
		for (const m of matches(install, t)) {
			const from = m.index + m[0].length, close = matchClose(t, from - 1);
			if (close >= t.length) continue;
			const arg = splitTop(t.slice(from, close), ",").at(-1).trim().replace(/^&+/, "").trim();
			if (!IS_IDENT.test(arg)) continue;
			for (const title of g.lookup(arg, path)) {
				if (!g.defined(title)) continue;
				const d = an.depth(title);
				an.reachable(title, reach);
				if (!deep || d > deep.deepest) deep = { name: "irq", deepest: d, where: `${path}:${lineOf(t, m.index)}` };
			}
		}
	}
	const ends = irqSymbols.map((n) => dis.syms.get(n));
	if (deep && ends.every((x) => x !== undefined)) out.irq = { ...deep, stack: ends[1] - ends[0], free: ends[1] - ends[0] - deep.deepest - margin };
	for (const k of an.unresolved.keys()) if (reach.has(k.split("\u0001")[0])) out.unresolved++;
	return out;
}

module.exports = { stackCheck, constant, parseMacros };
