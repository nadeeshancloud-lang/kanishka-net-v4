#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$PWD/.runtime/node/bin:$PWD/.runtime/yt/bin:$PATH"
exec node index.js "$@"
