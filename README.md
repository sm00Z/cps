# sm00Z CPS — codeplug editor for the sm00Z scanner (Baofeng DM-32UV)

sm00Z CPS is the Windows program that **flashes the sm00Z firmware** and **edits the codeplug** of a Baofeng DM-32UV
running it. sm00Z is a general **listen-only scanner**, at its best on **P25 Phase 1 trunked systems on VHF and UHF** (Phase 2 is experimental),
so the editor has no transmit settings anywhere.

- **Download:** the Windows installer is on the Releases page of the repository sm00z/firmware
- **The firmware and the manual:** the repository sm00z/firmware. Its `docs/sm00z/features.md` lists every feature, its `CHANGELOG.md` what changed

## What's in it

- **Radio:** Sound, Display, Alerts, Buttons & keys, Listening (VFO auto-detect), Scanning, Power, Location & clock, Start
  screen & name.
- **Memory:** channels (FM, AM air band, DMR, P25, NXDN, M17, D-STAR, System Fusion), zones, scan lists with Priority 1 and 2.
- **Talk groups:** listed under their network, grouped by their folder or name.
- **Trunking:** systems with their control channels and long hunt lists, the talk groups each channel follows,
  and the priority/lockout table with its timing.
- **Check:** codeplug space and a Problems list that jumps to the page to fix.
- **Calls:** the radio's recordings and call log, and which talk groups are recorded.
- **Flasher:** installs the sm00Z firmware inside it (**Update** or **Install**), keeps the radio's calibration, and moves a v1.2
  codeplug to its new place with one button.
- **Build your own firmware:** choose the features, and the Windows program builds the image.
- **Search** (Ctrl+K), edits in the tables themselves, imports from RadioReference and CHIRP.
- **Recovery**, also a program of its own, **sm00Z Rescue** (`rescue/`): full backup and restore of both memory chips.
- Reads, edits and writes the radio, or works on files; a codeplug read and written back is byte-identical.

## Building

```sh
node tools/check_scanner.mjs
node tools/check_radio_settings.mjs    # the settings and buttons offered are the firmware's, read from ../firmware
node tools/check_store_move.mjs codeplug.bin    # the codeplug's move after an update from v1.2
node tools/check_files.mjs    # what a CSV table and a qdmr file keep, replace and leave out
node tools/check_calls.mjs    # recordings, against ../firmware (make -C ../firmware/tests/host cpsSimCalls cpsSimStore imbeDump)
node tools/check_satellites.mjs codeplug.bin    # satellites and their orbit data (make … satelliteTest)
node tools/check_pics.mjs    # SSTV pictures (make … cpsSimStore)
python3 tools/stamp.py && python3 tools/offline_zip.py
cd electron && sh build-windows.sh          # Windows program and installer in electron/dist/
```

Put the repository sm00z/firmware in a folder `firmware` beside this one. [sm00z/qa/README.md](sm00z/qa/README.md) has the browser checks, [AGENTS.md](AGENTS.md) how the pages are made.

## Credits and license

sm00Z CPS is maintained by the sm00Z Authors. It is a fork of **N2UGS CPS**
([einsteine77/n2ugs-cps](https://github.com/einsteine77/n2ugs-cps)), built on the RadioFoundry and lyra XE1POC
Open25-DM32 sites. Their README is kept as [README-upstream.md](README-upstream.md).

sm00Z CPS and sm00Z Rescue as a whole are free software under the **GNU General Public License, version 3 or later**
([LICENSE](LICENSE)). Most files are the original authors' under the MIT License and stay so: each file's header names its
license, the texts are in [LICENSES](LICENSES), and [NOTICE](NOTICE) and the program's Credits page name everyone.

sm00Z is not affiliated with Baofeng, N2UGS, RadioFoundry or the other projects named here.

sm00Z is developed with the help of AI coding tools.
