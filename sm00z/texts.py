#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 The sm00Z Authors
"""sm00Z's own texts, one file for each language in sm00z/texts/: written into the flasher's and the editor's pages, and
(keys news.*) into static/js/programupdate-texts.js, (keys page.risk_*) into the flasher's first notice, (keys rescue.*) into rescue/app/texts/, and the Android app's own pages (phone/*.html, English, are the pattern: data-t names an element's text) into <language>/phone/; page.unchecked is put at the foot by tools/seo.py. A text a language lacks shows in English. flasher_i18n.py runs it too.
python3 sm00z/texts.py          write them
python3 sm00z/texts.py --check  only check: placeholders, **bold** parts, plural forms, left-over English"""
import html
import json
import os
import re
import sys

os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LANGS = [f[:-5] for f in sorted(os.listdir("sm00z/texts")) if f.endswith(".json")]
FEW = {"pl": ("few", "many"), "ru": ("few", "many"), "sr": ("few",)}	# the plural forms beyond one and other
TEXTS = {lang: json.load(open(f"sm00z/texts/{lang}.json", encoding="utf-8")) for lang in LANGS}
EN = TEXTS["en"]


def check():
	bad = []
	for lang, d in TEXTS.items():
		plural = {re.sub(r"\.other$", "", k) for k in EN if k.endswith(".other") and k[:-6] + ".one" in EN}
		for k in plural:
			bad += [f"{lang} {k}.{f}: missing plural form" for f in FEW.get(lang, ()) if f"{k}.other" in d and f"{k}.{f}" not in d]
		for k, v in d.items():
			en = EN.get(k) or EN.get(re.sub(r"\.(few|many)$", ".other", k))
			if not en:
				bad.append(f"{lang} {k}: not in en.json")
				continue
			for what, rule in (("placeholders", r"\{\w+\}"), ("tags", r"</?\w+[^>]*>")):
				if sorted(re.findall(rule, v)) != sorted(re.findall(rule, en)):
					bad.append(f"{lang} {k}: {what} differ")
			if v.count("**") != en.count("**"):
				bad.append(f"{lang} {k}: bold parts differ")
	return bad


# The Android app's texts (app.*): which of them a page needs. The rest, app.nav.*, app.busy.* and a few more, go into every one
PHONE_ONLY = ("app.home.", "app.radio.", "app.more.", "app.lic.", "app.proj.", "app.upd.")
FLASH_ONLY = ("app.flash.", "app.report.")


def belongs(k, page):
	if k.startswith("app."):
		return not k.startswith({"phone": FLASH_ONLY, "flash": PHONE_ONLY}.get(page, PHONE_ONLY + FLASH_ONLY))
	return k.startswith({"codeplug": ("first.", "editor."), "flash": ("flash.", "builder."), "rescue": ("rescue.",), "phone": ("editor.tab.calls",)}[page])


def rich(v):
	return re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", html.escape(v, quote=False))


# The app's own pages, each language's from the English ones
def phone(lang, d, tag):
	own = {**EN, **d, "editor.tab.calls": json.loads(re.search(r'id="i18n">(.*?)</script>', open(("" if lang == "en" else lang + "/") + "codeplug/index.html", encoding="utf-8").read(), re.S)[1])["editor.tab.calls"]}
	folder = "phone" if lang == "en" else f"{lang}/phone"
	os.makedirs(folder, exist_ok=True)
	for name in sorted(f for f in os.listdir("phone") if f.endswith(".html")):
		s = open(f"phone/{name}", encoding="utf-8").read()

		def text(m):
			names = re.search(r'data-names="([^"]*)"', m[1])
			v = rich(own[m[3]]).replace("{names}", names[1] if names else "")
			return m[1] + v + (" · sm00Z" if m[2] == "title" else "") + m[5]
		s = re.sub(r'(<(\w+)[^<>]*\sdata-t="([^"]+)"[^<>]*>)(.*?)(</\2>)', text, s, flags=re.S)
		s = re.sub(r'data-t-label="([^"]+)" aria-label="[^"]*"', lambda m: f'data-t-label="{m[1]}" aria-label="{html.escape(own[m[1]])}"', s)
		words = json.dumps({k: v for k, v in sorted(own.items()) if belongs(k, "phone")}, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
		s = re.sub(r'(id="i18n">).*?(</script>)', lambda m: m[1] + words + m[2], s, count=1, flags=re.S)
		if lang != "en":
			s = s.replace('<html lang="en"', f'<html lang="{tag}"', 1).replace('"../static/', '"../../static/').replace('"../rescue/', '"../../rescue/')
		with open(f"{folder}/{name}", "w", encoding="utf-8", newline="\n") as f:
			f.write(s)


# The app's frame in the editor's and the flasher's page of every language, as the English ones have it
FRAME = ((r'(<link rel="stylesheet" href="[./]*static/css/look\.css[^>]*>\n)', "css/phone.css", '<link rel="stylesheet" href="../../static/css/phone.css?v=0">\n'),
	(r"(<script>try\{var t=localStorage[^\n]*\n)", "js/phone/early.js", '<script src="../../static/js/phone/early.js?v=0"></script>\n'),
	(r'()(?=<script type="module" src="[./]*static/js/site\.js)', "js/phone/{page}.js", '<script type="module" src="../../static/js/phone/{page}.js?v=0"></script>\n'))


def framed(s, page):
	for after, what, tag in FRAME:
		if what.format(page=page) not in s:
			s, n = re.subn(after, lambda m: m[1] + tag.format(page=page), s, count=1)
			if n != 1:
				sys.exit(f"{page}: no place for {what}")
	return s


def write():
	tags = {x["code"]: x.get("tag", x["code"]) for x in json.load(open("data/languages.json", encoding="utf-8"))["languages"]}
	for lang, d in TEXTS.items():
		for page in ("flash", "codeplug"):
			path = f"{page}/index.html" if lang == "en" else f"{lang}/{page}/index.html"
			s = open(path, encoding="utf-8").read()
			m = re.search(r'(<script type="application/json" id="i18n">)(.*?)(</script>)', s, re.S)
			strings, own = json.loads(m[2]), {**EN, **d}
			main = json.loads(re.search(r'id="i18n">(.*?)</script>', open(f"{page}/index.html", encoding="utf-8").read(), re.S)[1])
			for k, v in own.items():
				base = re.sub(r"\.(few|many)$", ".other", k)
				if not k.startswith(("news.", "page.")) and (base in main or belongs(k, page)):
					if k in d or k not in strings:
						strings[k] = v
			js = json.dumps(strings, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
			s = s[:m.start(2)] + js + s[m.end(2):]
			if page == "flash" and "page.risk_text" in d:
				risk = f'<div class="notice ok"><p><strong>{html.escape(d["page.risk_title"])}</strong> {html.escape(d["page.risk_text"])}</p></div>'
				s, n = re.subn(r'<div class="notice ok"><p><strong>.*?</p></div>', lambda _: risk, s)
				if n != 1:
					sys.exit(f"{path}: {n} places for the first notice")
			with open(path, "w", encoding="utf-8", newline="\n") as f:
				f.write(framed(s, page))
		phone(lang, d, tags[lang])
	os.makedirs("rescue/app/texts", exist_ok=True)
	for lang, d in TEXTS.items():	# English where the language has none
		own = {k: v for k, v in {**EN, **d}.items() if belongs(k, "rescue")}
		with open(f"rescue/app/texts/{lang}.json", "w", encoding="utf-8", newline="\n") as f:
			f.write(json.dumps(dict(sorted(own.items())), ensure_ascii=False, separators=(",", ":")) + "\n")
	news = {lang: {k[5:]: v for k, v in d.items() if k.startswith("news.")} for lang, d in TEXTS.items()}
	with open("static/js/programupdate-texts.js", "w", encoding="utf-8", newline="\n") as f:
		f.write("// SPDX-License-Identifier: MIT\n// Copyright (c) 2026 The sm00Z Authors\n// Made by sm00z/texts.py from sm00z/texts/: change those\n"
			"export default " + json.dumps({k: v for k, v in news.items() if v}, ensure_ascii=False, indent="\t") + ";\n")


problems = check()
print("\n".join(problems))
if "--check" not in sys.argv:
	write()
print(f"texts: {len(LANGS)} languages, {len(EN)} texts, {len(problems)} problems")
sys.exit(bool(problems))
