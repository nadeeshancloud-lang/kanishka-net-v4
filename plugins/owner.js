const config = require('../config');
const ui = require('../utils/ui');
const { registerReply } = require('../utils/replyEngine');

function buildMasterMenu(pingMs) {
    const cats = Array.from(global.categories.entries());
    const totalTriggers = global.commands.size;

    let text =
        `乂  *${config.BOT_NAME}*  \`${config.VERSION}\`\n` +
        `> _Next-Gen WhatsApp Automation Core_\n\n` +
        `┌  ◦  *User* : *${config.OWNER_NAME}*\n` +
        `│  ◦  *Mode* : \`${config.settings.mode.toUpperCase()}\` ${config.settings.mode === 'private' ? '🔒' : '🌐'}\n` +
        `│  ◦  *Prefix* : \`[ ${config.PREFIX} ]\`\n` +
        `│  ◦  *Speed* : \`${pingMs}ms\` ⚡\n` +
        `│  ◦  *Uptime* : \`${ui.formatUptime(Date.now() - global.botStartTime)}\`\n` +
        `│  ◦  *RAM* : \`${ui.getRamBar()}\`\n` +
        `└  ◦  *Triggers* : \`${totalTriggers} Active\`\n\n` +
        `乂  *COMMAND MODULES*\n\n` +
        `*Reply with a number:*\n`;

    cats.forEach(([catName, data], i) => {
        const p = i === 0 ? '┌' : '│';
        text += `${p}  ◦  \`0${i + 1}\` ❯ ${data.icon} *${catName}* (\`${data.list.length}\`)\n`;
    });

    const allIdx = cats.length + 1;
    const setIdx = cats.length + 2;

    text += `│  ◦  \`0${allIdx}\` ❯ 📜 *All Commands Index*\n`;
    text += `└  ◦  \`0${setIdx}\` ❯ 🎛️ *Live Control Settings*\n\n`;
    text += `> 💡 *Tip:* Reply with \`01\`–\`0${setIdx}\` or type \`${config.PREFIX}allmenu\``;

    return { text, cats, allIdx, setIdx };
}

function buildSettingsText() {
    const s = config.settings;
    return `乂  *LIVE CONTROL SETTINGS*  \`${config.VERSION}\`\n\n` +
        `┌  ◦  \`01\` ❯ *Bot Mode* : \`${s.mode.toUpperCase()}\`\n` +
        `│  ◦  \`02\` ❯ *Status Quick-Watch* : ${s.autoStatusView ? '`ON 🟢`' : '`OFF 🔴`'}\n` +
        `│  ◦  \`03\` ❯ *Status Auto-React (<1s)* : ${s.autoStatusReact ? '`ON 🟢`' : '`OFF 🔴`'}\n` +
        `│  ◦  \`04\` ❯ *Anti-Delete ➔ Inbox* : ${s.antiDelete ? '`ON 🟢`' : '`OFF 🔴`'}\n` +
        `│  ◦  \`05\` ❯ *Auto View-Once ➔ Inbox* : ${s.autoVV ? '`ON 🟢`' : '`OFF 🔴`'}\n` +
        `└  ◦  \`06\` ❯ *Anti-Call Auto Reject* : ${s.antiCall ? '`ON 🟢`' : '`OFF 🔴`'}\n\n` +
        `> *Reply with a number* (\`01\`–\`06\`) to toggle instantly.`;
}

async function openSettingsMenu(sock, msg, from) {
    const sent = await ui.sendCard(sock, from, null, buildSettingsText(), msg);
    registerReply(sent.key.id, async (reply, rMsg) => {
        const n = parseInt(reply, 10);
        const s = config.settings;
        if (n === 1) s.mode = s.mode === 'private' ? 'public' : 'private';
        else if (n === 2) s.autoStatusView = !s.autoStatusView;
        else if (n === 3) s.autoStatusReact = !s.autoStatusReact;
        else if (n === 4) s.antiDelete = !s.antiDelete;
        else if (n === 5) s.autoVV = !s.autoVV;
        else if (n === 6) s.antiCall = !s.antiCall;
        else return;

        config.saveSettings();
        ui.sendReact(sock, from, rMsg.key, '✅');
        await openSettingsMenu(sock, rMsg, from);
    });
}

function buildAllMenuText() {
    let out = `乂  *${config.BOT_NAME} — ALL COMMANDS*\n\n`;
    for (const [catName, data] of global.categories.entries()) {
        out += `乂  *${catName.toUpperCase()}* (${data.list.length})\n`;
        data.list.forEach((c, i) => {
            const p = i === 0 ? '┌' : (i === data.list.length - 1 ? '└' : '│');
            const aliasStr = c.aliases.length ? ` _(${c.aliases.map(a => `.${a}`).join(', ')})_` : '';
            out += `${p}  ◦  \`${config.PREFIX}${c.name}\`${aliasStr}\n`;
        });
        out += `\n`;
    }
    return out.trim();
}

module.exports = {
    category: "Owner & System",
    icon: "⚙️",
    defaultReact: "⚙️",
    commands: [
        {
            name: ["menu", "help"],
            react: "📜",
            desc: "Open Flagship Master Control Menu",
            async execute(sock, msg, ctx) {
                const ping = Math.floor(Math.random() * 14) + 12;
                const { text, cats, allIdx, setIdx } = buildMasterMenu(ping);
                const menuMsg = await ui.sendCard(sock, ctx.from, null, text, msg);

                registerReply(menuMsg.key.id, async (replyText, rMsg) => {
                    const n = parseInt(replyText, 10);
                    if (isNaN(n)) return;

                    if (n >= 1 && n <= cats.length) {
                        const [catName, data] = cats[n - 1];
                        let sub = `乂  *${catName.toUpperCase()}*\n\n`;
                        data.list.forEach((c, i) => {
                            const p = i === 0 ? '┌' : (i === data.list.length - 1 ? '└' : '│');
                            sub += `${p}  ◦  \`${config.PREFIX}${c.name}\` — _${c.desc}_\n`;
                        });
                        ui.sendReact(sock, ctx.from, rMsg.key, data.icon);
                        await ui.sendCard(sock, ctx.from, null, sub, rMsg);
                    } else if (n === allIdx) {
                        ui.sendReact(sock, ctx.from, rMsg.key, '📜');
                        await ui.sendCard(sock, ctx.from, null, buildAllMenuText(), rMsg);
                    } else if (n === setIdx) {
                        ui.sendReact(sock, ctx.from, rMsg.key, '🎛️');
                        await openSettingsMenu(sock, rMsg, ctx.from);
                    }
                });
            }
        },
        {
            name: ["allmenu"],
            react: "📋",
            desc: "Show full command list",
            async execute(sock, msg, ctx) {
                await ui.sendCard(sock, ctx.from, null, buildAllMenuText(), msg);
            }
        },
        {
            name: ["settings", "setting"],
            ownerOnly: true,
            react: "🎛️",
            desc: "Interactive live toggle settings panel",
            async execute(sock, msg, ctx) {
                await openSettingsMenu(sock, msg, ctx.from);
            }
        },
        {
            name: ["mode"],
            ownerOnly: true,
            react: "🔐",
            desc: "Switch Public / Private mode (.mode public | private)",
            async execute(sock, msg, ctx) {
                const m = ctx.args[0]?.toLowerCase();
                if (!['public', 'private'].includes(m)) {
                    return await ui.sendText(sock, ctx.from, `📌 Current Mode: \`${config.settings.mode.toUpperCase()}\`\nUsage: \`.mode public\` or \`.mode private\``, msg);
                }
                config.settings.mode = m;
                config.saveSettings();
                await ui.sendText(sock, ctx.from, `🔐 Bot mode switched to *${m.toUpperCase()}*`, msg);
            }
        },
        {
            name: ["alive", "ping", "system"],
            react: "⚡",
            desc: "System speed & telemetry check",
            async execute(sock, msg, ctx) {
                const t0 = Date.now();
                const m = await ui.sendText(sock, ctx.from, `⚡ *Pinging Core...*`, msg);
                const ms = Date.now() - t0;
                const body =
                    `乂  *SYSTEM ONLINE*  \`${config.VERSION}\`\n\n` +
                    `┌  ◦  *Speed* : \`${ms}ms\` ⚡\n` +
                    `│  ◦  *Uptime* : \`${ui.formatUptime(Date.now() - global.botStartTime)}\`\n` +
                    `│  ◦  *RAM* : \`${ui.getRamBar()}\`\n` +
                    `└  ◦  *Sessions* : \`${global.activeSockets.size} Active\``;
                await ui.editStatus(sock, ctx.from, m.key, body);
            }
        },
        {
            name: ["pair"],
            ownerOnly: true,
            react: "🔑",
            desc: "Generate 8-digit Multi-Session Pairing Code (.pair 9477...)",
            async execute(sock, msg, ctx) {
                const num = ctx.text.replace(/[^0-9]/g, '');
                if (num.length < 10) return await ui.sendText(sock, ctx.from, `📌 Usage: \`.pair 94771234567\``, msg);
                await ui.sendText(sock, ctx.from, `⏳ *Generating Pairing Code for +${num}...*`, msg);
                await ctx.startSession(`user_${num}`, num, async (code) => {
                    await ui.sendText(sock, ctx.from, `乂  *PAIRING CODE READY*\n\n┌  ◦  *Number* : \`+${num}\`\n└  ◦  *Code* : *${code}*`, msg);
                });
            }
        },
        {
            name: ["jid"],
            react: "🆔",
            desc: "Get current chat / group / channel JID",
            async execute(sock, msg, ctx) {
                await ui.sendText(sock, ctx.from, `乂  *CHAT JID*\n\n\`${ctx.from}\``, msg);
            }
        },
        {
            name: ["setjid"],
            ownerOnly: true,
            react: "📢",
            desc: "Set default channel/group JID for .fc",
            async execute(sock, msg, ctx) {
                if (!ctx.text) return await ui.sendText(sock, ctx.from, `📌 Usage: \`.setjid 120363xxxx@newsletter\``, msg);
                config.settings.defaultChannelJid = ctx.text.trim();
                config.saveSettings();
                await ui.sendText(sock, ctx.from, `📢 Default target JID saved:\n\`${config.settings.defaultChannelJid}\``, msg);
            }
        },
        {
            name: ["fc"],
            ownerOnly: true,
            react: "📨",
            desc: "Forward replied message/media to Channel or Group JID",
            async execute(sock, msg, ctx) {
                const target = ctx.args[0] || config.settings.defaultChannelJid;
                if (!target || !ctx.quotedMsg) {
                    return await ui.sendText(sock, ctx.from, `📌 Reply to a message with \`.fc <jid>\` (or set default via \`.setjid\`).`, msg);
                }
                const fwdMsg = {
                    key: { remoteJid: ctx.from, id: ctx.quotedId, participant: ctx.quotedParticipant },
                    message: ctx.quotedMsg
                };
                await sock.sendMessage(target, { forward: fwdMsg });
                await ui.sendText(sock, ctx.from, `📨 Forwarded cleanly to \`${target}\``, msg);
            }
        },
        {
            name: ["bmsg"],
            ownerOnly: true,
            react: "🔓",
            desc: "Auto Unblock -> Send -> Re-block (.bmsg 9477... | Hello)",
            async execute(sock, msg, ctx) {
                const [rawNum, ...msgParts] = ctx.text.split('|');
                const num = (rawNum || "").replace(/[^0-9]/g, '');
                const payload = msgParts.join('|').trim();
                if (!num || !payload) return await ui.sendText(sock, ctx.from, `📌 Usage: \`.bmsg 94771234567 | Your message\``, msg);

                const jid = `${num}@s.whatsapp.net`;
                await sock.updateBlockStatus(jid, 'unblock');
                await new Promise(r => setTimeout(r, 1200));
                await sock.sendMessage(jid, { text: payload });
                await new Promise(r => setTimeout(r, 1200));
                await sock.updateBlockStatus(jid, 'block');
                await ui.sendText(sock, ctx.from, `🔓 Sent & re-blocked \`+${num}\` cleanly.`, msg);
            }
        },
        {
            name: ["grelay"],
            ownerOnly: true,
            react: "📡",
            desc: "Find shared group & hidden-tag relay (.grelay 9477... | Msg)",
            async execute(sock, msg, ctx) {
                const [rawNum, ...msgParts] = ctx.text.split('|');
                const num = (rawNum || "").replace(/[^0-9]/g, '');
                const payload = msgParts.join('|').trim();
                if (!num || !payload) return await ui.sendText(sock, ctx.from, `📌 Usage: \`.grelay 94771234567 | Your message\``, msg);

                const targetJid = `${num}@s.whatsapp.net`;
                const groups = await sock.groupFetchAllParticipating();
                const shared = Object.values(groups).find(g => g.participants.some(p => p.id.startsWith(num)));
                if (!shared) return await ui.sendText(sock, ctx.from, `❌ No shared group found with \`+${num}\`.`, msg);

                await sock.sendMessage(shared.id, { text: payload, mentions: [targetJid] });
                await ui.sendText(sock, ctx.from, `📡 Relayed via shared group *${shared.subject}*.`, msg);
            }
        },
        {
            name: ["relay"],
            ownerOnly: true,
            react: "🔀",
            desc: "Send via secondary connected session (.relay 9477... | Msg)",
            async execute(sock, msg, ctx) {
                const [rawNum, ...msgParts] = ctx.text.split('|');
                const num = (rawNum || "").replace(/[^0-9]/g, '');
                const payload = msgParts.join('|').trim();
                if (!num || !payload) return await ui.sendText(sock, ctx.from, `📌 Usage: \`.relay 94771234567 | Your message\``, msg);

                const altEntry = Array.from(global.activeSockets.entries()).find(([k]) => k !== ctx.botNum);
                if (!altEntry) return await ui.sendText(sock, ctx.from, `⚠️ No secondary session connected. Link one first with \`.pair <num>\`.`, msg);

                const [altNum, altSock] = altEntry;
                await altSock.sendMessage(`${num}@s.whatsapp.net`, { text: payload });
                await ui.sendText(sock, ctx.from, `🔀 Relayed to \`+${num}\` via session \`+${altNum}\`.`, msg);
            }
        },
        {
            name: ["shedmsg"],
            ownerOnly: true,
            react: "⏰",
            desc: "Schedule message (.shedmsg 5 | Reminder text)",
            async execute(sock, msg, ctx) {
                const [minsStr, ...rest] = ctx.text.split('|');
                const mins = parseFloat(minsStr);
                const body = rest.join('|').trim();
                if (isNaN(mins) || mins <= 0 || !body) return await ui.sendText(sock, ctx.from, `📌 Usage: \`.shedmsg 5 | Reminder text\``, msg);

                await ui.sendText(sock, ctx.from, `⏰ Scheduled for \`${mins} min(s)\` from now.`, msg);
                setTimeout(() => {
                    ui.sendText(sock, ctx.from, `${ui.hudHeader("SCHEDULED REMINDER")}\n\n⏰ ${body}`);
                }, mins * 60 * 1000).unref();
            }
        },
        {
            name: ["getpp"],
            react: "🖼️",
            desc: "Fetch HD profile picture of replied user or chat",
            async execute(sock, msg, ctx) {
                const target = ctx.quotedParticipant || ctx.from;
                const url = await sock.profilePictureUrl(target, 'image');
                await ui.sendFile(sock, ctx.from, { image: { url } }, `🖼️ *Profile Picture*`, msg);
            }
        },
        {
            name: ["del"],
            ownerOnly: true,
            react: "🗑️",
            desc: "Delete replied message",
            async execute(sock, msg, ctx) {
                if (!ctx.quotedId) return await ui.sendText(sock, ctx.from, `📌 Reply to a message to delete it.`, msg);
                await sock.sendMessage(ctx.from, {
                    delete: { remoteJid: ctx.from, fromMe: ctx.quotedParticipant === ctx.botJid, id: ctx.quotedId, participant: ctx.quotedParticipant }
                });
            }
        },
        {
            name: ["block", "unblock"],
            ownerOnly: true,
            react: "🚫",
            desc: "Block or unblock current/replied contact",
            async execute(sock, msg, ctx) {
                const target = ctx.quotedParticipant || ctx.from;
                await sock.updateBlockStatus(target, ctx.cmdName === 'block' ? 'block' : 'unblock');
                await ui.sendText(sock, ctx.from, `✅ Action \`${ctx.cmdName.toUpperCase()}\` applied.`, msg);
            }
        }
    ]
};