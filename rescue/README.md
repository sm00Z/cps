<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 The sm00Z Authors -->

# sm00Z Rescue

Full backup and restore for the Baofeng DM-32UV. It saves both of the radio's memory chips to one file on your computer
and can put them back.

**The backup is the whole radio, not only its channels.** If the radio works when you make it, restoring it on that radio
brings back the same working state. Anything changed after the backup is lost, a fault that was in its memory comes back
too, and broken hardware stays broken.

It works through the radio's built-in loader, so it's made to work even when the firmware won't start.

The same page is **Recovery** in sm00Z CPS. Use whichever you like: both show the same radios and backups.

## What it does

| Button | What happens | Changes the radio? |
|---|---|---|
| Back up | Saves both chips (1 MB program memory, 16 MB data memory) and checks them against the radio. Up to about 25 minutes | No |
| Check | Compares the radio with a backup and shows what's different | No |
| Restore | Writes only what's different, then checks the whole radio | Yes, after you confirm |

It never writes the bootloader. A normal restore never writes the factory calibration. It refuses a backup made from a
different radio, a damaged file, and a backup that doesn't hold both chips.

## Start it

1. Unzip the whole folder and run `sm00Z Rescue.exe`. Nothing is installed. Windows may say the publisher is unknown:
   click **More info**, then **Run anyway**.
2. Close sm00Z CPS if it's connected to the radio.
3. Follow the steps on the screen: radio off, cable in, click the button, then turn the radio on.

The radio's screen stays dark while it's connected. When you're done, click **Finish and restart the radio**.

The title of the window shows the version. It is the same as that of the sm00Z CPS made with it.

## Language

Choose the **Language** at the top before you connect the radio. Rescue starts in your computer's language if it has it:
English, Spanish, Portuguese, French, Italian, German, Polish, Russian, Serbian, Greek, Malay or Filipino. No native
speaker has checked the translations: if a warning is unclear, choose English. The technical log keeps the details of an
error in English, the choice between several cables is in English, and the word that confirms a calibration repair is
**REPAIR** in every language.

## Where the backups are

Backups go to `Documents\sm00Z Backups`, in a folder for each radio. Copy each backup to a USB drive or another
computer: it may be the only copy of that radio's factory calibration.

## Your radios and backups

| Button | What it does |
|---|---|
| Rename | Gives a radio a name, such as Radio 1. Its folder gets the same name |
| Sort them by radio | Shown when backups lie loose in the backups folder, as version 0.2 left them. Moves each into its radio's folder |
| Add older backups | Finds the full backups in a folder or in files you choose, matches each to its radio and copies it in. The originals stay |
| Change folder | Keeps the backups somewhere else, and offers to copy the ones you have |

No backup is ever overwritten or deleted. Older versions of Rescue don't find backups in the radios' folders, so replace them with this one.

## Choosing a backup

Choosing a file never starts a check or a restore. A page shows its date, the firmware in it and the radio it's from,
with a list of checks:

| Check | If it isn't right |
|---|---|
| The file is intact and holds both chips | The file is refused |
| It's from a DM-32UV | Stops |
| It was made from this radio | Stops |
| It holds firmware | Stops when there's none, a note when it isn't recognized |
| Its factory calibration is the same as the radio's | A note |
| Its bootloader is the same as the radio's | A note |
| This radio has a full backup from the last 7 days that still opens | A note |

Then you start the comparison, which only reads. A restore asks once more before it writes.

## If a restore is interrupted

The radio may not start. Turn it off, connect again, and restore the same backup. Only what's still missing is written.

## Emergency: repair the factory calibration

The calibration is measured at the factory for each radio. The repair option shows only when the radio's calibration is
missing or different from the backup, and only for that radio's own backup. You type REPAIR to confirm. Don't use it unless
the radio stopped receiving properly or its calibration is missing.

## Backups from December 2026

Backups the sm00Z editor made with both chips work here too. They don't hold the radio's ID, so they're matched by the
factory calibration.
