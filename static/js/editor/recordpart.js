// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// The What to record page: the radio's Record calls setting, and the talk groups it records when that is Manual. Part of the
// codeplug (contactrecord.js), unlike the recordings themselves (callspart.js)
const CODE = 48, MODES = { any: "", dmr: "DMR", nxdn: "NXDN", p25: "P25" };
const S = { filter: "", only: false, top: 0 };
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function recordTab(ctx) {
	const { model: m, h, t, change, button } = ctx;
	const edit = (fn) => change(t("editor.undo.edit"), fn);
	const mode = m.general?.radioSettings?.[CODE] ?? "";
	const sel = h("select", { id: "rec-mode" }, ...[["", t("editor.record.as_on_radio")], [0, t("editor.rset.opt.all")], [1, t("editor.rset.opt.priority_only")], [3, t("editor.rset.opt.manual")], [2, t("editor.rset.opt.off")]].map(([v, l]) => h("option", { value: String(v) }, l)));
	sel.value = String(mode);
	sel.addEventListener("change", () => edit(() => {
		const next = { ...(m.general.radioSettings ?? {}) };
		if (sel.value === "") delete next[CODE];
		else next[CODE] = Number(sel.value);
		m.general = { ...m.general, radioSettings: next };
	}));
	const set = (c, on) => { if (on) c.rec = true; else delete c.rec; };
	const tgs = m.contacts.filter((c) => c.type !== "private" && c.mode !== "nxdn").sort((a, b) => byName.compare(a.name, b.name));
	const f = S.filter.toLowerCase(), chosen = tgs.filter((c) => c.rec).length;
	const list = tgs.filter((c) => (!S.only || c.rec) && (!f || c.name.toLowerCase().includes(f) || String(c.id).includes(f) || (MODES[c.mode ?? "any"] ?? "").toLowerCase() === f));
	const box = h("div", { class: "ed-scanner-pick rec-pick" }, ...list.map((c) => h("label", { class: "ed-scanner-item" },
		h("input", { type: "checkbox", checked: !!c.rec, onchange: (e) => { S.top = box.scrollTop; edit(() => set(c, e.target.checked)); } }),
		` ${c.name} (${c.id}${MODES[c.mode ?? "any"] ? `, ${MODES[c.mode]}` : ""})`)));
	box.addEventListener("scroll", () => { S.top = box.scrollTop; });
	requestAnimationFrame(() => { box.scrollTop = S.top; });
	const find = h("input", { type: "search", class: "ed-filter", placeholder: t("editor.record.find"), "aria-label": t("editor.record.find_label"), value: S.filter,
		onchange: (e) => { S.filter = e.target.value.trim(); S.top = 0; ctx.refresh(); } });
	const only = h("label", {}, h("input", { type: "checkbox", checked: S.only, onchange: (e) => { S.only = e.target.checked; S.top = 0; ctx.refresh(); } }), " " + t("editor.record.only"));
	return h("div", { class: "ed-scanner" }, h("h2", {}, t("editor.tab.record")),
		h("p", { class: "small muted" }, t("editor.record.intro")),
		h("div", { class: "form-row" }, h("label", { for: "rec-mode" }, t("editor.rset.48")), sel,
			h("span", { class: "small muted" }, t("editor.record.modes_help"))),
		h("h3", {}, t("editor.record.for_manual")),
		chosen && mode !== 3 ? h("div", { class: "notice" }, h("p", {}, mode === "" ? t("editor.record.when_manual") : t("editor.record.not_manual"))) : null,
		mode === 3 && !chosen ? h("div", { class: "notice warn" }, h("p", {}, t("editor.record.none_chosen"))) : null,
		h("p", { class: "small muted" }, t("editor.record.everywhere")),
		h("div", { class: "w2-btns" }, find, only, h("span", { class: "small" }, t("editor.record.chosen", { n: chosen, total: tgs.length })),
			button(t("editor.record.choose_shown", { n: list.length }), () => edit(() => list.forEach((c) => set(c, true))), { quiet: true }),
			button(t("editor.record.clear_shown", { n: list.length }), () => edit(() => list.forEach((c) => set(c, false))), { quiet: true })),
		list.length ? box : h("p", {}, tgs.length ? t("editor.calls.no_match") : t("editor.record.no_groups")));
}
