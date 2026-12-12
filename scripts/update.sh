#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  echo "Commit or stash tracked edits before updating."; exit 1
fi
if [[ "$(git branch --show-current)" != "main" ]]; then
  echo "Switch to the main branch before running this updater."; exit 1
fi
git pull --ff-only
export PATH="$PWD/.runtime/node/bin:$PWD/.runtime/yt/bin:$PATH"
if [[ -x .runtime/yt/bin/pip ]]; then
  .runtime/yt/bin/pip install --disable-pip-version-check "yt-dlp[default]==2026.12.6"
fi
npm ci --omit=dev --no-audit --no-fund
npm test
npm run doctor
if command -v pm2 >/dev/null 2>&1 && pm2 describe kanishka-net-v4 >/dev/null 2>&1; then
  pm2 startOrRestart ecosystem.config.js --update-env
  pm2 save
else
  echo "Checks passed. Stop the old foreground process, then run bash run.sh."
fi
