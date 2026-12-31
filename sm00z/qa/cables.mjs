// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// cables.mjs [the Android app's folder]: the programming cables the pages, the Windows program and the Android app each list are the same
import { existsSync, readFileSync } from "node:fs";
import { CABLES, isFtdi } from "../../static/js/flasher/adapter.js";
const root = new URL("../../", import.meta.url).pathname, read = (f) => readFileSync(f, "utf8");
const app = process.argv[2] ?? ["android", "sm00Z-android"].map((d) => `${root}../${d}`).find((d) => existsSync(`${d}/app`));
const key = (v, p) => `${v.toString(16).padStart(4, "0")}${p == null ? "" : `:${p.toString(16).padStart(4, "0")}`}`, sorted = (l) => l.sort().join(" ");
const pages = sorted(CABLES.map((c) => key(c.usbVendorId, c.usbProductId)));
const program = (f) => {
	const main = /const CABLES = \[([^\]]+)\], AIOC = \{ vid: (0x\w+), pid: (0x\w+) \}/.exec(read(`${root}${f}`));
	return main ? sorted([...main[1].split(",").map((x) => key(Number(x))), key(Number(main[2]), Number(main[3]))]) : "not found";
};
const windows = program("electron/main.js"), rescue = program("rescue/main.js"), page = read(`${root}rescue/app/ui.js`);
const phone = sorted([...read(`${app}/app/src/main/res/xml/usb_serial_cables.xml`).matchAll(/vendor-id="(\d+)"(?: product-id="(\d+)")?/g)].map((m) => key(Number(m[1]), m[2] && Number(m[2]))));
const rt = /RT_SYSTEMS = (0x\w+)/.exec(read(`${app}/app/src/main/java/app/sm00z/cps/SerialBridge.kt`));
let failed = 0;
for (const [what, ok, more] of [["the Windows program", windows === pages, windows], ["sm00Z Rescue", rescue === pages, rescue], ["Recovery's page takes the pages' list", /import \{[^}]*CABLES[^}]*\} from "\.\.\/\.\.\/static\/js\/flasher\/adapter\.js/.test(page) && !/const CABLES/.test(page), ""], ["the Android app", phone === pages, phone], ["RT Systems is driven as FTDI on both", rt && isFtdi(Number(rt[1])), ""]]) {
	console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${more}\n     the pages: ${pages}`}`);
	failed += !ok;
}
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
