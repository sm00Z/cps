<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 The sm00Z Authors -->

# Notes for coding agents

sm00Z CPS edits the codeplug of a Baofeng DM-32UV with the sm00Z firmware and installs that firmware. It is a set of web pages (`static/js/editor`, `static/js/codeplug`,
`static/js/flasher`) that a Windows program (`electron/`) and the Android app (repository sm00z/android) carry with them. `rescue/` is sm00Z Rescue, also the CPS's Recovery page.

## Rules

1. **sm00Z only listens.** Never add or turn on a way to transmit.
2. **No hardware.** Don't write to a radio, a USB port or a phone unless the person you work for asks for exactly that.
3. **Never commit** a voice codec, Baofeng's firmware, keys, backups, memory dumps, codeplugs of real areas or recordings.
4. **Made-up data only** in tests, documents and pictures: the names of the example codeplug.
5. **Licenses.** GPL-3.0-compatible code only, with its source named. Keep every existing license and copyright line. New files get the header of their neighbors.
6. **Say what you didn't test.**
7. US English. Short sentences for people who are new to radios.

## This repository

- **The bootloader is never written.** The factory calibration is written only by its own repair, confirmed by the user. Only `rescue/` may write the data chip.
- **Generated pages.** Head, foot and home page: `tools/seo.py` (words in `tools/site_text/`). Guides, comparison and changelog: `tools/guides.py` (`tools/guides_content.py`). The guides
  `sm00z-*` and the credits come from sm00z/firmware (`sm00z/make-guides.py --editor`). `<language>/phone/` comes from `phone/`.
- **Texts** in 12 languages are in `sm00z/texts/<language>.json`. A new or changed English text needs all of them: `python3 sm00z/flasher_i18n.py` writes them into the pages, `python3 sm00z/texts.py --check`
  finds what is missing.
- **After a change** to a page, script, style or text:
  `python3 sm00z/flasher_i18n.py && python3 tools/seo.py && python3 tools/guides.py && python3 tools/stamp.py && python3 tools/make_pwa.py && python3 tools/offline_zip.py && python3 tools/stamp.py`
- **Version:** `python3 sm00z/set_build.py 3.6.10` for a release, with a number behind it for a test build. The CPS, Rescue, the pages and the app all read it.
- **New firmware:** `python3 sm00z/set_sm00z_firmware.py <release .json>`, with the `.bin` beside it.
- **Program IDs never change:** `org.sm00z.scanner` and `org.sm00z.rescue`. Another kind of sm00Z gets its own.
- **The uninstaller** removes only the files on the list `electron/uninstall-list.mjs` makes: the folder may hold the user's own.
- **Browser checks** are in `sm00z/qa/` ([how to run them](sm00z/qa/README.md)). They need Playwright and simulate the radio.
