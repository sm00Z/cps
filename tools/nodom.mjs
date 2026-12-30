// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 The sm00Z Authors
// Imported first by a check that runs the editor's page modules without a page: what they ask of one as they load
const none = () => {};
const el = () => ({ dataset: {}, style: {}, classList: { add: none, remove: none, toggle: none, contains: () => false }, setAttribute: none, getAttribute: () => null, append: none, addEventListener: none, querySelector: () => null });
globalThis.document ??= { ...el(), documentElement: el(), body: el(), head: el(), createElement: el, getElementById: () => null, querySelectorAll: () => [] };
globalThis.matchMedia ??= () => ({ matches: false, addEventListener: none });
globalThis.window ??= globalThis;
globalThis.addEventListener ??= none;
