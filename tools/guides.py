#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 N2UGS
# Copyright (c) 2026 The sm00Z Authors
"""The guides, the firmware comparison, the changelog and the frame of the credits page: static English pages in the site's
own header, footer and docs layout, each with its title, description, sharing card and schema.org data. The page text
lives in tools/guides_content.py; the credits' text lives in credits/index.html itself, between <main id="main"> and
</main>, and is kept. The guides sm00z-* are made in the firmware repository and aren't touched. Idempotent; run after
tools/seo.py:

    python3 tools/guides.py
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import guides_content as C  # noqa: E402
import seo  # noqa: E402
from seo import e  # noqa: E402

ROOT = seo.ROOT
MODIFIED, MODIFIED_TEXT = "2026-12-24", "December 24, 2026"
PROJECT = {"@type": "Organization", "name": "The sm00Z Project"}
BYLINE = {"sm00z": "By the sm00Z Project", "n2ugs": f'From <a href="{seo.N2UGS}">N2UGS\'s guide</a>, changed for sm00Z by the sm00Z Project'}


def shell():
	"""The 404 page's head and header, made into a template (it carries the current CSS and script versions)"""
	with open(os.path.join(ROOT, "404.html"), encoding="utf-8") as f:
		s = f.read()
	head = s[:s.index('<main id="main">')]
	foot = s[s.index("</main>"):]
	head = head.replace('<meta name="robots" content="noindex">\n', "")
	head = re.sub(r'<details class="lang-switch">.*?</details>\s*', "", head, flags=re.S)
	head = head.replace('class="page-404"', 'class="page-guide"')
	if "station.css" not in head:  # the home page's look (the 404 page is plainer)
		head = re.sub(r'(<link rel="stylesheet" href="static/css/site.css[^"]*">)', r'\1\n<link rel="stylesheet" href="static/css/station.css?v=0000000000">', head, count=1)
	return head, foot


def rooted(s, root):
	# relative links of the shell (static/..., index.html, flash/...) become relative to the page's own folder
	return re.sub(r'(href|src)="(?!https?:|#|mailto:|/|data:)([^"]*)"', lambda m: f'{m.group(1)}="{root}{m.group(2)}"', s)


def ld(p):
	"""schema.org; addresses only when the site has a public one (seo.SITE)"""
	at = lambda slug: {"url": f"{seo.SITE}{slug}/"} if seo.SITE else {}
	if p.get("kind") == "hub":
		g = [{"@type": "CollectionPage", "name": p["h1"], "description": p["desc"], **at(p["slug"]), "dateModified": MODIFIED,
			"hasPart": [{"@type": "TechArticle", "name": q["h1"], **at(q["slug"])} for q in C.PAGES if q["slug"].startswith("guides/")]}]
	else:
		art = {"@type": "TechArticle", "headline": p["h1"][:110], "description": p["desc"], **at(p["slug"]), "inLanguage": "en",
			"dateModified": MODIFIED, "author": PROJECT, "about": [{"@type": "Thing", "name": "Baofeng DM-32UV"}]}
		if p["by"] == "n2ugs":
			art["isBasedOn"] = {"@type": "CreativeWork", "name": "N2UGS CPS guides", "author": {"@type": "Person", "name": "N2UGS"}, "url": seo.N2UGS}
		if p.get("proficiency"):
			art["proficiencyLevel"] = p["proficiency"]
		g = [art]
	if p.get("faq"):
		g.append({"@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": q,
			"acceptedAnswer": {"@type": "Answer", "text": re.sub(r"<[^>]+>", "", a)}} for q, a in p["faq"]]})
	return json.dumps({"@context": "https://schema.org", "@graph": g}, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")


def toc(body):
	items = re.findall(r'<h([23]) id="([^"]+)">(.*?)</h\1>', body)
	if len(items) < 3:
		return ""
	li = "".join(f'<li class="l{lvl}"><a href="#{i}">{re.sub("<[^>]+>", "", t)}</a></li>' for lvl, i, t in items)
	return f'<nav class="doc-toc" aria-label="On this page"><p class="eyebrow">On this page</p><ul>{li}</ul></nav>'


def side(current, root):
	link = lambda to, name: f'<li><a href="{root}{to}">{name}</a></li>'
	own = link("guides/sm00z-manual/", "sm00Z Manual") + link("guides/sm00z-upgrade/", "Install and update") + link("guides/sm00z-guide/", "Using sm00Z") + link("guides/sm00z-features/", "Every feature")
	groups = [("Guides", [q for q in C.PAGES if q["slug"].startswith("guides")]),
		("More", [q for q in C.PAGES if not q["slug"].startswith("guides")])]
	out = []
	for name, items in groups:
		li = "".join(f'<li><a href="{root}{q["slug"]}/"{" aria-current=\"page\"" if q["slug"] == current else ""}>{e(q["nav"])}</a></li>' for q in items)
		if name == "Guides":  # the sm00Z guides, made elsewhere, after "All guides"
			li = li.replace("</li>", "</li>" + own, 1)
		out.append(f'<p class="eyebrow">{name}</p><ul>{li}</ul>')
	tools = f'<p class="eyebrow">Tools</p><ul><li><a href="{root}flash/">Flasher</a></li><li><a href="{root}codeplug/">Codeplug editor</a></li></ul>'
	return '<nav class="doc-side" aria-label="Guides">' + "".join(out) + tools + "</nav>"


def faq_html(p):
	if not p.get("faq"):
		return ""
	qs = "".join(f'<details class="faq-item"{" open" if i == 0 else ""}><summary>{e(q)}</summary><p>{a}</p></details>' for i, (q, a) in enumerate(p["faq"]))
	return f'<h2 id="faq">Questions</h2><div class="faq-list">{qs}</div>'


def related(p, root):
	rel = [q for q in C.PAGES if q["slug"] in p.get("related", [])]
	if not rel:
		return ""
	cards = "".join(f'<a class="card guide-card" href="{root}{q["slug"]}/"><h3>{e(q["nav"])}</h3><p class="small muted">{e(q["desc"])}</p></a>' for q in rel)
	return f'<h2 id="related">Related guides</h2><div class="cards">{cards}</div>'


STYLE = """<style>
.page-guide .doc-layout > * { min-width: 0; }
.page-guide .prose img { image-rendering: auto; max-width: 100%; height: auto; border-radius: 10px; border: 1px solid var(--border); }
.page-guide figure { margin: var(--space-4) 0 var(--space-5); }
.page-guide figcaption { font-size: var(--text-sm); color: var(--muted); margin-top: var(--space-2); }
.page-guide .prose table { width: 100%; border-collapse: collapse; margin: var(--space-4) 0; display: block; overflow-x: auto; }
.page-guide .prose th, .page-guide .prose td { border: 1px solid var(--border); padding: 0.5rem 0.65rem; text-align: left; vertical-align: top; }
.page-guide .prose thead th { background: var(--surface-2, var(--code-bg)); position: sticky; top: 0; }
.page-guide .prose tr.us td { background: var(--accent-soft); }
.page-guide .byline { font-size: var(--text-sm); color: var(--muted); margin: var(--space-2) 0 var(--space-4); }
.page-guide .tldr { background: var(--accent-soft); border-left: 4px solid var(--accent); border-radius: var(--radius-sm); padding: var(--space-3) var(--space-4); margin: var(--space-4) 0; }
.page-guide .tldr > :last-child { margin-bottom: 0; }
.page-guide .guide-card { text-decoration: none; color: inherit; display: block; }
.page-guide .guide-card:hover { border-color: var(--accent); }
.page-guide .doc-side .eyebrow { margin-top: var(--space-4); }
.page-guide .doc-side .eyebrow:first-child { margin-top: 0; }
@media (max-width: 760px) { .page-guide .doc-side { display: none; } }
.page-guide kbd { font: inherit; font-size: 0.85em; padding: 0.05em 0.4em; border: 1px solid var(--border); border-bottom-width: 2px; border-radius: 4px; background: var(--code-bg); }
.page-guide ol.steps-big > li { margin-bottom: var(--space-3); }
</style>"""


def build(p, head, foot):
	root = "../" * (p["slug"].count("/") + 1)
	path = os.path.join(ROOT, p["slug"], "index.html")
	h = seo.meta(rooted(head, root), p["title"], p["desc"])
	h = h.replace('<meta property="og:type" content="website">', '<meta property="og:type" content="article">')
	base = seo.SITE or root
	only = f'<link rel="canonical" href="{seo.SITE}{p["slug"]}/">\n<meta property="og:url" content="{seo.SITE}{p["slug"]}/">\n' if seo.SITE else ""
	block = f"""{only}<meta property="og:image" content="{base}{seo.CARD}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="author" content="The sm00Z Project">
<script type="application/ld+json">{ld(p)}</script>
{STYLE}
"""
	h = h.replace('<meta name="generator"', block + '<meta name="generator"', 1)
	h = h.replace('data-root=""', f'data-root="{root}"').replace('data-home=""', f'data-home="{root}"')
	h = h.replace('class="nav-guides" href', 'class="nav-guides" aria-current="page" href', 1)
	if p.get("keep"):  # the text is written in the page itself
		main = f'<main id="main">\n<!-- {p["keep"]} -->\n'
		if os.path.exists(path):
			with open(path, encoding="utf-8") as fh:
				main = re.search(r'<main id="main">.*?(?=</main>)', fh.read(), re.S).group(0)
	else:
		body = p["body"].replace("{root}", root)
		crumb = f'<p class="small muted"><a href="{root}">Home</a>' + (f' › <a href="{root}guides/">Guides</a>' if p["slug"].startswith("guides/") else "") + f' › {e(p["crumb"])}</p>'
		main = f"""<main id="main">
<div class="wrap doc-layout">
{side(p["slug"], root)}
<article class="prose">
{crumb}
<h1>{e(p["h1"])}</h1>
<p class="byline">{BYLINE[p["by"]]} · Updated <time datetime="{MODIFIED}">{MODIFIED_TEXT}</time>{(" · " + p["read"] + " read") if p.get("read") else ""}</p>
{body}
{faq_html(p)}
{related(p, root)}
</article>
{toc(body + ('<h2 id="faq">Questions</h2>' if p.get("faq") else ""))}
</div>
"""
	os.makedirs(os.path.dirname(path), exist_ok=True)
	with open(path, "w", encoding="utf-8", newline="\n") as fh:
		fh.write(h + main + rooted(foot, root))
	return path


def main():
	head, foot = shell()
	for p in C.PAGES:
		print("wrote", os.path.relpath(build(p, head, foot), ROOT), "·", len(re.sub(r"<[^>]+>", " ", p["body"]).split()), "words")


if __name__ == "__main__":
	main()
