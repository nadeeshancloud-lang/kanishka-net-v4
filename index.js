const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion,
    getContentType,
    jidNormalizedUser
} = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');
const pino = require('pino');
const fs = require('fs-extra');
const path = require('path');
const readline = require('readline');
const QRCode = require('qrcode');

const config = require('./config');
const ui = require('./utils/ui');
const { processReply } = require('./utils/replyEngine');
const { extractMediaBuffer } = require('./utils/ytdlp');

process.on('uncaughtException', err => console.error('⚠️ Uncaught:', err.message));
process.on('unhandledRejection', err => console.error('⚠️ Rejection:', err?.message || err));

global.botStartTime = Date.now();
global.activeSockets = new Map();
global.commands = new Map();
global.categories = new Map();

const msgCache = new Map();
const welcomedSessions = new Set();

function cacheMessage(id, msg) {
    if (msgCache.size > 500) {
        msgCache.delete(msgCache.keys().next().value);
    }
    msgCache.set(id, msg);
}

function loadPlugins() {
    global.commands.clear();
    global.categories.clear();
    const dir = path.join(__dirname, 'plugins');
    fs.ensureDirSync(dir);

    for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) {
        delete require.cache[require.resolve(path.join(dir, file))];
        const plugin = require(path.join(dir, file));
        if (!plugin.commands) continue;

        if (!global.categories.has(plugin.category)) {
            global.categories.set(plugin.category, { icon: plugin.icon || "⚡", list: [] });
        }

        for (const cmd of plugin.commands) {
            const names = Array.isArray(cmd.name) ? cmd.name : [cmd.name];
            global.categories.get(plugin.category).list.push({
                name: names[0],
                aliases: names.slice(1),
                desc: cmd.desc || "No description"
            });

            for (const n of names) {
                global.commands.set(n.toLowerCase(), {
                    ...cmd,
                    category: plugin.category,
                    defaultReact: plugin.defaultReact || "⚡"
                });
            }
        }
    }
    console.log(`⚡ Loaded ${global.commands.size} command triggers across ${global.categories.size} modules.`);
}

function unwrapMessage(message) {
    let m = message;
    let guard = 0;
    while (m && guard < 6) {
        guard++;
        if (m.ephemeralMessage?.message) m = m.ephemeralMessage.message;
        else if (m.viewOnceMessageV2?.message) m = m.viewOnceMessageV2.message;
        else if (m.viewOnceMessageV2Extension?.message) m = m.viewOnceMessageV2Extension.message;
        else if (m.viewOnceMessage?.message) m = m.viewOnceMessage.message;
        else if (m.documentWithCaptionMessage?.message) m = m.documentWithCaptionMessage.message;
        else break;
    }
    return m;
}

function extractText(m) {
    if (!m) return "";
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        m.documentMessage?.caption ||
        ""
    );
}

async function startSession(sessionId, pairNumber = null, onCode = null) {
    const sessionDir = path.join(__dirname, 'sessions', sessionId);
    fs.ensureDirSync(sessionDir);

    const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        browser: ['Kanishka Net v4.5', 'Chrome', '128.0.0'],
        markOnlineOnConnect: true,
        syncFullHistory: false
    });

    sock.ev.on('creds.update', saveCreds);

    if (!sock.authState.creds.registered && pairNumber) {
        const cleanNum = pairNumber.replace(/[^0-9]/g, '');
        setTimeout(async () => {
            try {
                const rawCode = await sock.requestPairingCode(cleanNum);
                const formatted = rawCode?.match(/.{1,4}/g)?.join('-') || rawCode;
                console.log(`\n🔑 [${sessionId}] PAIRING CODE ❯ ${formatted}\n`);
                if (onCode) await onCode(formatted);
            } catch (err) {
                console.error(`❌ Pairing Error [${sessionId}]:`, err.message);
            }
        }, 3000);
    }

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
        if (qr && !pairNumber) {
            console.log('\n📲 Scan QR Code (WhatsApp -> Linked Devices -> Link a Device):');
            console.log(await QRCode.toString(qr, { type: 'terminal', small: true }));
            await QRCode.toFile(path.join(__dirname, 'qr.png'), qr, { width: 420, margin: 2 });
            console.log('🖼️ Crisp QR saved as "qr.png" in project root.\n');
        }

        if (connection === 'open') {
            const qrPath = path.join(__dirname, 'qr.png');
            if (fs.existsSync(qrPath)) fs.removeSync(qrPath);

            const botJid = jidNormalizedUser(sock.user.id);
            const botNum = botJid.split('@')[0];
            global.activeSockets.set(botNum, sock);
            console.log(`🟢 [${sessionId}] ONLINE ❯ +${botNum}`);

            // ─── 1. PROFESSIONAL CONNECTED INBOX NOTIFICATION ───
            if (!welcomedSessions.has(sessionId)) {
                welcomedSessions.add(sessionId);
                const s = config.settings;
                const welcomeCaption =
                    `乂  *${config.BOT_NAME}*  \`${config.VERSION}\`\n` +
                    `> _System Initialized & Connected Successfully_\n\n` +
                    `┌  ◦  *Status* : \`ONLINE 🟢\`\n` +
                    `│  ◦  *Account* : \`+${botNum}\`\n` +
                    `│  ◦  *Mode* : \`${s.mode.toUpperCase()}\`\n` +
                    `│  ◦  *Prefix* : \`[ ${config.PREFIX} ]\`\n` +
                    `│  ◦  *Status Auto-Watch* : \`${s.autoStatusView ? 'ON' : 'OFF'}\` | React: \`${s.autoStatusReact ? 'ON' : 'OFF'}\`\n` +
                    `│  ◦  *Anti-Delete Inbox* : \`${s.antiDelete ? 'ON' : 'OFF'}\`\n` +
                    `└  ◦  *Triggers Loaded* : \`${global.commands.size} Active\`\n\n` +
                    `> Type \`${config.PREFIX}menu\` to launch the Master Control Panel.`;

                setTimeout(() => {
                    ui.sendCard(sock, botJid, null, welcomeCaption).catch(() => {});
                }, 2500);
            }
        } else if (connection === 'close') {
            const code = new Boom(lastDisconnect?.error)?.output?.statusCode;
            if (code !== DisconnectReason.loggedOut) {
                console.log(`🔄 [${sessionId}] Reconnecting (code ${code})...`);
                setTimeout(() => startSession(sessionId, pairNumber, onCode), 3000);
            } else {
                console.log(`🔴 [${sessionId}] Logged out. Clearing session.`);
                welcomedSessions.delete(sessionId);
                fs.removeSync(sessionDir);
            }
        }
    });

    sock.ev.on('call', async (calls) => {
        if (!config.settings.antiCall) return;
        for (const call of calls) {
            if (call.status === 'offer') {
                await sock.rejectCall(call.id, call.from).catch(() => {});
                await ui.sendText(sock, call.from, `${ui.hudHeader(config.BOT_NAME)}\n\n📵 *Anti-Call Active:* Incoming calls are automatically rejected.`);
            }
        }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;

        const botJid = jidNormalizedUser(sock.user.id);
        const botNum = botJid.split('@')[0];
        const botLid = sock.user?.lid ? jidNormalizedUser(sock.user.lid) : '';

        for (const msg of messages) {
            if (!msg.message) continue;
            const from = msg.key.remoteJid;

            // ─── A. INSTANT <1s STATUS QUICK-WATCH & AUTO-REACT (FIXED) ───
            if (from === 'status@broadcast') {
                if (msg.key.fromMe) continue;
                const inner = unwrapMessage(msg.message);
                if (!inner || inner.protocolMessage) continue;

                const participant = msg.key.participant || msg.participant;
                const tasks = [];

                if (config.settings.autoStatusView) {
                    tasks.push(sock.readMessages([msg.key]));
                }
                if (config.settings.autoStatusReact && participant) {
                    const emojis = config.settings.statusEmojis;
                    const emoji = emojis[Math.floor(Math.random() * emojis.length)];
                    tasks.push(
                        sock.sendMessage(
                            'status@broadcast',
                            { react: { text: emoji, key: msg.key } },
                            { statusJidList: [participant, botJid] }
                        )
                    );
                }
                Promise.allSettled(tasks);
                continue;
            }

            const unwrapped = unwrapMessage(msg.message);

            // ─── B. FULL ANTI-DELETE (TEXT + PHOTO + VIDEO + VOICE + STICKER -> OWNER INBOX) ───
            const protoMsg = unwrapped?.protocolMessage || msg.message?.protocolMessage;
            if (protoMsg && (protoMsg.type === 0 || protoMsg.type === 'REVOKE') && config.settings.antiDelete) {
                const deletedId = protoMsg.key?.id;
                const original = msgCache.get(deletedId);
                if (original && !original.key.fromMe) {
                    const origUnwrapped = unwrapMessage(original.message);
                    const delText = extractText(origUnwrapped);
                    const senderId = (original.key.participant || original.key.remoteJid || "").split('@')[0];
                    const senderName = original.pushName || `+${senderId}`;
                    const chatLabel = from.endsWith('@g.us') ? `Group (${from.split('@')[0]})` : `Private Inbox`;
                    const header =
                        `乂  *ANTI-DELETE RECOVERED*  \`${config.VERSION}\`\n\n` +
                        `┌  ◦  *Sender* : ${senderName} (\`+${senderId}\`)\n` +
                        `│  ◦  *Chat* : \`${chatLabel}\`\n` +
                        `└  ◦  *Time* : \`${new Date().toLocaleTimeString()}\``;

                    try {
                        const media = await extractMediaBuffer(original.message);
                        const cap = `${header}${media.caption ? `\n\n💬 *Caption:* ${media.caption}` : ''}`;
                        if (media.type === 'image') await ui.sendFile(sock, botJid, { image: media.buffer }, cap);
                        else if (media.type === 'video') await ui.sendFile(sock, botJid, { video: media.buffer }, cap);
                        else if (media.type === 'sticker') {
                            await ui.sendText(sock, botJid, `${header}\n\n💟 *Deleted Sticker Recovered:*`);
                            await sock.sendMessage(botJid, { sticker: media.buffer });
                        } else if (media.type === 'audio') {
                            await ui.sendText(sock, botJid, `${header}\n\n🎤 *Deleted Voice/Audio Recovered:*`);
                            await sock.sendMessage(botJid, { audio: media.buffer, mimetype: media.mimetype || 'audio/ogg; codecs=opus', ptt: media.ptt });
                        } else if (media.type === 'document') {
                            await ui.sendFile(sock, botJid, { document: media.buffer, mimetype: media.mimetype, fileName: media.fileName }, cap);
                        }
                    } catch {
                        if (delText) {
                            await ui.sendText(sock, botJid, `${header}\n\n💬 *Deleted Message:*\n${delText}`);
                        }
                    }
                }
                continue;
            }

            if (config.settings.antiDelete && !msg.key.fromMe) {
                cacheMessage(msg.key.id, msg);
            }

            // ─── C. AUTO VIEW-ONCE SAVER -> OWNER INBOX ───
            const isVO = !!(msg.message.viewOnceMessageV2 || msg.message.viewOnceMessageV2Extension || msg.message.viewOnceMessage);
            if (isVO && config.settings.autoVV && !msg.key.fromMe) {
                try {
                    const media = await extractMediaBuffer(msg.message);
                    const fromTag = (msg.key.participant || from).split('@')[0];
                    const cap = `👁️ *Auto View-Once Recovered*\n┌  ◦  *From* : \`+${fromTag}\`\n└  ◦  *Chat* : \`${from}\``;
                    if (media.type === 'image') await ui.sendFile(sock, botJid, { image: media.buffer }, cap);
                    else if (media.type === 'video') await ui.sendFile(sock, botJid, { video: media.buffer }, cap);
                    else if (media.type === 'audio') {
                        await ui.sendText(sock, botJid, cap);
                        await sock.sendMessage(botJid, { audio: media.buffer, mimetype: media.mimetype || 'audio/mpeg', ptt: media.ptt });
                    }
                } catch {}
            }

            // Build Clean Context (Handles LID + All Message Types)
            const body = extractText(unwrapped).trim();
            const isGroup = from.endsWith('@g.us');
            const sender = jidNormalizedUser(msg.key.fromMe ? sock.user.id : (msg.key.participant || from));
            const senderNum = sender.split('@')[0];
            const isOwner = Boolean(
                msg.key.fromMe ||
                senderNum === config.OWNER_NUMBER ||
                senderNum === botNum ||
                (botLid && sender === botLid)
            );

            const mType = unwrapped ? getContentType(unwrapped) : null;
            const contextInfo = (mType && unwrapped[mType]?.contextInfo) || unwrapped?.extendedTextMessage?.contextInfo || {};
            const quotedMsg = contextInfo.quotedMessage || null;
            const quotedId = contextInfo.stanzaId || null;

            const ctx = {
                from,
                botJid,
                botNum,
                sender,
                senderNum,
                isGroup,
                isOwner,
                body,
                quotedMsg,
                quotedId,
                quotedParticipant: contextInfo.participant,
                startSession
            };

            // ─── D. GROUP ANTI-LINK ───
            if (isGroup && !isOwner && config.settings.antiLinkGroups.includes(from)) {
                if (/(chat\.whatsapp\.com\/|https?:\/\/)/i.test(body)) {
                    try {
                        await sock.sendMessage(from, { delete: msg.key });
                        await ui.sendText(sock, from, `🛡️ *Anti-Link Shield:* Links are blocked here, @${senderNum}.`);
                    } catch {}
                    continue;
                }
            }

            if (config.settings.mode === 'private' && !isOwner) continue;

            // ─── E. INTERACTIVE NUMBER-REPLY INTERCEPTOR ───
            if (quotedId && body) {
                const handled = await processReply(sock, msg, ctx);
                if (handled) continue;
            }

            // ─── F. COMMAND ROUTER WITH 3-TIER AUTO-REACT ───
            const prefix = config.PREFIX;
            if (!body.startsWith(prefix)) continue;

            const parts = body.slice(prefix.length).trim().split(/\s+/);
            const cmdName = parts.shift().toLowerCase();
            const args = parts;
            const text = args.join(' ');

            const cmdObj = global.commands.get(cmdName);
            if (!cmdObj) continue;

            if (cmdObj.ownerOnly && !isOwner) {
                await ui.sendReact(sock, from, msg.key, '🔒');
                await ui.sendText(sock, from, `${ui.hudHeader("ACCESS DENIED")}\n\n🔒 Owner-only command.`, msg);
                continue;
            }
            if (cmdObj.groupOnly && !isGroup) {
                await ui.sendReact(sock, from, msg.key, '⚠️');
                await ui.sendText(sock, from, `${ui.hudHeader("GROUP ONLY")}\n\n⚠️ Use this command inside a WhatsApp group.`, msg);
                continue;
            }

            const reactEmoji = cmdObj.react || cmdObj.defaultReact || "⚡";
            ui.sendReact(sock, from, msg.key, reactEmoji);

            try {
                await cmdObj.execute(sock, msg, { ...ctx, args, text, cmdName });
                if (config.settings.autoDoneReact && !cmdObj.keepReact) {
                    ui.sendReact(sock, from, msg.key, "✅");
                }
            } catch (err) {
                console.error(`❌ Error in .${cmdName}:`, err);
                ui.sendReact(sock, from, msg.key, "❌");
                await ui.sendText(sock, from, `${ui.hudHeader("COMMAND ERROR")}\n\n❌ \`${err.message || "Unexpected error"}\``, msg);
            }
        }
    });

    return sock;
}

async function boot() {
    console.clear();
    console.log("═════════════════════════════════════════════");
    console.log(`   ⚡ ${config.BOT_NAME} ${config.VERSION} — BOOTING`);
    console.log("═════════════════════════════════════════════");

    loadPlugins();

    const sessionsDir = path.join(__dirname, 'sessions');
    fs.ensureDirSync(sessionsDir);
    const existing = fs.readdirSync(sessionsDir).filter(f => {
        const credsPath = path.join(sessionsDir, f, 'creds.json');
        if (!fs.existsSync(credsPath)) return false;
        try {
            const creds = fs.readJsonSync(credsPath);
            if (!creds.registered) {
                fs.removeSync(path.join(sessionsDir, f));
                return false;
            }
            return true;
        } catch {
            return false;
        }
    });

    if (existing.length > 0) {
        console.log(`🔄 Restoring ${existing.length} registered session(s)...`);
        for (const s of existing) startSession(s);
    } else {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        rl.question("🔐 Login — Press [Enter] for QR Code, or type number (947xxxxxxxx) for Pairing Code: ", (ans) => {
            rl.close();
            const clean = ans.replace(/[^0-9]/g, '');
            if (clean.length >= 10) startSession(`owner_${clean}`, clean);
            else startSession('owner_main', null);
        });
    }
}

boot();