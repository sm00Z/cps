// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The Recovery page's language and texts (texts/<language>.json, made by sm00z/texts.py from the keys rescue.*):
// the one chosen here, else in sm00Z CPS the one of the page it was opened from, else the computer's, else English.
// In the Android app it is the app's.
import { catalog } from "../../static/js/i18n.js?v=c0ea2b4cfd";
import { LANGS } from "../../static/js/langs.js?v=55311868cd";
import { inApp, appLanguage } from "../../static/js/flasher/phoneapp.js?v=fe2058ac57";
import { inCps } from "../../static/js/program.js?v=e6fda6b9c6";

export { LANGS };
const KEY = "sm00z-recovery-language", known = (l) => (Object.hasOwn(LANGS, l ?? "") ? l : null);

function wanted() {
	if (inApp) return known(appLanguage().now) || "en";
	const chosen = known(new URLSearchParams(location.search).get("lang"));
	if (chosen) return chosen;
	if (inCps) {
		const from = document.referrer ? new URL(document.referrer) : null;
		return (from?.origin === location.origin && known(from.pathname.split("/")[1])) || "en";
	}
	let kept = null;
	try { kept = known(localStorage.getItem(KEY)); } catch { /* storage blocked */ }
	return kept || navigator.languages.map((l) => known(l.toLowerCase().split("-")[0])).find(Boolean) || "en";
}

const read = (l) => fetch(new URL(`texts/${l}.json`, import.meta.url)).then((r) => { if (!r.ok) throw new Error(`texts/${l}.json: ${r.status}`); return r.json(); });
let lang = wanted(), texts;
try {
	texts = await read(lang);
} catch {	// better in English than not at all
	texts = await read(lang = "en");
}
export const LANG = lang;
document.documentElement.lang = LANG;
export const { t } = catalog(texts, LANG);

// Another language: the page is loaded again in it
export function choose(l) {
	try { localStorage.setItem(KEY, l); } catch { /* storage blocked */ }
	const to = new URL(location.href);
	to.searchParams.set("lang", l);
	location.replace(to);
}
