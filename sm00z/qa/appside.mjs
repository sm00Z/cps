// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The Android app's side of its pages (window.AndroidApp, window.AndroidSerial), simulated in the page before its scripts
// run: phone.mjs and phoneflash.mjs. The test gives qaFrame, qaSaved and qaBusy, and window.__qa.radio(): the cable's stream.
export function appSide() {
	const files = {}, state = { cable: "", radios: "{}", n: 0 }, kept = JSON.parse(sessionStorage.getItem("qa") || "{}");
	Object.assign(state, kept);
	const keep = () => sessionStorage.setItem("qa", JSON.stringify({ cable: state.cable, radios: state.radios }));
	// What's new was read, unless the test wants to see it
	if (!sessionStorage.getItem("qaNews")) { const x = new XMLHttpRequest(); x.open("GET", "/data/changes.json", false); x.send(); localStorage.setItem("sm00z-whatsnew", JSON.parse(x.responseText).releases[0].id); }
	window.__qa = { toasts: [], orbitsAsked: [], plug: (name) => { state.cable = name; keep(); dispatchEvent(new Event("cable")); }, radio: null };
	window.AndroidApp = {
		info: () => JSON.stringify({ version: "0.5.1", writes: ["codeplug", "firmware", "recordings", "restore"], battery: state.battery ?? 81, charging: false, cable: state.cable, backups: state.radios.includes('"file"') }),
		// the language chosen on the More page ("" for the phone's), and the phone's: sessionStorage "qaPhone"
		language: () => { const chosen = localStorage.getItem("qaLanguage") || "", phone = sessionStorage.getItem("qaPhone") || "en"; return JSON.stringify({ chosen, phone, now: chosen || phone }); },
		setLanguage: (code) => { localStorage.setItem("qaLanguage", code); },
		busy: (w) => window.qaBusy(w), toast: (x) => window.__qa.toasts.push(x), share: (name) => { window.__qa.shared = name; }, openDownloads() {},
		// Android's dialog: the test answers it (window.__qa.answer), and sees whether the lock is open
		allowRestore: (repair) => { window.__qa.asked = repair ? "repair" : "restore"; window.__qa.answer = (yes) => { window.__qa.open = yes && window.__qa.asked; window.__qa.asked = null; window.__restoreAnswer(yes); }; },
		// the satellites' orbit data: the test answers, [status, text] (window.__qa.orbits), and sees what was asked
		orbits: (what) => { window.__qa.orbitsAsked.push(what); setTimeout(() => window.__orbitsAnswer(...(window.__qa.orbits ?? [0, ""])), 20); },
		endRestore: () => { window.__qa.open = false; },
		radios: () => state.radios, saveRadios: (j) => { state.radios = j; keep(); },
		saveStart: (name) => { const id = String(++state.n); files[id] = { name, b: "" }; return JSON.stringify({ id }); },
		saveData: (id, b64) => { files[id].b += atob(b64); return "{}"; },
		saveEnd: (id, n) => { const f = files[id]; if (f.b.length !== n) return JSON.stringify({ error: "short" }); window.qaSaved(f.name, btoa(f.b)); return JSON.stringify({ name: f.name, place: `Downloads/sm00Z/${f.name}` }); },
	};
	// the app's updates: the test sets the state, and sees what was called
	const update = { ready: true, version: "0.5", ask: false, on: false, withdrawn: false, step: "", percent: 0, error: "", checked: 0, newer: "", notes: "", size: 0, ...JSON.parse(sessionStorage.getItem("qaUpdate") || "{}") };
	window.__qa.calls = [];
	window.__qa.update = (s) => { Object.assign(update, s); sessionStorage.setItem("qaUpdate", JSON.stringify(update)); dispatchEvent(new Event("appupdate")); };
	window.AndroidUpdate = { state: () => JSON.stringify(update) };
	for (const f of ["allow", "cancel", "check", "daily", "install"]) window.AndroidUpdate[f] = () => { window.__qa.calls.push(f); };
	window.AndroidUpdate.allow = (yes) => { window.__qa.calls.push(`allow ${yes}`); window.__qa.update({ ask: false, on: yes }); };
	const CABLE = { id: 7, vid: 0x1A86, pid: 0x7523, name: "USB2.0-Serial" };
	const answer = (...a) => setTimeout(() => window.__androidSerial.answer(...a));
	let stream = null, timer = null;
	window.AndroidSerial = {
		ports: () => JSON.stringify(state.cable && kept.allowed ? [CABLE] : []),
		request: (call) => (state.cable ? answer(call, "", JSON.stringify(CABLE)) : answer(call, "NotFoundError|No port selected by the user.", "")),
		open: async (call) => {
			stream = await window.__qa.radio();
			timer = setInterval(() => {
				if (!stream?.buf.length) return;
				const b = stream.take(stream.buf.length);
				let s = "";
				for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
				window.__androidSerial.data(7, btoa(s));
			}, 2);
			answer(call, "", "");
		},
		write: async (call, id, b64) => {
			const b = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
			window.qaFrame([...b].map((x) => x.toString(16).padStart(2, "0")).join(""));
			await stream.write(b);
			answer(call, "", "");
		},
		close: (call) => { clearInterval(timer); stream = null; answer(call, "", ""); },
	};
}
