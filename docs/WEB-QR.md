# Kanishka Net-MD v2: QR website and VPS setup

The optional account-linking API and complete example website support Generate QR, pairing codes, owner consent, expiring codes and connected state. Scanning links the account to its own isolated bot session and sends the welcome card to that account's own Message yourself inbox.

## Termux → Ubuntu VPS

Use Termux as an SSH client. Replace YOUR_VPS_IP with your host. In the VPS shell:

~~~sh
ssh ubuntu@YOUR_VPS_IP
cd ~/kanishka-net-v4
git pull --ff-only
bash scripts/update.sh
~~~

For a new host:

~~~sh
git clone https://github.com/nadeeshancloud-lang/kanishka-net-v4.git
cd kanishka-net-v4
bash setup.sh
bash run.sh
~~~

Scan the QR in WhatsApp → Linked devices. Stop the foreground process with Ctrl+C before PM2:

~~~sh
export PATH="$PWD/.runtime/node/bin:$PWD/.runtime/yt/bin:$PATH"
npm install -g pm2
npm run pm2
pm2 startup
~~~

Run the single startup command PM2 prints for your host, then pm2 save. Keep sessions, cookies and .env on private persistent storage.

## Private settings

If .env does not exist, copy .env.example to .env. Edit privately with nano .env. Use a replacement AI key, not one exposed in chat:

~~~dotenv
GEMINI_API_KEY=YOUR_NEW_PRIVATE_KEY
GEMINI_MODEL=gemini-3.6-flash
PAIRING_ENABLED=true
PAIRING_API_TOKEN=YOUR_RANDOM_SERVER_SECRET
PAIRING_HOST=127.0.0.1
PAIRING_PORT=8787
MAX_SESSIONS=2
MEDIA_CONCURRENCY=1
~~~

Generate the random secret with openssl rand -hex 32. Keep it only on your server. Short admin tokens are rejected. In Docker, set the same values and rebuild/recreate the service; Compose binds the API port to loopback.

~~~sh
pm2 restart kanishka-net-v4 --update-env
npm run web:qr
~~~

The example web backend listens on 127.0.0.1:3000. Publish that through your HTTPS reverse proxy. Keep 8787 private. To supervise the example:

~~~sh
pm2 start examples/qr-web.js --name kanishka-qr-web
pm2 save
~~~

Restart the web process after changing its .env. For a Codespace preview run WEB_HOST=0.0.0.0 npm run web:qr and open private forwarded port 3000.

## Your own website

Your website backend calls POST http://127.0.0.1:8787/api/pairings with Authorization: Bearer PAIRING_API_TOKEN and JSON:

~~~json
{"method":"qr","consent":true}
~~~

For a phone pairing code:

~~~json
{"method":"pair","number":"947XXXXXXXX","consent":true}
~~~

Response: 202 with id, a random per-request token, status and expiresAt. Give only those ticket values to the initiating browser. Poll GET /api/pairings/ID with Authorization: Bearer TICKET_TOKEN every two seconds. It supplies a QR image data URL or pairing code when ready, then status connected.

To cancel a pending pairing, send DELETE to the same ticket URL with the ticket token. A linked device is managed in WhatsApp. The admin token cannot read someone else's ticket, and a ticket cannot create sessions. No session credentials are returned. The complete UI and proxy are web/pair.html, web/pair.js and examples/qr-web.js. The proxy keeps the admin token off the frontend and includes same-origin checks and bounded per-IP creation limits. Add your website's normal login and account limits before exposing a public service.

## Capacity and lifetime

Unlinked tickets expire after three minutes and close their socket. Linked sessions stay active and restore from sessions on restart. Unlink from the phone's Linked devices list. MAX_SESSIONS=2 includes the main account, allowing one additional account on a small VPS; it is not unlimited public hosting.

The welcome card is sent once per pairing identity and this v2 revision. Transient failures retry. It is not intentionally repeated on every reconnect. A valid saved session does not need another QR after restart.

## Owner controls

~~~text
.menu
.mode inbox
.chat on
.autotyping on
.presence offline
.autostatus on
.anticall on
.antidelete on
.antimsg off
.forward 947XXXXXXXX@s.whatsapp.net Hello
~~~

Use .privacy to review the active automation options and .settings to change them. A website-linked session uses its own owner and settings. .antimsg on ignores other contacts' ordinary DMs even with AI enabled. .mode private restricts bot interactions to owners. AI sends submitted text to the configured provider.

## Verify on your actual host

~~~sh
npm test
npm run doctor
npm run smoke:media
~~~

In WhatsApp run .menu, reply 02, then reply 03 to that same original card. Check .wiki Sri Lanka, .wether Colombo, .ping, .ai Who made you? and .testmedia all. Test social downloads with public videos you own or may save. Providers can deny a host IP, require sign-in or remove a video; the bot reports the error instead of claiming a successful upload.

No code can promise 1–10 ms network ping, uninterrupted 365-day hosting, or universal success across external platforms.
