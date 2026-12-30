#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 The sm00Z Authors
# Scanner fork: builds the Windows program on Linux without Wine (Wine isn't needed: the icon and version go in with
# resedit, the installer is made by NSIS's own Linux makensis). Run from this folder after tools/offline_zip.py:
#   sh build-windows.sh
set -e
export TZ=UTC	# file times in the archives say nothing about where it was built
# the whole site, as the program serves it (no repository, build tools or Windows program folders, and none of the
# browser checks' leftovers: Playwright, screenshots or saved codeplugs)
rm -rf site && mkdir site
(cd .. && tar --exclude=./.git --exclude=./electron --exclude=./tools --exclude=./server --exclude=./downloads --exclude=./sm00z --exclude=./rescue --exclude=./.vscode --exclude=./.github --exclude=./AGENTS.md \
	--exclude=./node_modules --no-wildcards-match-slash --exclude='./[a-z]-*.png' --exclude='./t*.png' --exclude='./*.bin' -cf - .) | (cd site && tar -xf -)
# sm00Z Rescue inside it: its page in the site, its files beside main.js
mkdir -p site/rescue rescue
cp -r ../rescue/app site/rescue/
mkdir -p site/rescue/test && cp ../rescue/test/sim.js site/rescue/test/	# Recovery in practice mode, where the fixer leads
cp ../rescue/host.js ../rescue/files.js ../rescue/preload.js rescue/
cp ../static/img/icon-512.png icon.png
# the firmware builder's files (Build your own firmware): the kit from the firmware's sm00z/make-kit.py and the Windows
# compiler from tools/pack_compiler.mjs. The page's list has to be the kit's own
for f in kit.json.gz compiler.br compiler.br.id; do [ -f builder/parts/$f ] || { echo "missing: electron/builder/parts/$f"; exit 1; }; done
node -e 'const z=require("zlib"),f=require("fs"),k=JSON.parse(z.gunzipSync(f.readFileSync("builder/parts/kit.json.gz"))),p=JSON.parse(f.readFileSync("../data/picker.json"));if(k.id!==p.id){console.log("data/picker.json is not of this kit");process.exit(1)}'
npm install --no-audit --no-fund
npm install --no-save resedit@2
rm -rf dist
npx electron-builder --win dir --x64 -c.win.signAndEditExecutable=false
# the program's icon in the sizes Windows shows (Pillow)
mkdir -p dist/.icon-ico
python3 -c "from PIL import Image; Image.open('icon.png').save('dist/.icon-ico/icon.ico', append_images=[Image.open(f'../static/img/icon-{n}.png') for n in (16, 24, 32, 48)], sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])"
ICO=dist/.icon-ico/icon.ico
NAME=$(node -p "require('./package.json').productName")
BUILD=$(node -p "require('../data/build.json').build || 0")	# 0: a release
NUM=$(node -p "require('./package.json').version")
VER=$NUM; [ "$BUILD" = 0 ] || VER=$NUM-build$BUILD
node stamp-exe.mjs "dist/win-unpacked/$NAME.exe" "$ICO" "$VER" "$NAME" "Programming software for radios with sm00Z" "$BUILD"
cp ../LICENSE dist/win-unpacked/LICENSE.txt
cp ../NOTICE dist/win-unpacked/NOTICE.txt
cp -r ../LICENSES dist/win-unpacked/LICENSES
node uninstall-list.mjs dist/win-unpacked dist/uninstall-list.nsh	# what the uninstaller removes, and nothing else
N=$HOME/.cache/electron-builder/nsis/nsis-3.0.4.1
if [ -x $N/linux/makensis ]; then
  NSISDIR=$N $N/linux/makensis -V2 -DVER="$VER" -DVER4="$NUM.$BUILD" -DAPP="$NAME" installer.nsi
else
  makensis -V2 -DVER="$VER" -DVER4="$NUM.$BUILD" -DAPP="$NAME" installer.nsi   # Ubuntu: sudo apt install nsis
fi
(cd dist/win-unpacked && zip -qr9 "../sm00Z-CPS-Scanner-Portable-$VER.zip" .)
ls -la dist/*.exe dist/*.zip
