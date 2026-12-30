// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// sm00Z Rescue: what a full backup, a check and a restore of a DM-32UV do, without the page (rescue/test runs it
// against a simulated radio). Everything goes through the RAM loader (static/js/flasher/stub.js), so it works
// whatever firmware the radio holds, or none that starts.
//
// Two chips: the program memory (1 MB: bootloader, firmware, codec) and the data memory (16 MB: channels, settings,
// factory calibration). A restore writes the sectors that differ from the backup, except:
//   the bootloader (program memory below 0xC000)     never written
//   the calibration                                   kept, unless the calibration itself is being repaired
//
// The calibration is the one page tagged 2 in stock's channel area (0x1000-0xC8FFF; hardware-dm32.md 11.1). It can be
// any page there, so where the page can't be told for certain the whole area is kept, and said so.

import { sha256 } from "../../static/js/flasher/bytes.js?v=b13dcbcbc9";
import { SECTOR, StubError } from "../../static/js/flasher/stub.js?v=283276bb1b";
import { makeBundle, openBundle } from "../../static/js/flasher/backup.js?v=b01059bad8";
import { analyze, bootloaderModel } from "../../static/js/flasher/c7000.js?v=a7b2a3c1be";

export const BOARD = "dm32";
export const PROG_SIZE = 0x100000, DATA_SIZE = 0x1000000, APP_START = 0xC000;
export const AREA = [0x1000, 0xC9000], CAL_ID = 2;	// stock's channel area, and its calibration page's tag
// A decoded calibration copy some earlier firmware left, told by its first bytes (hardware-dm32.md 10.1)
export const COPY_AT = 0x710000, COPY_MAGIC = [0x00, 0x40, 0x00, 0x47, 0xFF, 0xFF, 0xFF, 0xFF];

// message: for the log, in English. code: what kind it is; key, fmt: the page's text for it (rescue.err.<key>)
export class RescueError extends Error {
	constructor(message, code, key = code, fmt = {}) {
		super(message);
		this.name = "RescueError";
		Object.assign(this, { code, key, fmt });
	}
}

const inArea = (a) => a >= AREA[0] && a < AREA[1];
const hexAt = (a) => "0x" + a.toString(16).toUpperCase().padStart(6, "0");
export const isCopy = (sector) => COPY_MAGIC.every((b, i) => sector[i] === b);

// ── The calibration ──

// From tags (address -> last byte of the page) of stock's channel area: the calibration page's address, or null when
// no page or more than one carries its tag
export function calibrationAt(tags) {
	const hits = [...tags].filter(([, id]) => id === CAL_ID).map(([a]) => a);
	return hits.length === 1 ? hits[0] : null;
}

const tagsOf = (data) => {
	const tags = new Map();
	for (let a = AREA[0]; a < AREA[1]; a += SECTOR) tags.set(a, data[a + SECTOR - 1]);
	return tags;
};

// {at, sha, data} of the calibration in a whole data memory, at null when there is none to be sure of
export async function calibrationOf(data) {
	const at = calibrationAt(tagsOf(data));
	if (at === null) return { at: null, sha: null, data: null };
	const page = data.slice(at, at + SECTOR);
	return { at, sha: await sha256(page), data: page };
}

// ── The radio ──

// Which radio this is: {jedec, uid, cal: {at, sha}, copy}. uid: the data chip's unique ID, null when it gives none
export async function identify(stub, progress = () => {}) {
	const jedec = { progmem: await stub.checkId("progmem"), q128: await stub.checkId("q128") };
	if (!jedec.q128.endsWith("18")) throw new RescueError(`the data memory is not a 16 MB chip (${jedec.q128})`, "chip", "chip", { id: jedec.q128 });
	const uid = await stub.uniqueId("q128");
	const tags = new Map();
	for (let a = AREA[0]; a < AREA[1]; a += SECTOR) {	// one byte of each page: seconds, where reading them all takes a minute
		const last = a + SECTOR - 1;
		tags.set(a, (await stub.spi("q128", new Uint8Array([0x03, last >> 16, (last >> 8) & 0xFF, last & 0xFF]), 1))[0]);
		progress(a - AREA[0], AREA[1] - AREA[0]);
	}
	// the tags carry no checksum: the page they name is read with one, and must still say it is the calibration
	let at = calibrationAt(tags), sha = null;
	if (at !== null) {
		const page = await stub.dump("q128", at, at + SECTOR);
		if (page[SECTOR - 1] === CAL_ID) sha = await sha256(page);
		else at = null;
	}
	return { jedec, uid, cal: { at, sha }, copy: isCopy(await stub.dump("q128", COPY_AT, COPY_AT + SECTOR)) };
}

// known: {uid: {cal: [sha]}}: the calibration first seen on each radio (main.js keeps it). Only the first: a radio that
// was given another one's calibration since must not make that radio's backups pass for its own. True if this was new
export function remember(known, radio) {
	if (!radio.uid || !radio.cal.sha || known[radio.uid]?.cal?.length) return false;
	known[radio.uid] = { ...known[radio.uid], cal: [radio.cal.sha] };
	return true;
}

// Whether a backup is of this radio: {same: true | false | null (can't tell), by}. The unique ID decides where the backup
// has one. Older backups don't: there the calibration does, on the radio now or seen on it before
export function sameRadio(radio, backup, known = {}) {
	if (radio.uid && backup.uid) return { same: radio.uid === backup.uid, by: "uid" };
	if (backup.jedec?.q128 && backup.jedec.q128 !== radio.jedec.q128) return { same: false, by: "chip" };
	if (backup.cal.sha && radio.cal.sha === backup.cal.sha) return { same: true, by: "calibration" };
	if (backup.cal.sha && radio.uid && known[radio.uid]?.cal?.includes(backup.cal.sha)) return { same: true, by: "known" };
	if (backup.cal.sha && radio.cal.sha) return { same: false, by: "calibration" };
	return { same: null, by: null };
}

// ── Back up ──

const VERSION = /20\d\d\.\d{1,2}\.\d{1,2}-cp\d+[0-9A-Za-z.-]*/;
async function firmwareIn(progmem, conf) {
	const a = await analyze(progmem, conf, BOARD);
	if (a.firmware === "rfoundry") {
		const v = VERSION.exec(new TextDecoder("latin1").decode(progmem.subarray(APP_START)));
		return { kind: "rfoundry", git: v ? v[0] : "", codec: a.slot ? "present" : "none" };
	}
	return { kind: a.firmware, version: a.codec ? `with the ${String(a.codec.profile.tag).padStart(3, "0")} codec` : null };
}

const two = (n) => String(n).padStart(2, "0");
export const backupName = (radio, when = new Date()) => `DM32UV_Full_${(radio.uid || radio.cal.sha || "unknown").slice(-6)}_`
	+ `${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())}_${two(when.getHours())}${two(when.getMinutes())}.zip`;

// Read both chips, every sector checked against the radio's own checksum (Stub.dump), into a backup the sm00Z editor
// reads too (rfoundry-backup/1). The result is opened again before it is returned: what is saved is what restores.
// progress(part, done, total). Resolves {name, bytes, backup}
export async function backUp(stub, radio, conf, { progress = () => {}, onRetry = () => {}, signal, when = new Date() } = {}) {
	const read = (mem, size) => stub.dump(mem, 0, size, { signal, onRetry, progress: (d, n) => progress(mem, d, n) });
	const progmem = await read("progmem", PROG_SIZE);
	const data = await read("q128", DATA_SIZE);
	const cal = await calibrationOf(data);
	const parts = [{ file: "program-memory.bin", what: "c7000-progmem", addr: 0x03000000, data: progmem, complete: true },
		{ file: "data-memory.bin", what: "c7000-data", addr: 0, data, complete: true }];
	if (cal.at !== null) parts.push({ file: "calibration.bin", what: "c7000-calibration", addr: cal.at, data: cal.data, complete: true });
	const meta = { radio: { board: BOARD, name: "Baofeng DM-32UV", model: "DM-32UV", chip: radio.uid ? { uid: radio.uid } : null, jedec: radio.jedec },
		firmware_now: await firmwareIn(progmem, conf), contents: parts.map((p) => p.what).join("+"),
		notes: ["Full backup by sm00Z Rescue: program-memory.bin is the whole program memory (1 MB), data-memory.bin the whole data memory (16 MB) with the channels, settings and factory calibration."] };
	const bytes = await makeBundle(meta, parts);
	return { name: backupName(radio, when), bytes, backup: await openBackup(bytes) };
}

// A backup file, every part checked against its SHA-256: {created, firmware, jedec, uid, cal, progmem, data}. Only a
// full backup of a DM-32UV: the older ones the editor made hold the data memory when that was asked for
export async function openBackup(bytes) {
	let b;
	try {
		b = await openBundle(bytes);
	} catch (e) {
		if (/checksum|CRC|damaged/.test(e.message)) throw new RescueError(`This backup file is damaged (${e.message}).`, "file", "damaged", { error: e.message });
		throw new RescueError("This isn't a radio backup file, or it's damaged.", "file", "not_backup");
	}
	if (b.meta.radio?.board !== BOARD) throw new RescueError(`This is a backup of another radio model (${b.meta.radio?.name || "unknown"}).`, "model", "other_model", { name: b.meta.radio?.name || "?" });
	const progmem = b.parts.get("c7000-progmem"), data = b.parts.get("c7000-data");
	if (!progmem || !data) throw new RescueError(`This backup holds only ${progmem ? "the program memory" : data ? "the data memory" : "part of the radio"}, not both chips. Rescue needs a full backup.`, "partial", progmem ? "only_prog" : data ? "only_data" : "only_part");
	if (!progmem.complete || !data.complete || progmem.data.length !== PROG_SIZE || data.data.length !== DATA_SIZE)
		throw new RescueError("This backup is incomplete.", "partial", "incomplete");
	return { created: b.meta.created, firmware: b.meta.firmware_now, jedec: b.meta.radio.jedec || null, uid: b.meta.radio.chip?.uid || null,
		cal: await calibrationOf(data.data), progmem: progmem.data, data: data.data };
}

// ── Before a check or a restore ──

// Whether the radio's bootloader is the backup's, by the radio's own checksums (a second or so)
export const sameBoot = async (stub, backup) => (await stub.verify("progmem", backup.progmem.subarray(0, APP_START), 0)).length === 0;

export const RECENT_DAYS = 7;
// What is known about a backup before anything is started with it: [{id, state: "pass" | "warn" | "fail", key, fmt}] (the page's text: rescue.check.<key>). A fail
// stops the check and the restore; a warning is for the person to weigh. The file being whole and intact is openBackup's
// work: a file that isn't never gets here. last: this radio's newest full backup on record, {date, file, opens}, or null
export function checks(radio, backup, { known = {}, conf, boot, last = null, now = Date.now() } = {}) {
	const out = [], add = (id, state, key, fmt = {}) => out.push({ id, state, key, fmt });
	add("file", "pass", "file");
	if (bootloaderModel(conf, backup.progmem) === BOARD) add("model", "pass", "model");
	else add("model", "fail", "not_model");
	const who = sameRadio(radio, backup, known);
	if (who.same) add("radio", "pass", who.by === "uid" ? "same_id" : "same_cal");
	else if (who.same === false) add("radio", "fail", "other_radio");
	else add("radio", "fail", "no_match");
	if (backup.progmem.subarray(APP_START, APP_START + SECTOR).every((b) => b === 0xFF)) add("firmware", "fail", "no_firmware");
	else if (backup.firmware?.kind === "stock" || backup.firmware?.kind === "rfoundry") add("firmware", "pass", "firmware");
	else add("firmware", "warn", "unknown_firmware");
	if (backup.cal.at === null) add("cal", "warn", "cal_missing");
	else if (backup.cal.sha === radio.cal.sha && backup.cal.at === radio.cal.at) add("cal", "pass", "cal_same");
	else if (backup.cal.sha === radio.cal.sha) add("cal", "warn", "cal_moved");
	else add("cal", "warn", radio.cal.at === null ? "cal_radio_missing"
		: "cal_differs");
	if (boot) add("boot", "pass", "boot_same");
	else add("boot", "warn", "boot_differs");
	const days = last ? (now - Date.parse(last.date)) / 86400000 : Infinity;
	if (!last) add("last", "warn", "no_last");
	else if (!last.opens) add("last", "warn", "last_gone", { file: last.file });
	else if (!(days < RECENT_DAYS)) add("last", "warn", "last_old", { days: RECENT_DAYS, file: last.file });
	else add("last", "pass", "last_ok", { file: last.file });
	return out;
}

// ── Check ──

// The sectors where the radio differs from the backup, by the radio's own checksums: {prog, data}. Nothing is written
export async function compare(stub, backup, { progress = () => {} } = {}) {
	const prog = await stub.verify("progmem", backup.progmem, 0, (d, n) => progress("progmem", d, n));
	const data = await stub.verify("q128", backup.data, 0, (d, n) => progress("q128", d, n));
	return { prog, data };
}

// What a restore would write and what it leaves, from compare()'s answer. repair: the calibration goes back too.
//   prog, data     sector addresses to write, in order (the calibration page last: two pages tagged as calibration
//                  must not be left behind by a power cut)
//   protect        the data memory regions the write itself refuses (Stub.writeData)
//   kept           {boot, cal, area}: sectors that differ and stay: the bootloader's, the calibration's (its page or its
//                  copy), and stock's channel area where the calibration page can't be told for certain
export function restorePlan(radio, backup, diff, { repair = false } = {}) {
	const boot = diff.prog.filter((a) => a < APP_START), prog = diff.prog.filter((a) => a >= APP_START);
	const protect = [], kept = { boot, cal: [], area: [] };
	const keep = (start, end, what) => protect.push({ mem: "data", start, end, what });
	const differs = new Set(diff.data);
	const copyInFile = isCopy(backup.data.subarray(COPY_AT, COPY_AT + 8));
	if (repair) {
		if (backup.cal.at === null) throw new RescueError("this backup holds no factory calibration", "nocal");
		const last = (a) => a === backup.cal.at;
		return { prog, data: [...diff.data.filter((a) => !last(a)), ...diff.data.filter(last)], protect, kept, repair };
	}
	// certain: one calibration page, at the same place in the radio and the backup, with the same bytes
	const certain = radio.cal.at !== null && radio.cal.at === backup.cal.at && !differs.has(radio.cal.at);
	if (certain) keep(radio.cal.at, radio.cal.at + SECTOR, "factory calibration");
	else keep(AREA[0], AREA[1], "stock's channel area, which holds the factory calibration");
	if (radio.copy || copyInFile) keep(COPY_AT, COPY_AT + SECTOR, "a copy of the calibration");
	const isKept = (a) => protect.some((p) => a >= p.start && a < p.end);
	for (const a of diff.data) if (isKept(a)) (inArea(a) && !(a === radio.cal.at || a === backup.cal.at) ? kept.area : kept.cal).push(a);
	return { prog, data: diff.data.filter((a) => !isKept(a)), protect, kept, repair };
}

// Whether the calibration may be repaired from this backup: only this radio's own, and only when it isn't what the radio
// has already. {ok, why}
export function repairAllowed(radio, backup, known = {}) {
	if (backup.cal.at === null) return { ok: false, why: "nocal" };
	if (sameRadio(radio, backup, known).same !== true) return { ok: false, why: "radio" };
	if (radio.cal.sha === backup.cal.sha && radio.cal.at === backup.cal.at) return { ok: false, why: "same" };
	return { ok: true, why: null };
}

// ── Restore ──

// Write the plan, then compare the whole radio with the backup again. The data memory goes first and the firmware
// last, its first sector last of all (Stub.writeProgram), so a restore cut short never leaves a firmware that starts on
// half-restored data as if all were well; running it again writes what is still missing. onSector(mem, addr, state);
// progress as compare's. Resolves {written, left}: left, the sectors that still differ and weren't meant to stay
export async function restore(stub, radio, backup, plan, { known = {}, conf, onSector = () => {}, progress = () => {}, signal } = {}) {
	if (sameRadio(radio, backup, known).same !== true) throw new RescueError("this backup isn't this radio's: nothing was written", "radio", "not_its");
	if (plan.repair && !repairAllowed(radio, backup, known).ok) throw new RescueError("the calibration can't be repaired from this backup: nothing was written", "repair");
	if (conf && bootloaderModel(conf, backup.progmem) !== BOARD) throw new RescueError("the backup's program memory isn't a DM-32UV's: nothing was written", "model", "not_dm32_backup");
	if (backup.progmem.subarray(APP_START, APP_START + SECTOR).every((b) => b === 0xFF)) throw new RescueError("the backup holds no firmware: nothing was written", "nofirmware");
	// asked of the chip again: another radio may be on the cable since it was identified
	if ((await stub.uniqueId("q128")) !== radio.uid) throw new RescueError("another radio answered: nothing was written", "radio", "another_radio");
	let written = 0;
	if (plan.data.length) {
		written += (await stub.writeData(backup.data, plan.data, { protect: plan.protect, signal, onSector: (a, st) => onSector("q128", a, st) })).written;
	}
	if (plan.prog.length) {
		const res = await stub.writeProgram(backup.progmem.subarray(APP_START), APP_START, { appStart: APP_START, appEnd: PROG_SIZE, signal,
			onSector: (a, st) => { if (st === "writing" || st === "retry" || st === "written") onSector("progmem", a, st); } });
		written += res.written;
	}
	const after = await compare(stub, backup, { progress });
	const stays = new Set([...plan.kept.cal, ...plan.kept.area]);
	const left = { prog: after.prog.filter((a) => a >= APP_START), data: after.data.filter((a) => !stays.has(a)) };
	if (left.prog.length || left.data.length)
		throw new StubError(`after the restore ${left.prog.length + left.data.length} sectors still differ (first ${left.data.length ? "data" : "program"} memory ${hexAt((left.data.length ? left.data : left.prog)[0])})`);
	return { written, kept: plan.kept };
}

// ── For the page ──

// Sector addresses as ranges: "0x700000-0x701FFF"
export function ranges(list) {
	const out = [];
	for (const a of [...list].sort((x, y) => x - y)) {
		const last = out[out.length - 1];
		if (last && last[1] === a) last[1] = a + SECTOR;
		else out.push([a, a + SECTOR]);
	}
	return out.map(([a, b]) => `${hexAt(a)}-${hexAt(b - 1)}`);
}

// Seconds a restore's writes take at 115200 baud: each sector crosses the cable whole, then the chip erases and programs it
export const writeSeconds = (sectors) => sectors * (SECTOR / 11520 + 0.12);

// Whether the first 48 KB of a program memory (the bootloader, with its ID) are a DM-32UV's
export const isDm32 = (conf, boot) => bootloaderModel(conf, boot) === BOARD;
