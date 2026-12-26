#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 The sm00Z Authors
# Builds sm00Z Rescue for Windows on Linux without Wine, with the tools the editor's build installed (run
# electron/build-windows.sh once first). Run after tools/stamp.py:  sh build-windows.sh
# The version is the CPS's (sm00z/set_build.py). Output: dist/sm00Z-Rescue-<version>.zip (unzip anywhere and run "sm00Z Rescue.exe"; nothing is installed).
set -e
export TZ=UTC	# file times in the archives say nothing about where it was built
cd "$(dirname "$0")"
# the clean-up below is only ever for this folder's own output
grep -q '"name": "sm00z-rescue"' package.json || { echo "not the rescue folder: nothing done" >&2; exit 1; }
TOOLS=../electron/node_modules
[ -x $TOOLS/.bin/electron-builder ] || { echo "run electron/build-windows.sh once first" >&2; exit 1; }
BUILD=$(node -p "require('../data/build.json').build || 0")	# 0: a release
VER=$(node -p "require('./package.json').version"); [ "$BUILD" = 0 ] || VER=$VER-build$BUILD
# only what the page loads: its own files, the flasher's modules, the loader and the board data
rm -rf ./site ./dist && mkdir -p site/rescue site/static/js site/static/css site/data
cp -r app site/rescue/
cp -r ../static/js/flasher ../static/js/diag.js ../static/js/program.js ../static/js/i18n.js ../static/js/langs.js ../static/js/theme.js ../static/js/mark.js site/static/js/
rm -f site/static/js/flasher/fake*.js
cp ../static/css/tokens.css site/static/css/
mkdir site/static/fonts && cp ../static/fonts/*.woff2 ../static/fonts/OFL-*.txt site/static/fonts/
cp ../data/flash-boards.json ../data/c7000-stub.json ../data/build.json site/data/
cp ../static/img/icon-512.png icon.png
$TOOLS/.bin/electron-builder --win dir --x64 -c.win.signAndEditExecutable=false
python3 -c "from PIL import Image; Image.open('icon.png').save('dist/icon.ico', append_images=[Image.open(f'../static/img/icon-{n}.png') for n in (16, 24, 32, 48)], sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])"
node ../electron/stamp-exe.mjs "dist/win-unpacked/sm00Z Rescue.exe" dist/icon.ico "$VER" "sm00Z Rescue" "Full backup and restore for the Baofeng DM-32UV" "$BUILD"
cp README.md "dist/win-unpacked/README.txt"
cp ../LICENSE dist/win-unpacked/LICENSE.txt
cp ../NOTICE dist/win-unpacked/NOTICE.txt
cp -r ../LICENSES dist/win-unpacked/LICENSES
(cd dist && mv win-unpacked "sm00Z Rescue" && zip -qr9 "sm00Z-Rescue-$VER.zip" "sm00Z Rescue")
ls -la dist/*.zip
