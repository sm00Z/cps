#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 The sm00Z Authors
"""Make an sm00Z firmware release the editor's default firmware.

    python3 sm00z/set_sm00z_firmware.py <path to the release's .json>   (the .bin next to it, as sm00z/release.sh makes them)

- copies the image and its manifest into firmware/dm32/ as sm00z-dm32-scanner-<version>.bin/.json (the previous sm00Z
  ones removed);
- data/releases.json: the sm00Z build (variant "scanner"), the only one the flasher offers;
- firmware/dm32/SHA256SUMS for every image and manifest there;
- every page's footer stamp and the home pages' firmware box name the sm00Z build.

Refuses a manifest for another radio, one that isn't a scanner build, an image that doesn't match it, and one that
carries or reaches the AMBE codec (the editor never carries the codec).
Run it with each firmware release, then rebuild the editor (README.md).
"""
import datetime
import glob
import hashlib
import html
import json
import os
import re
import sys

from set_build import label	# the program's own version, beside this script

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ROOT, "firmware", "dm32")
SKIP = ("electron/", "node_modules/", "downloads/", "sm00z/", ".git/")


def read_release(man_path):
	with open(man_path, encoding="utf-8") as f:
		m = json.load(f)
	if m.get("format") != "rfoundry-release/1" or m.get("board") != "dm32":
		sys.exit("not a DM-32 release manifest")
	if m.get("variant") != "scanner" or "-sm00Z-" not in m.get("version", ""):
		sys.exit("not an sm00Z scanner release (variant %r, version %r)" % (m.get("variant"), m.get("version")))
	with open(os.path.join(os.path.dirname(os.path.abspath(man_path)), m["image"]["file"]), "rb") as f:
		image = f.read()
	sha = hashlib.sha256(image).hexdigest()
	if len(image) != m["image"]["size"] or sha != m["image"]["sha256"]:
		sys.exit("%s doesn't match its manifest" % m["image"]["file"])
	end = int(m["ranges"][0]["addr"], 16) + len(image)
	if m["codec"]["included"] or "codec" in m["image"]["file"] or any(end > int(w["addr"], 16) for w in m["codec"]["windows"]):
		sys.exit("refused: the image would carry or reach the codec")
	base = "sm00z-dm32-scanner-%s" % m["version"]
	m["image"]["file"] = base + ".bin"
	label = m["version"].split("-sm00Z-")[1]
	entry = {"board": "dm32", "variant": "scanner", "version": m["version"], "name": "sm00Z %s (%s)" % (label, m["version"]),
		 "git": m.get("git"), "git_time": m.get("git_time"), "features": m.get("features", ""), "off": m.get("off"),
		 "image": "firmware/dm32/%s.bin" % base, "manifest": "firmware/dm32/%s.json" % base, "size": len(image), "sha256": sha}
	return entry, m, image


STAMP = re.compile(r'(<p class="build-stamp">)[^<]*<time datetime="[^"]*">[^<]*</time></p>')


def stamp_pages(entry):
	when = datetime.datetime.fromtimestamp(entry["git_time"] or 0, datetime.timezone.utc)
	stamp = 'sm00Z CPS %s · sm00Z Firmware %s · <time datetime="%s">%s</time></p>' % (
		label(), html.escape(entry["version"]), when.strftime("%Y-%m-%dT%H:%MZ"), when.strftime("%Y-%m-%d %H:%M UTC"))
	count = 0
	for path in glob.glob(os.path.join(ROOT, "**", "*.html"), recursive=True):
		rel = os.path.relpath(path, ROOT).replace(os.sep, "/")
		if rel.startswith(SKIP):
			continue
		with open(path, encoding="utf-8") as f:
			text = f.read()
		new = STAMP.sub(lambda m: m[1] + stamp, text)
		if 'id="fw-version"' in new:	# a home page's firmware box
			root = "../" * rel.count("/")
			for key, value in (("version", entry["version"]), ("size", "%d B" % entry["size"]), ("sha256", entry["sha256"])):
				new, n = re.subn(r'(id="fw-%s">)[^<]*' % key, lambda m: m[1] + html.escape(value), new)
				if n != 1:
					sys.exit("%s: expected one firmware %s field" % (rel, key))
			for key in ("image", "manifest"):
				new, n = re.subn(r'(id="fw-%s" href=")[^"]*(")' % key, lambda m: m[1] + html.escape(root + entry[key]) + m[2], new)
				if n != 1:
					sys.exit("%s: expected one firmware %s link" % (rel, key))
		if new != text:
			with open(path, "w", encoding="utf-8", newline="\n") as f:
				f.write(new)
			count += 1
	return count


def main(man_path):
	entry, m, image = read_release(man_path)
	for old in glob.glob(os.path.join(DIR, "sm00z-dm32-*")):
		os.remove(old)
	with open(os.path.join(DIR, os.path.basename(entry["image"])), "wb") as f:
		f.write(image)
	with open(os.path.join(DIR, os.path.basename(entry["manifest"])), "w", encoding="utf-8", newline="\n") as f:
		f.write(json.dumps(m, indent=2) + "\n")
	sums = []
	for path in sorted(glob.glob(os.path.join(DIR, "*.bin")) + glob.glob(os.path.join(DIR, "*.json"))):
		with open(path, "rb") as f:
			sums.append("%s  %s\n" % (hashlib.sha256(f.read()).hexdigest(), os.path.basename(path)))
	with open(os.path.join(DIR, "SHA256SUMS"), "w", encoding="ascii", newline="\n") as f:
		f.writelines(sums)
	cat = os.path.join(ROOT, "data", "releases.json")
	with open(cat, "w", encoding="utf-8", newline="\n") as f:
		f.write(json.dumps({"releases": [entry]}, indent=1, ensure_ascii=False) + "\n")
	print("%s: firmware/dm32, data/releases.json, %d pages" % (entry["name"], stamp_pages(entry)))


if __name__ == "__main__":
	if len(sys.argv) != 2:
		sys.exit(__doc__)
	main(sys.argv[1])
