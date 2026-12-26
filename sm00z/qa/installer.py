#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 The sm00Z Authors
"""The Windows installer and uninstaller, really run (from WSL): electron/installer.nsi with a few small files, a name and
an ID of its own, into a new folder in Windows' temp folder that already holds files of a user. After install, update and
uninstall the user's files must be there, and nothing of the program, its registry keys or its shortcuts.
python3 sm00z/qa/installer.py"""
import os
import subprocess
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
APP, ID = "sm00Z installer test", "org.sm00z.installertest"
run = lambda *a, **k: subprocess.run(a, check=True, capture_output=True, text=True, **k).stdout.strip()
win = lambda p: run("wslpath", "-w", p)
wtemp = run("wslpath", "-u", run("cmd.exe", "/c", "echo %TEMP%", cwd="/mnt/c"))
work = tempfile.mkdtemp(prefix="sm00z-installer-", dir=wtemp)
put = lambda p, t: (os.makedirs(os.path.dirname(p), exist_ok=True), open(p, "w").write(t))


def build(ver, files):
	src = os.path.join(work, "src" + ver)
	for f in files:
		put(os.path.join(src, f), ver)
	exe, lst = os.path.join(work, f"setup{ver}.exe"), os.path.join(work, f"list{ver}.nsh")
	run("node", "uninstall-list.mjs", src, lst, cwd=ROOT + "/electron")
	run("makensis", "-V2", f"-DVER={ver}", f"-DVER4={ver}.0.0.0", f"-DAPP={APP}", f"-DID={ID}", f"-DFILES={src}", f"-DLIST={lst}", f"-DOUT={exe}", "installer.nsi", cwd=ROOT + "/electron")
	return exe


def tree():
	return sorted(os.path.relpath(os.path.join(a, f), home) for a, _, fs in os.walk(home) for f in fs)


def reg(key):
	return subprocess.run(["reg.exe", "query", key], capture_output=True, cwd="/mnt/c").returncode == 0


keys = [rf"HKCU\Software\{APP}", rf"HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\{ID}"]
assert not any(map(reg, keys)), "a test installation is there already"
home = os.path.join(work, "someones-files")		# no spaces: /D= takes no quotes
own = ["letter.txt", "resources/mine.txt", "Photos/cat.jpg", "old.dll.txt"]
for f in own:
	put(os.path.join(home, f), "mine")
v1 = build("1", [APP + ".exe", "resources/app.asar", "locales/en.pak", "old.dll", "a $name.txt"])
v2 = build("2", [APP + ".exe", "resources/app.asar", "locales/en.pak", "new/deep/x.dll"])
for exe, has, gone in ((v1, "old.dll", "new/deep/x.dll"), (v2, "new/deep/x.dll", "old.dll")):
	subprocess.run([exe, "/S", f"/D={win(home)}"], check=True, cwd=work)
	assert has in tree() and gone not in tree() and set(own) <= set(tree()), tree()
	assert open(os.path.join(home, "resources/app.asar")).read() == ("1" if exe == v1 else "2")
	assert all(map(reg, keys))
	print("ok   installed", os.path.basename(exe))
subprocess.run([os.path.join(home, "Uninstall.exe"), "/S"], check=True, cwd=work)
for _ in range(60):		# the uninstaller goes on as a copy of itself
	if not any(map(reg, keys)) and tree() == sorted(own):
		break
	time.sleep(0.5)
assert tree() == sorted(own), tree()
assert not any(map(reg, keys)), "registry keys left"
assert sorted(os.listdir(home)) == ["Photos", "letter.txt", "old.dll.txt", "resources"], os.listdir(home)
links = [run("wslpath", "-u", run("powershell.exe", "-NoProfile", "-Command", f"[Environment]::GetFolderPath('{d}')", cwd="/mnt/c")) for d in ("Desktop", "Programs")]
assert not any(APP in f for d in links for f in os.listdir(d)), "shortcuts left"
print("ok   uninstalled: the user's 4 files stay, nothing of the program is left")
print("INSTALLER ok, test files in", os.path.basename(work))
