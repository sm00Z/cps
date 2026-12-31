// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// check_missing.mjs <codeplug.bin> [...]: what a firmware without a feature can't use (static/js/codeplug/missing.js): with
// each feature gone, and with random sets of them, exactly that leaves the image and nothing else changes
import { readFileSync } from "node:fs";
import { decode, encode } from "../static/js/codeplug/model.js";
import { CodeplugImage } from "../static/js/codeplug/image.js";
import { missingParts, withoutMissing, channelNeeds } from "../static/js/codeplug/missing.js";
import { SM00Z_FEATURES } from "../static/js/editor/firmwarefeatures.js";

const ALL = [...new Set([...SM00Z_FEATURES.split(","), "M17", "DSTAR", "YSF", "NXDN_SCRAMBLER", "SATELLITES", "SSTV"])];
const WANTED = ["DMR", "DMR_TRUNK", "P25", "P25_TRUNK", "NXDN", "AM_RX", "M17", "DSTAR", "YSF", "NXDN_SCRAMBLER", "BCAST_FM", "FIRE_TONES", "DTMF_PAGES", "FIRE_VOICE", "DTMF_VOICE", "TONE_LEARN", "MDC1200", "APRS",
	"PAGERS_OWN", "WEATHER", "TEN_CODES", "ALERTS", "SCAN_ZONES", "SATELLITES"];
let seed = 7, checks = 0, failed = 0;
const rnd = () => (seed = seed * 1103515245 + 12345 & 0x7FFFFFFF) / 0x7FFFFFFF;
const ok = (what, v, more = "") => { checks++; if (!v) { failed++; if (failed < 20) console.log("FAIL", what, more); } };
const plain = (c) => JSON.stringify(c, (k, v) => (k !== "" && v && typeof v === "object" && !Array.isArray(v) && "name" in v ? `${v.number ?? ""}:${v.name}` : v));
for (const file of process.argv.slice(2)) {
	const image = encode(decode(new CodeplugImage(new Uint8Array(readFileSync(file))))), before = image.bytes.slice(), m = decode(image.clone());
	ok(`${file}: a firmware that has everything`, !missingParts(m, ALL).length && Buffer.compare(withoutMissing(image, ALL).bytes, image.bytes) === 0);
	ok(`${file}: a radio that tells nothing`, !missingParts(m, "").length && !missingParts(m, null).length);
	const sets = [...WANTED.map((f) => [f]), WANTED, ...Array.from({ length: 60 }, () => WANTED.filter(() => rnd() < .4))];
	let held = 0;
	for (const gone of sets) {
		const have = ALL.filter((f) => !gone.includes(f)), what = `${file} without ${gone}`, parts = missingParts(m, have);
		held += parts.length;
		const l = decode(withoutMissing(image, have));
		ok(`${what}: nothing unusable left`, !missingParts(l, have).length, JSON.stringify(missingParts(l, have)));
		ok(`${what}: only what is gone is told`, parts.every((p) => gone.includes(p.feature)));
		const stay = m.channels.filter((c) => !channelNeeds(c) || have.includes(channelNeeds(c)));
		ok(`${what}: every other channel is there`, l.channels.length === stay.length);
		// their own values: the references to what left are empty
		const own = (c) => { const { contact, rxList, fire, aprs, system, params, w2link, fallback, ...x } = c; return plain(x); };
		stay.forEach((c, i) => ok(`${what}: channel ${c.number}`, l.channels[i] && own(c) === own(l.channels[i]), `${own(c)}\n     ${l.channels[i] && own(l.channels[i])}`));
		if (!gone.includes("DMR")) ok(`${what}: contacts and lists`, l.contacts.length === m.contacts.length && l.rxLists.length === m.rxLists.length);
		const zones = m.zones.filter((z) => !z.channels.length || z.channels.some((c) => stay.includes(c)));
		ok(`${what}: zones`, l.zones.map((z) => z.name).join() === zones.map((z) => z.name).join());
		l.zones.forEach((z, i) => ok(`${what}: zone ${z.name}`, z.channels.map((c) => c.number).join() === zones[i].channels.filter((c) => stay.includes(c)).map((c) => c.number).join()));
		ok(`${what}: the codeplug itself is untouched`, Buffer.compare(image.bytes, before) === 0);
		const twice = encode(decode(withoutMissing(image, have).clone())), once = encode(l);
		ok(`${what}: written again, the same`, Buffer.compare(twice.bytes, once.bytes) === 0);
	}
	console.log(`${file}: ${m.channels.length} channels, ${sets.length} sets, ${held} parts left off`);
}
console.log(failed ? `${failed} of ${checks} failed` : `${checks} checks, all passed`);
process.exit(failed ? 1 : 0);
