const config = require('../config');
const ui = require('../utils/ui');

function getTargetJid(ctx) {
    if (ctx.quotedParticipant) return ctx.quotedParticipant;
    if (ctx.text) {
        const num = ctx.text.replace(/[^0-9]/g, '');
        if (num) return `${num}@s.whatsapp.net`;
    }
    return null;
}

module.exports = {
    category: "Group Shield",
    icon: "🛡️",
    defaultReact: "🛡️",
    commands: [
        {
            name: ["gcinfo"],
            groupOnly: true,
            react: "📊",
            desc: "Group telemetry and metadata",
            async execute(sock, msg, ctx) {
                const meta = await sock.groupMetadata(ctx.from);
                const admins = meta.participants.filter(p => p.admin).length;
                const body = `${ui.hudHeader("GROUP TELEMETRY", meta.subject)}\n\n` +
                    `┌ ⌬ \`MEMBERS\` ❯ \`${meta.participants.length}\`\n` +
                    `│ ⌬ \`ADMINS\`  ❯ \`${admins}\`\n` +
                    `│ ⌬ \`ANTILINK\`❯ \`${config.settings.antiLinkGroups.includes(ctx.from) ? 'ON 🟢' : 'OFF 🔴'}\`\n` +
                    `└ ⌬ \`JID\`     ❯ \`${meta.id}\``;
                await ui.sendText(sock, ctx.from, body, msg);
            }
        },
        {
            name: ["tagall"],
            groupOnly: true,
            react: "📢",
            desc: "Mention all group members",
            async execute(sock, msg, ctx) {
                const meta = await sock.groupMetadata(ctx.from);
                const mentions = meta.participants.map(p => p.id);
                let out = `${ui.hudHeader("GROUP ANNOUNCEMENT")}\n\n💬 ${ctx.text || "Attention Everyone!"}\n\n`;
                out += mentions.map(id => `▸ @${id.split('@')[0]}`).join('\n');
                await sock.sendMessage(ctx.from, { text: `${out}${config.TEXT_FOOTER}`, mentions }, { quoted: msg });
            }
        },
        {
            name: ["hidetag"],
            groupOnly: true,
            react: "👻",
            desc: "Silent mention all group members",
            async execute(sock, msg, ctx) {
                const meta = await sock.groupMetadata(ctx.from);
                const mentions = meta.participants.map(p => p.id);
                await sock.sendMessage(ctx.from, { text: ctx.text || "⚡", mentions });
            }
        },
        {
            name: ["add"],
            groupOnly: true,
            react: "➕",
            desc: "Add member (.add 9477...)",
            async execute(sock, msg, ctx) {
                const target = getTargetJid(ctx);
                if (!target) return await ui.sendText(sock, ctx.from, `📌 Provide number: \`.add 94771234567\``, msg);
                await sock.groupParticipantsUpdate(ctx.from, [target], 'add');
                await ui.sendText(sock, ctx.from, `➕ Added @${target.split('@')[0]}`, msg);
            }
        },
        {
            name: ["kick"],
            groupOnly: true,
            react: "👢",
            desc: "Remove member (reply or number)",
            async execute(sock, msg, ctx) {
                const target = getTargetJid(ctx);
                if (!target) return await ui.sendText(sock, ctx.from, `📌 Reply to a user or provide number.`, msg);
                await sock.groupParticipantsUpdate(ctx.from, [target], 'remove');
                await ui.sendText(sock, ctx.from, `👢 Removed @${target.split('@')[0]}`, msg);
            }
        },
        {
            name: ["promote"],
            groupOnly: true,
            react: "👑",
            desc: "Promote user to admin",
            async execute(sock, msg, ctx) {
                const target = getTargetJid(ctx);
                if (!target) return await ui.sendText(sock, ctx.from, `📌 Reply to a user.`, msg);
                await sock.groupParticipantsUpdate(ctx.from, [target], 'promote');
                await ui.sendText(sock, ctx.from, `👑 Promoted to Admin.`, msg);
            }
        },
        {
            name: ["demote"],
            groupOnly: true,
            react: "📉",
            desc: "Demote admin to member",
            async execute(sock, msg, ctx) {
                const target = getTargetJid(ctx);
                if (!target) return await ui.sendText(sock, ctx.from, `📌 Reply to an admin.`, msg);
                await sock.groupParticipantsUpdate(ctx.from, [target], 'demote');
                await ui.sendText(sock, ctx.from, `📉 Demoted to Member.`, msg);
            }
        },
        {
            name: ["mute", "lock"],
            groupOnly: true,
            react: "🔒",
            desc: "Lock group (Admins only)",
            async execute(sock, msg, ctx) {
                await sock.groupSettingUpdate(ctx.from, 'announcement');
                await ui.sendText(sock, ctx.from, `🔒 Group locked. Only admins can send messages.`, msg);
            }
        },
        {
            name: ["unmute", "unlock"],
            groupOnly: true,
            react: "🔓",
            desc: "Unlock group (All members)",
            async execute(sock, msg, ctx) {
                await sock.groupSettingUpdate(ctx.from, 'not_announcement');
                await ui.sendText(sock, ctx.from, `🔓 Group unlocked for all participants.`, msg);
            }
        },
        {
            name: ["gclink"],
            groupOnly: true,
            react: "🔗",
            desc: "Get group invite link",
            async execute(sock, msg, ctx) {
                const code = await sock.groupInviteCode(ctx.from);
                await ui.sendText(sock, ctx.from, `${ui.hudHeader("GROUP INVITE")}\n\n🔗 https://chat.whatsapp.com/${code}`, msg);
            }
        },
        {
            name: ["revoke"],
            groupOnly: true,
            react: "♻️",
            desc: "Reset group invite link",
            async execute(sock, msg, ctx) {
                await sock.groupRevokeInvite(ctx.from);
                await ui.sendText(sock, ctx.from, `♻️ Invite link revoked and regenerated.`, msg);
            }
        },
        {
            name: ["antilink"],
            groupOnly: true,
            react: "🛡️",
            desc: "Toggle Anti-Link (.antilink on/off)",
            async execute(sock, msg, ctx) {
                const list = config.settings.antiLinkGroups;
                const enabled = list.includes(ctx.from);
                if (enabled) {
                    config.settings.antiLinkGroups = list.filter(g => g !== ctx.from);
                } else {
                    config.settings.antiLinkGroups.push(ctx.from);
                }
                config.saveSettings();
                await ui.sendText(sock, ctx.from, `🛡️ Anti-Link is now *${!enabled ? 'ON 🟢' : 'OFF 🔴'}*`, msg);
            }
        },
        {
            name: ["vcf"],
            groupOnly: true,
            react: "📇",
            desc: "Export all group contacts as .vcf file",
            async execute(sock, msg, ctx) {
                const meta = await sock.groupMetadata(ctx.from);
                let vcf = "";
                meta.participants.forEach((p, idx) => {
                    const num = p.id.split('@')[0];
                    vcf += `BEGIN:VCARD\nVERSION:3.0\nFN:${meta.subject} #${idx + 1}\nTEL;type=CELL;type=VOICE;waid=${num}:+${num}\nEND:VCARD\n`;
                });
                await ui.sendFile(
                    sock,
                    ctx.from,
                    { document: Buffer.from(vcf), mimetype: 'text/vcard', fileName: `${meta.subject.slice(0, 25)}_Contacts.vcf` },
                    `📇 Exported \`${meta.participants.length}\` contacts.`,
                    msg
                );
            }
        }
    ]
};