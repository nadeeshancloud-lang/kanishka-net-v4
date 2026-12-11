const os = require('os');
const config = require('../config');

function formatUptime(ms) {
    const sec = Math.floor(ms / 1000);
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${d > 0 ? `${d}d ` : ''}${h}h ${m}m ${s}s`;
}

function getRamBar() {
    const total = os.totalmem();
    const used = total - os.freemem();
    const pct = Math.min(100, Math.round((used / total) * 100));
    const filled = Math.round(pct / 10);
    return `[${'█'.repeat(filled)}${'░'.repeat(10 - filled)}] ${pct}%`;
}

function hudHeader(title, subtitle = "Next-Gen WhatsApp Automation Core") {
    return `乂  *${title}*  \`${config.VERSION}\`\n> _${subtitle}_`;
}

function formatBytes(bytes) {
    if (!bytes || isNaN(bytes) || bytes <= 0) return "Auto";
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    let val = Number(bytes);
    while (val >= 1024 && i < units.length - 1) {
        val /= 1024;
        i++;
    }
    return `${val.toFixed(1)} ${units[i]}`;
}

async function sendText(sock, jid, body, quoted = null) {
    return await sock.sendMessage(
        jid,
        { text: `${body}${config.TEXT_FOOTER}` },
        quoted ? { quoted } : {}
    );
}

async function editStatus(sock, jid, key, body) {
    try {
        return await sock.sendMessage(jid, {
            text: `${body}${config.TEXT_FOOTER}`,
            edit: key
        });
    } catch {
        return await sendText(sock, jid, body);
    }
}

async function sendCard(sock, jid, imageSource, caption, quoted = null) {
    const imgPayload = Buffer.isBuffer(imageSource)
        ? imageSource
        : imageSource
            ? { url: imageSource }
            : config.BANNER_BUFFER;

    if (!imgPayload) {
        return await sendText(sock, jid, caption, quoted);
    }

    try {
        return await sock.sendMessage(
            jid,
            { image: imgPayload, caption: `${caption}${config.TEXT_FOOTER}` },
            quoted ? { quoted } : {}
        );
    } catch {
        if (config.BANNER_BUFFER && !Buffer.isBuffer(imageSource)) {
            return await sock.sendMessage(
                jid,
                { image: config.BANNER_BUFFER, caption: `${caption}${config.TEXT_FOOTER}` },
                quoted ? { quoted } : {}
            );
        }
        return await sendText(sock, jid, caption, quoted);
    }
}

// Clean File Upload (NO "get app" link — strictly clean footer)
async function sendFile(sock, jid, mediaPayload, caption = "", quoted = null) {
    const finalPayload = { ...mediaPayload };
    if (caption !== null) {
        finalPayload.caption = `${caption}${config.FILE_FOOTER}`.trim();
    }
    return await sock.sendMessage(jid, finalPayload, quoted ? { quoted } : {});
}

async function sendReact(sock, jid, key, emoji) {
    try {
        await sock.sendMessage(jid, { react: { text: emoji, key } });
    } catch {}
}

module.exports = {
    formatUptime,
    getRamBar,
    hudHeader,
    formatBytes,
    sendText,
    editStatus,
    sendCard,
    sendFile,
    sendReact
};