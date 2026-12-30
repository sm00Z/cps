// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The compiler for the program's firmware builder in one file (electron/builder/server.js unpacks it):
// node tools/pack_compiler.mjs <compiler folder> <out file>
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
const [dir, out] = process.argv.slice(2);
const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath ?? f.path, f.name)).sort();
const data = files.map((f) => readFileSync(f)), list = files.map((f, i) => [f.slice(dir.replace(/\/$/, "").length + 1), data[i].length, statSync(f).mode & 0o111 ? 1 : 0]);
const head = Buffer.from(JSON.stringify(list)), n = Buffer.alloc(4);
n.writeUInt32LE(head.length);
const all = Buffer.concat([n, head, ...data]);
const packed = brotliCompressSync(all, { params: { [constants.BROTLI_PARAM_QUALITY]: Number(process.env.QUALITY || 11), [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: all.length } });
writeFileSync(out, packed);
writeFileSync(`${out}.id`, `${createHash("sha256").update(all).digest("hex")}\n`);
console.log(`${files.length} files, ${all.length} bytes, ${packed.length} packed`);
