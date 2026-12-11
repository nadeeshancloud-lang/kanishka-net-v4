const axios = require('axios');
const ui = require('../utils/ui');
const { extractMediaBuffer, toWebpSticker, webpToPng, videoToMp3 } = require('../utils/ytdlp');

module.exports = {
    category: "AI Studio & Media Lab",
    icon: "🧠",
    defaultReact: "🤖",
    commands: [
        {
            name: ["vv"],
            react: "👁️",
            keepReact: true,
            desc: "Stealth recover View-Once photo/video/voice directly to YOUR inbox",
            async execute(sock, msg, ctx) {
                if (!ctx.quotedMsg) {
                    return await ui.sendText(sock, ctx.from, `${ui.hudHeader("VIEW-ONCE SAVER")}\n\n📌 Reply to any View-Once photo, video, or voice note with \`.vv\`.`, msg);
                }
                const media = await extractMediaBuffer(ctx.quotedMsg);
                const senderId = (ctx.quotedParticipant || ctx.from).split('@')[0];
                const cap =
                    `👁️ *VIEW-ONCE RECOVERED*\n` +
                    `┌  ◦  *From* : \`+${senderId}\`\n` +
                    `└  ◦  *Chat* : \`${ctx.from}\`` +
                    (media.caption ? `\n\n💬 *Caption:* ${media.caption}` : '');

                // Sends directly to Owner's OWN Inbox stealthily!
                const target = ctx.botJid;
                if (media.type === 'image') await ui.sendFile(sock, target, { image: media.buffer }, cap);
                else if (media.type === 'video') await ui.sendFile(sock, target, { video: media.buffer }, cap);
                else if (media.type === 'audio') {
                    await ui.sendText(sock, target, cap);
                    await sock.sendMessage(target, { audio: media.buffer, mimetype: media.mimetype || 'audio/mpeg', ptt: media.ptt });
                } else {
                    await ui.sendFile(sock, target, { document: media.buffer, mimetype: media.mimetype, fileName: media.fileName }, cap);
                }
            }
        },
        {
            name: ["vvh", "save"],
            react: "💾",
            desc: "Recover View-Once or Status media right into the current chat",
            async execute(sock, msg, ctx) {
                if (!ctx.quotedMsg) return await ui.sendText(sock, ctx.from, `📌 Reply to a View-Once or Status message with \`.save\`.`, msg);
                const media = await extractMediaBuffer(ctx.quotedMsg);
                const cap = `💾 *Media Saved Successfully*`;
                if (media.type === 'image') await ui.sendFile(sock, ctx.from, { image: media.buffer }, cap, msg);
                else if (media.type === 'video') await ui.sendFile(sock, ctx.from, { video: media.buffer }, cap, msg);
                else if (media.type === 'audio') await sock.sendMessage(ctx.from, { audio: media.buffer, mimetype: media.mimetype || 'audio/mpeg', ptt: media.ptt }, { quoted: msg });
                else await ui.sendFile(sock, ctx.from, { document: media.buffer, mimetype: media.mimetype, fileName: media.fileName }, cap, msg);
            }
        },
        {
            name: ["ss", "screenshot"],
            react: "📸",
            desc: "Capture HD Screenshot of any website (.ss clip7.online)",
            async execute(sock, msg, ctx) {
                if (!ctx.text) return await ui.sendText(sock, ctx.from, `${ui.hudHeader("WEB SCREENSHOT")}\n\n📌 Example: \`.ss https://clip7.online\``, msg);
                let targetUrl = ctx.args[0].trim();
                if (!/^https?:\/\//i.test(targetUrl)) targetUrl = `https://${targetUrl}`;

                let imgBuffer;
                try {
                    const res = await axios.get(`https://api.microlink.io/?url=${encodeURIComponent(targetUrl)}&screenshot=true&meta=false&embed=screenshot.url`, {
                        responseType: 'arraybuffer',
                        timeout: 25000
                    });
                    imgBuffer = Buffer.from(res.data);
                } catch {
                    const fallback = await axios.get(`https://image.thum.io/get/width/1280/crop/720/noanimate/${targetUrl}`, {
                        responseType: 'arraybuffer',
                        timeout: 25000
                    });
                    imgBuffer = Buffer.from(fallback.data);
                }
                await ui.sendFile(sock, ctx.from, { image: imgBuffer }, `📸 *Website Screenshot*\n🔗 ${targetUrl}`, msg);
            }
        },
        {
            name: ["ai", "ask"],
            react: "🧠",
            desc: "Free AI Chat Assistant (Zero-Key)",
            async execute(sock, msg, ctx) {
                if (!ctx.text) return await ui.sendText(sock, ctx.from, `${ui.hudHeader("AI STUDIO")}\n\n📌 Example: \`.ai Explain black holes simply\``, msg);
                const res = await axios.get(`https://text.pollinations.ai/${encodeURIComponent(ctx.text)}`, { timeout: 30000 });
                await ui.sendText(sock, ctx.from, `${ui.hudHeader("AI RESPONSE")}\n\n${String(res.data).trim()}`, msg);
            }
        },
        {
            name: ["flux", "imgai", "imagine"],
            react: "🎨",
            desc: "Generate HD AI Images (Pollinations Flux)",
            async execute(sock, msg, ctx) {
                if (!ctx.text) return await ui.sendText(sock, ctx.from, `${ui.hudHeader("AI IMAGE")}\n\n📌 Example: \`.flux neon cyberpunk samurai\``, msg);
                const seed = Math.floor(Math.random() * 999999);
                const imgUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(ctx.text)}?width=1024&height=1024&seed=${seed}&nologo=true`;
                const res = await axios.get(imgUrl, { responseType: 'arraybuffer', timeout: 45000 });
                await ui.sendFile(sock, ctx.from, { image: Buffer.from(res.data) }, `🎨 *Prompt:* _${ctx.text}_`, msg);
            }
        },
        {
            name: ["tts"],
            react: "🗣️",
            desc: "Text to Voice Note (.tts si ආයුබෝවන් | .tts en Hello)",
            async execute(sock, msg, ctx) {
                if (!ctx.text) return await ui.sendText(sock, ctx.from, `${ui.hudHeader("TTS ENGINE")}\n\n📌 Usage: \`.tts si ආයුබෝවන්\``, msg);
                let lang = 'en';
                let phrase = ctx.text;
                if (ctx.args[0] && ctx.args[0].length === 2 && ctx.args.length > 1) {
                    lang = ctx.args[0].toLowerCase();
                    phrase = ctx.args.slice(1).join(' ');
                }
                const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(phrase.slice(0, 200))}&tl=${lang}&client=tw-ob`;
                const res = await axios.get(url, { responseType: 'arraybuffer', headers: { 'User-Agent': 'Mozilla/5.0' } });
                await sock.sendMessage(ctx.from, { audio: Buffer.from(res.data), mimetype: 'audio/mpeg', ptt: true }, { quoted: msg });
            }
        },
        {
            name: ["wiki"],
            react: "📖",
            desc: "Wikipedia summary with thumbnail",
            async execute(sock, msg, ctx) {
                if (!ctx.text) return await ui.sendText(sock, ctx.from, `${ui.hudHeader("WIKIPEDIA")}\n\n📌 Example: \`.wiki Sri Lanka\``, msg);
                const { data } = await axios.get(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(ctx.text)}`);
                await ui.sendCard(sock, ctx.from, data.thumbnail?.source || null, `${ui.hudHeader("WIKIPEDIA", data.title)}\n\n${data.extract}`, msg);
            }
        },
        {
            name: ["weather"],
            react: "🌦️",
            desc: "Live weather telemetry for any city",
            async execute(sock, msg, ctx) {
                const city = ctx.text || "Anuradhapura";
                const { data } = await axios.get(`https://wttr.in/${encodeURIComponent(city)}?format=j1`, { timeout: 15000 });
                const cur = data.current_condition[0];
                const body = `${ui.hudHeader("WEATHER TELEMETRY", city.toUpperCase())}\n\n` +
                    `┌  ◦  *Condition* : *${cur.weatherDesc[0].value}*\n` +
                    `│  ◦  *Temp* : \`${cur.temp_C}°C\` (Feels \`${cur.FeelsLikeC}°C\`)\n` +
                    `│  ◦  *Humidity* : \`${cur.humidity}%\`\n` +
                    `└  ◦  *Wind* : \`${cur.windspeedKmph} km/h\``;
                await ui.sendText(sock, ctx.from, body, msg);
            }
        },
        {
            name: ["qr", "toqr"],
            react: "📱",
            desc: "Generate instant QR Code image",
            async execute(sock, msg, ctx) {
                if (!ctx.text) return await ui.sendText(sock, ctx.from, `📌 Example: \`.qr https://clip7.online\``, msg);
                const url = `https://api.qrserver.com/v1/create-qr-code/?size=512x512&data=${encodeURIComponent(ctx.text)}`;
                await ui.sendFile(sock, ctx.from, { image: { url } }, `📱 *QR Data:* \`${ctx.text}\``, msg);
            }
        },
        {
            name: ["s", "sticker"],
            react: "💟",
            desc: "Convert replied photo or short video to Sticker",
            async execute(sock, msg, ctx) {
                if (!ctx.quotedMsg) return await ui.sendText(sock, ctx.from, `📌 Reply to a photo or short video with \`.s\`.`, msg);
                const media = await extractMediaBuffer(ctx.quotedMsg);
                const webp = await toWebpSticker(media.buffer, media.type === 'video');
                await sock.sendMessage(ctx.from, { sticker: webp }, { quoted: msg });
            }
        },
        {
            name: ["toimg"],
            react: "🖼️",
            desc: "Convert replied sticker to HD PNG",
            async execute(sock, msg, ctx) {
                if (!ctx.quotedMsg) return await ui.sendText(sock, ctx.from, `📌 Reply to a sticker with \`.toimg\`.`, msg);
                const media = await extractMediaBuffer(ctx.quotedMsg);
                const png = await webpToPng(media.buffer);
                await ui.sendFile(sock, ctx.from, { image: png }, `🖼️ *Sticker Converted*`, msg);
            }
        },
        {
            name: ["tomp3"],
            react: "🎧",
            desc: "Extract MP3 audio from replied video",
            async execute(sock, msg, ctx) {
                if (!ctx.quotedMsg) return await ui.sendText(sock, ctx.from, `📌 Reply to a video with \`.tomp3\`.`, msg);
                const media = await extractMediaBuffer(ctx.quotedMsg);
                const mp3 = await videoToMp3(media.buffer);
                await sock.sendMessage(ctx.from, { audio: mp3, mimetype: 'audio/mpeg' }, { quoted: msg });
            }
        }
    ]
};