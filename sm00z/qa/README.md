<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 The sm00Z Authors -->

# sm00Z CPS browser checks

One-time setup (in this repository's root):

```sh
npm install --no-save playwright && npx playwright install --with-deps chromium
```

Run (from the repository root; the server takes the site folder):

```sh
node sm00z/qa/server.cjs . &
node sm00z/example/build.mjs example.bin    # the made-up example codeplug; delete it afterwards
node sm00z/qa/t3.mjs example.bin
```

The tests use Playwright's own Chromium; set `CHROME=/path/to/chrome` to use another browser. Screenshots and t3's
saved codeplug go to `sm00z/qa/out/` (git-ignored, never packaged); set `QA_OUT=<folder>` for another place.

| Test | Checks |
|---|---|
| firstinstall | the rules of a first installation: a classic radio, a newer one (NRFB), an unknown one, other firmware, Baofeng's file for the wrong kind, update mode, and how the backup is checked in a browser and in the program |
| t3 | open a codeplug, save it, byte-identical round trip ("diff bytes 0") |
| languages | (FILE=the example codeplug) sm00Z's own texts in every language, on a phone's and a computer's width: guided start, settings, priorities, recordings, flasher, Recovery |
| untranslated | (the example codeplug) lists fixed English texts in the editor, which no language can translate; names and units are listed too |
| t8 | Systems page, followed talk groups, roaming rows, no file dialogs |
| t9 | the member pickers (followed, receive lists, zones) open without dialogs |
| t18 | scan list priorities: P1/P2 buttons, the Priority column, the same-channel warning |
| sites | (the example codeplug) zone following and site memory settings, a priority applied to every system |
| t20 | every tab opens and has its rows |
| t21 | priority timing defaults and minimums (150/5000/250 ms, look from 50), contacts count |
| calls | (a full codeplug, as for t22) the Recordings page on the practice radio (`#sim-calls`): list, play, save, lock, delete, the call log, the warning before a map |
| theme | light and dark: a page follows the device, a choice is kept, the app's own choice; every text in both has enough contrast |
| firstchannels | [runs] every way to get first channels, a write read back, the warning before channels are lost, on a phone. STOCK_BACKUP=a.zip (from firstinstall's KEEP_BACKUP, or a copy of a real one) also opens that |
| whatsnew | (no file) every way out of the What's New window leaves it closed, also on the page its links open; the menu opens it again; the app's page |
| names | (the example codeplug) a made-up RadioID list into the DMR ID database, an MDC unit named, saved and opened again |
| settings | the radio's settings pages: the buttons offer what the radio does, a VFO scan range and a fixed position typed in, all saved |
| move | the updater's "Move my codeplug" step on the firmware's own transfer code: moved, not now, the cable out and again |
| phone | the Android app's pages with a simulated phone and cable, at `phone` or `tablet` size; with a v1.0 codeplug as the third argument, writing to a radio with the store and the cable pulled part way |
| phonepages | the codeplug editor inside the Android app, at `phone`, `tablet` or `sideways` size (one part: `sections`, `records`, `talkgroups`, `calls` or `names`): every section fits the screen; channels, zones, systems, talk groups and priorities changed, added, deleted and undone; recordings played, shared, locked and deleted |
| phonelang | the whole app in every language on a narrow phone, with practice radios: pages, lists, sheets, forms, recordings, an update, Recovery, and the choice of language: no key shown, nothing too wide or cut off, links stay in the language. `marked` as the language lists text without a key. Give it three languages at a time, several runs side by side |
| fixer | [runs] the fixer (Flasher > Troubleshooting): its rules, every fault the simulated radio can have, the way from one repair to the next, a whole repair, and the problem report, which must hold no private data |
| ownfile | the flasher offers sm00Z only, and a firmware file picked by hand: what counts as firmware, the warning, the box, and that nothing else is packed or downloaded |
| phoneflash | updates, installs and the fixer in the app on a simulated radio, also stopped by its power, the cable or the app, and finished again |
| phonerestore | a restore and the calibration's repair in the app on a simulated radio: refused, confirmed, stopped in the middle and finished; the app's updates page |
| updates | the program's look for a newer version: the question, the notices, a withdrawn version, no network, and that nothing is sent about the user. `rules` alone needs no program |
| t22 | a completely full codeplug (`tools/check_limits.mjs --out full.bin`, given as the file): how long each page takes, scrolling, an edit, saving |

`flashsim.mjs` drives the flasher in practice mode (a simulated radio; nothing reaches a real one) and prints the page.
sm00Z is the only firmware Install and Update offer:

```sh
node sm00z/qa/flashsim.mjs "#sim=dm32" sm00z/qa/out/update Update Connect
node sm00z/qa/flashsim.mjs "#sim=dm32-stock" sm00z/qa/out/install "⤓ Install" "Baofeng DM-32UV"
```
