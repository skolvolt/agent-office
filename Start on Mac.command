#!/bin/sh
cd "$(dirname "$0")" || exit 1
python3 --version >/dev/null 2>&1 || { echo "Agent Office needs Python, which is free. Install it from the page that opens now, then open this file again."; open https://www.python.org/downloads/; exit 1; }
exec python3 office.py "$@"
