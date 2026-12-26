// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The RadioFoundry Authors
// Scanner fork (codeplug-settings.md, key 0x8101): the radio's own settings, set from the editor. Each is an item of a
// code and a 16-bit signed value in the units the radio's Settings menu shows. The radio takes the record when it
// changes from the one it last saw, so a setting changed on the radio stays until a codeplug with another value is
// written. In the model: general.radioSettings, { code: value } for the ones set (absent: the radio keeps its own).

export const RADIO_SETTINGS_KEY = 0x8101;

const onOff = [[1, "On"], [0, "Off"]];
const accents = [[0, "Default"], [1, "Red"], [2, "Orange"], [3, "Yellow"], [4, "Teal"], [5, "Light blue"], [6, "Purple"], [7, "Pink"]];
// group, code, label, options ([value, label]) or a number range { min, max, step, unit }, help; tx: matters only
// on a radio that transmits; feature: the firmware feature it needs (its build's feature list); wide: a value of 32 bits,
// in this code (its high half) and the next (its low half), typed in as "mhz" or "degrees". The list is checked against
// the firmware's own menus by tools/check_radio_settings.mjs
export const RADIO_SETTINGS = [
	{ group: "Sound", code: 1, label: "Key tones", options: onOff },
	{ group: "Sound", code: 10, label: "Tone volume", range: { min: 0, max: 10, step: 1 } },
	{ group: "Sound", code: 3, label: "Scan stop tone", options: onOff },
	{ group: "Sound", code: 4, label: "Emergency tone", options: onOff },
	{ group: "Sound", code: 6, label: "Message / alert tones", options: onOff },
	{ group: "Sound", code: 9, label: "Digital RX level", options: [[0, "Normal"], [-6, "-6 dB"], [-12, "-12 dB"], [-18, "-18 dB"]],
		help: "Turns decoded digital voice (DMR, P25, NXDN) down if it is louder than FM." },
	{ group: "Sound", code: 2, label: "Talk permit tone", options: onOff, tx: true },
	{ group: "Sound", code: 8, label: "Talk permit sound", options: [[0, "Default"], [1, "Chirp"], [2, "Three beeps"]], tx: true },

	{ group: "Display", code: 20, label: "Brightness", range: { min: 10, max: 100, step: 10, unit: "%" } },
	{ group: "Display", code: 21, label: "Backlight dim / off", options: [[5, "5 s / 20 s"], [10, "10 s / 40 s"], [30, "30 s / 2 min"],
		[60, "1 min / 4 min"], [120, "2 min / 8 min"], [-10, "10 s / dim only"], [-30, "30 s / dim only"], [-60, "1 min / dim only"],
		[-120, "2 min / dim only"], [0, "Never"]] },
	{ group: "Display", code: 22, label: "Theme", options: [[0, "Dark"], [1, "Light"], [2, "High contrast"]], help: "Mode, when it is set too, decides between dark and light." },
	{ group: "Display", code: 23, label: "Highlight color", options: accents },
	{ group: "Display", code: 24, label: "Filled status bar", options: onOff },
	{ group: "Display", code: 30, label: "Home text color", options: accents },
	{ group: "Display", code: 25, label: "Large text", options: onOff },
	{ group: "Display", code: 26, label: "Hint row", options: onOff },
	{ group: "Display", code: 27, label: "Talkgroup name first", options: onOff, help: "Home's talk line shows the talkgroup's name before its number." },
	{ group: "Display", code: 29, label: "Zone name on Home", options: onOff },
	{ group: "Display", code: 32, label: "Channel number while scanning", options: onOff },
	{ group: "Display", code: 31, label: "Hide second watch pane", options: onOff, feature: "DUAL_WATCH" },
	{ group: "Display", code: 28, label: "Status LEDs", options: [[0, "Default"], [1, "Amber while scanning"], [2, "Off"]] },

	{ group: "Display", code: 33, label: "Language", options: [[0x656E, "English"], [0x6573, "Espa\u00F1ol"], [0x6974, "Italiano"], [0x6672, "Fran\u00E7ais"]] },

	{ group: "Listening", code: 40, label: "Default squelch", range: { min: 0, max: 9, step: 1 } },
	{ group: "Listening", code: 43, label: "Monitor by default", options: onOff, help: "Digital channels play every talkgroup, NAC and color code heard, not only their own." },
	{ group: "Listening", code: 48, label: "Record calls", options: [[0, "All"], [1, "Priority only"], [3, "Manual"], [2, "Off"]], feature: "CALL_RECORD",
		help: "Manual records the talkgroups chosen on the What to record page, and emergencies." },
	{ group: "Listening", code: 44, label: "Show talker alias", options: onOff },
	{ group: "Listening", code: 41, label: "VFO step", options: [[0, "Auto"], [250, "2.5 kHz"], [500, "5 kHz"], [625, "6.25 kHz"], [833, "8.33 kHz"],
		[1000, "10 kHz"], [1250, "12.5 kHz"], [2000, "20 kHz"], [2500, "25 kHz"], [5000, "50 kHz"], [10000, "100 kHz"]] },
	{ group: "Listening", code: 42, label: "FM broadcast step", options: [[200, "200 kHz"], [100, "100 kHz"]] },
	{ group: "Listening", code: 45, label: "Dual watch delay", options: [[500, "0.5 s"], [1000, "1 s"], [1500, "1.5 s"], [2000, "2 s"], [3000, "3 s"], [5000, "5 s"]], feature: "DUAL_WATCH" },
	{ group: "Listening", code: 90, label: "Receive past the band table", options: onOff, help: "Receive only, sensitivity not rated outside the radio's bands." },
	{ group: "Listening", code: 94, label: "APRS region", options: [[0, "North America (144.39)"], [1, "Europe (144.80)"], [2, "Australia (145.175)"], [3, "New Zealand (144.575)"], [4, "Japan (144.66)"], [5, "China (144.64)"], [7, "Brazil (145.57)"]],
		help: "The frequency APRS is heard on." },
	{ group: "Listening", code: 91, label: "DMR roaming: look for sites", options: [[1, "Synced"], [2, "Per site"], [0, "Off"]],
		help: "For DMR repeaters in a roaming zone. P25 systems find their sites by themselves." },
	{ group: "Listening", code: 92, label: "DMR roaming: beacon every", options: [[0, "None"], [10, "10 s"], [15, "15 s"], [20, "20 s"], [30, "30 s"], [60, "60 s"], [120, "2 min"], [300, "5 min"], [600, "10 min"]],
		help: "Must match the repeaters." },
	{ group: "Listening", code: 93, label: "DMR roaming: beacon length", options: [1, 2, 3, 4, 5, 6, 8, 10].map((n) => [n, `${n} s`]), help: "Must match the repeaters." },
	{ group: "Listening", code: 46, label: "Reply window", range: { min: 0, max: 30, step: 1, unit: " s" }, tx: true },
	{ group: "Listening", code: 47, label: "TX timeout", options: [[0, "Off"], [30, "30 s"], [60, "1 min"], [120, "2 min"], [180, "3 min"], [300, "5 min"], [600, "10 min"]], tx: true },

	{ group: "Scanning", code: 50, label: "Empty-channel dwell", options: [[25, "25 ms"], [50, "50 ms"], [75, "75 ms"], [100, "100 ms"], [150, "150 ms"], [250, "250 ms"], [500, "500 ms"]],
		help: "How long a zone scan stays on a quiet channel." },
	{ group: "Scanning", code: 51, label: "Resume after call", options: [[0, "0 s"], [500, "0.5 s"], [1000, "1 s"], [2000, "2 s"], [3000, "3 s"], [5000, "5 s"], [10000, "10 s"]] },

	{ group: "Scanning", code: 52, label: "VFO scan from", wide: "mhz", help: "MHz. A VFO scan stays between these two frequencies when both are in the VFO\u2019s band. 0: the whole band." },
	{ group: "Scanning", code: 54, label: "VFO scan to", wide: "mhz", help: "MHz. 0: the whole band." },

	{ group: "Power", code: 60, label: "Battery saver", options: onOff },
	{ group: "Power", code: 61, label: "Auto power off", options: [[0, "Off"], [30, "30 min"], [60, "1 h"], [120, "2 h"]] },
	{ group: "Power", code: 62, label: "Low battery warning", range: { min: 5, max: 30, step: 5, unit: "%" } },

	{ group: "Keys", code: 72, label: "Long press time", range: { min: 400, max: 1200, step: 100, unit: " ms" }, help: "How long a key is held for its Hold function." },
	{ group: "Keys", code: 73, label: "Key repeat", range: { min: 60, max: 300, step: 20, unit: " ms" }, help: "How fast Up and Down step while held." },

	{ group: "Location", code: 80, label: "GPS", options: onOff },
	{ group: "Location", code: 82, label: "Position source", options: [[0, "Auto"], [1, "GPS"], [2, "Computer"], [3, "Fixed"]],
		help: "Fixed uses the latitude and longitude below." },
	{ group: "Location", code: 83, label: "Fixed latitude", wide: "degrees", max: 90, help: "Degrees, north positive: 39.7392" },
	{ group: "Location", code: 85, label: "Fixed longitude", wide: "degrees", max: 180, help: "Degrees, west negative: -104.9903" },
	{ group: "Location", code: 81, label: "Position format", options: [[0, "Degrees"], [1, "Deg min sec"], [2, "Grid"], [3, "UTM"]] },
];

// The page's key for an option's label (sm00z/texts/en.json holds the English; tools/check_radio_settings.mjs compares);
// null for a number with its unit, a language's own name and a grid's, which stay as they are
export const optionKey = (label) => (/^-?[\d.]+ (s|min|h|ms|dB|kHz)( \/ \d+ (s|min))?$|^(GPS|UTM|English|Espa\u00F1ol|Italiano|Fran\u00E7ais)$/.test(label) ? null
	: `editor.rset.opt.${label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}`);

const byCode = new Map(RADIO_SETTINGS.map((s) => [s.code, s]));

// A 32-bit setting's halves in the model's map, each signed as every item is; null when it isn't set
export const wideOf = (map, code) => (map?.[code] == null || map[code + 1] == null ? null : (map[code] << 16) | (map[code + 1] & 0xFFFF));
export const wideParts = (code, v) => ({ [code]: v >> 16, [code + 1]: (v << 16) >> 16 });
const WIDE_SCALE = { mhz: 1e6, degrees: 1e7 };
export const wideText = (s, v) => (v == null ? "" : String(v / WIDE_SCALE[s.wide]));
// What was typed: { value } (null when empty) or { error }
export function wideParse(s, text) {
	const typed = text.trim().replace(",", ".");
	if (typed === "") return { value: null };
	const n = /^[-+]?\d+(\.\d*)?$/.test(typed) ? Number(typed) : NaN;
	if (Number.isNaN(n)) return { error: "number" };
	if (s.wide === "mhz") return n === 0 || (n >= 18 && n <= 1000) ? { value: Math.round(n * 1e6) } : { error: "mhz" };
	return Math.abs(n) <= s.max ? { value: Math.round(n * 1e7) } : { error: "range" };
}

export function decodeRadioSettings(v) {
	const out = {};
	if (!v) return out;
	for (let o = 0; o + 3 <= v.length; o += 3) {
		const code = v[o];
		let value = v[o + 1] | (v[o + 2] << 8);
		if (value & 0x8000) value -= 0x10000;
		out[code] = value;
	}
	return out;
}

// The record's bytes, null when nothing is set. Codes the editor doesn't know (a newer one's) are kept
export function radioSettingsBytes(map) {
	const items = Object.entries(map ?? {}).filter(([, v]) => v != null && Number.isInteger(v)).map(([c, v]) => [Number(c), v]).sort((a, b) => a[0] - b[0]);
	if (!items.length) return null;
	const out = new Uint8Array(3 * items.length);
	items.forEach(([c, v], i) => {
		out[3 * i] = c & 0xFF;
		out[3 * i + 1] = v & 0xFF;
		out[3 * i + 2] = (v >> 8) & 0xFF;
	});
	return out;
}

export const radioSettingOf = (code) => byCode.get(code) ?? null;

// Scanner fork (codeplug-settings.md, key 0x8102): the P25 trunking priority timings, 3 x u16 little endian ms: the
// hold window, the look-back interval (0xFFFF: never), the look length; 0 a default. In the model:
// general.prioTiming, { windowMs, checkMs, lookMs } or null (absent: the radio's defaults)
export const PRIO_TIMING_KEY = 0x8102;
export function decodePrioTiming(b) {
	if (!b || b.length < 6) return null;
	const u = (o) => b[o] | (b[o + 1] << 8);
	return { windowMs: u(0), checkMs: u(2), lookMs: u(4) };
}
export function prioTimingBytes(t) {
	if (!t || !(t.windowMs || t.checkMs || t.lookMs)) return null;
	const out = new Uint8Array(6);
	[t.windowMs, t.checkMs, t.lookMs].forEach((v, i) => { const x = Math.max(0, Math.min(0xFFFF, v | 0)); out[2 * i] = x & 0xFF; out[2 * i + 1] = x >> 8; });
	return out;
}

// sm00Z (codeplug-settings.md, key 0x8103): the P25 sites: byte 0 whether the radio remembers the ones it heard, byte 1
// zone following (0 off, 1 at power-on, 2 driving too). In the model: general.p25Sites, { remember, follow } or null
// (absent: the radio's defaults, 1 and 1). Bytes past these are kept
export const P25_SITES_KEY = 0x8103;
export function decodeP25Sites(b) {
	if (!b || !b.length) return null;
	return { remember: b[0] ? 1 : 0, follow: b.length > 1 && b[1] <= 2 ? b[1] : 1 };
}
export function p25SitesBytes(v, prev = null) {
	if (!v) return null;
	const out = new Uint8Array(Math.max(2, prev?.length ?? 0));
	if (prev) out.set(prev);
	out[0] = v.remember ? 1 : 0;
	out[1] = v.follow;
	return out;
}
