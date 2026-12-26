@echo off
rem SPDX-License-Identifier: MIT
rem Copyright (c) 2026 N2UGS and The sm00Z Authors
rem sm00Z CPS loader (from N2UGS): serves this folder on http://localhost:8320 and opens the flasher.
rem Web Serial needs Chrome or Edge, and a secure origin: localhost counts as one.
cd /d "%~dp0"
where py >nul 2>nul && (set PY=py -3) || (set PY=python)
start "" "http://localhost:8320/flash/"
%PY% -m http.server 8320 --bind 127.0.0.1
