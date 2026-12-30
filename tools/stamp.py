#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 N2UGS
"""Restamp the cache-busting ?v=<hash> on every versioned reference in the pages, scripts and styles: each one becomes
the first 10 hex digits of the SHA-256 of the file it points to. A script's hash covers the stamps of what it imports,
so this repeats until nothing changes (children settle first). Run it after editing anything under static/, before
tools/make_pwa.py and tools/offline_zip.py:

    python tools/stamp.py
"""
import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REF = re.compile(r'([A-Za-z0-9_./-]+\.(?:js|css|png|svg|txt|woff2))\?v=([0-9a-f]{1,10})')


def files():
	out = [p for p in ROOT.glob("**/*.html") if ".git" not in p.parts and "electron" not in p.parts and "node_modules" not in p.parts
		and p.relative_to(ROOT).parts[:2] not in (("rescue", "site"), ("rescue", "dist"))]
	out += [p for p in (ROOT / "rescue/app").rglob("*") if p.suffix == ".js"]	# sm00Z Rescue: it shares the flasher's modules
	out += [p for p in (ROOT / "static").rglob("*") if p.suffix in (".js", ".css")]
	return sorted(out)


def digest(path, cache):
	if path not in cache:
		cache[path] = hashlib.sha256(path.read_bytes()).hexdigest()[:10]
	return cache[path]


def one_pass():
	changed = []
	cache = {}
	missing = set()
	for f in files():
		text = f.read_text(encoding="utf-8")

		def sub(m):
			target = (f.parent / m[1]).resolve()
			if not target.is_file():
				missing.add("%s -> %s" % (f.relative_to(ROOT), m[1]))
				return m[0]
			return "%s?v=%s" % (m[1], digest(target, cache))

		new = REF.sub(sub, text)
		if new != text:
			with open(f, "w", encoding="utf-8", newline="") as out:
				out.write(new)
			changed.append(f)
			cache.clear()	# a file just written changes the hash of everything that imports it
	return changed, missing


# sm00Z: a script's import without a stamp loads a second copy of a module another file imports with one, and an old copy
# after an update
BARE = re.compile(r'^\s*(?:import|export)\b[^\n]*"(\.[^"?\n]*\.js)"', re.M)


def unstamped():
	return ["%s: %s" % (f.relative_to(ROOT), m[1]) for f in files() if f.suffix == ".js" and "static" in f.parts for m in BARE.finditer(f.read_text(encoding="utf-8"))]


def main():
	if unstamped():
		sys.exit("imports without ?v=0 for this tool to fill in:\n  " + "\n  ".join(unstamped()))
	for round_ in range(1, 41):
		changed, missing = one_pass()
		if not changed:
			for m in sorted(missing):
				print("not found:", m)
			print("stamps settled after %d pass(es)" % round_)
			return 0
	sys.exit("stamps did not settle: an import cycle?")


if __name__ == "__main__":
	sys.exit(main())
