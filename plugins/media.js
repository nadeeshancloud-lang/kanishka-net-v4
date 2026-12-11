const axios = require('axios');
const cheerio = require('cheerio');
const fs = require('fs-extra');
const yts = require('yt-search');
const config = require('../config');
const ui = require('../utils/ui');
const { registerReply } = require('../utils/replyEngine');
const { fetchMediaInfo, downloadMedia } = require('../utils/ytdlp');

const isUrl = (s) => /^https?:\/\//i.test((s || "").trim());

function formatDetailsCard(info) {
    return `乂  *MEDIA DETAILS CARD*\n\n` +
        `🍀 *TITLE* ☞ *${info.title}*\n\n` +
        `▪ 👤 *CREATOR* ☞ _${info.uploader}_\n` +
        `▪ 🌐 *PLATFORM* ☞ _${info.platform}_\n` +
        `▪ ⏱️ *DURATION* ☞ _${info.duration}_\n` +
        `▪ 👁️ *VIEWS* ☞ _${info.views}_\n` +
        `▪ 📅 *DATE* ☞ _${info.uploadDate || "N/A"}_\n` +
        `▪ 🔗 *SOURCE* ☞ ${info.webpage_url}`;
}

// ─── UNIFIED NEXT-GEN MEDIA CARD (SIZES + MP3/MP4/PTT/DOC + DETAILS CARD + CHANNEL POST) ───
async function showUnifiedMediaCard(sock, msg, ctx, url, preset = null) {
    const statusMsg = await ui.sendText(
        sock,
        ctx.from,
        `${ui.hudHeader("MEDIA ENGINE")}\n\n⏳ *Inspecting formats & file sizes...*`,
        msg
    );

    let info;
    try {
        info = await fetchMediaInfo(url, preset);
    } catch (err) {
        await ui.editStatus(sock, ctx.from, statusMsg.key, `${ui.hudHeader("FETCH FAILED")}\n\n❌ \`${err.message}\``);
        return;
    }

    await sock.sendMessage(ctx.from, { delete: statusMsg.key }).catch(() => {});

    const sz = info.sizes || {};
    const caption =
        `乂  *${info.platform.toUpperCase()} — MEDIA INFO*\n\n` +
        `┌  ◦  *Title* : *${info.title.slice(0, 75)}*\n` +
        `│  ◦  *Creator* : ${info.uploader}\n` +
        `│  ◦  *Duration* : \`${info.duration}\`\n` +
        `└  ◦  *Views* : \`${info.views}\`\n\n` +
        `*Reply with a number:*\n` +
        `┌  ◦  \`01\` ❯ 🎵 *Audio MP3* (\`${sz.audio || 'Auto'}\`)\n` +
        `│  ◦  \`02\` ❯ 📁 *Audio MP3 Document* (\`${sz.audio || 'Auto'}\`)\n` +
        `│  ◦  \`03\` ❯ 🎤 *Voice Note (PTT)* (\`${sz.audio || 'Auto'}\`)\n` +
        `│  ◦  \`04\` ❯ 📱 *Video 360p MP4* (\`${sz['360'] || 'Auto'}\`)\n` +
        `│  ◦  \`05\` ❯ 🎥 *Video 720p HD MP4* (\`${sz['720'] || 'Auto'}\`)\n` +
        `│  ◦  \`06\` ❯ 🎬 *Video 1080p FHD Doc* (\`${sz['1080'] || 'Auto'}\`)\n` +
        `│  ◦  \`07\` ❯ 🎴 *Full Details Card*\n` +
        `└  ◦  \`08\` ❯ 📢 *Post Details Card to Channel*`;

    const cardMsg = await ui.sendCard(sock, ctx.from, info.thumbnail, caption, msg);

    registerReply(cardMsg.key.id, async (replyText, replyMsg) => {
        const choice = parseInt(replyText, 10);
        if (isNaN(choice) || choice < 1 || choice > 8) return;

        if (choice === 7) {
            ui.sendReact(sock, ctx.from, replyMsg.key, '🎴');
            await ui.sendFile(sock, ctx.from, { image: info.thumbnail ? { url: info.thumbnail } : config.BANNER_BUFFER }, formatDetailsCard(info), replyMsg);
            return;
        }

        if (choice === 8) {
            const target = config.settings.defaultChannelJid;
            if (!target) return await ui.sendText(sock, ctx.from, `⚠️ Set channel first using \`.setjid <channel_jid>\``, replyMsg);
            ui.sendReact(sock, ctx.from, replyMsg.key, '📢');
            await ui.sendFile(sock, target, { image: info.thumbnail ? { url: info.thumbnail } : config.BANNER_BUFFER }, formatDetailsCard(info));
            await ui.sendText(sock, ctx.from, `📢 Posted Details Card to \`${target}\``, replyMsg);
            return;
        }

        ui.sendReact(sock, ctx.from, replyMsg.key, '⬇️');
        const progMsg = await ui.sendText(
            sock,
            ctx.from,
            `${ui.hudHeader("DOWNLOAD ENGINE")}\n\n📥 *Downloading:* _${info.title.slice(0, 50)}_...`,
            replyMsg
        );

        const modeMap = { 1: 'audio', 2: 'audio', 3: 'audio', 4: '360', 5: '720', 6: '1080' };
        let res;
        try {
            res = await downloadMedia(info.webpage_url, modeMap[choice]);
            await ui.editStatus(
                sock,
                ctx.from,
                progMsg.key,
                `${ui.hudHeader("UPLOAD ENGINE")}\n\n📤 *Uploading to WhatsApp* (\`${ui.formatBytes(res.size)}\`)...`
            );

            const cleanName = info.title.replace(/[^\w\s-]/g, '').slice(0, 50).trim() || 'KanishkaNet_Media';
            const fileCap = `🎬 *${info.title}*\n📦 \`${ui.formatBytes(res.size)}\`  |  ⏱️ \`${info.duration}\``;

            if (choice === 1) {
                await ui.sendFile(sock, ctx.from, { audio: { url: res.filePath }, mimetype: 'audio/mpeg', fileName: `${cleanName}.mp3` }, null, replyMsg);
            } else if (choice === 2) {
                await ui.sendFile(sock, ctx.from, { document: { url: res.filePath }, mimetype: 'audio/mpeg', fileName: `${cleanName}.mp3` }, fileCap, replyMsg);
            } else if (choice === 3) {
                await ui.sendFile(sock, ctx.from, { audio: { url: res.filePath }, mimetype: 'audio/mpeg', ptt: true }, null, replyMsg);
            } else if (choice === 6 || res.size > 60 * 1024 * 1024) {
                await ui.sendFile(sock, ctx.from, { document: { url: res.filePath }, mimetype: 'video/mp4', fileName: `${cleanName}.mp4` }, fileCap, replyMsg);
            } else {
                await ui.sendFile(sock, ctx.from, { video: { url: res.filePath }, mimetype: 'video/mp4' }, fileCap, replyMsg);
            }

            await sock.sendMessage(ctx.from, { delete: progMsg.key }).catch(() => {});
            ui.sendReact(sock, ctx.from, replyMsg.key, '✅');
        } catch (err) {
            const hint = /sign in|bot|cookies/i.test(err.message)
                ? `\n\n💡 _Tip: YouTube flagged this cloud IP. Add browser cookies to \`data/cookies.txt\`._`
                : '';
            await ui.editStatus(sock, ctx.from, progMsg.key, `${ui.hudHeader("DOWNLOAD FAILED")}\n\n❌ \`${err.message}\`${hint}`);
            ui.sendReact(sock, ctx.from, replyMsg.key, '❌');
        } finally {
            if (res?.filePath) fs.removeSync(res.filePath);
        }
    });
}

// ─── YOUTUBE SEARCH HELPER ───
async function runYouTubeSearch(sock, msg, ctx, query) {
    const search = await yts(query);
    const videos = search.videos.slice(0, 8);
    if (!videos.length) {
        return await ui.sendText(sock, ctx.from, `${ui.hudHeader("NO RESULTS")}\n\n🔍 Nothing found for \`${query}\``, msg);
    }

    let body = `乂  *YOUTUBE — SEARCH*\n\n┌  ◦  *Query* : \`${query}\`\n└  ◦  *Matches* : \`${videos.length} Videos\`\n\n*Reply with a number:*\n`;
    videos.forEach((v, i) => {
        const prefix = i === 0 ? '┌' : (i === videos.length - 1 ? '└' : '│');
        body += `${prefix}  ◦  \`0${i + 1}\` ❯ *${v.title.slice(0, 52)}* (\`${v.timestamp}\`)\n`;
    });

    const listMsg = await ui.sendCard(sock, ctx.from, videos[0].thumbnail, body, msg);

    registerReply(listMsg.key.id, async (replyText, replyMsg) => {
        const idx = parseInt(replyText, 10) - 1;
        if (isNaN(idx) || !videos[idx]) return;
        const v = videos[idx];
        ui.sendReact(sock, ctx.from, replyMsg.key, '🎬');
        await showUnifiedMediaCard(sock, replyMsg, ctx, v.url, {
            title: v.title,
            uploader: v.author?.name || "YouTube",
            platform: "YouTube",
            duration: v.timestamp,
            seconds: v.seconds,
            views: v.views?.toLocaleString() || "N/A",
            uploadDate: v.ago || "N/A",
            thumbnail: v.thumbnail
        });
    });
}

// ─── TIKTOK ULTRA-FAST ENGINE (TIKWM + YT-DLP FALLBACK, KEYWORD + URL) ───
async function showTikTokCard(sock, msg, ctx, item) {
    const hdSize = ui.formatBytes(item.hd_size || item.size);
    const sdSize = ui.formatBytes(item.size);
    const caption =
        `乂  *TIKTOK — MEDIA INFO*\n\n` +
        `┌  ◦  *Title* : *${(item.title || "TikTok Video").slice(0, 75)}*\n` +
        `│  ◦  *Author* : @${item.author?.unique_id || "unknown"}\n` +
        `│  ◦  *Duration* : \`${item.duration || 0}s\`\n` +
        `└  ◦  *Plays* : \`${(item.play_count || 0).toLocaleString()}\`\n\n` +
        `*Reply with a number:*\n` +
        `┌  ◦  \`01\` ❯ 🎬 *HD Video (No Watermark)* (\`${hdSize}\`)\n` +
        `│  ◦  \`02\` ❯ 📱 *SD Video (No Watermark)* (\`${sdSize}\`)\n` +
        `│  ◦  \`03\` ❯ 🎵 *Audio MP3*\n` +
        `└  ◦  \`04\` ❯ 🎴 *Full Details Card*`;

    const card = await ui.sendCard(sock, ctx.from, item.cover, caption, msg);

    registerReply(card.key.id, async (replyText, rMsg) => {
        const c = parseInt(replyText, 10);
        if (![1, 2, 3, 4].includes(c)) return;
        ui.sendReact(sock, ctx.from, rMsg.key, '⬇️');
        const cap = `🎶 *${(item.title || "TikTok").slice(0, 60)}*\n👤 @${item.author?.unique_id || "tiktok"}`;
        if (c === 1) await ui.sendFile(sock, ctx.from, { video: { url: item.hdplay || item.play }, mimetype: 'video/mp4' }, cap, rMsg);
        else if (c === 2) await ui.sendFile(sock, ctx.from, { video: { url: item.play }, mimetype: 'video/mp4' }, cap, rMsg);
        else if (c === 3) await ui.sendFile(sock, ctx.from, { audio: { url: item.music }, mimetype: 'audio/mpeg' }, null, rMsg);
        else if (c === 4) {
            const det = `乂  *TIKTOK DETAILS CARD*\n\n🍀 *TITLE* ☞ *${item.title || "TikTok"}*\n▪ 👤 *AUTHOR* ☞ _@${item.author?.unique_id}_\n▪ 👁️ *PLAYS* ☞ _${(item.play_count || 0).toLocaleString()}_\n▪ ❤️ *LIKES* ☞ _${(item.digg_count || 0).toLocaleString()}_`;
            await ui.sendFile(sock, ctx.from, { image: { url: item.cover } }, det, rMsg);
        }
        ui.sendReact(sock, ctx.from, rMsg.key, '✅');
    });
}

// ─── MOVIE ENGINE (YTS HD + DETAILS CARD + TRAILER DOWNLOAD) ───
async function runMovieSearch(sock, msg, ctx, query) {
    const { data } = await axios.get(`https://yts.mx/api/v2/list_movies.json`, {
        params: { query_term: query, limit: 8, sort_by: 'download_count' },
        timeout: 15000
    });
    const movies = data?.data?.movies || [];
    if (!movies.length) {
        return await ui.sendText(sock, ctx.from, `${ui.hudHeader("MOVIE SEARCH")}\n\n🔍 No movies found for \`${query}\`. Try English title.`, msg);
    }

    let body = `乂  *MOVIES — SEARCH*\n\n┌  ◦  *Query* : \`${query}\`\n└  ◦  *Matches* : \`${movies.length} Titles\`\n\n*Reply with a number:*\n`;
    movies.forEach((m, i) => {
        const p = i === 0 ? '┌' : (i === movies.length - 1 ? '└' : '│');
        body += `${p}  ◦  \`0${i + 1}\` ❯ *${m.title} (${m.year})* ⭐ \`${m.rating}/10\`\n`;
    });

    const listMsg = await ui.sendCard(sock, ctx.from, movies[0].large_cover_image || movies[0].medium_cover_image, body, msg);

    registerReply(listMsg.key.id, async (replyText, rMsg) => {
        const idx = parseInt(replyText, 10) - 1;
        if (isNaN(idx) || !movies[idx]) return;
        const m = movies[idx];
        const torrents = m.torrents || [];
        ui.sendReact(sock, ctx.from, rMsg.key, '🎬');

        let infoTxt =
            `乂  *MOVIE — INFO*\n\n` +
            `┌  ◦  *Title* : *${m.title} (${m.year})*\n` +
            `│  ◦  *Rating* : ⭐ \`${m.rating} / 10\`\n` +
            `│  ◦  *Runtime* : \`${m.runtime || 'N/A'} min\`\n` +
            `│  ◦  *Genres* : ${(m.genres || []).join(', ') || 'N/A'}\n` +
            `└  ◦  *Language* : \`${(m.language || 'EN').toUpperCase()}\`\n\n` +
            `*Reply with a number:*\n`;

        torrents.forEach((t, ti) => {
            infoTxt += `│  ◦  \`0${ti + 1}\` ❯ 🧲 *${t.quality} ${t.type.toUpperCase()}* (\`${t.size}\`) [Torrent File]\n`;
        });
        const cardOpt = torrents.length + 1;
        const trOpt = torrents.length + 2;
        const chOpt = torrents.length + 3;
        infoTxt += `│  ◦  \`0${cardOpt}\` ❯ 🎴 *Movie Details Card*\n`;
        infoTxt += `│  ◦  \`0${trOpt}\` ❯ ▶️ *Download Official Trailer (MP4)*\n`;
        infoTxt += `└  ◦  \`0${chOpt}\` ❯ 📢 *Post Details Card to Channel*`;

        const infoMsg = await ui.sendCard(sock, ctx.from, m.large_cover_image, infoTxt, rMsg);

        const movieCardCaption =
            `🍀 *TITLE* ☞ *${m.title} (${m.year})*\n\n` +
            `▪ 📅 *YEAR* ☞ _${m.year}_\n` +
            `▪ ⏱️ *DURATION* ☞ _${m.runtime || 'N/A'} min_\n` +
            `▪ 🎭 *GENRES* ☞ _${(m.genres || []).join(' • ')}_\n` +
            `▪ ⭐ *IMDB RATING* ☞ _${m.rating} / 10_\n` +
            `▪ 🎞️ *QUALITIES* ☞ _${torrents.map(t => `${t.quality} (${t.size})`).join(' | ')}_\n` +
            `▪ 📝 *SYNOPSIS* ☞ _${(m.synopsis || m.summary || 'N/A').slice(0, 260)}_`;

        registerReply(infoMsg.key.id, async (optText, oMsg) => {
            const c = parseInt(optText, 10);
            if (isNaN(c)) return;

            if (c >= 1 && c <= torrents.length) {
                const t = torrents[c - 1];
                ui.sendReact(sock, ctx.from, oMsg.key, '🧲');
                const tRes = await axios.get(t.url, { responseType: 'arraybuffer', timeout: 20000 });
                const magnet = `magnet:?xt=urn:btih:${t.hash}&dn=${encodeURIComponent(m.title)}`;
                await ui.sendFile(
                    sock,
                    ctx.from,
                    { document: Buffer.from(tRes.data), mimetype: 'application/x-bittorrent', fileName: `${m.title}_${t.quality}.torrent` },
                    `🎬 *${m.title} (${m.year}) — ${t.quality}*\n📦 *Size:* \`${t.size}\`\n\n🧲 *Magnet:*\n\`${magnet}\``,
                    oMsg
                );
            } else if (c === cardOpt) {
                ui.sendReact(sock, ctx.from, oMsg.key, '🎴');
                await ui.sendFile(sock, ctx.from, { image: { url: m.large_cover_image } }, movieCardCaption, oMsg);
            } else if (c === trOpt) {
                if (!m.yt_trailer_code) return await ui.sendText(sock, ctx.from, `⚠️ No YouTube trailer available for this movie.`, oMsg);
                await showUnifiedMediaCard(sock, oMsg, ctx, `https://www.youtube.com/watch?v=${m.yt_trailer_code}`);
            } else if (c === chOpt) {
                const target = config.settings.defaultChannelJid;
                if (!target) return await ui.sendText(sock, ctx.from, `⚠️ Set channel first via \`.setjid <jid>\``, oMsg);
                await ui.sendFile(sock, target, { image: { url: m.large_cover_image } }, movieCardCaption);
                await ui.sendText(sock, ctx.from, `📢 Movie Details Card posted to \`${target}\``, oMsg);
            }
        });
    });
}

// ─── PORNHUB SEARCH + DIRECT LINK ENGINE (18+) ───
async function runPornhubSearch(sock, msg, ctx, query) {
    const { data } = await axios.get(`https://www.pornhub.com/video/search?search=${encodeURIComponent(query)}`, {
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
            'Cookie': 'accessAgeDisclaimerPH=1; platform=pc'
        },
        timeout: 18000
    });

    const $ = cheerio.load(data);
    const items = [];
    $('li.pcVideoListItem, .videoblock').each((_, el) => {
        if (items.length >= 8) return false;
        const a = $(el).find('a.linkVideoThumb, .title a').first();
        const href = a.attr('href');
        if (!href || !href.includes('view_video.php')) return;
        const title = (a.attr('title') || $(el).find('.title a').text() || '').trim();
        const img = $(el).find('img').first();
        const thumb = img.attr('data-mediumthumb') || img.attr('data-src') || img.attr('src') || null;
        const duration = $(el).find('.duration').first().text().trim() || 'N/A';
        const views = $(el).find('.views var').first().text().trim() || 'N/A';
        if (title) {
            items.push({
                title,
                url: href.startsWith('http') ? href : `https://www.pornhub.com${href}`,
                thumbnail: thumb,
                duration,
                views,
                uploader: "Pornhub",
                platform: "Pornhub"
            });
        }
    });

    if (!items.length) {
        return await ui.sendText(sock, ctx.from, `${ui.hudHeader("PORNHUB SEARCH")}\n\n🔍 No results found for \`${query}\`. You can also paste a direct link: \`.pornhub <url>\``, msg);
    }

    let body = `乂  *PORNHUB — SEARCH (18+)*\n\n┌  ◦  *Query* : \`${query}\`\n└  ◦  *Matches* : \`${items.length} Videos\`\n\n*Reply with a number:*\n`;
    items.forEach((v, i) => {
        const p = i === 0 ? '┌' : (i === items.length - 1 ? '└' : '│');
        body += `${p}  ◦  \`0${i + 1}\` ❯ *${v.title.slice(0, 50)}* (\`${v.duration}\`)\n`;
    });

    const listMsg = await ui.sendCard(sock, ctx.from, items[0].thumbnail, body, msg);

    registerReply(listMsg.key.id, async (replyText, rMsg) => {
        const idx = parseInt(replyText, 10) - 1;
        if (isNaN(idx) || !items[idx]) return;
        ui.sendReact(sock, ctx.from, rMsg.key, '🔞');
        await showUnifiedMediaCard(sock, rMsg, ctx, items[idx].url, items[idx]);
    });
}

module.exports = {
    category: "Media & Downloads",
    icon: "📥",
    defaultReact: "📥",
    commands: [
        {
            name: ["song", "cong", "play", "yt", "ytmp3", "ytmp4", "video", "yts"],
            react: "🎵",
            desc: "YouTube Search or Direct Link (MP3/MP4/PTT/Sizes/Details)",
            async execute(sock, msg, ctx) {
                if (!ctx.text) return await ui.sendText(sock, ctx.from, `${ui.hudHeader("YOUTUBE ENGINE")}\n\n📌 Send a name or link:\n\`.song Alan Walker Faded\`\n\`.yt https://youtu.be/...\``, msg);
                if (isUrl(ctx.args[0])) return await showUnifiedMediaCard(sock, msg, ctx, ctx.args[0]);
                await runYouTubeSearch(sock, msg, ctx, ctx.text);
            }
        },
        {
            name: ["tt", "tiktok"],
            react: "🎶",
            desc: "TikTok Search or Link (No-Watermark HD/SD + MP3)",
            async execute(sock, msg, ctx) {
                if (!ctx.text) return await ui.sendText(sock, ctx.from, `${ui.hudHeader("TIKTOK ENGINE")}\n\n📌 Send a TikTok link or keyword:\n\`.tt https://vt.tiktok.com/...\n.tt sri lanka edits\``, msg);

                if (isUrl(ctx.args[0])) {
                    try {
                        const { data } = await axios.post('https://www.tikwm.com/api/', new URLSearchParams({ url: ctx.args[0], hd: '1' }), { timeout: 15000 });
                        if (data?.data?.play) return await showTikTokCard(sock, msg, ctx, data.data);
                    } catch {}
                    return await showUnifiedMediaCard(sock, msg, ctx, ctx.args[0]);
                }

                // TikTok Keyword Search
                const { data } = await axios.post('https://www.tikwm.com/api/feed/search', new URLSearchParams({ keywords: ctx.text, count: '6', cursor: '0', hd: '1' }), { timeout: 15000 });
                const list = data?.data?.videos || [];
                if (!list.length) return await ui.sendText(sock, ctx.from, `🔍 No TikTok videos found for \`${ctx.text}\`.`, msg);

                let body = `乂  *TIKTOK — SEARCH*\n\n┌  ◦  *Query* : \`${ctx.text}\`\n└  ◦  *Matches* : \`${list.length} Videos\`\n\n*Reply with a number:*\n`;
                list.forEach((v, i) => {
                    const p = i === 0 ? '┌' : (i === list.length - 1 ? '└' : '│');
                    body += `${p}  ◦  \`0${i + 1}\` ❯ *${(v.title || 'TikTok').slice(0, 48)}* (\`${v.duration}s\`)\n`;
                });
                const listMsg = await ui.sendCard(sock, ctx.from, list[0].cover, body, msg);
                registerReply(listMsg.key.id, async (rep, rMsg) => {
                    const idx = parseInt(rep, 10) - 1;
                    if (!isNaN(idx) && list[idx]) await showTikTokCard(sock, rMsg, ctx, list[idx]);
                });
            }
        },
        {
            name: ["fb", "facebook"],
            react: "📘",
            desc: "Facebook Video / Reel Downloader (Link or Search)",
            async execute(sock, msg, ctx) {
                if (!ctx.text) return await ui.sendText(sock, ctx.from, `${ui.hudHeader("FACEBOOK ENGINE")}\n\n📌 Paste a Facebook Video/Reel link:\n\`.fb https://www.facebook.com/...\``, msg);
                if (isUrl(ctx.args[0])) return await showUnifiedMediaCard(sock, msg, ctx, ctx.args[0]);
                await runYouTubeSearch(sock, msg, ctx, ctx.text);
            }
        },
        {
            name: ["in", "ig", "insta"],
            react: "📸",
            desc: "Instagram Reel / Post Downloader (Link)",
            async execute(sock, msg, ctx) {
                if (!ctx.text) return await ui.sendText(sock, ctx.from, `${ui.hudHeader("INSTAGRAM ENGINE")}\n\n📌 Paste an Instagram Reel/Post link:\n\`.in https://www.instagram.com/reel/...\``, msg);
                if (isUrl(ctx.args[0])) return await showUnifiedMediaCard(sock, msg, ctx, ctx.args[0]);
                await ui.sendText(sock, ctx.from, `${ui.hudHeader("INSTAGRAM ENGINE")}\n\n⚠️ Please paste a valid Instagram Reel/Post URL.`, msg);
            }
        },
        {
            name: ["mv", "movie"],
            react: "🎬",
            desc: "Movie Search, Details Card, Torrents & Trailers",
            async execute(sock, msg, ctx) {
                if (!ctx.text) return await ui.sendText(sock, ctx.from, `${ui.hudHeader("MOVIE ENGINE")}\n\n📌 Example: \`.mv Avatar\` or \`.mv <video_url>\``, msg);
                if (isUrl(ctx.args[0])) return await showUnifiedMediaCard(sock, msg, ctx, ctx.args[0]);
                await runMovieSearch(sock, msg, ctx, ctx.text);
            }
        },
        {
            name: ["pornhub", "ph"],
            react: "🔞",
            desc: "Pornhub Search or Direct Link Downloader (18+)",
            async execute(sock, msg, ctx) {
                if (!ctx.text) return await ui.sendText(sock, ctx.from, `${ui.hudHeader("PORNHUB ENGINE")}\n\n📌 Send a keyword or Pornhub URL:\n\`.pornhub <query or url>\``, msg);
                if (isUrl(ctx.args[0])) return await showUnifiedMediaCard(sock, msg, ctx, ctx.args[0]);
                await runPornhubSearch(sock, msg, ctx, ctx.text);
            }
        },
        {
            name: ["dl", "dn", "x"],
            react: "⚡",
            desc: "Universal 1,000+ Site Downloader (Any URL)",
            async execute(sock, msg, ctx) {
                if (!isUrl(ctx.args[0])) return await ui.sendText(sock, ctx.from, `${ui.hudHeader("UNIVERSAL ENGINE")}\n\n📌 Paste any link (YT, X, Reddit, Bilibili, SoundCloud...):\n\`.dl https://...\``, msg);
                await showUnifiedMediaCard(sock, msg, ctx, ctx.args[0]);
            }
        }
    ]
};