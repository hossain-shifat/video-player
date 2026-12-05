#!/usr/bin/env sh
# FLUX launcher (Linux / macOS). ./flux.sh = development, ./flux.sh start = production.
if ! command -v node >/dev/null 2>&1; then
    echo "Node.js 20.19+ is required. Install it (https://nodejs.org or: sudo apt install nodejs npm) and run this again." >&2
    exit 1
fi
exec node "$(dirname "$0")/flux.js" "$@"
