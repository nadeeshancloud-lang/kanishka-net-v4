const ui = require('./ui');
const sessions = new Map();

function registerReply(msgId, handler, ttlMinutes = 20) {
    if (!msgId) return;
    sessions.set(msgId, handler);
    setTimeout(() => sessions.delete(msgId), ttlMinutes * 60 * 1000).unref();
}

async function processReply(sock, msg, ctx) {
    const stanzaId = ctx.quotedId;
    if (!stanzaId || !sessions.has(stanzaId)) return false;

    const handler = sessions.get(stanzaId);
    try {
        await handler(ctx.body.trim(), msg, ctx);
    } catch (err) {
        console.error("Reply Handler Error:", err);
        await ui.sendReact(sock, ctx.from, msg.key, '❌');
        await ui.sendText(sock, ctx.from, `${ui.hudHeader("ACTION FAILED")}\n\n❌ \`${err.message || "Unexpected error"}\``, msg);
    }
    return true;
}

module.exports = { registerReply, processReply };