// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The radios sm00Z Rescue knows and their backups (radios.json, files.js): which radio a backup belongs to, and the
// records. Nothing here decides what may be restored: that is rescue.js (sameRadio), which trusts only `cal`, the
// calibration first seen on the radio itself. `seen` is a calibration from a backup that names its radio, and only sorts.

const has = (r, sha) => !!sha && (r?.cal?.includes(sha) || r?.seen?.includes(sha));
const calKey = (sha) => `cal-${sha}`;

// The radio a backup is filed under: its ID, else the one radio known by its calibration, else the calibration itself.
// null: it has neither
export function radioKey(known, { uid, cal }) {
	if (uid) return uid;
	if (!cal?.sha) return null;
	const by = Object.keys(known).filter((k) => !k.startsWith("cal-") && has(known[k], cal.sha));
	return by.length === 1 ? by[0] : calKey(cal.sha);
}

// A radio's ID is now known for a calibration: what was filed under the calibration is the radio's. True if there was any
export function adopt(known, uid, sha) {
	const old = sha && known[calKey(sha)];
	if (!uid || !old) return false;
	const r = (known[uid] ||= {});
	if (!r.name && old.name) Object.assign(r, { name: old.name, folder: old.folder });
	else if (!r.folder && old.folder) r.folder = old.folder;
	r.backups = byDate([...(r.backups || []), ...(old.backups || [])]);
	delete known[calKey(sha)];
	return true;
}

const byDate = (list) => list.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));

// A backup on its radio's record. The last one is the newest, whenever it was added
export function addRecord(known, key, { date, file }, { uid = null, sha = null } = {}) {
	const r = (known[key] ||= {});
	if (uid && sha && !has(r, sha)) r.seen = [...(r.seen || []), sha];
	r.backups = byDate([...(r.backups || []).filter((b) => b.file !== file), { date, file }]);
}

// Whether a backup is there already. Its time is written in it to the millisecond: the same time is the same backup
export const have = (known, files, created) => Object.values(known).some((r) => (r.backups || []).some((b) => b.date === created && files.has(b.file)));

export const nameOf = (known, key) => known[key]?.name || known[key]?.folder || `Radio ${String(key).slice(-6)}`;
