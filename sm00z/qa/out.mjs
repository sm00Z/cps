// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// Where the browser checks leave their screenshots and saved codeplugs: sm00z/qa/out/ (git-ignored, never packaged),
// or QA_OUT=<folder>. Nothing lands in the folder the checks run from, so the Windows build can't pick it up.
import { mkdirSync } from "fs";
import { fileURLToPath } from "url";
import { join } from "path";
export const OUT = process.env.QA_OUT || fileURLToPath(new URL("out/", import.meta.url));
mkdirSync(OUT, { recursive: true });
export const out = (name) => join(OUT, name);
