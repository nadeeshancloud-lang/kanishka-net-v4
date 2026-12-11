#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .runtime
root=()
if [ "$(id -u)" != 0 ]; then root=(sudo); fi
if command -v apt-get >/dev/null; then
  "${root[@]}" apt-get update
  "${root[@]}" apt-get install -y ca-certificates curl git ffmpeg python3-venv espeak-ng zbar-tools fonts-dejavu-core xz-utils
elif command -v apk >/dev/null; then
  "${root[@]}" apk add --no-cache ca-certificates curl git ffmpeg python3 py3-pip espeak-ng zbar nodejs npm font-dejavu
elif command -v dnf >/dev/null; then
  "${root[@]}" dnf install -y ca-certificates curl git ffmpeg python3 python3-pip espeak-ng zbar dejavu-sans-fonts xz
else
  echo 'Use Docker Compose on this distribution, or install the tools listed in the Dockerfile.' >&2; exit 1
fi
export PATH="$PWD/.runtime/node/bin:$PWD/.runtime/yt/bin:$PATH"
if ! node -e 'process.exit(+process.versions.node.split(".")[0] >= 24 ? 0 : 1)' 2>/dev/null; then
  case "$(uname -m)" in x86_64) arch=x64;; aarch64|arm64) arch=arm64;; *) echo 'Install Node 24 for this CPU or use Docker.' >&2; exit 1;; esac
  dist=https://nodejs.org/dist/latest-v24.x
  stage=$(mktemp -d)
  trap 'rm -f "$stage/SHASUMS256.txt" "$stage/check" "$stage/$archive"; rmdir "$stage" 2>/dev/null || true' EXIT
  archive=''
  curl -fsSL "$dist/SHASUMS256.txt" -o "$stage/SHASUMS256.txt"
  awk -v arch="$arch" '$2 ~ ("^node-v[0-9.]+-linux-" arch "\\.tar\\.xz$") {print; exit}' "$stage/SHASUMS256.txt" > "$stage/check"
  archive=$(awk '{print $2}' "$stage/check")
  test -n "$archive"
  curl -fsSL "$dist/$archive" -o "$stage/$archive"
  (cd "$stage" && sha256sum -c check)
  mkdir -p .runtime/node
  tar -xJf "$stage/$archive" --strip-components=1 -C .runtime/node
fi
python3 -m venv .runtime/yt
.runtime/yt/bin/pip install --disable-pip-version-check 'yt-dlp[default]==2026.12.6'
npm ci --no-audit --no-fund
npm test
npm run doctor
npm run smoke:media
echo 'Setup complete. Run bash run.sh in your private terminal to pair.'
