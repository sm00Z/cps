// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The editor offers what the radio does, no more and no less: its settings pages and its buttons compared with the
// firmware's own menus, which sm00z/menu-settings.py of the firmware repository (beside this one) reads from the source.
// The table of settings in the firmware's docs/sm00z/guide.md is compared too; --guide writes it.
//     node tools/check_radio_settings.mjs [--list] [--guide]
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { RADIO_SETTINGS, optionKey, wideOf, wideParts, wideParse, wideText, radioSettingsBytes, decodeRadioSettings } from "../static/js/codeplug/radiosettings.js";
import { LACKS, runs } from "../static/js/codeplug/radiofeatures.js";
import { KEY_FNS, KEY_FN_RETIRED, KEY_FN_PRESS_ONLY, KEY_FN_HOLD_ONLY, KEY_FN_NOT_HERE } from "../static/js/codeplug/records.js";

const root = new URL("..", import.meta.url).pathname;
// (CONFIG_TRACE_LOG and the others: what only a build of one's own has is compared too)
const fw = JSON.parse(execFileSync("python3", [`${root}../firmware/sm00z/menu-settings.py`, "CONFIG_TRACE_LOG=y", "CONFIG_SATELLITES=y", "CONFIG_SSTV=y"], { maxBuffer: 1 << 26 }).toString());
let failed = 0;
const check = (what, ok, more = "") => {
	if (!ok) failed++, console.log(`FAIL ${what}${more ? ": " + more : ""}`);
};

// Settings the editor has under a key of their own, not in the radio settings record: the row's id on its page
const OWN = {
	UI_SET_CALL_END_TONE: "callEndTone", UI_SET_BATTERY_TONE: "batteryTone", UI_SET_W2_STYLE: "displayStyle", UI_SET_AUTO_LOCK_S: "autoLock",
	UI_SET_UPDOWN_HOME: "updownHome", UI_SET_W2_EQ_RX: "eqRx", UI_SET_W2_RX_SENS: "rxSens",
};
// Settings the editor leaves out, and why
const TX = "only a radio that transmits uses it";
const OUT = {
	UI_SET_TALK_PERMIT: TX, UI_SET_PERMIT_STYLE: TX, UI_SET_TOT_WARN_TONE: TX, UI_SET_TX_DENY_TONE: TX, UI_SET_ROGER_BEEP: TX, UI_SET_FM_ROGER_MDC_ID: TX,
	UI_SET_MDC_TX: TX, UI_SET_MDC_LEVEL: TX, UI_SET_DMR_ROGER: TX, UI_SET_TOT_S: TX, UI_SET_DUAL_TALK_BACK: TX,
	UI_SET_W2_MIC_SENS: TX, UI_SET_MIC_GAIN: TX, UI_SET_MIC_AGC: TX, UI_SET_NOISE_REDUCTION: TX, UI_SET_W2_EQ_TX: TX, UI_SET_PTT_LOCKED: TX,
	UI_SET_POS_SEND_S: TX, UI_SET_POS_REPLY: TX, UI_SET_POS_DMR_CALLS: TX, UI_SET_HOTSPOT_AUTO: TX, UI_SET_CHECK_REPLY: TX, UI_SET_ALERT_ANSWER: TX,
	UI_SET_PRIVACY_TYPE: "no decryption in the build", UI_SET_PRIVACY_KEY: "no decryption in the build",
	UI_SET_VOICE_PROMPTS: "not in the build", UI_SET_VOLUME: "the knob sets it", UI_SET_KNOB_WHEN_LOCKED: "the radio can't read its knob",
	UI_SET_REF_TRIM: "one radio's own calibration: a codeplug written to another would spoil that one",
};
// In the record but in no menu table: set on pages of their own on the radio
const PAGES = ["UI_SET_LANGUAGE", "UI_SET_VFO_SCAN_LOW", "UI_SET_VFO_SCAN_HIGH", "UI_SET_POS_FIXED_LAT", "UI_SET_POS_FIXED_LON", "APRS_REGION", "APRS_MUTE", "APRS_FREQ"];

// The alerts' built-in sounds, played here as the radio plays them (core/radio/alert_sound.c)
const { BUILT_IN, SOUND } = await import(`${root}static/js/codeplug/alertsounds.js`);
const snd = readFileSync(`${root}../firmware/core/radio/alert_sound.c`, "utf8");
for (const [name, n] of Object.entries(SOUND).filter(([, n]) => BUILT_IN[n])) {
	const text = new RegExp(`\\[ALERT_SND_${name.toUpperCase()} - [^=]*= STEPS\\(([^)]*)\\)`).exec(snd)?.[1] ?? "";
	const steps = [...text.matchAll(/\{ (\d+), (\d+) \}/g)].map((x) => [Number(x[1]), Number(x[2])]);
	check(`the alert sound ${name} is the radio's`, JSON.stringify(steps) === JSON.stringify(BUILT_IN[n]));
}

// What the editor offers with no radio connected: the features of the sm00Z firmware it carries
const { SM00Z_FEATURES } = await import(`${root}static/js/editor/firmwarefeatures.js`);
const manifests = readdirSync(`${root}firmware/dm32`).filter((f) => /^sm00z-.*\.json$/.test(f));
check("the editor offers what its sm00Z firmware has", manifests.length === 1 && JSON.parse(readFileSync(`${root}firmware/dm32/${manifests[0]}`, "utf8")).features === SM00Z_FEATURES);

const ours = new Map(RADIO_SETTINGS.filter((s) => !s.tx).map((s) => [fw.codes[s.code]?.id, s]));
const app = readFileSync(`${root}static/js/editor/app.js`, "utf8");
// What the radio says it has (VERSION's features=, core/hostlink/build_info.c). With a radio connected the editor shows only
// that, so every feature the editor asks for by name has to be in it, or its settings are there without a radio and gone with one
const told = new Set([...readFileSync(`${root}../firmware/core/hostlink/build_info.c`, "utf8").matchAll(/"([A-Z0-9_,]+)"/g)].flatMap((m) => m[1].split(",")).filter(Boolean).concat(LACKS));
const pages = ["editor", "codeplug"].flatMap((d) => readdirSync(`${root}static/js/${d}`).filter((f) => f.endsWith(".js") && f !== "firmwarefeatures.js").map((f) => readFileSync(`${root}static/js/${d}/${f}`, "utf8"))).join("\n");
const asked = [...SM00Z_FEATURES.split(","), "TRACE_LOG", "SATELLITES", "SSTV"].filter((f) => pages.includes(`"${f}"`));
check(`the radio tells every feature the editor asks for (${asked.length})`, asked.length > 10 && asked.every((f) => told.has(f)), asked.filter((f) => !told.has(f)).join(" "));

for (const s of RADIO_SETTINGS) check(`"${s.label}": the firmware takes code ${s.code}`, fw.codes[s.code] && fw.codes[s.code].wide === !!s.wide);
const menu = new Map();
for (const s of fw.settings) if (s.id.startsWith("UI_SET_") && !s.id.startsWith("UI_SET_KEY_FIRST")) menu.set(s.id, s);
for (const [id, s] of menu) {
	const e = ours.get(id);
	if (OUT[id]) {
		check(`${id} is left out`, !e);
		continue;
	}
	if (OWN[id]) {
		check(`${id} has its own row`, new RegExp(`"g-${OWN[id]}": "r[A-Z]`).test(app));
		continue;
	}
	check(`"${s.label}" (${id}) can be set in the editor`, !!e);
	if (!e) continue;
	if (s.range) check(`"${s.label}": the same range`, e.range && [e.range.min, e.range.max, e.range.step].join() === s.range.join(), JSON.stringify(e.range) + " / " + s.range);
	else {
		const set = (o) => o.map(([v]) => v).sort((a, b) => a - b).join();
		check(`"${s.label}": the same choices`, e.options && set(e.options) === set(s.options), `${set(e.options ?? [])} / ${set(s.options)}`);
	}
}
for (const [id, s] of ours) check(`"${s.label}" is on the radio`, menu.has(id) || PAGES.includes(id), id);
for (const id of PAGES) check(`${id} can be set in the editor`, ours.has(id));
const lang = ours.get("UI_SET_LANGUAGE")?.options.map(([v]) => String.fromCharCode(v >> 8, v & 255)).join();
check("the languages in the build", lang === fw.languages.join(), `${lang} / ${fw.languages}`);

// The buttons: every function on every kind of key
const strings = JSON.parse(readFileSync(`${root}codeplug/index.html`, "utf8").match(/<script type="application\/json" id="i18n">([\s\S]*?)<\/script>/)[1]);
const offered = (fn, hold, home) => !KEY_FN_RETIRED.includes(fn) && !KEY_FN_NOT_HERE.includes(fn) && !(hold && KEY_FN_PRESS_ONLY.includes(fn)) &&
	!(!hold && KEY_FN_HOLD_ONLY.includes(fn)) && !(home && KEY_FN_PRESS_ONLY.includes(fn));
const same = (a, b) => a.toLowerCase().replace(/^prev /, "previous ") === b.toLowerCase();
for (let fn = 0; fn < KEY_FNS.length; fn++) {
	const k = fw.keys.find((x) => x.fn === fn);
	for (const [name, hold, home] of [["press", false, false], ["hold", true, false], ["homePress", false, true], ["homeHold", true, true]])
		check(`${KEY_FNS[fn]} (${name}): offered as on the radio`, offered(fn, hold, home) === !!k?.[name]);
	const text = strings[`editor.w2.fn.${KEY_FNS[fn]}`];
	if (k?.press || k?.hold) check(`${KEY_FNS[fn]} is named as on the radio`, text && (same(k.label, text) || (fn === 7 && text === "Scan on/off")), `${text} / ${k.label}`);
}
check("no function of the firmware is unknown here", fw.keys.every((k) => k.fn < KEY_FNS.length));

// The values of 32 bits
for (const [code, text, want] of [[52, "151.25", 151250000], [54, "480", 480000000], [83, "39.7392", 397392000], [85, "-104.9903", -1049903000], [83, "0", 0]]) {
	const s = RADIO_SETTINGS.find((x) => x.code === code), r = wideParse(s, text);
	const back = decodeRadioSettings(radioSettingsBytes(wideParts(code, r.value)));
	check(`${s.label} ${text}`, r.value === want && wideOf(back, code) === want && Number(wideText(s, want)) === Number(text), JSON.stringify(r));
}
check("a wrong number is refused", wideParse({ wide: "degrees", max: 90 }, "91").error && wideParse({ wide: "mhz" }, "5000").error && wideParse({ wide: "mhz" }, "x").error);

// The guide's table: every setting on the Radio pages, those with a key of their own included
const PAGE = { Sound: "Sound", Display: "Display", Keys: "Buttons & keys", Listening: "Listening", Alerts: "Alerts", Scanning: "Scanning", Power: "Power", Location: "Location & clock" };
const MORE = {
	Sound: [["Speaker EQ", "Flat, Clear voice, Bright, Bass boost, Warm, Low cut (digital voice only)"], ["Call end tone", "On, Off"], ["Battery warning tone", "On, Off"]],
	Display: [["Display style", "Standard, Tactical, Modern, WaveX, and what it shows"], ["Mode", "Bright, Dark"], ["Home screen layout", "Standard, Simple"], ["Night mode", "Red or green, and how bright"]],
	Keys: [["SK1, SK2, P1, P2", "Press and hold (see above)"], ["Up/Down on Home", "Channel, Zone, Pick talk group"], ["Auto key lock", "Off, 30 s, 1 min, 5 min"]],
	Listening: [["Zone following", "Off, At power-on, While driving"], ["Remember P25 sites", "On, Off"], ["VFO auto-detect at power up", "On, Off"], ["Receive sensitivity", "Normal, Medium, Low, Local"]],
	Scanning: [["Scan display", "Still, or each channel"]],
	Location: [["Clock time zone", "Automatic, or a fixed offset"]],
};
const values = (s) => (s.code === 9 ? "Normal, Auto up, Auto level, or +12 to -18 dB" : s.code === 96 ? "MHz, 0 for the region\u2019s" : s.wide === "mhz" ? "MHz, 0 for the whole band" : s.wide ? "Degrees" : s.range ? `${s.range.min} to ${s.range.max}${s.range.unit ?? ""}`
	: s.options[1][1] === "Red" ? `Default, or one of ${s.options.length - 1} colors` : s.options.at(-1)[1] === "My sound 3" ? "Standard, Off, 6 others, or 3 of your own"
	: s.options[0][1] === "Until closed" ? `Until closed, ${s.options[1][1]} to ${s.options.at(-2)[1]}, Off` : s.options.length > 6 ? `${s.options[0][1]} to ${s.options.at(-1)[1]}` : s.options.map(([, l]) => l).join(", "));
const table = Object.entries(PAGE).map(([g, page]) => [`**${page}**`, "", "| Setting | Choices |", "|---|---|",
	...(MORE[g] ?? []).map(([a, b]) => `| ${a} | ${b} |`),
	...RADIO_SETTINGS.filter((s) => s.group === g && !s.tx && runs(SM00Z_FEATURES, s.feature)).map((s) => `| ${s.label} | ${values(s)} |`)].join("\n")).join("\n\n");
// the page shows the texts of sm00z/texts/en.json, not the table's: the same English in both
const en = JSON.parse(readFileSync(`${root}sm00z/texts/en.json`, "utf8")), worded = (key, text) => check(`${key} in sm00z/texts/en.json`, en[key] === text, `"${en[key]}", the table has "${text}"`);
for (const s of RADIO_SETTINGS.filter((s) => !s.tx)) {
	worded(`editor.rset.${s.text ?? s.code}`, s.label);
	if (s.help) worded(`editor.rset.${s.text ?? s.code}_help`, s.help);
	for (const [, label] of s.options ?? []) if (optionKey(label)) worded(optionKey(label), label);
}
const guide = `${root}../firmware/docs/sm00z/guide.md`, text = readFileSync(guide, "utf8");
const now = text.replace(/(<!-- settings:[^\n]*-->\n)[\s\S]*?(<!-- \/settings -->)/, (_, a, b) => `${a}\n${table}\n\n${b}`);
if (process.argv.includes("--guide")) writeFileSync(guide, now);
else check("the guide's table of settings (--guide writes it)", now === text);

if (process.argv.includes("--list")) for (const [id, why] of Object.entries(OUT)) if (menu.has(id)) console.log(`not in the editor: ${menu.get(id).label} (${why})`);
console.log(failed ? `${failed} failed` : `all passed: ${menu.size} settings of the radio's menus and ${fw.keys.length} button functions compared`);
process.exit(failed ? 1 : 0);
