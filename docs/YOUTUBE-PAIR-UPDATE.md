# Update YouTube downloads and device linking

Run these commands inside the existing bot project folder on the VPS. Stop a foreground bot with Ctrl+C first.

~~~sh
git pull --ff-only
bash scripts/update.sh
~~~

The updater preserves session and cookie files. It checks tracked edits before pulling, updates the project yt-dlp installation, runs tests and host diagnostics, and restarts an existing PM2 service. When the bot uses a foreground terminal, start it after the checks.

~~~sh
bash run.sh
~~~

If the host has never had the project runtime installed, run `bash setup.sh` first. The project runtime is preferred for YouTube and for PM2. Run `.checkmedia` to see the exact cookie file path, its modification time and the YouTube runtime. Run `.checkmedia full` to download and inspect a short MP3 and MP4 on this host.

## Private cookies

Cookies added in Codespaces stay in Codespaces. Import an authorized YouTube-only Netscape export separately on this VPS.

~~~sh
node scripts/import-youtube-cookies.js /absolute/path/to/your/export.txt
~~~

The importer prints the actual destination, normally `data/cookies.txt` under the bot state directory. A configured YT_DLP_COOKIES value takes precedence. The bot keeps successful cookie refreshes and protects a newer import from an older job. Expired or revoked YouTube sessions still need fresh sign-in cookies. Keep these files private.

## Link another account

- `.pair` opens a choice of linking methods.
- `.pair 947XXXXXXXX` requests a phone pairing code.
- `.pair qr` requests a QR image.
- `.pair cancel` cancels a pending request.
- `.sessions` lists sessions in this process.

The session owner receives the code or QR in Message yourself. The phone owner completes linking in WhatsApp → Linked devices → Link a device. Phone pairing uses Link with phone number. A successful account starts its own isolated bot session and receives the main banner.

MAX_SESSIONS defaults to 2, including the initial account. Chat and website linking share this limit. The example website API needs PAIRING_ENABLED=true. Chat-based linking works without that API setting.

## Verification

Automated tests cover cookie persistence, private code routing, QR rendering, cancellation, expiry, session capacity and retrying changed media formats without lowering the selected resolution. CI also checks the media conversion pipeline and live WhatsApp QR generation. These checks do not validate the authentication session or IP of your VPS.
