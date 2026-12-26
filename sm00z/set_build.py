#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 The sm00Z Authors
"""sm00Z: the version sm00Z CPS, sm00Z Rescue and the Android app say they are, kept in data/build.json. A test build has a number; a
release has none. It goes into the package.json of both programs and the line at the foot of every page; the app's build reads the file.
    python3 sm00z/set_build.py 3.7 1      # v3.7 build 1
    python3 sm00z/set_build.py 3.7 0      # the release v3.7 (or without the 0)
Afterwards make the pages again (AGENTS.md)."""
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILE = os.path.join(ROOT, "data", "build.json")
LINE = re.compile(r'(<p class="build-stamp">)(?:sm00Z CPS v[^·<]*· )?')


def label():
	with open(FILE, encoding="utf-8") as f:
		b = json.load(f)
	return "v%s build %d" % (b["version"], b["build"]) if b.get("build") else "v" + b["version"]


def main(version, build=None):
	if not re.fullmatch(r"\d+\.\d+(\.\d+)?", version) or not (build is None or 0 <= int(build) < 99):
		sys.exit(__doc__)
	with open(FILE, "w", encoding="utf-8", newline="\n") as f:
		f.write(json.dumps({"version": version, **({"build": int(build)} if int(build or 0) else {})}) + "\n")
	for program in ("electron", "rescue"):
		path = os.path.join(ROOT, program, "package.json")
		with open(path, encoding="utf-8") as f:
			s = f.read()
		s = re.sub(r'("version": ")[^"]*', lambda m: m[1] + (version if version.count(".") == 2 else version + ".0"), s, count=1)
		with open(path, "w", encoding="utf-8", newline="\n") as f:
			f.write(s)
	count = 0
	for page in glob.glob(os.path.join(ROOT, "**", "*.html"), recursive=True):
		if os.path.relpath(page, ROOT).replace(os.sep, "/").startswith(("electron/", "node_modules/", "downloads/", "sm00z/", "rescue/")):
			continue
		with open(page, encoding="utf-8", newline="") as f:
			s = f.read()
		t = LINE.sub(lambda m: m[1] + "sm00Z CPS %s · " % label(), s)
		if t != s:
			with open(page, "w", encoding="utf-8", newline="") as f:
				f.write(t)
			count += 1
	print("%s: %d pages" % (label(), count))


if __name__ == "__main__":
	if len(sys.argv) not in (2, 3):
		sys.exit(__doc__)
	main(*sys.argv[1:])
