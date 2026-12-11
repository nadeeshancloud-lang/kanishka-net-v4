#!/usr/bin/env bash
set -e

echo "⚡ [KANISHKA NET v4] Detecting OS & Installing Dependencies..."

if command -v apt-get &> /dev/null; then
  sudo apt-get update -y
  sudo apt-get install -y ffmpeg curl python3 ca-certificates
  if ! command -v node &> /dev/null; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
    sudo apt-get install -y nodejs
  fi
elif command -v apk &> /dev/null; then
  sudo apk update
  sudo apk add --no-cache nodejs npm ffmpeg curl python3 ca-certificates
elif command -v dnf &> /dev/null; then
  sudo dnf install -y nodejs npm ffmpeg curl python3 ca-certificates
else
  echo "❌ Unsupported OS. Install Node.js 20, ffmpeg, and python3 manually."
  exit 1
fi

echo "📥 Installing Latest Official yt-dlp..."
sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
sudo chmod a+rx /usr/local/bin/yt-dlp

echo "📦 Installing Bot Node Packages..."
npm install

if ! command -v pm2 &> /dev/null; then
  sudo npm install -g pm2
fi

mkdir -p assets data sessions temp
echo "✅ Setup Complete! Node: $(node -v) | yt-dlp: $(yt-dlp --version)"