#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 N2UGS
# Copyright (c) 2026 The sm00Z Authors
"""The parts of the site's pages that are the same in every language: the home page's body, the footer of every page, and
the head of the home, flasher, editor and 404 pages (title, description, language links, sharing card, schema.org data).
The words are in tools/site_text/<language>.json, HTML as it stands in the page (titles and descriptions: plain text).
What the firmware is (version, size, SHA-256, file, date) is read from the pages, where sm00z/set_sm00z_firmware.py
writes it. Idempotent:

    python3 tools/seo.py && python3 tools/guides.py && python3 tools/stamp.py
"""
import html
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# The site's public address, ending in "/": empty while there is none. With an address the pages also get their canonical
# link, og:url and absolute picture and language links, and sitemap.xml is written; without one every link is relative.
SITE = ""

# The editor's version, for the schema.org data: electron/package.json holds it
with open(os.path.join(ROOT, "electron", "package.json"), encoding="utf-8") as f:
	CPS_VER = json.load(f)["version"]
with open(os.path.join(ROOT, "data", "languages.json"), encoding="utf-8") as f:
	LANGS = json.load(f)["languages"]
CODES = [x["code"] for x in LANGS]
TAG = {x["code"]: x.get("tag", x["code"]) for x in LANGS}
LOCALE = {x["code"]: x["locale"] for x in LANGS}
CARD = "static/img/og-card.jpg"
N2UGS = "https://github.com/einsteine77/n2ugs-cps"
SUBS = {"": "home", "flash/": "flash", "codeplug/": "cps"}

TEXT = {}
for c in CODES:
	with open(os.path.join(ROOT, "tools", "site_text", c + ".json"), encoding="utf-8") as f:
		TEXT[c] = json.load(f)


def e(t):
	return html.escape(t, quote=True)


def read(rel):
	with open(os.path.join(ROOT, rel), encoding="utf-8", newline="") as f:
		return f.read()


def write(rel, s):
	with open(os.path.join(ROOT, rel), "w", encoding="utf-8", newline="") as f:
		f.write(s)


def folder(lang):
	return "" if lang == "en" else lang + "/"


def firmware():
	"""What the pages say about the firmware the flasher serves"""
	s = read("index.html")
	get = lambda rx: re.search(rx, s).group(1)
	return {"version": get(r'id="fw-version">([^<]*)<'), "size": get(r'id="fw-size">([^<]*)<'), "sha": get(r'id="fw-sha256">([^<]*)<'),
		"image": get(r'id="fw-image" href="([^"]*)"'), "manifest": get(r'id="fw-manifest" href="([^"]*)"'),
		"stamp": get(r'(<p class="build-stamp">.*?</p>)')}


FW = firmware()


def footer(lang, root, sub=""):
	"""root: the way from the page to the site's root ("" there); sub: the page's folder below the language's"""
	unchecked = ""
	if lang != "en":		# nobody has checked the translation, and where the English page is
		with open(os.path.join(ROOT, "sm00z", "texts", lang + ".json"), encoding="utf-8") as f:
			own = json.load(f)
		unchecked = f'<p class="unchecked">{html.escape(own["page.unchecked"])} <a href="{root}{sub}index.html" hreflang="en">{html.escape(own["page.english"])}</a></p>\n\t\t'
	t = TEXT[lang]
	en = "" if lang == "en" else ' hreflang="en"'
	links = " · ".join(f'<a href="{root}{to}"{en}>{t[k]}</a>' for to, k in (("guides/", "f_guides"), ("guides/sm00z-manual/", "g_manual_t"),
		("guides/how-to-flash-dm-32uv/", "f_flash"), ("guides/dm-32uv-troubleshooting/", "f_trouble"), ("compare/", "f_compare"),
		("changelog/", "f_changes"), ("credits/", "credits")))
	return f"""<footer class="site-footer">
	<div class="wrap footer-row">
		<p class="footer-links">{links}</p>
		<p class="footer-brand">{t["foot_brand"]}</p>
		<p>{t["foot_text"]}</p>
		{unchecked}{FW["stamp"]}
	</div>
</footer>"""


def ld(lang, sub, title, desc):
	"""schema.org: what this is, by whom and what it is based on. @id and url only with a public address"""
	t = TEXT[lang]
	free = {"@type": "Offer", "price": "0", "priceCurrency": "USD"}
	project = {"@type": "Organization", "name": "The sm00Z Project"}
	at = lambda path: {"url": SITE + folder(lang) + path} if SITE else {}
	based = [{"@type": "SoftwareSourceCode", "name": n, "url": u} for n, u in (("N2UGS CPS", N2UGS), ("RadioFoundry", "https://github.com/radiofoundry/radiofoundry"))]
	cps = {"@type": "WebApplication", "name": "sm00Z CPS", "softwareVersion": CPS_VER, **at(sub), "description": desc,
		"applicationCategory": "UtilitiesApplication", "operatingSystem": "Windows, macOS, Linux, ChromeOS",
		"browserRequirements": "Chrome or Edge with Web Serial", "isAccessibleForFree": True, "offers": free, "inLanguage": TAG[lang],
		"license": "https://www.gnu.org/licenses/gpl-3.0.html", "author": project, "isBasedOn": based}
	g = [cps]
	if sub == "":
		g.append({"@type": "SoftwareApplication", "name": "sm00Z Firmware for the Baofeng DM-32UV", "softwareVersion": FW["version"],
			"applicationCategory": "UtilitiesApplication", "operatingSystem": "Baofeng DM-32UV", "isAccessibleForFree": True, "offers": free,
			"license": "https://www.gnu.org/licenses/gpl-3.0.html", "author": project,
			"isBasedOn": [{"@type": "SoftwareSourceCode", "name": "N2UGS Firmware", "url": N2UGS + "/tree/firmware-source"}, based[1]]})
		plain = lambda x: html.unescape(re.sub(r"<[^>]+>", "", x))
		g.append({"@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": plain(t[q]),
			"acceptedAnswer": {"@type": "Answer", "text": plain(t[a])}} for q, a in FAQ]})
	return json.dumps({"@context": "https://schema.org", "@graph": g}, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")


def meta(s, title, desc):
	s = re.sub(r"<title>.*?</title>", lambda _: f"<title>{e(title)}</title>", s, count=1)
	for k, v in (('name="description"', desc), ('property="og:title"', title), ('property="og:description"', desc), ('property="og:site_name"', "sm00Z CPS")):
		s = re.sub(r"<meta " + k + r' content="[^"]*">', lambda _: f'<meta {k} content="{e(v)}">', s, count=1)
	return s


def head(s, lang, sub):
	t, name = TEXT[lang], SUBS[sub]
	title = t["head_title"] if name == "home" else t[name + "_title"]
	desc = t["head_desc"] if name == "home" else t[name + "_desc"]
	s = meta(s, title, desc)
	root = SITE or "../" * ((lang != "en") + (sub != ""))
	page = lambda c: root + folder(c) + sub + ("" if SITE else "index.html")
	links = "".join(f'<link rel="alternate" hreflang="{TAG[c]}" href="{page(c)}">\n' for c in CODES)
	others = "".join(f'<meta property="og:locale:alternate" content="{LOCALE[c]}">\n' for c in CODES if c != lang)
	only = f'<link rel="canonical" href="{page(lang)}">\n<meta property="og:url" content="{page(lang)}">\n' if SITE else ""
	block = f"""<!-- seo -->
{only}{links}<link rel="alternate" hreflang="x-default" href="{page("en")}">
<meta property="og:image" content="{root}{CARD}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="{e(t["card_alt"])}">
{others}<meta name="twitter:card" content="summary_large_image">
<meta name="author" content="The sm00Z Project">
<script type="application/ld+json">{ld(lang, sub, title, desc)}</script>
<!-- /seo -->"""
	return re.sub(r"<!-- seo -->.*?<!-- /seo -->", lambda _: block, s, count=1, flags=re.S)


# The question and the answer of each FAQ entry
FAQ = [("q_free", "a_free"), ("q_tx", "a_tx"), ("q_same", "a_same"), ("q_adds", "a_adds"), ("q_back", "a_back"), ("q_win", "a_win"),
	("q_codec", "a_codec"), ("q_open", "a_open"), ("q_help", "a_help")]
CARDS = ("trunk", "prio", "rec", "zone", "aprs", "scan", "page", "disp")
UPDATE, INSTALL, AFTER = ("u_1", "u_2", "u_backup", "u_3", "u_go", "u_about"), ("i_1", "i_2", "i_mode", "i_backup", "i_codec", "i_go"), ("a_move", "a_read", "a_map", "a_wrong")
MODES = (("P25", "p25"), ("DMR", "dmr"), ("NXDN", "nxdn"), ("M17", "m17"), ("D-STAR", "dstar"), ("System Fusion", "ysf"), ("FM", "fm"),
	("AM", "am"), ("FM radio", "wfm"))
GUIDES = (("guides/sm00z-manual/", "g_manual"), ("guides/how-to-flash-dm-32uv/", "g_flash"), ("guides/program-dm-32uv-cps/", "g_cps"),
	("guides/dm-32uv-p25-dmr-trunking/", "g_trunk"), ("guides/dm-32uv-aprs-map/", "g_aprs"), ("guides/dm-32uv-fire-tones-mdc1200/", "g_fire"),
	("compare/", "g_compare"))
SHOTS = "static/img/screens/v2/"


def dial():
	"""What the radio receives, on a scale from 88 to 480 MHz: broadcast FM, air band and VHF, then UHF"""
	at = lambda mhz: round((mhz - 88) / (480 - 88) * 100, 2)
	bands = "".join(f'<span class="band" style="left:{at(a)}%;width:{round(at(b) - at(a), 2)}%"></span>' for a, b in ((88, 174), (400, 480)))
	marks = '<span style="left:0;transform:none">88</span>' + "".join(f'<span style="left:{at(m)}%">{m}</span>' for m in (136, 174, 400))
	return bands + marks + '<span style="left:100%;transform:translateX(-100%)">480</span>'


def home(lang):
	t, r = TEXT[lang], "" if lang == "en" else "../"
	en = "" if lang == "en" else ' hreflang="en"'
	li = lambda keys: "\n".join(f"\t\t\t<li>{t[k]}</li>" for k in keys)
	cards = "\n".join(f'\t\t<article class="fw-card"><p class="fw-tag">{t["t_" + c]}</p><h3>{t["h_" + c]}</h3><p>{t["c_" + c]}</p></article>' for c in CARDS)
	modes = "\n".join(f'\t\t<li><b>{n}</b><span>{t["m_" + k]}</span></li>' for n, k in MODES)
	guides = "\n".join(f'\t\t<a class="tool-card" href="{r}{to}"{en}><h3>{t[k + "_t"]}</h3><p>{t[k]}</p><span class="tool-arrow" aria-hidden="true">→</span></a>'
		for to, k in GUIDES)
	faq = "\n".join(f'\t\t<details class="faq-item"{" open" if i == 0 else ""}><summary>{t[q]}</summary><p>{t[a]}</p></details>' for i, (q, a) in enumerate(FAQ))
	arrow = '<span class="tool-arrow" aria-hidden="true">→</span>'
	return f"""<main id="main">
<section class="home-hero">
	<div class="wrap hero-layout">
		<div class="hero-copy">
			<p class="hero-tag">{t["hero_tag"]}</p>
			<h1>{t["hero_h1"]}</h1>
			<p class="lead">{t["hero_lead"]}</p>
			<div class="actions">
				<a class="btn btn-primary" href="flash/index.html">{t["open_flasher"]}</a>
				<a class="btn btn-ghost" href="codeplug/index.html">{t["open_cps"]}</a>
			</div>
<p class="hero-requirements">{t["needs"]}</p>
			<div class="hero-dial" aria-hidden="true">{dial()}<span class="dial-key"><span><i></i>{t["dial_key"]}</span><span>MHz</span></span></div>
		</div>
		<figure class="hero-screens" aria-label="{e(t["shots_label"])}">
			<div class="hs-plate">
				<img class="hs-side hs-left" src="{r}{SHOTS}menu.png" alt="{e(t["alt_menu"])}" width="240" height="320" loading="lazy">
				<img class="hs-side hs-right" src="{r}{SHOTS}recordings.png" alt="{e(t["alt_rec"])}" width="240" height="320" loading="lazy">
				<img class="hs-main" fetchpriority="high" src="{r}{SHOTS}home-call.png" alt="{e(t["alt_home"])}" width="240" height="320">
			</div>
			<figcaption><span class="hs-led" aria-hidden="true"></span>{t["shots_label"]} · {t["shots_caption"]}</figcaption>
		</figure>
	</div>
</section>

<section class="wrap home-section" aria-labelledby="served-firmware">
	<div class="release-card">
		<div>
			<h2 id="served-firmware"><span class="release-dot" aria-hidden="true"></span>{t["served"]}</h2>
			<p class="release-name">sm00Z Firmware <code id="fw-version">{FW["version"]}</code></p>
		</div>
		<dl class="release-meta">
			<div><dt>{t["size"]}</dt><dd id="fw-size">{FW["size"]}</dd></div>
			<div><dt>{t["sha"]}</dt><dd><code id="fw-sha256">{FW["sha"]}</code></dd></div>
		</dl>
		<div class="release-links">
			<a class="btn" id="fw-image" href="{r}{FW["image"]}" download>{t["download"]} <span aria-hidden="true">↓</span></a>
			<button class="btn btn-quiet wn-open" type="button" data-whatsnew hidden>{t["whatsnew"]}</button>
			<div>
				<a id="fw-manifest" href="{r}{FW["manifest"]}">{t["manifest"]}</a>
			</div>
		</div>
	</div>
</section>

<section class="wrap home-section" aria-labelledby="tools-title">
	<h2 id="tools-title">{t["tools"]}</h2>
	<div class="home-tools">
		<a class="tool-card" href="flash/index.html">
			<h3>{t["t_flasher"]}</h3>
			<p>{t["p_flasher"]}</p>
			{arrow}
		</a>
		<a class="tool-card" href="codeplug/index.html">
			<h3>{t["t_cps"]}</h3>
			<p>{t["tool_cps"]}</p>
			{arrow}
		</a>
	</div>
</section>

<section class="wrap home-section" aria-labelledby="fw-title">
	<h2 id="fw-title">{t["fw"]}</h2>
	<p class="section-lead">{t["fw_lead"]}</p>
	<div class="fw-grid">
{cards}
	</div>
	<p class="fw-foot">{t["fw_foot"]}</p>
</section>

<section class="wrap home-section" aria-labelledby="update-title">
	<h2 id="update-title">{t["get"]}</h2>
	<p class="section-lead">{t["get_lead"]}</p>
	<div class="steps-grid">
		<div class="step-card">
			<p class="fw-tag">{t["t_upd"]}</p>
			<h3>{t["h_upd"]}</h3>
			<ol>
{li(UPDATE)}
			</ol>
		</div>
		<div class="step-card">
			<p class="fw-tag">{t["t_first"]}</p>
			<h3>{t["h_first"]}</h3>
			<ol>
{li(INSTALL)}
			</ol>
		</div>
		<div class="step-card step-after">
			<p class="fw-tag">{t["t_next"]}</p>
			<h3>{t["h_next"]}</h3>
			<ul>
{li(AFTER)}
			</ul>
		</div>
	</div>
</section>

<section class="wrap home-section" aria-labelledby="modes-title">
	<h2 id="modes-title">{t["modes"]}</h2>
	<ul class="mode-list">
{modes}
	</ul>
</section>

<section class="wrap home-section" aria-labelledby="guides-title" id="guides">
	<h2 id="guides-title">{t["guides"]}</h2>
	<p class="muted">{t["guides_lead"]}</p>
	<div class="home-tools home-guides">
{guides}
	</div>
	<p><a href="{r}guides/"{en}>{t["g_all"]} →</a></p>
</section>

<section class="wrap home-section" aria-labelledby="faq-title" id="faq">
	<h2 id="faq-title">{t["faq"]}</h2>
	<div class="faq-list">
{faq}
	</div>
</section>

<section class="wrap home-section home-help" aria-labelledby="codec-title">
	<div class="setup-card">
		<h2 id="codec-title">{t["codec_t"]}</h2>
		<p class="muted">{t["codec_p"]}</p>
		<p class="notice warn">{t["warn"]}</p>
	</div>
	<div class="setup-card">
		<h2>{t["help_t"]}</h2>
		<p class="muted">{t["help_p"]}</p>
		<p><a class="btn btn-primary" href="{r}guides/dm-32uv-troubleshooting/"{en}>{t["guide_btn"]}</a></p>
	</div>
	<details class="project-credits">
		<summary>{t["credits"]}</summary>
		<ul>
			<li><b>sm00Z</b>, {t["cr_sm00z"]}</li>
			<li><a href="{N2UGS}">N2UGS CPS, N2UGS Firmware</a>: {t["cr_n2ugs"]}</li>
			<li><a href="https://github.com/radiofoundry/radiofoundry">RadioFoundry</a>: {t["cr_rf"]}</li>
			<li><a href="https://github.com/tylerwatt12/Open25-DM32">Open25-DM32</a>: {t["cr_open25"]}</li>
			<li><a href="https://github.com/donttellmeimcute/DM32-nxdn-p25">NXDN-P25-DM32 (lyra XE1POC)</a>: {t["cr_lyra"]}</li>
			<li><a href="https://github.com/w2wfp/radioworks">RadioWorks (W2WFP)</a>: {t["cr_rw"]}</li>
		</ul>
		<p><a href="{r}credits/"{en}>{t["cr_all"]} →</a></p>
	</details>
</section>

</main>"""


def set_footer(s, lang, root, rel="index.html"):
	return re.sub(r'<footer class="site-footer">.*?</footer>', lambda _: footer(lang, root, os.path.dirname(rel[len(folder(lang)):] or "") + ("/" if "/" in rel[len(folder(lang)):] else "")), s, count=1, flags=re.S)


def pages():
	for lang in CODES:
		for sub in SUBS:
			rel = folder(lang) + sub + "index.html"
			s = head(read(rel), lang, sub)
			if sub == "":
				s = re.sub(r'<main id="main">.*?</main>', lambda _: home(lang), s, count=1, flags=re.S)
			write(rel, set_footer(s, lang, "../" * rel.count("/"), rel))
		rel = folder(lang) + "404.html"
		s = read(rel)
		title = html.unescape(re.search(r"<title>(.*?)</title>", s).group(1))
		write(rel, set_footer(meta(s, title, TEXT[lang]["desc_404"]), lang, "../" * rel.count("/")))


def sitemap():
	"""Only with a public address: the home, flasher and editor pages in every language"""
	if not SITE:
		return
	urls = "".join(f"  <url><loc>{SITE}{folder(c)}{sub}</loc></url>\n" for sub in SUBS for c in CODES)
	write("sitemap.xml", f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{urls}</urlset>\n')


if __name__ == "__main__":
	pages()
	sitemap()
	print(f"seo: home, flasher, editor and 404 pages in {len(CODES)} languages; firmware {FW['version']}; {SITE or 'no public address'}")
