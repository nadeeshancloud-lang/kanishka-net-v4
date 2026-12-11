# Kanishka Net-MD · v2

![Kanishka MD command menu](assets/banner.jpg)

Kanishka Net-MD is the Sinhala and English WhatsApp assistant for **Kanishka NET**, created by **AmilaKanishka**. Each linked account has its own settings and sends its connection card to its own WhatsApp inbox.

## GitHub Codespaces එකෙන් පටන් ගන්න

1. [Open in Codespaces](https://codespaces.new/nadeeshancloud-lang/kanishka-net-v4) විවෘත කර `main` සඳහා Codespace එක create කරන්න. පරණ Codespace එකක වැඩ කරනවා නම් අලුත් code එක ලබාගෙන **Codespaces: Rebuild Container** ක්‍රියාත්මක කරන්න.
2. Setup එක Node 24, FFmpeg, FFprobe, yt-dlp සහ එහි YouTube JavaScript dependencies සකස් කරනවා. Terminal එකේ **Media smoke passed** පෙනෙන තෙක් ඉන්න. සම්පූර්ණ පරීක්ෂණ නැවත ධාවනය සඳහා `npm test && npm run doctor && npm run smoke:media` භාවිත කරන්න.
   WhatsApp server එක QR ලබා දෙනවාද කලින් බලන්න `npm run smoke:pair` යොදන්න. මෙය token එක memory එකේ render කර ඉවත දමනවා.
3. Private Codespaces terminal එකේ `npm start` ධාවනය කරන්න. WhatsApp → **Linked devices → Link a device** ගිහින් terminal QR එක scan කරන්න. ඉඩ අඩු නම් terminal එක විශාල කරන්න. QR එක සහ pairing code එක ගිණුම link කරන පුද්ගලයාට පමණක් පෙන්වන්න.
4. ඔයාගේ **Message yourself** inbox එකට **Kanishka MD connected** banner එක එනවා. එම chat එකට `.menu` යවන්න. Menu එකට **Reply** කර අංකය යවන්න. අලුත් sessions පටන් ගන්නේ private mode එකෙන්.
5. Status එකක්, ඔයාගේම කෙටි media clip එකක් සහ `.ping` එකක් පරීක්ෂා කරන්න. Code වෙනස් කළ විට QR එක නැවත scan කරන්න අවශ්‍ය වන්නේ session එක අහෝසි කර ඇත්නම් හෝ session දත්ත නැති වී ඇත්නම්. Codespace එක නවත්වන විට bot එකත් නවතිනවා.

## Linux VPS

Docker Engine සහ Compose තිබෙන VPS එකක repository එක clone කර එහි directory එකට යන්න. Private repository එක clone කිරීමට GitHub access අවශ්‍යයි. AI keys හෝ limits සැකසීමට අවශ්‍ය නම් `.env.example` එක `.env` ලෙස පිටපත් කර සංස්කරණය කරන්න.

```sh
docker compose build
docker compose run --rm bot
```

Terminal QR එක scan කර connected card එක ලැබුණු විට Ctrl+C කර පහත command එක දෙන්න. Named volume එක session keys හා සැකසුම් තබා ගන්නවා.

```sh
docker compose up -d
docker compose logs --tail=40 bot
```

Docker නැති Linux host එකක `bash setup.sh` ක්‍රියාත්මක කර `bash run.sh` මගින් pair කරන්න. Setup එක Debian/Ubuntu, Alpine හා dnf සහිත distributions හඳුනා ගන්නවා. Native packages තිබීම distribution එක මත රඳා පවතිනවා. Install කර ඇති PM2 එකක් සහ Node 24 PATH එකේ තිබේ නම් `PATH="$PWD/.runtime/node/bin:$PWD/.runtime/yt/bin:$PATH" npm run pm2` භාවිත කළ හැකියි.

එකම session එකට එක bot process එකක් ධාවනය කරන්න. අතිරේක පෞද්ගලික ගිණුමක් link කිරීමට private terminal එකේ `node index.js --session second --pair INTERNATIONAL_NUMBER` භාවිත කරන්න. `--pair` ඉවත් කළ විට QR භාවිත කරනවා. Session නමක් නොදී ආරම්භ කළ විට කලින් link කළ ගිණුම් restore වෙනවා. Disconnect කිරීමට දුරකථනයේ **Linked devices** වෙතින් අදාළ device එක log out කරන්න. පරණ v4 session folders සහ හඳුනාගත හැකි settings අගයන් නැවත භාවිත කරනවා.

## Commands

| Command | Result |
| --- | --- |
| `.menu`, `.menu downloads`, `.allmenu` | Browse categories and command aliases. Reply to a numbered card with `2` or `2, 3` and reuse that card for 30 minutes. |
| `.song TITLE`, `.video URL`, `.yts TITLE`, `.dl URL` | Pick a search result, then MP3 bitrate or available MP4 resolution. A completed upload includes the exact byte count. |
| `.tt`, `.fb`, `.in` / `.ig`, `.x`, `.soundcloud`, `.pin` + public video URL | Available audio and video formats. For a share link that redirects to sign-in, paste the original public video or Reel URL. |
| `.vision`, `.ocr`, `.imagine` | Gemini image description, text reading and image generation with a configured Gemini key. These commands send the selected photo or prompt to Google. |
| `.hd`, `.pdf`, `.ss`, `.news` | Enhance a regular photo, export it as a one-page PDF, request a public website preview, or read Sri Lankan headlines. Website previews use WordPress mShots. |
| `.remind 15 Take a break`, `.reminders`, `.cancelreminder ID` | The owner schedules private reminders that survive restarts. |
| `.owner`, `.ai Who made you?` | Kanishka MD identifies its creator locally, including without an API key |
| `.ai QUESTION`, `.groq QUESTION` | Sinhala or English AI answers with a configured Gemini or Groq key |
| `.vv`, `.share`, `.save` | Reply to your own regular photo or video with `.vv` to save it to the linked account's inbox. For someone else's media, `.vv` asks them to send a new regular photo or video with `.share` as its caption within five minutes. |
| `.settings`, `.mode`, `.autostatus` | Per-account owner controls, including status views, reactions and prefix |
| `.ginfo`, `.poll`, `.mute`, `.antilink`, `.welcome` | Group information, polls and admin-checked group management |
| `.sticker`, `.tomp3`, `.tovn`, `.tts`, `.qr`, `.logo` | Convert regular attachments, create a voice note, QR or text graphic |
| `.wiki`, `.weather Colombo`, `.currency 10 USD LKR`, `.calc`, `.quiz` | Information and local tools |
| `.ping`, `.system` | Measured VPS-to-WhatsApp IQ round-trip time, process RAM and uptime |

පළමු status එක ලැබෙන විටම read receipt සහ තෝරා ඇති reaction එක යවනවා. Network එක, WhatsApp සේවාව සහ VPS කලාපය මත ප්‍රමාදය වෙනස් වෙනවා. Download limits මුලින් 1.95 GB දක්වා, පැය 2 සහ එක් media job එකක්. උපරිම අමතර jobs තුනක් queue වෙනවා. Temporary files upload එකෙන් පසු හෝ error එකකදී මකා දමනවා. ඇතැම් links source login, region restriction හෝ provider limits නිසා ලබාගත නොහැකියි.

## Media delivery and verification

Baileys is pinned to 7.2.0. An older 6.7.24 connection could authenticate but fail sending with `bad-request`. The existing Codespace session now sends MP3 audio, MP3 document, Opus voice note and MP4 video successfully. Its connection card was also delivered. The Linux container checks cover QR negotiation, codec conversion and the command, transport and v2 integration tests.

Commands start without waiting for reaction acknowledgements. Media cards display separate icons for video, audio, voice notes and documents. Reopening a recently inspected URL reuses its metadata and cover, and choosing a format reuses the cover for delivery. Compatible MP4 streams are preferred at each resolution. Videos above 64 MiB use document delivery. Downloads and conversions use temporary disk files with a free-space check.

For a live upload test on your already linked host, run `node index.js --test-upload all` while that session's regular bot process is stopped. It sends a generated two-second clip as audio, document, voice note and video to the linked account's own inbox, prints the WhatsApp message IDs and exits. From WhatsApp, the owner can run `.testmedia all` and `.checkmedia`.

If YouTube requests sign-in verification, put your own Netscape-format cookies in the ignored `data/cookies.txt` file on the host. With Docker, use `state/data/cookies.txt` inside the persisted state volume. Set `YT_DLP_COOKIES` for a different mounted path. Keep this file private. The bot passes the file to yt-dlp for both inspection and download. `YOUTUBE_PO_TOKEN` accepts a token supplied by your own PO-token provider. The current yt-dlp project explains host and account restrictions in its [YouTube guide](https://github.com/yt-dlp/yt-dlp/wiki/Extractors#youtube).

Metadata covers can appear even while YouTube requires host verification. Source sizes are labelled when known. Converted MP3/Opus and remuxed video sizes become final after processing.

## Owner settings

```text
.settings statusview on
.settings statusreact on
.settings statusEmoji 🤍
.settings reactions on
.settings reactionEmoji ✅
.settings banners on
.settings chat off
.settings prefix !
.mode private
```

Prefix එක වෙනස් කළ පසු අලුත් prefix එක භාවිත කරන්න. Modes ලෙස `private`, `public`, `inbox`, `groups` තෝරාගත හැකියි. `settings chat on` දුන් විට mode එකෙන් අවසර ලැබෙන direct chats වල සාමාන්‍ය ප්‍රශ්න AI සේවාවට යවනවා. `.env` තුළ `GEMINI_API_KEY` හෝ `GROQ_API_KEY` දමා bot එක restart කරන්න. API key එක chat එකට යැවීමට අවශ්‍ය නැහැ. Host එකේ `MAX_MEDIA_MB`, `MAX_MEDIA_SECONDS`, `MEDIA_CONCURRENCY` වෙනස් කළ හැකියි.

## Credits and technical references

- [Baileys connection and QR handling](https://baileys.wiki/docs/socket/connecting/) and [Baileys source](https://github.com/WhiskeySockets/Baileys)
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) and [YouTube JavaScript setup](https://github.com/yt-dlp/yt-dlp/wiki/EJS)
- [Asitha MD public reference project](https://github.com/shehanbimsara/ASITHA-MD) for the song/video and online-status menu references
- [Open-Meteo](https://open-meteo.com/), [Gemini](https://ai.google.dev/gemini-api/docs) and [Groq](https://console.groq.com/docs)
- [GitHub Codespaces](https://docs.github.com/en/codespaces/developing-in-a-codespace/creating-a-codespace-for-a-repository)


## v2 update

The menu uses the owner's requested bold Unicode headings, boxed fields, numbered categories and the existing app link. Counts reflect the actual visible commands. Movies are removed; Education & Search replaces that category. Numbered cards remain reusable for 30 minutes, including replies such as 01, 02.

| Command | Behaviour |
| --- | --- |
| .chat on / off or .aichat on / off | Owner enables ordinary-message AI replies in allowed direct chats. .mode inbox allows contacts; .mode private restricts use to owners. |
| .clearai | Clears the requester's short, per-chat AI memory. Memory expires after ten minutes. |
| .wiki TOPIC, .define WORD, .study TOPIC, .summarize TEXT | Wikipedia, dictionary and AI study help. Study and summaries require a configured AI provider. |
| .lyrics SONG or .lerycs SONG | LRCLIB search and numbered song selection. |
| .spoty SPOTIFY_TRACK_URL | Public Spotify metadata and a public YouTube audio search when selected. It does not decrypt Spotify tracks. |
| .presence online / offline / auto | Controls account availability. Auto uses typing when enabled, then returns unavailable. |
| .alwaysonline, .alwaysoffline, .autotyping on / off | Presence and typing shortcuts. |
| .antimsg on / off | Ignores plain incoming DMs from other contacts, overriding auto AI. Commands still work. It does not block or delete contacts. |
| .antidelete on / off | Opt-in recovery of recently observed regular messages to the linked account's own inbox, with source, sender and Sri Lanka timestamps. |
| .anticall on / off, .autoread on / off | Reject calls and control read receipts. |
| .forward JID TEXT | Owner sends text to a JID. Quote a regular message and omit TEXT to forward it. |
| .update | Checks installed and upstream commits and displays the real host updater command. |
| .apply SETTING on / off | Owner settings alias. .settings opens the live preference menu. |
| .csong, .styker, .wether | Song, sticker and weather aliases. |

Keep AI keys in the ignored host .env. Set GEMINI_API_KEY and optionally GROQ_API_KEY. The assistant is Kanishka Net-MD, created by AmilaKanishka. Replace keys exposed in chat before production use. Live provider success depends on the key, quota and connection.

Anti-delete holds at most 300 small metadata records, 2 MiB total, for fifteen minutes. It excludes View Once and disappearing messages. It downloads media only on revoke, with a 25 MiB cap. Expired media may be unavailable. Restart clears the cache; offline messages cannot be recovered. View Once copy requests use sender consent via .vv and .share.

TikTok first uses yt-dlp and can fall back to TikWM for public videos. It does not invent exact sizes or resolutions. Facebook, Instagram and TikTok support optional separate Netscape cookie files via FACEBOOK_COOKIES, INSTAGRAM_COOKIES and TIKTOK_COOKIES or data/facebook-cookies.txt, data/instagram-cookies.txt and data/tiktok-cookies.txt. Never send cookies to chat or commit them.

Obtain scripts/update.sh with git pull --ff-only, then run bash scripts/update.sh. It installs locked dependencies, checks the code and restarts an existing kanishka-net-v4 PM2 process. Stop foreground instances before restarting to avoid duplicate sessions.

See [the complete web QR and Termux guide](docs/WEB-QR.md). On a small VPS use MAX_SESSIONS=2 and MEDIA_CONCURRENCY=1. PM2/Docker supervise restarts; uptime still depends on the VPS, network and WhatsApp. Codespaces is development hosting and stops with its workspace.
