# SPDX-License-Identifier: MIT
# Copyright (c) 2026 N2UGS
# Copyright (c) 2026 The sm00Z Authors
# The text of the guides, the comparison and the changelog (tools/guides.py builds the pages). {root} is the way back to
# the site's root from each page. "by" says whose text a page is: "n2ugs" for a guide that started as N2UGS's, "sm00z" for
# one of sm00Z's own. Facts about other projects come from their own pages, on the date the comparison names.

# Pictures in static/img/guides (.webp) and their sizes
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
SIZES = {}
for _p in (ROOT / "static/img/guides").glob("*.webp"):	# (width, height) from the file itself: a picture taken again has its own size
	_b = _p.read_bytes()[:30]
	SIZES[_p.stem] = tuple(int.from_bytes(_b[i:i + 2], "little") & 0x3FFF for i in (26, 28)) if _b[12:16] == b"VP8 " else None


def fig(name, alt, cap, maxw=None):
	w, h = SIZES[name]
	style = f' style="max-width:min(100%,{maxw}px)"' if maxw else ""
	return (f'<figure><img src="{{root}}static/img/guides/{name}.webp" width="{w}" height="{h}" alt="{alt}" loading="lazy" '
		f'decoding="async"{style}><figcaption>{cap}</figcaption></figure>')


def card(to, title, text):
	return f'<a class="card guide-card" href="{{root}}{to}"><h3>{title}</h3><p class="small muted">{text}</p></a>'


FLASH = "{root}flash/"
EDITOR = "{root}codeplug/"
MANUAL = "{root}guides/sm00z-manual/"

PAGES = []

# ------------------------------------------------------------------ hub
PAGES.append(dict(slug="guides", kind="hub", by="sm00z", nav="All guides", crumb="Guides",
	title="Guides · sm00Z for the Baofeng DM-32UV",
	h1="sm00Z guides",
	desc="Guides for sm00Z, the listen-only firmware for the Baofeng DM-32UV: the manual, installing, programming, trunked systems, APRS maps, fire tones and recovery.",
	body=f"""<p class="lead">How to install sm00Z on a Baofeng DM-32UV (also sold as the DM-32), program it, and use it. sm00Z only listens: it never transmits.</p>
<div class="cards">
{card("guides/sm00z-manual/", "sm00Z Manual", "Everything in one place: the radio, the editor, the flasher, Recovery and the Android app.")}
</div>
<div class="tldr"><p><strong>New here?</strong> Check <a href="{{root}}guides/dm-32-vs-dm-32uv-vs-uv-32/">which radio you have</a>, <a href="{{root}}guides/how-to-flash-dm-32uv/">install the firmware</a>, then <a href="{{root}}guides/program-dm-32uv-cps/">program your channels</a>.</p></div>
<h2 id="sm00z">sm00Z in short</h2>
<div class="cards">
{card("guides/sm00z-upgrade/", "Install and update, step by step", "From Baofeng's firmware or an older sm00Z: backup, installation, codeplug, check, and the way back.")}
{card("guides/sm00z-guide/", "Using sm00Z", "The keys, every button function, recordings, zone following, and every setting in the editor.")}
{card("guides/sm00z-features/", "Every feature", "Each feature explained, and how long the memory chips last.")}
</div>
<h2 id="start">Get started</h2>
<div class="cards">
{card("guides/how-to-flash-dm-32uv/", "How to flash the DM-32UV", "Back up, install and check sm00Z, with a picture of each step.")}
{card("guides/program-dm-32uv-cps/", "Program it with the free CPS", "Read the radio, edit channels, zones and talkgroups, import from RadioReference, write it back.")}
{card("guides/dm-32-vs-dm-32uv-vs-uv-32/", "DM-32 vs DM-32UV vs UV-32", "Which Baofeng you have, and which one this firmware is for.")}
</div>
<h2 id="features">Features</h2>
<div class="cards">
{card("guides/dm-32uv-p25-dmr-trunking/", "P25 and DMR trunking", "Follow a trunked system from its control channel: sites, priorities, lockouts, patches and zone following.")}
{card("guides/dm-32uv-aprs-map/", "APRS and the APRS Map", "A street map on the radio with every station you hear.")}
{card("guides/dm-32uv-fire-tones-mdc1200/", "Fire tones and MDC-1200", "An alert when a department is paged, and the unit ID of who is talking.")}
</div>
<h2 id="help">Help and background</h2>
<div class="cards">
{card("guides/dm-32uv-troubleshooting/", "Troubleshooting and recovery", "Cable problems, an install that stopped, Recovery, and the way back to Baofeng's firmware.")}
{card("compare/", "DM-32UV firmware compared", "sm00Z, N2UGS, RadioFoundry, NXDN-P25-DM32, OpenDMR, WaveX and more, side by side.")}
{card("changelog/", "Changelog", "What changed in each sm00Z release.")}
{card("credits/", "Credits and licenses", "The projects and people whose work sm00Z is built on.")}
</div>
"""))

# ------------------------------------------------------------------ flashing
PAGES.append(dict(slug="guides/how-to-flash-dm-32uv", by="n2ugs", nav="How to flash the DM-32UV", crumb="How to flash the DM-32UV",
	title="How to Flash the Baofeng DM-32UV with sm00Z, Step by Step",
	h1="How to flash the Baofeng DM-32UV with sm00Z",
	desc="Install the listen-only sm00Z firmware on a Baofeng DM-32UV: back up, install and check it over the USB programming cable, with a picture of each step.",
	image="flash-install", read="6 min", proficiency="Beginner",
	related=["guides/program-dm-32uv-cps", "guides/dm-32uv-troubleshooting", "compare"],
	faq=[("Can I still transmit with sm00Z?", "No. sm00Z only receives, and PTT sends nothing. To talk again, restore your backup or install a firmware that transmits."),
		("Can flashing brick my DM-32UV?", "The installer never writes the radio's bootloader. A radio that stops working can be connected again and installed once more, or restored from your backup. An install that stopped partway can be run again. The newer DM-32UVs (Baofeng's version NRFB.01.050 or later) are an exception: sm00Z has never been tested on them, and nobody has tried going back."),
		("Do I lose my channels?", "An update keeps your channels, settings, calibration and voice codec. Coming from Baofeng's firmware, the flasher brings your channels over after the install. Keep the backup in any case."),
		("Does it work on a Mac or Chromebook?", "The flasher and the editor run in Chrome or Edge on Windows, macOS, Linux and ChromeOS. Recovery, the full backup and restore, needs the Windows program or the Android app."),
		("Where does the AMBE voice codec come from?", "From your own radio, or from a Baofeng firmware file you pick. The flasher adds it on your computer. It is never part of the download and is never uploaded."),
		("How do I go back to Baofeng's firmware?", "Restore the backup you made before the first install. See <a href='../dm-32uv-troubleshooting/#restore'>Troubleshooting</a>.")],
	body=f"""<p class="lead">This guide puts sm00Z on a Baofeng DM-32UV with the <a href="{FLASH}">flasher</a>. It backs up the radio first and checks the result. Plan about 15 minutes, and up to 25 more for a full backup.</p>
<div class="notice warn"><p><strong>sm00Z only receives.</strong> After the install the radio can't transmit, not even in an emergency. Keep another radio if you need to talk.</p></div>
<div class="tldr"><p><strong>First install in short:</strong> open the <a href="{FLASH}">flasher</a> → <strong>Install</strong> → <strong>Baofeng DM-32UV</strong> → <strong>Next</strong> → <strong>Choose Cable</strong> → turn the radio off, then on → <strong>Back Up and Verify</strong> → <strong>Next</strong> → tick the boxes → <strong>Install</strong> → turn the radio off and on → <strong>Check Again</strong>.</p></div>
<p><strong>Install or Update?</strong> Turn the radio on. If it shows sm00Z, you want <a href="#update">Update</a>: about 2 minutes, and your channels stay. If it has Baofeng's firmware or another project's, or no longer starts, you want <strong>Install</strong>: this guide.</p>
<h2 id="need">What you need</h2>
<ul>
<li><strong>The sm00Z CPS program for Windows</strong>, or <strong>Chrome or Edge</strong> on Windows, macOS, Linux or ChromeOS. An Android phone works with the sm00Z app. Firefox and Safari can't talk to the radio.</li>
<li><strong>The DM-32UV's USB programming cable</strong>, the one that plugs into the speaker-mic jack. Use a USB port of the computer itself, not a hub.</li>
<li><strong>A full battery.</strong> Don't start below half.</li>
</ul>
<p>Close every other radio program first. Only one can use the cable.</p>
<div class="notice info"><p><strong>Want to try it without a radio?</strong> The flasher has a practice mode with a simulated radio. The pictures below were taken in it.</p></div>
<h2 id="backup-first">Make a full backup first</h2>
<p>In the Windows program or the Android app, open <strong>Recovery</strong> and make a full backup. It saves everything in the radio, and restoring it puts the radio back exactly as it was. It takes up to about 25 minutes. The <a href="{{root}}guides/sm00z-upgrade/">upgrade guide</a> has the steps.</p>
<p>In a browser there is no Recovery. In step 5 below also tick <strong>All channels and settings</strong>: the file is then a full backup, and Recovery in the Windows program or the Android app can put the whole radio back from it. Without that tick it holds only the firmware, the codec and the calibration.</p>
<h2 id="steps">First install, step by step</h2>
<h3 id="step-1">1. Read the notes and choose Install</h3>
<p>Open the <a href="{FLASH}">flasher</a>. It first says what can go wrong. The important line: the installer never writes the radio's bootloader, so the radio can be recovered.</p>
{fig("flash-warning", "The flasher's notice before the first use", "The notice before you start.")}
<p>Then choose <strong>Install</strong>. If the radio already runs sm00Z, see <a href="#update">Update</a> instead.</p>
{fig("flash-tasks", "The flasher's task list", "Choose a task.")}
<h3 id="step-2">2. Select the radio and check the firmware</h3>
<p>Select <strong>Baofeng DM-32UV</strong>. A green box says which sm00Z version it installs. The page shows the version, the size and the SHA-256 checksum. Then select <strong>Next</strong>.</p>
{fig("flash-firmware", "The firmware to install, with its version, size and checksum", "What will be installed, shown before anything is written.")}
<h3 id="step-3">3. Connect the cable</h3>
<p>Plug the cable into the radio's speaker-mic jack and into the computer, then select <strong>Choose Cable</strong>. If a list opens, pick the cable. If it isn't there, use <em>Show All Serial Ports</em>.</p>
{fig("flash-connect", "Connect the DM-32UV, with the Choose Cable button", "Choose Cable opens the list of ports when it is needed.")}
<h3 id="step-4">4. Turn the radio off, then on</h3>
<p>Turn the radio off and select <strong>Radio Is Off</strong>. Then turn it on <em>without holding any key</em>. The screen stays dark and the light on top blinks yellow. That is normal: the radio is in update mode.</p>
{fig("flash-power", "Turn the radio on: the page catches it as it starts", "No key combination is needed.")}
<h3 id="step-5">5. Back up and verify</h3>
<p>Select <strong>Back Up and Verify</strong>. The flasher reads the radio's program memory (the firmware and its codec) and the factory calibration, saves them and compares the saved file with what it read. This step can't be skipped. In a browser, pick the file that was just saved when the page asks for it. <strong>Keep that file.</strong></p>
<p>If the flasher doesn't know the radio's firmware, it stops here and writes nothing. If yours is one of the <strong>newer DM-32UVs (NRFB.01.050)</strong>, it says so: sm00Z has never been tested on them, and you need a full backup and a typed sentence to go on.</p>
{fig("flash-backup", "Back Up and Verify, reading the program memory", "Each part takes up to two minutes.")}
<h3 id="step-6">6. Install</h3>
<p>Select <strong>Next</strong>. Read the boxes and tick each one: the radio can't transmit afterward, there is no warranty, and listening and recording laws are yours to follow. A radio with another project's firmware has a fourth box. Then select <strong>Install</strong>. Every block is checked as it is written. Don't unplug the cable or turn the radio off while the bar moves.</p>
{fig("flash-install", "Installation complete and verified", "Three green flashes on the radio mean it is done.")}
<h3 id="step-7">7. Turn the radio off and on, then Check Again</h3>
<p>The page now says the radio doesn't respond. That is normal on the DM-32UV. Turn the radio <strong>off and on</strong>, wait for its Home screen, and select <strong>Check Again</strong>. You should see "sm00Z is running". Coming from Baofeng's firmware, the flasher then brings your channels over.</p>
{fig("flash-check", "Verify Installation, with the Check Again button", "Normal on this radio: turn it off and on, then Check Again.")}
<h3 id="step-8">8. Check the version</h3>
<p>On the radio: <strong>OK</strong>, <kbd>7</kbd> Settings, <kbd>8</kbd> My radio, <strong>About</strong>. Then select <strong>Get Your First Channels</strong> on the flasher's last page: it helps you keep the ones you had, paste a RadioReference page, search, type some in, or add the US weather channels. More in <a href="{{root}}guides/program-dm-32uv-cps/">programming your channels</a>.</p>
<h2 id="update">Update a radio that already runs sm00Z</h2>
<ol class="steps-big">
<li>On the radio choose an FM channel. Stop any scan and turn dual watch off.</li>
<li>In the flasher choose <strong>Update</strong>, then <strong>Connect</strong>.</li>
<li>Check that the <strong>Firmware</strong> line shows the new sm00Z version, then select <strong>Update</strong>. If the page says there's no recent full backup, make one, or select <strong>Install</strong> to go on.</li>
<li>Turn the radio off and on, wait for its Home screen, and select <strong>Check Again</strong>.</li>
<li>Coming from v1.2 or older, select <strong>Move my codeplug</strong>. It saves a copy, moves the codeplug to its new, larger place, and checks it. Then leave the radio on for 5 minutes.</li>
</ol>
<h2 id="other-firmware">Another firmware file</h2>
<p>The flasher offers sm00Z only. To install something else, such as your own build, an older sm00Z or another project's firmware, open <strong>Pick a firmware file yourself</strong> in <strong>Install</strong> and choose the .bin. A file that isn't sm00Z gets a red warning and a box to tick: <strong>it may transmit</strong>, and you need a license to use it that way. Make a full backup first. See how the projects <a href="{{root}}compare/">compare</a>. To come back, install sm00Z again.</p>
"""))

# ------------------------------------------------------------------ CPS
PAGES.append(dict(slug="guides/program-dm-32uv-cps", by="n2ugs", nav="Program it with the free CPS", crumb="Program the DM-32UV",
	title="How to Program the Baofeng DM-32UV with sm00Z CPS",
	h1="How to program the DM-32UV with sm00Z CPS",
	desc="Program a Baofeng DM-32UV running sm00Z: channels, zones, talkgroups, priorities, scan lists, trunked systems, settings, recordings and the RadioReference import.",
	image="editor-dark", read="8 min", proficiency="Beginner",
	related=["guides/how-to-flash-dm-32uv", "guides/dm-32uv-p25-dmr-trunking", "guides/dm-32uv-aprs-map"],
	faq=[("Do I need Windows?", "No. The editor runs in Chrome or Edge on Windows, macOS, Linux and ChromeOS. There is also a Windows program and an Android app."),
		("Which languages does it have?", "Twelve: English, Spanish, German, Greek, Filipino, French, Italian, Malay, Polish, Portuguese, Russian and Serbian. The radio's own menus are in English or Spanish."),
		("Can I import channels from CHIRP or a spreadsheet?", "Yes. The editor opens CSV files, CHIRP CSV and qdmr YAML, and saves CSV and YAML too. A qdmr file holds FM and DMR channels only. sm00Z never transmits, whatever an imported channel says."),
		("Can I keep my codeplug as a file?", "Yes. Open and save .bin files. The editor page also offers a .zip that works offline, for files only: it can't reach a radio."),
		("Can it program the stock firmware?", "It is made for sm00Z. When you install sm00Z over Baofeng's firmware, the flasher brings your channels over.")],
	body=f"""<p class="lead">sm00Z CPS is a free codeplug editor. A codeplug is everything you program into the radio: channels, zones, talkgroups and systems. The editor reads it from the radio, changes it, and writes it back, or works on files. Your codeplug stays on your computer.</p>
<div class="tldr"><p><strong>Short version:</strong> open the <a href="{EDITOR}">codeplug editor</a> → <strong>Read from Radio</strong> → change what you want → look at <strong>Problems</strong> → save a file → <strong>Write to Radio</strong>.</p></div>
{fig("editor-dark", "The sm00Z codeplug editor with the Channels page open", "The editor. Every mode has its own color.")}
<h2 id="read">1. Read from Radio</h2>
<p>Connect the cable, turn the radio on and open the <a href="{EDITOR}">editor</a>. Select <strong>Read from Radio</strong> and pick the cable's port if a list opens. Always read first, so changes made on the radio aren't lost. Then save the file: it is your copy.</p>
<h2 id="tabs">2. Find your way around</h2>
<table><thead><tr><th>Group</th><th>What it holds</th></tr></thead><tbody>
<tr><td>Radio</td><td>The radio's settings in nine pages: Sound, Display, Buttons &amp; keys, Listening, Alerts, Scanning, Power, Location &amp; clock, Start screen &amp; name</td></tr>
<tr><td>Memory</td><td>Channels, zones and scan lists</td></tr>
<tr><td>Talk groups</td><td>Talkgroups, contacts, RX group lists, ID ranges, MDC units, the DMR ID database and fire tones</td></tr>
<tr><td>Trunking</td><td>Trunked systems with their sites and control channels, the talk groups a channel follows, and priorities</td></tr>
<tr><td>APRS</td><td>What the radio does with APRS, and the street map you build and write to it</td></tr>
<tr><td>Calls</td><td>Recordings and the call log from the radio, and what it records</td></tr>
<tr><td>Check</td><td>Problems: everything that isn't right, found before you write. Room: how full the codeplug is</td></tr>
</tbody></table>
<p>For fire tone departments see <a href="{{root}}guides/dm-32uv-fire-tones-mdc1200/">Fire tones and MDC-1200</a>.</p>
<h2 id="channels">3. Add or edit a channel</h2>
<p>Open a channel to set its frequency, mode, tone or talkgroup. For FM, enter a CTCSS tone such as <code>88.5</code> or a DCS code such as <code>D023N</code>. There are no power or PTT fields: sm00Z never transmits. TX MHz on a DMR channel only tells the radio that it is a repeater.</p>
{fig("channel-dialog", "The channel form", "The channel form shows only the fields of the chosen mode.")}
<h2 id="import">4. Import instead of typing</h2>
<ul>
<li><strong>RadioReference:</strong> copy a page and paste it. The editor adds the talkgroups, or a whole P25 trunked system with its sites, control channels and a zone for each heading. A DMR trunked system (Tier III, Connect Plus, or Capacity Plus of one site) comes in one site at a time.</li>
<li><strong>Files:</strong> CHIRP CSV adds its channels. A CSV table of this editor asks before it removes entries that aren't in it. A qdmr YAML file replaces your channels, zones, contacts and lists, so save first.</li>
</ul>
<h2 id="priorities">5. Set priorities</h2>
<p>On <strong>Priorities</strong> choose which talkgroups matter most. A Priority 1 call interrupts lower ones. A locked out talkgroup is skipped. See <a href="{{root}}guides/dm-32uv-p25-dmr-trunking/">P25 and DMR trunking</a>.</p>
<h2 id="settings">6. Change the radio's settings</h2>
<p>Most settings start as <strong>Radio's own</strong> or <strong>Not set</strong>: the radio keeps what is set on it. Choose a value and the radio takes it when you write. You can still change it on the radio. The next write that changes any of these settings sets all the values chosen here again.</p>
<h2 id="problems">7. Check, save and write</h2>
<ol class="steps-big">
<li>Open <strong>Problems</strong>. It lists what won't work, such as a trunked system without a control channel or a tone that isn't valid.</li>
<li>Save a .bin file.</li>
<li>Select <strong>Write to Radio</strong>, and again in the summary that opens. The radio uses the new codeplug at once, without a restart.</li>
</ol>
<p>The radio keeps the old codeplug until the new one is complete, so a pulled cable does no harm.</p>
<h2 id="recordings">8. Listen to the recordings</h2>
<p>sm00Z records the P25 and DMR calls it plays, and the FM and AM channels you choose (experimental). On <strong>Recordings</strong> the editor reads them from the radio, plays them, and saves them as WAV files. It can save the call log as well. <strong>What to record</strong> chooses the talkgroups when the radio is set to Manual.</p>
<h2 id="limits">How much fits</h2>
<p>4,000 channels, 500 zones and 10,000 contacts. The <strong>Room</strong> page shows what is used.</p>
<h2 id="offline">Use it offline</h2>
<p>The Windows program and the Android app work without a connection. In Chrome or Edge, install the site as an app from the address bar.</p>
{fig("editor-light", "The sm00Z codeplug editor in its light theme", "The ◐ button switches between dark and light.")}
"""))

# ------------------------------------------------------------------ trunking
PAGES.append(dict(slug="guides/dm-32uv-p25-dmr-trunking", by="n2ugs", nav="P25 and DMR trunking", crumb="P25 and DMR trunking",
	title="P25 and DMR Trunking on the Baofeng DM-32UV with sm00Z",
	h1="P25 and DMR trunking on the DM-32UV",
	desc="Listen to P25 trunked systems on VHF and UHF, DMR Tier III, Connect Plus and Capacity Plus with a Baofeng DM-32UV: control channels, sites, priorities, lockouts, patches and zone following.",
	image="radio-screens", read="8 min", proficiency="Intermediate",
	related=["guides/program-dm-32uv-cps", "guides/how-to-flash-dm-32uv", "compare"],
	faq=[("Does the DM-32UV do P25 trunking?", "With sm00Z, yes: it follows P25 trunked systems on VHF and UHF. Baofeng's own firmware has no P25."),
		("Can it follow 700 or 800 MHz systems?", "700 and 800 MHz are experimental. Turn on RX past bands (Settings > Advanced), and the radio tunes 761 to 824 and 849 to 869 MHz. It isn't made for these bands, so reception may be weak. No real system has been confirmed yet."),
		("Does it follow P25 Phase 2?", "Yes, since v3.7.0, on systems whose control channel is Phase 1. It is experimental, and needs a better signal than Phase 1."),
		("Is Connect Plus supported?", "Yes, listening only, from its control channel. So are DMR Tier III and Motorola Capacity Plus of one site (experimental). Linked Capacity Plus and Hytera XPT are not."),
		("Does the radio register on the system?", "No. sm00Z never transmits, so the system doesn't know it is there. A talkgroup that no registered radio on a site needs may not be sent from that site."),
		("Can it hear encrypted calls?", "No. sm00Z has no decryption.")],
	body=f"""<p class="lead">On a trunked system, calls move between frequencies. sm00Z listens to the control channel, which announces each call, and goes to the frequency where the call is. It never registers or transmits.</p>
{fig("radio-screens", "Five sm00Z screens on the radio", "From left: waiting for a call, a Priority 1 call, the menu, the recordings, and APRS without a map.")}
<h2 id="kinds">What it follows</h2>
<ul>
<li><strong>P25 Phase 1</strong> on VHF and UHF, with several sites.</li>
<li><strong>P25 Phase 2</strong> voice on such a system. Experimental.</li>
<li><strong>DMR Tier III</strong> and <strong>Connect Plus</strong>.</li>
<li><strong>Motorola Capacity Plus</strong>, one site. Experimental.</li>
</ul>
<h2 id="setup">Set up a P25 system in the editor</h2>
<ol class="steps-big">
<li><strong>Add the system.</strong> In the <a href="{EDITOR}">editor</a> open <strong>Trunking</strong> and add a P25 system. Or copy its page from RadioReference and import it: that brings the sites, the control channels and the talkgroups.</li>
<li><strong>Enter the control channels</strong>, in MHz, separated by commas. Up to 250 fit in one system. A system without one can't be used.</li>
<li><strong>Add the talkgroups</strong> you want to hear, and choose which ones the channel follows.</li>
<li><strong>Create a trunked channel</strong> that uses the system and put it in a zone.</li>
<li>Set <strong>priorities</strong> and lockouts.</li>
<li>Look at <strong>Problems</strong>, then <strong>Write to Radio</strong>.</li>
</ol>
<div class="notice info"><p><strong>A big system:</strong> make a zone for each county with that county's sites, and one roaming channel for the whole system. Then the radio's zone can follow you.</p></div>
<h2 id="home">What Home shows</h2>
{fig("trunk-screens", "Four Home screens on a trunked channel", "Hearing a site, looking for one, no site in range, and a patched call.")}
<table><thead><tr><th>You see</th><th>It means</th></tr></thead><tbody>
<tr><td>SITE and a number</td><td>The radio hears that site's control channel</td></tr>
<tr><td>FINDING</td><td>It looks for a control channel</td></tr>
<tr><td>ROAMING</td><td>It looks at other sites</td></tr>
<tr><td>NO SITE</td><td>None of the channel's sites is heard here</td></tr>
<tr><td>PATCH and a number</td><td>The call is on a patch that holds one of your Priority 1 talkgroups</td></tr>
<tr><td>PHASE 1, PHASE 2 (or PH 1, PH 2)</td><td>How the call is sent</td></tr>
</tbody></table>
<p>During a call, Home shows the talkgroup, who is talking, the call's priority and the signal.</p>
<h2 id="strongest">It stays on the strongest site</h2>
<p>The radio compares the sites when it starts, and looks for a stronger one between calls. It moves only when the other is over 6 dB stronger: twice, or once when the site it has is weak. So it doesn't jump between two alike.</p>
<h2 id="priorities">Priorities, lockouts and patches</h2>
<ul>
<li><strong>Priority 1, 2 and 3:</strong> a Priority 1 call interrupts lower ones and turns the light red.</li>
<li><strong>Lock out:</strong> the talkgroup is skipped.</li>
<li><strong>Patches:</strong> when a dispatcher joins talkgroups and one of them is your Priority 1, the radio follows the patch.</li>
</ul>
<p>Set them in the editor under <strong>Priorities</strong>, or on the radio in the menu, <kbd>9</kbd> Priority.</p>
<h2 id="talkgroups">Hear only one talkgroup</h2>
<p>Hold <kbd>#</kbd> on Home, choose the talkgroup and press <kbd>OK</kbd>. <strong>All talkgroups</strong> brings the rest back. The last row, <strong>Every talk group</strong>, also plays the ones that aren't in the channel's list.</p>
<h2 id="zone">The zone follows the site</h2>
<p>The radio can go to the zone whose site it hears. On the radio: <strong>Systems › Zone follow</strong>.</p>
<table><thead><tr><th>Setting</th><th>What it does</th></tr></thead><tbody>
<tr><td>Off</td><td>You choose the zone</td></tr>
<tr><td>Power-on</td><td>Once, a few seconds after it finds the first site</td></tr>
<tr><td>Driving</td><td>Also later, when it hears another zone's site for 30 seconds</td></tr>
</tbody></table>
<p>A zone you pick by hand stays. <strong>Zones › Resume following</strong>, or turning the radio off and on, goes back to automatic.</p>
<h2 id="limits">Limits</h2>
<ul>
<li>Made for VHF and UHF. 700 and 800 MHz are experimental. Turn on RX past bands (Settings › Advanced), and the radio tunes 761 to 824 and 849 to 869 MHz. It isn't made for these bands, so reception may be weak. No real system has been confirmed yet.</li>
<li>P25 systems with a Phase 2 control channel aren't followed.</li>
<li>No encrypted calls.</li>
<li>One call at a time: the radio has one receiver.</li>
<li>In some places the law limits what you may listen to, or having a scanner in a vehicle. Know your local rules.</li>
</ul>
"""))

# ------------------------------------------------------------------ APRS
PAGES.append(dict(slug="guides/dm-32uv-aprs-map", by="n2ugs", nav="APRS and the APRS Map", crumb="APRS Map",
	title="APRS on the Baofeng DM-32UV: Street Map and Tracking with sm00Z",
	h1="APRS on the DM-32UV: street map and tracking",
	desc="A street map on your Baofeng DM-32UV with every APRS station you hear. Build it from OpenStreetMap in the free editor and write it to the radio.",
	image="aprs-map-tab", read="4 min", proficiency="Beginner",
	related=["guides/program-dm-32uv-cps", "guides/how-to-flash-dm-32uv", "changelog"],
	faq=[("Does the DM-32UV have an APRS map?", "With sm00Z, yes. On the radio open Tools › APRS Map, or put APRS Map on a button. The map is built in the editor and written to the radio."),
		("What happens if no map is loaded?", "You see rings around your position instead, with the stations you hear placed around you."),
		("Does the map work offline?", "Yes. The map is stored in the radio. Only building it needs an internet connection."),
		("Does sm00Z send my position?", "No. It never transmits. It only receives other stations."),
		("Can I save a map?", "Yes, as an .n2map file. Keep several areas and write the one you need.")],
	body=f"""<p class="lead">sm00Z draws a street map of your area on the radio's screen, with the APRS stations you hear on it. You build the map once in the free editor and write it to the radio.</p>
<h2 id="what">What APRS does on the radio</h2>
<ul>
<li><strong>Receives APRS</strong> on FM and positions over DMR. It doesn't send any.</li>
<li><strong>APRS Map:</strong> streets around you, with the stations drawn with their symbols and calls.</li>
<li>The map asks first: choose <strong>Tracking</strong> and the radio tunes to the APRS frequency while the map is open, and gives your channel back when you leave. <strong>My position</strong> leaves your channel alone.</li>
<li><strong>Rings</strong> with distance and direction when no map is loaded.</li>
</ul>
<h2 id="build">Build and write a map</h2>
{fig("aprs-map-tab", "The APRS Map page in the sm00Z editor", "The editor's APRS Map page.")}
<ol class="steps-big">
<li>Open the <a href="{EDITOR}">editor</a> and its <strong>APRS Map</strong> page.</li>
<li><strong>Search for a place</strong> and choose a <strong>radius</strong>.</li>
<li><strong>Build</strong> the map from OpenStreetMap and look at the preview.</li>
<li><strong>Write</strong> it to the radio. Only what changed is written, so later updates are quicker.</li>
<li>Save it as an <code>.n2map</code> file to use again.</li>
</ol>
<h2 id="radio">Open it on the radio</h2>
<p>Press <kbd>OK</kbd>, <kbd>6</kbd> Tools, and choose <strong>APRS Map</strong>, the last row. Or give a button the function APRS Map in the editor, under <strong>Buttons &amp; keys</strong>. <kbd>OK</kbd>, <kbd>6</kbd>, <kbd>8</kbd>, <kbd>1</kbd> opens the list of stations heard.</p>
<div class="notice info"><p>The map shares its space with the recordings. With a full map about 2½ hours of P25 calls fit instead of about 3½.</p></div>
<p class="small muted">Map data © OpenStreetMap contributors.</p>
"""))

# ------------------------------------------------------------------ paging / MDC
PAGES.append(dict(slug="guides/dm-32uv-fire-tones-mdc1200", by="n2ugs", nav="Fire tones and MDC-1200", crumb="Fire tones and MDC-1200",
	title="Fire Tone Paging (Quick Call II) and MDC-1200 on the Baofeng DM-32UV",
	h1="Fire tones and MDC-1200 on the DM-32UV",
	desc="A sound, a red screen and a flashing light on your Baofeng DM-32UV when a fire or EMS department is paged with Quick Call II tones, and the MDC-1200 unit ID of who is talking.",
	image="fire-page", read="4 min", proficiency="Intermediate",
	related=["guides/program-dm-32uv-cps", "guides/dm-32uv-p25-dmr-trunking", "guides/how-to-flash-dm-32uv"],
	faq=[("Can the DM-32UV decode fire pager tones?", "With sm00Z, yes. Add the departments in the editor and choose the channels that listen for them: FM, and experimentally P25, DMR and NXDN."),
		("How many departments can one channel watch?", "Up to 32."),
		("Can it replace my pager?", "Don't rely on it for that. It hears a page only while it is on the right channel, with a good signal and a charged battery."),
		("Does it hear pages sent as touch tones?", "Yes, 1 to 8 digits, since v3.7.0."),
		("Can a channel stay quiet until it is paged?", "Yes. On Fire Tones choose Quiet until paged for the channel."),
		("Does it show MDC-1200 unit IDs?", "Yes, on FM channels with Decode MDC IDs on. It shows the unit's ID, in hex, or the name you give it on the MDC Units page.")],
	body=f"""<p class="lead">sm00Z can tell you when a department is paged on an FM channel (experimentally also in P25, DMR and NXDN voice), and show the unit ID that many analog radios send. It only listens to both.</p>
<h2 id="fire">Fire and EMS tones (Quick Call II)</h2>
<p>Many fire and EMS departments are paged with two tones, one after the other, or with one long tone. When one of your departments is paged, the radio sounds an alert, flashes its light red and fills the screen in red with the department's name, until you press <kbd>OK</kbd>. The page stays in <strong>Tools › Alerts</strong>.</p>
{fig("fire-page", "A red screen: Fire/EMS page, Engine 1", "The page fills the screen and names the department.", maxw=266)}
<ol class="steps-big">
<li>In the <a href="{EDITOR}">editor</a> open <strong>Fire Tones</strong> and add a department.</li>
<li>Enter <strong>Tone A</strong> and <strong>Tone B</strong> in Hz (250 to 3200), or leave tone B empty for one long tone. Lengths go from 0.1 to 25.5 seconds. The built-in <strong>Quick Call II tone chart</strong> lists the standard tones, and <strong>Play</strong> lets you hear them.</li>
<li>On <strong>Channels</strong>, choose the department in the form of each channel that listens for it. A channel can watch 32 departments.</li>
<li>Look at <strong>Problems</strong>: it warns when two tones are too close to tell apart, or when no channel listens for a department.</li>
<li><strong>Write to Radio.</strong></li>
</ol>
<p><strong>Don't know the tones?</strong> Turn on <strong>Settings › Audio › Learn pager tones</strong> on the radio. It keeps the tones it hears, and the Fire Tones page lists them after you read the radio.</p>
<h2 id="mdc">MDC-1200: see who is talking</h2>
<p>Check <strong>Decode MDC IDs</strong> for an FM channel in the editor. When a radio sends its ID, Home shows it until 3 seconds after the transmission: in hex, or by the name you give it on the <strong>MDC Units</strong> page.</p>
<div class="notice"><p>In some places the law limits what you may listen to. Know your local rules.</p></div>
"""))

# ------------------------------------------------------------------ troubleshooting
PAGES.append(dict(slug="guides/dm-32uv-troubleshooting", by="n2ugs", nav="Troubleshooting and recovery", crumb="Troubleshooting",
	title="DM-32UV Troubleshooting: Cable, Failed Install, Recovery · sm00Z",
	h1="Troubleshooting and recovery",
	desc="Fix a Baofeng DM-32UV that won't connect or whose install stopped, restore it with Recovery, and go back to Baofeng's firmware.",
	image="flash-tasks", read="6 min", proficiency="Beginner",
	related=["guides/how-to-flash-dm-32uv", "guides/dm-32-vs-dm-32uv-vs-uv-32", "guides/program-dm-32uv-cps"],
	faq=[("The radio's screen is dark and its light blinks yellow. Is it broken?", "No. It is in update mode, waiting for the computer. Choose Radio Stuck in Update Mode in the flasher, or turn the radio off and on."),
		("The flasher says the radio doesn't respond after an update.", "That is normal on the DM-32UV. Turn the radio off and on, wait for its Home screen, and select Check Again."),
		("An install stopped halfway. Is my radio bricked?", "No. The installer never writes the bootloader. Leave the cable in and select Try Again."),
		("The radio doesn't transmit.", "Right: sm00Z only receives. PTT stops a scan and silences the radio while you hold it, nothing more. To transmit, go back to a firmware that can."),
		("How do I restore Baofeng's firmware?", "Restore the backup you made before the first install, with Recovery or with Restore in the flasher.")],
	body=f"""<p class="lead">Most problems come from the cable, another program that uses it, or a radio that needs to be turned off and on. The installer never writes the bootloader, so a failed install can be repeated.</p>
<h2 id="first">Try this first</h2>
<ol class="steps-big">
<li>Close every other radio program: Baofeng's CPS, CHIRP, an older sm00Z CPS.</li>
<li>Push the cable all the way in, at both ends. Use a USB port of the computer itself.</li>
<li>Turn the radio off and on, and wait for its Home screen.</li>
<li>Check the battery.</li>
</ol>
<h2 id="connect">The computer can't find the radio</h2>
<table><thead><tr><th>What you see</th><th>What to do</th></tr></thead><tbody>
<tr><td>No port in the list</td><td>Select <em>Show All Serial Ports</em>. Try another USB port. Is it the programming cable for the speaker-mic jack?</td></tr>
<tr><td>Port is busy</td><td>Another program still has the cable. Close it, or end it in Task Manager</td></tr>
<tr><td>The browser can't connect at all</td><td>Use Chrome or Edge on a computer. Safari can't use the cable, and we haven't tried sm00Z with Firefox. On an Android phone use the sm00Z app</td></tr>
<tr><td>The radio doesn't answer</td><td>Choose an FM channel, stop any scan, turn dual watch off, then turn the radio off and on</td></tr>
</tbody></table>
<h2 id="failed">Problems with an install or update</h2>
<table><thead><tr><th>What you see</th><th>What to do</th></tr></thead><tbody>
<tr><td>It stopped partway, or the radio stays dark</td><td>Leave the cable in and select <strong>Try Again</strong>. If that fails, open <strong>Flasher › Troubleshooting</strong>. It looks at the radio without changing it, and says what to do</td></tr>
<tr><td>The flasher doesn't know this radio or its firmware</td><td>It writes nothing, and there is no way around that. Your radio is as it was. Save the report it offers: it helps to add that version</td></tr>
<tr><td>Stop and read this</td><td>Your radio is one of the <a href="{{root}}guides/dm-32-vs-dm-32uv-vs-uv-32/#newer">newer ones</a>. sm00Z has never been tested on it</td></tr>
<tr><td>A backup or an install fails again and again</td><td>Cables with a CH340 chip can be unreliable. Try one with an FTDI, CP210x or PL2303 chip</td></tr>
<tr><td>No answer after the update</td><td>Turn the radio off and on, wait for its Home screen, select <strong>Check Again</strong>. If the power knob does nothing, take the battery out for a few seconds</td></tr>
<tr><td>The codeplug was not moved</td><td>The radio still uses the one it has. Turn it off and on and select <strong>Move my codeplug</strong> again</td></tr>
<tr><td>No channels on the radio</td><td>Open your saved codeplug file in the editor and select <strong>Write to Radio</strong></td></tr>
<tr><td>An older editor gives an error</td><td>A radio with sm00Z v2.0 or later needs editor 2.0.0 or later</td></tr>
</tbody></table>
{fig("flash-tasks", "The flasher's task list, with Restore, Radio Stuck in Update Mode and Troubleshooting", "The flasher's repair tools are on its first page.")}
<h2 id="fixer">Let the flasher find out what is wrong</h2>
<p><strong>Troubleshooting</strong> in the <a href="{FLASH}">flasher</a> asks what you see and names the simple things to try. Then it checks the radio over the cable: its start-up area, firmware, voice codec and factory calibration. The check only reads. Then it recommends one repair. If that doesn't help, open Troubleshooting again: it remembers what you tried and goes on with the next one.</p>
<h2 id="update-mode">Stuck in update mode</h2>
<p>In update mode the screen stays dark, or says "PC Loader Connected", and the light on top blinks yellow. Choose <strong>Radio Stuck in Update Mode</strong> in the <a href="{FLASH}">flasher</a>. It restarts the radio without a backup or an install.</p>
<h2 id="recovery">Recovery: put everything back</h2>
<p><strong>Recovery</strong> is in the menu of the Windows program and in the Android app. It works even when the firmware won't start. On Windows there is also a separate small program with the same page, <strong>sm00Z Rescue</strong>.</p>
<ol class="steps-big">
<li>Open <strong>Recovery</strong> and select <strong>Connect the radio</strong>.</li>
<li>Turn the radio <strong>off</strong>, connect the cable, and select <strong>The radio is off and plugged in</strong>.</li>
<li>Turn the radio <strong>on</strong> when it says so. The screen stays dark. That is normal.</li>
<li>Select <strong>Restore</strong> and pick the backup.</li>
</ol>
<p>On Windows the backups are in <code>Documents\\sm00Z Backups</code>, with a folder for each radio. <strong>Add older backups</strong> brings in ones made before.</p>
<h2 id="restore">Go back to Baofeng's firmware</h2>
<p>Restore a full backup made before the first install, with <strong>Recovery</strong>. The radio is then exactly as it was. If you only have the file the flasher saved, use <strong>Restore</strong> in the <a href="{FLASH}">flasher</a>.</p>
<h2 id="radio">On the radio</h2>
<table><thead><tr><th>What you see</th><th>What to do</th></tr></thead><tbody>
<tr><td>Keys locked</td><td>Hold <kbd>*</kbd></td></tr>
<tr><td>A trunked channel stays on FINDING or NO SITE</td><td>You may be out of range of that zone's sites. Try another zone, or <strong>Zones › Resume following</strong></td></tr>
<tr><td>A talkgroup is never heard</td><td>Is it locked out? Is it in the channel's list? Are its calls encrypted? Hold <kbd>#</kbd> and check that <strong>All talkgroups</strong> is chosen</td></tr>
<tr><td>Nothing is recorded</td><td><strong>Settings › Listening › Record calls</strong>. P25 and DMR calls are recorded. FM and air band channels need two things: a share of the space (<strong>Space for FM/AM</strong> on the same page), and <strong>Record its calls</strong> on the channel</td></tr>
</tbody></table>
<h2 id="report">Still stuck?</h2>
<p>When a step fails, the page offers a report. It shows you the whole text first. Then it is saved on your computer as <code>sm00z-report-….txt</code> and isn't sent anywhere. Your channels, names, IDs, positions, serial numbers and folders are left out. Attach it to a new issue at github.com/sm00z/cps/issues, and say what you did last. Issues are public. The <a href="{MANUAL}">sm00Z Manual</a> has a longer list of problems.</p>
<p>Please don't ask N2UGS, RadioFoundry or the other projects for help with sm00Z. They don't make it.</p>
"""))

# ------------------------------------------------------------------ which radio
PAGES.append(dict(slug="guides/dm-32-vs-dm-32uv-vs-uv-32", by="n2ugs", nav="DM-32 vs DM-32UV vs UV-32", crumb="DM-32 vs DM-32UV vs UV-32",
	title="DM-32 vs DM-32UV vs UV-32: Which Baofeng Do You Have?",
	h1="DM-32 vs DM-32UV vs UV-32: which Baofeng do you have?",
	desc="The Baofeng DM-32 and DM-32UV are the same DMR radio. The UV-32 looks alike but is analog only. How to tell them apart, and which one sm00Z runs on.",
	image="boot-screen", read="3 min", proficiency="Beginner",
	related=["guides/how-to-flash-dm-32uv", "compare", "guides/program-dm-32uv-cps"],
	faq=[("Are the DM-32 and DM-32UV the same radio?", "Yes. Baofeng sells the same DMR handheld under both names, and sm00Z runs on both. One exception: newer ones, whose own firmware is NRFB.01.050 or later, have another receiver part. sm00Z has never been tested on them."),
		("Will sm00Z work on the UV-32?", "No. The UV-32 is a different, analog-only radio."),
		("How can I tell if mine is a DM-32?", "Look for DMR in the radio's menus and channel modes, and check the model on the label under the battery.")],
	body=f"""<p class="lead"><strong>DM-32 and DM-32UV are the same DMR radio.</strong> The <strong>UV-32 is a different, analog-only radio</strong> that looks almost the same.</p>
<table><thead><tr><th></th><th>DM-32 / DM-32UV</th><th>UV-32</th></tr></thead><tbody>
<tr><td>Digital DMR</td><td>Yes</td><td>No, analog FM only</td></tr>
<tr><td>sm00Z firmware</td><td>Yes. Never tested on <a href="#newer">newer ones (NRFB)</a></td><td>No</td></tr>
<tr><td>sm00Z CPS</td><td>Yes</td><td>No</td></tr>
</tbody></table>
<h2 id="tell">How to tell which one you have</h2>
<ul>
<li><strong>The menus:</strong> a DM-32 / DM-32UV has DMR channels, contacts and talkgroups. A UV-32 has none.</li>
<li><strong>The label</strong> under the battery names the model.</li>
<li><strong>The box or listing:</strong> DMR, digital or Tier II means a DM-32 / DM-32UV.</li>
</ul>
<h2 id="newer">Newer DM-32UVs (NRFB)</h2>
<p>Radios that come with Baofeng's version <strong>NRFB.01.050</strong> or later have another receiver part. sm00Z has never been tested on them: the radio may not receive afterward, and nobody has tried going back. The name and the label don't tell the two kinds apart. The flasher does while Baofeng's firmware is on it: it reads the version from the radio, and warns you before it writes anything. With another project's firmware on it, it can't tell, and only asks.</p>
<h2 id="what-changes">What sm00Z changes on a DM-32UV</h2>
<div class="notice warn"><p><strong>The radio becomes receive only.</strong> It can't transmit with sm00Z. If you want to talk, choose another firmware: see the <a href="{{root}}compare/">comparison</a>.</p></div>
<p>sm00Z replaces Baofeng's firmware and keeps the radio's calibration and voice codec. The radio then follows P25, DMR Tier III, Connect Plus and Capacity Plus trunked systems, records P25 and DMR calls, and hears NXDN, D-STAR, M17, System Fusion, AM airband and APRS as well as FM and DMR.</p>
{fig("boot-screen", "The sm00Z start screen", "sm00Z's start screen.", maxw=300)}
<p>Ready? <a href="{{root}}guides/how-to-flash-dm-32uv/">Flash your DM-32UV</a>.</p>
"""))

# ------------------------------------------------------------------ comparison
CHECKED = "December 31, 2026"


def row(cls, *cells):
	head, *rest = cells
	return f"<tr{' class=' + chr(34) + cls + chr(34) if cls else ''}><td><strong>{head}</strong></td>" + "".join(f"<td>{c}</td>" for c in rest) + "</tr>"


def src(url, text="Source"):
	return f'<a href="{url}">{text}</a>'


ROWS = (
	("us", "sm00Z v3.8.0", "<strong>Receive only</strong>", "P25, DMR with text messages, NXDN, FM, AM airband, broadcast FM, APRS; experimental: D-STAR, M17, YSF, POCSAG, AIS, ACARS, weather alerts. Satellites and SSTV pictures only in a firmware you build (experimental)",
		"P25 Phase 1 with priorities, patches and zone following; DMR Tier III and Connect Plus. Experimental: P25 Phase 2 voice, Capacity Plus, NXDN Type-C", "P25 and DMR calls, about 3½ hours of P25, with a call log; FM and AM channels experimental",
		"sm00Z CPS: Windows program, Chrome or Edge, Android app", "GPL-3.0-or-later", '<a href="{root}guides/sm00z-features/">Features</a>'),
	("", "N2UGS Firmware cp37", "Both", "P25, DMR, NXDN, D-STAR, M17 with text messages, YSF with WIRES-X (experimental), FM, AM airband, APRS",
		"P25 Phase 1; Phase 2 receive only, experimental; DMR Tier III and Connect Plus", "Not listed", "N2UGS CPS and flasher in the browser", "Firmware GPL-3.0-or-later, CPS MIT", src("https://github.com/einsteine77/n2ugs-cps")),
	("", "RadioFoundry (no numbered releases)", "Both", "P25, DMR, NXDN, YSF, FM, AM airband, broadcast FM, APRS",
		"P25 Phase 1 and 2; DMR Tier III. Its table has no radio check of them on the DM-32UV yet", "Not listed", "Web installer and editor; works with qdmr", "MIT", src("https://github.com/radiofoundry/radiofoundry")),
	("", "NXDN-P25-DM32 2026.12.31, by lyra XE1POC", "Both", "P25, DMR, NXDN, M17, YSF with WIRES-X, D-STAR, FM, AM, broadcast FM, APRS, AIS, satellites; experimental: dPMR, ACARS, VDL2, POCSAG",
		"P25 Phase 1, DMR Tier III, NXDN Type-C; Capacity Plus experimental, not yet tried with a real repeater. Separate builds for P25 Phase 2, and for TETRA with LoRa APRS",
		"Replay of DMR calls", "Web CPS and flasher, Spanish and English", "GPL-3.0-or-later", src("https://github.com/donttellmeimcute/DM32-nxdn-p25")),
	("", "OpenDMR 0.13.4", "Both; TETRA receive only", "DMR, P25, NXDN, M17, YSF, D-STAR, TETRA, FM, AM, broadcast FM, APRS, ACARS, weather alerts, satellites, SSTV", "P25 Phase 1, receive only", "Not listed",
		"Its own CPS and flasher, an HTML page", "Its own terms, non-commercial", src("https://github.com/va3bpf/OpenDMR")),
	("", "WaveX 1.8", "Both; also a listen-only build", "DMR, P25, NXDN, YSF with WIRES-X, M17, D-STAR, dPMR, FM, AM airband, broadcast FM, APRS, POCSAG and FLEX pagers, weather alerts, SSTV", "Receive: P25, DMR Tier III, NXDN. Says not checked on a live system", "Not listed",
		"WaveX CPS; installs from the browser", "GPL-3.0", src("https://github.com/uv32-wavex/wavex-dm32")),
	("", "RadioWorks P2.5.2, by W2WFP", "Both", "DMR, P25, NXDN, FM, AM airband, broadcast FM, APRS, MDC-1200 and two-tone pages", "P25 Phase 1 and 2, DMR Tier III, Capacity Plus and Linked Capacity Plus; beta: Connect Plus (receive only), Capacity Max", "Not listed", "RadioWorks CPS for Windows and macOS", "MIT", src("https://github.com/w2wfp/radioworks")),
	("", "Baofeng's own firmware", "Both", "DMR Tier I and II, FM, digital APRS; receives AM airband, broadcast FM and NOAA weather with alerts", "Not listed", "Digital recording, 10 hours (Baofeng's figure)",
		"Baofeng's CPS; NeonPlug, below", "Proprietary", src("https://www.baofengradio.com/products/dm-32uv")),
)
WHAT = "\n".join(row(*r[:6]) for r in ROWS)
WITH = "\n".join(row(*r[:2], *r[6:]) for r in ROWS)

PAGES.append(dict(slug="compare", by="sm00z", nav="Firmware compared", crumb="DM-32UV firmware compared",
	title="Baofeng DM-32UV Firmware Compared (December 2026)",
	h1="Baofeng DM-32UV firmware compared",
	desc="sm00Z, N2UGS, RadioFoundry, NXDN-P25-DM32, OpenDMR, WaveX, RadioWorks and Baofeng's own firmware for the DM-32UV: transmit, modes, trunking, recording, license and software.",
	read="5 min", related=["guides/how-to-flash-dm-32uv", "guides/dm-32uv-p25-dmr-trunking", "changelog"],
	faq=[("Which one is for listening only?", "sm00Z. Every way to transmit is left out of it. The others are made to transmit; WaveX also offers a listen-only build."),
		("Which one should I use to talk?", "Any of the others, with the license your area requires. N2UGS's firmware is the closest to sm00Z: sm00Z is made from it."),
		("Which ones receive P25 trunked systems?", "sm00Z, N2UGS, RadioFoundry, NXDN-P25-DM32, OpenDMR, WaveX and RadioWorks list P25 Phase 1. sm00Z, N2UGS, RadioFoundry, NXDN-P25-DM32 and RadioWorks also list Phase 2. Baofeng's firmware has no P25."),
		("Can I switch between them?", "Yes. Make a full backup first. Each one keeps channels its own way, so expect to program the radio again with that project's software.")],
	body=f"""<p class="lead">Several free firmware projects run on the Baofeng DM-32UV. This table shows what each one says it does.</p>
<div class="tldr"><p><strong>Who wrote this:</strong> the sm00Z Project, which makes sm00Z. Judge accordingly. The facts come from each project's own page, checked on <strong>{CHECKED}</strong>. We didn't test the other projects. "Not listed" means their page doesn't mention it, not that it can't be there. These projects change every few days: follow the source link for the latest.</p></div>
<h2 id="table">Side by side</h2>
<table><thead><tr><th>Firmware</th><th>Receive or transmit</th><th>Modes</th><th>Trunking</th><th>Recording</th></tr></thead><tbody>
{WHAT}
</tbody></table>
<h2 id="terms">Software and license</h2>
<table><thead><tr><th>Firmware</th><th>Programming software</th><th>License</th><th>More</th></tr></thead><tbody>
{WITH}
</tbody></table>
<h2 id="software">Programming software without a firmware</h2>
<p><a href="https://github.com/infamy/NeonPlug">NeonPlug</a> (2026.11.0, MIT) is a web editor for the DM-32UV on Baofeng's firmware, and for some other radios. It isn't firmware, and it isn't for sm00Z.</p>
<h2 id="choose">Which one fits</h2>
<ul>
<li><strong>You only want to listen,</strong> mostly to P25 trunked systems on VHF or UHF: sm00Z. It has priorities, recordings and a zone that follows you, and no key can transmit by mistake.</li>
<li><strong>You want to talk too,</strong> with much the same screens: N2UGS Firmware.</li>
<li><strong>You have several kinds of radio,</strong> or want to write firmware yourself: RadioFoundry. It runs on many DMR radios.</li>
<li><strong>You want to try the newest experiments,</strong> such as TETRA receive: NXDN-P25-DM32 or OpenDMR. For satellites and SSTV: WaveX, OpenDMR or NXDN-P25-DM32. To receive only: sm00Z, in a firmware you build (experimental).</li>
<li><strong>You use WIRES-X rooms:</strong> WaveX, NXDN-P25-DM32 or N2UGS Firmware.</li>
<li><strong>You want what Baofeng supports:</strong> stay with its firmware.</li>
</ul>
<h2 id="same">What they share</h2>
<p>These projects build on each other. sm00Z is a fork of N2UGS Firmware, which grew from RadioFoundry, Open25-DM32, NXDN-P25-DM32 and RadioWorks. The <a href="{{root}}credits/">credits</a> name them all.</p>
<h2 id="before">Before you change firmware</h2>
<p>The free ones are made by volunteers and come without a warranty. Make a full backup of the radio first. With one from <strong>Recovery</strong> you can always go back to exactly what you had.</p>
<p>Found a mistake in this table? Then the project's own page is right.</p>
"""))

# ------------------------------------------------------------------ changelog
RELEASES = (
	("v3.8.0", "2026-12-31", "December 31, 2026", "Satellites and pictures by radio for a firmware of your own, names that are no longer cut off, and corrected documents.", (
		"Satellites: when the space station and up to 9 others pass over you, a reminder before a pass, and the frequency followed during it. Only in a firmware you build. Experimental.",
		"SSTV pictures: 10 formats, drawn on the screen as they come in, the last 10 kept on the radio. Only in a firmware you build. Experimental.",
		"No name or setting is cut in the middle on the radio's screen any more, in English or Spanish, in any display style.",
		"Fixed: the time of recordings goes on when GPS is lost, and is no longer a day off around midnight.",
		"Fixed: Record calls set to Priority only kept no P25 Phase 2 call, and Manual looked for the wrong talk groups in them.",
		"sm00Z CPS: two radio settings are new there. Trunk for NXDN channels follows an NXDN Type-C trunked system (experimental), and Reply window for DMR is how long the radio stays with a call's talkgroup.",
		"Fixed: on a trunked NXDN channel that wasn't marked RX Only, the radio kept trying to register, which it can't: nothing was ever sent, but it interrupted what it heard.",
		"sm00Z CPS: opening a CSV table with fewer rows asks whether to keep or remove the other entries. Before, it removed them.",
		"sm00Z CPS: a codeplug saved for qdmr holds FM and DMR channels only, and says how many others it left out. Before, they were saved wrongly.",
		"Recovery and sm00Z Rescue also recognize RT Systems and AIOC cables, as the flasher does.",
		"Flasher and Recovery say when the computer answered the radio too late, instead of blaming the cable. The flasher no longer gives steps for a USB network mode this radio doesn't have.",
		"The manual, the guides, the comparison and the website were checked line by line against the firmware. Corrected, among others: 700 and 800 MHz (experimental, not impossible), Receive sensitivity, what a startup PIN protects, and what an import replaces.",
		"The remaining English texts of the CPS and the app are translated.")),
	("v3.7.0", "2026-12-30", "December 30, 2026", "The biggest update so far: more to listen to, an alert list, and a firmware you can put together yourself.", (
		"P25 Phase 2 calls on trunked systems are heard, recorded and logged. Experimental.",
		"System Fusion (YSF) on ham repeaters, both kinds of voice. Motorola Capacity Plus, one site. Both experimental.",
		"Boats (AIS), aircraft's messages (ACARS) and pagers (POCSAG), each with a page under Tools. Experimental.",
		"An FM radio page with 20 presets, station names, texts and traffic news.",
		"Tools › Alerts keeps pages, P25 and DMR emergencies and US weather alerts. Each kind has its own sound, color and time on the screen.",
		"US weather alerts on the NOAA channels. After the update they are on for watches and warnings: Settings › Alerts. Experimental.",
		"Pages sent as touch tones, pages in digital voice, channels that stay quiet until their page, and pager tones the radio learns.",
		"One scan over several zones, P25 trunked channels in a scan, a spectrum page, and Monitor that opens a quiet P25 channel.",
		"FM and air band channels can be recorded. Off at first. Experimental.",
		"10-codes, MGRS positions, miles and feet, a red theme for the night, softer key sounds, an APRS frequency of your own.",
		"A codeplug password for reading, writing or both. It replaces the CPS read PIN.",
		"A safe start after two crashes in a row, or by holding the lower side key while turning on.",
		"Build your own firmware: the CPS builds one with only the features you choose.",
		"sm00Z CPS: search everything, edit with one click, right-click menus, CHIRP files, RadioReference import of DMR trunked systems.",
		"Fixed: P25 calls announced while the radio is busy, or in packet form with their own channel numbers, are no longer missed.",
		"Fixed: clear DMR calls are no longer muted as encrypted, and a call on the other time slot is no longer played.",
		"Fixed: loud voices no longer close the FM squelch, and DCS opens sooner.",
		"Fixed: the codeplugs of two radios can no longer be mixed, and unsaved work is never replaced without asking.",
		"The radio's menus are in English and Spanish only. The CPS and the app keep all 12 languages.",
		"The APRS map follows the Units setting, metric at first. It always showed miles in the North America region.",
		"Lists from RadioReference and CHIRP bring in every mode the radio receives. AM, D-STAR, M17 and System Fusion channels were left out.",
		"The US cellular bands can no longer be tuned.",
		"Settings › Talk &amp; listen is called Listening. The last 16 KB of the recordings' space now hold the list of boats.")),
	("v3.6.10", "2026-12-27", "December 27, 2026", "Better reception. The fixes come from RadioFoundry, the project sm00Z is built on.", (
		"FM: on a channel with a tone, long transmissions no longer pull the receiver off frequency.",
		"DMR: strong signals no longer overload the receiver.",
		"P25 and NXDN: the start of a weak or disturbed call is found more often.",
		"P25 trunking: a dropout of up to 3 seconds no longer makes the radio search for the control channel. It was 1 second.",
		"DMR: a call that follows one cut off in the middle is no longer missed.",
		"DMR: a channel saved with the wide 25 kHz filter now works, and a disturbed call no longer raises a false emergency alert.",
		"P25 and NXDN: a channel that did not open at once is tried again every second.",
		"DMR Tier III: the radio remembers 16 neighbor sites. It was 4.",
		"RX past bands: the radio refuses what it cannot receive, 628 to 761 MHz and above 880 MHz. From 761 MHz up it hears better.",
		"Radios with the newer receiver chip: better P25 and NXDN reception. This was not tested on such a radio.",
		"A setting changed while the radio is very busy is no longer lost.",
		"sm00Z CPS and the app: What's new shows everything sm00Z can do on a first visit, and what changed after an update.")),
	("v3.6.9", "2026-12-26", "December 26, 2026", "The first public version: firmware, sm00Z CPS, sm00Z Rescue and the Android app. Earlier versions were private.", (
		"One version number for everything.",
		"sm00Z for Android: the CPS, the flasher, Recovery and the recordings on a phone or tablet.",
		"The CPS, sm00Z Rescue and the app are in 12 languages. The translations were not checked by native speakers.",
		"A safer first installation: a checked backup is required, and the flasher stops at a radio it doesn't know.",
		"A guided start for the first channels, and step-by-step help for a radio that won't start.",
		"The programs can look for a newer version, if you allow it.",
		"The flasher installs sm00Z. Any other firmware file can be picked by hand.",
		"Morse is read from beeps too, not only from taps.")),
	("v2.0.3", "2026-12-24", "December 24, 2026", "Private test: firmware v2.0.3, sm00Z CPS 2.0.3.", (
		"DMR text messages are received and shown, never answered.",
		"Callers get names from the DMR ID database and the MDC units page.",
		"New under Tools, both experimental: Monitor Scan and Morse.",
		"A startup PIN. French and Italian menus. Memory readings in Diagnostics.",
		"System Fusion (YSF) and menu rows only a transmitter uses are removed.")),
	("v2.0.2", "2026-12-24", "December 24, 2026", "sm00Z CPS 2.0.2, sm00Z Rescue 0.3.0. The firmware is v2.0.1, unchanged.", (
		"Recovery, the full backup and restore, is in the program's menu.",
		"Each radio has its own backup folder with a name. Older backups can be added.",
		"The forms offer only what a listen-only radio uses.",
		"A complete manual under Guides. New texts and pictures on every page.",
		"The programs no longer send statistics to N2UGS.")),
	("v2.0.1", "2026-12-24", "December 24, 2026", "Firmware v2.0.1, sm00Z CPS 2.0.1.", (
		"The radio stays on the strongest P25 site. It compares the sites after power-on, goes back to one it lost for a moment, and looks for a stronger one between calls.",)),
	("v2.0", "2026-12-23", "December 23, 2026", "Firmware v2.0, sm00Z CPS 2.0.0, sm00Z Rescue 0.2.0.", (
		"P25 and DMR calls are recorded, about 3½ hours of P25. A call log keeps about 10,000 calls.",
		"The zone can follow the site you hear. P25 sites are remembered while the radio is off.",
		"Room for 4,000 channels, 500 zones and 10,000 contacts.",
		"Nearly every setting can be made in the editor.",
		"A cable pulled during a codeplug write does no harm: the old codeplug stays in use.",
		"Move my codeplug brings a v1.2 radio over with one button.",
		"sm00Z Rescue: a full backup and restore of the radio.")),
	("v1.2", "2026-12-20", "December 20, 2026", "Firmware v1.2, sm00Z CPS 1.2.0.", (
		"The flasher installs sm00Z by default. Other firmware is in a menu and marked as not sm00Z.",)),
	("v1.1.1", "2026-12-20", "December 20, 2026", "sm00Z CPS 1.1.1. The firmware is v1.1, unchanged.", (
		"The Windows program starts even when its port is taken.",)),
	("v1.1", "2026-12-20", "December 20, 2026", "Firmware v1.1, sm00Z CPS 1.1.0.", (
		"Patched calls of Priority 1 talkgroups are followed.",
		"Home shows the frequency in use on a trunked channel.",
		"Every talk group can be turned on from the radio.",
		"Fixes from RadioWorks, RadioFoundry and lyra XE1POC, and faster loading of trunked channels.")),
	("v1.0", "2026-12-18", "December 18, 2026", "Firmware v1.0, sm00Z CPS 1.0.0. The first version.", (
		"Receive only: every way to transmit is left out of the firmware.",
		"P25 Phase 1 trunking with priorities 1 to 3, lockouts and roaming between sites.",
		"An editor without transmit settings, with the RadioReference import for P25 systems.")),
)


def release(v, day, text, what, items):
	return (f'<h2 id="{v.replace(".", "-")}">{v}</h2>\n<p class="small muted"><time datetime="{day}">{text}</time> · {what}</p>\n<ul>\n'
		+ "\n".join(f"<li>{i}</li>" for i in items) + "\n</ul>")


PAGES.append(dict(slug="changelog", by="sm00z", nav="Changelog", crumb="Changelog",
	title="Changelog · sm00Z for the Baofeng DM-32UV",
	h1="Changelog",
	desc="What changed in each release of the sm00Z firmware and sm00Z CPS for the Baofeng DM-32UV, newest first.",
	related=["guides/how-to-flash-dm-32uv", "compare"],
	body=f"""<p class="lead">What changed in each sm00Z release, newest first. To see your version, on the radio: <kbd>OK</kbd>, <kbd>7</kbd> Settings, <kbd>8</kbd> My radio, <strong>About</strong>.</p>
""" + "\n".join(release(*r) for r in RELEASES) + """
<h2 id="before">Before sm00Z</h2>
<p>sm00Z started from N2UGS Firmware cp29. Its earlier history is in <a href="https://github.com/einsteine77/n2ugs-cps">N2UGS's repository</a>.</p>
"""))

# ------------------------------------------------------------------ credits: only the frame. The text between the
# markers in credits/index.html is written there and kept by every run.
PAGES.append(dict(slug="credits", by="", nav="Credits", crumb="Credits", keep="credits",
	title="Credits and Licenses · sm00Z",
	h1="Credits and licenses",
	desc="The projects and people whose work sm00Z is built on, and the licenses it is under.",
	body=""))
