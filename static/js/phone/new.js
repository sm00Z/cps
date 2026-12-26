// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The app's What's new page. It opens once by itself after an installation or an update (home.js), and from More.
import { el, words, entry, sections } from "../news.js?v=ab61202091";
import { shell, inLanguage } from "./shell.js?v=710f9ebe9c";
import { newest, seen } from "./news.js?v=97d320686a";

const first = location.hash === "#first", home = "phone/index.html";
shell(first ? "home" : "more", "app.more.new", first ? home : "phone/more.html");
const rel = await newest(), txt = entry(rel);
document.getElementById("news").append(el("h2", {}, txt.title), txt.lead ? el("p", {}, txt.lead) : "", ...sections(txt));
const ok = document.getElementById("ok");
ok.textContent = words.close;
ok.href = inLanguage(first ? home : "phone/more.html");
seen(rel);
