// SPDX-License-Identifier: MIT
// Copyright (c) 2026 N2UGS
// Copyright (c) 2026 The sm00Z Authors
// What's new (data/changes.json) as sections of a page: for the window (whatsnew.js) and the Android app's page (phone/new.js)
const lang = (document.documentElement.lang || "en").split("-")[0];
const UI = {
	en: { heading: "What's new", fw: "Firmware", cps: "CPS", radio: "On the radio", editor: "In the CPS",
		how: "How to update", flash: "Update the Radio", close: "Got It", dismiss: "Close" },
	es: { heading: "Novedades", fw: "Firmware", cps: "CPS", radio: "En la radio", editor: "En el CPS",
		how: "Cómo actualizar", flash: "Actualizar la radio", close: "Entendido", dismiss: "Cerrar" },
	pl: { heading: "Co nowego", fw: "Oprogramowanie", cps: "CPS", radio: "W radiu", editor: "W CPS",
		how: "Jak zaktualizować", flash: "Zaktualizuj radio", close: "Rozumiem", dismiss: "Zamknij" },
	fr: { heading: "Nouveautés", fw: "Firmware", cps: "CPS", radio: "Sur la radio", editor: "Dans le CPS",
		how: "Comment mettre à jour", flash: "Mettre à jour la radio", close: "Compris", dismiss: "Fermer" },
	ru: { heading: "Что нового", fw: "Прошивка", cps: "CPS", radio: "На рации", editor: "В CPS",
		how: "Как обновиться", flash: "Обновить рацию", close: "Понятно", dismiss: "Закрыть" },
	de: { heading: "Neuigkeiten", fw: "Firmware", cps: "CPS", radio: "Am Funkgerät", editor: "In der CPS",
		how: "So aktualisieren Sie", flash: "Funkgerät aktualisieren", close: "Verstanden", dismiss: "Schließen" },
	it: { heading: "Novità", fw: "Firmware", cps: "CPS", radio: "Sulla radio", editor: "Nel CPS",
		how: "Come aggiornare", flash: "Aggiorna la radio", close: "Ho capito", dismiss: "Chiudi" },
	pt: { heading: "Novidades", fw: "Firmware", cps: "CPS", radio: "No rádio", editor: "No CPS",
		how: "Como atualizar", flash: "Atualizar o rádio", close: "Entendi", dismiss: "Fechar" },
	sr: { heading: "Šta je novo", fw: "Firmver", cps: "CPS", radio: "Na radiju", editor: "U CPS-u",
		how: "Kako ažurirati", flash: "Ažuriraj radio", close: "Razumem", dismiss: "Zatvori" },
	el: { heading: "Τι νέο υπάρχει", fw: "Firmware", cps: "CPS", radio: "Στον ασύρματο", editor: "Στο CPS",
		how: "Πώς γίνεται η ενημέρωση", flash: "Ενημέρωση ασυρμάτου", close: "Εντάξει", dismiss: "Κλείσιμο" },
	fil: { heading: "Ano ang bago", fw: "Firmware", cps: "CPS", radio: "Sa radyo", editor: "Sa CPS",
		how: "Paano mag-update", flash: "I-update ang Radyo", close: "Sige", dismiss: "Isara" },
	ms: { heading: "Apa yang baharu", fw: "Firmware", cps: "CPS", radio: "Pada radio", editor: "Dalam CPS",
		how: "Cara mengemas kini", flash: "Kemas Kini Radio", close: "Faham", dismiss: "Tutup" },
};
export const words = UI[lang] || UI.en;

export function el(tag, attrs = {}, ...kids) {
	const n = document.createElement(tag);
	for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
	n.append(...kids.filter((k) => k != null));
	return n;
}
const list = (items) => el("ul", {}, ...items.map((t) => el("li", {}, t)));

export const entry = (rel) => rel[lang] || rel.en;
export const sections = (txt) => (txt.groups ?? [{ title: words.radio, items: txt.firmware }, { title: words.editor, items: txt.cps }])
	.map((g) => el("section", {}, el("h3", {}, g.title), list(g.items)));
