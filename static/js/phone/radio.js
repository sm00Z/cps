// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// The sm00Z Android app's Radio page: the codeplug, the firmware, and apart from them recovery and the full backup.
import { inApp } from "../flasher/phoneapp.js?v=c8dfc01679";
import { lastBackup, firmware } from "./jobs.js?v=d1a7224ad3";
import { shell } from "./shell.js?v=710f9ebe9c";

shell("radio", "app.nav.radio");
if (inApp) {
	firmware(document.getElementById("firmware"));
	lastBackup(document.getElementById("last"));
}
