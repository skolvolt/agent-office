#!/bin/sh
cd "$(dirname "$0")" || exit 1
command -v python3 >/dev/null || { echo "Agent Office needs Python 3.9 or newer. Install it with your package manager, for example: sudo apt install python3"; exit 1; }
exec python3 office.py "$@"
