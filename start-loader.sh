#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 N2UGS and The sm00Z Authors
# sm00Z CPS loader (from N2UGS): serves this folder on http://localhost:8320 (Chrome/Edge for Web Serial)
cd "$(dirname "$0")"
( sleep 1; xdg-open http://localhost:8320/flash/ 2>/dev/null || open http://localhost:8320/flash/ ) &
exec python3 -m http.server 8320 --bind 127.0.0.1
