const { execFile } = require('child_process');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const fs = require('fs-extra');
const path = require('path');
const config = require('../config');
const ui = require('./ui');

const TEMP_DIR = path.join(__dirname, '..', 'temp');
fs.ensureDirSync(TEMP_DIR);

const MAX_WA_BYTES = 1.95 * 1024 * 1024 * 1024;

function runBin(bin, args, timeoutMs = 12 * 60 * 1000) {
    return new Promise((resolve, reject) => {
        execFile(bin, args, { maxBuffer: 60 * 1024 * 1024, timeout: timeoutMs }, (err, stdout, stderr) => {
            if (err) {
                const msg = (stderr || err.message || "").split('\n').filter(l => /ERROR:/i.test(l)).join(' ') || err.message;
                return reject(new Error(msg.slice(0, 220)));
            }
            resolve(stdout.trim());
        });
    });
}

function getBaseYtDlpArgs(url) {
    const args = [
        '--no-playlist',
        '--no-warnings',
        '--no-check-certificates',
        '--geo-bypass',
        '--socket-timeout', '15'
    ];
    if (fs.existsSync(config.COOKIES_PATH)) {
        args.push('--cookies', config.COOKIES_PATH);
    } else if (/youtu\.?be/i.test(url)) {
        // Bypass common datacenter blocks on YouTube without cookies
        args.push('--extractor-args', 'youtube:player_client=android,ios,web');
    }
    return args;
}

function estimateSizes(formats = [], durationSec = 0) {
    const dur = durationSec || 180;
    const pickSize = (f) => {
        if (!f) return 0;
        if (f.filesize) return f.filesize;
        if (f.filesize_approx) return f.filesize_approx;
        if (f.tbr) return (f.tbr * 1000 / 8) * dur;
        return 0;
    };

    const audioFormats = formats.filter(f => f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none'));
    const bestAudio = audioFormats.sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0))[0];
    const audioBytes = pickSize(bestAudio) || (192 * 1000 / 8) * dur;

    const getVidSize = (maxH, fallbackKbps) => {
        const vids = formats.filter(f => f.vcodec && f.vcodec !== 'none' && f.height && f.height <= maxH);
        const best = vids.sort((a, b) => (b.height || 0) - (a.height || 0) || (b.tbr || 0) - (a.tbr || 0))[0];
        if (!best) return (fallbackKbps * 1000 / 8) * dur;
        const vBytes = pickSize(best);
        const needsAudio = !best.acodec || best.acodec === 'none';
        return vBytes + (needsAudio ? audioBytes : 0);
    };

    return {
        audio: ui.formatBytes(audioBytes),
        '360': ui.formatBytes(getVidSize(360, 500)),
        '480': ui.formatBytes(getVidSize(480, 900)),
        '720': ui.formatBytes(getVidSize(720, 1800)),
        '1080': ui.formatBytes(getVidSize(1080, 3500))
    };
}

// 1. Fast Metadata + Exact Quality Sizes Extractor
async function fetchMediaInfo(url, preset = null) {
    try {
        const args = [...getBaseYtDlpArgs(url), '--dump-single-json', '--skip-download', url];
        const raw = await runBin('yt-dlp', args, 28000);
        const info = JSON.parse(raw);

        const durSec = info.duration || preset?.seconds || 0;
        const mins = Math.floor(durSec / 60);
        const secs = String(Math.floor(durSec % 60)).padStart(2, '0');

        return {
            title: info.title || preset?.title || "Untitled Media",
            uploader: info.uploader || info.channel || preset?.uploader || info.extractor_key || "Unknown",
            platform: info.extractor_key || preset?.platform || "Universal",
            duration: durSec ? `${mins}:${secs}` : (preset?.duration || "N/A"),
            durationSec: durSec,
            views: info.view_count ? info.view_count.toLocaleString() : (preset?.views || "N/A"),
            uploadDate: info.upload_date ? `${info.upload_date.slice(0, 4)}-${info.upload_date.slice(4, 6)}-${info.upload_date.slice(6, 8)}` : (preset?.uploadDate || "N/A"),
            description: (info.description || preset?.description || "").slice(0, 260),
            thumbnail: info.thumbnail || preset?.thumbnail || null,
            webpage_url: info.webpage_url || url,
            sizes: estimateSizes(info.formats || [], durSec)
        };
    } catch (err) {
        if (preset) {
            return {
                ...preset,
                webpage_url: url,
                sizes: estimateSizes([], preset.seconds || 180)
            };
        }
        throw err;
    }
}

// 2. High-Speed Download with Auto-Client Fallback & 1.95GB Guard
async function downloadMedia(url, mode = '720') {
    const id = `knx_${Date.now()}_${Math.floor(Math.random() * 9999)}`;
    const isAudio = mode === 'audio';
    const outTemplate = path.join(TEMP_DIR, `${id}.%(ext)s`);

    const buildArgs = (extra = []) => {
        const args = [...getBaseYtDlpArgs(url), ...extra, '--max-filesize', '1950M', '-o', outTemplate];
        if (isAudio) {
            args.push('-f', 'bestaudio/best', '-x', '--audio-format', 'mp3', '--audio-quality', '0');
        } else {
            const h = ['360', '480', '720', '1080'].includes(mode) ? mode : '720';
            args.push(
                '-f', `bestvideo[height<=${h}][ext=mp4]+bestaudio[ext=m4a]/best[height<=${h}][ext=mp4]/best[height<=${h}]/best`,
                '--merge-output-format', 'mp4'
            );
        }
        args.push(url);
        return args;
    };

    try {
        await runBin('yt-dlp', buildArgs());
    } catch (firstErr) {
        // Fallback client for YouTube if primary client got throttled
        if (/youtu\.?be/i.test(url) && !fs.existsSync(config.COOKIES_PATH)) {
            await runBin('yt-dlp', buildArgs(['--extractor-args', 'youtube:player_client=tv_embedded,mweb']));
        } else {
            throw firstErr;
        }
    }

    const files = fs.readdirSync(TEMP_DIR).filter(f => f.startsWith(id));
    if (!files.length) throw new Error("Download failed or file exceeded 1.95GB WhatsApp limit.");

    const filePath = path.join(TEMP_DIR, files[0]);
    const stats = fs.statSync(filePath);
    if (stats.size > MAX_WA_BYTES) {
        fs.removeSync(filePath);
        throw new Error("File size exceeds WhatsApp 2GB limit.");
    }

    return { filePath, size: stats.size, ext: path.extname(filePath).slice(1) };
}

// 3. 100% Reliable Media Extractor (Works for View-Once V1/V2/Extension, Ephemeral, Stickers, Status & Anti-Delete)
async function extractMediaBuffer(messageObj) {
    let m = messageObj;
    let safety = 0;
    while (m && safety < 6) {
        safety++;
        if (m.ephemeralMessage?.message) m = m.ephemeralMessage.message;
        else if (m.viewOnceMessageV2?.message) m = m.viewOnceMessageV2.message;
        else if (m.viewOnceMessageV2Extension?.message) m = m.viewOnceMessageV2Extension.message;
        else if (m.viewOnceMessage?.message) m = m.viewOnceMessage.message;
        else if (m.documentWithCaptionMessage?.message) m = m.documentWithCaptionMessage.message;
        else break;
    }

    if (!m) throw new Error("No media found in message.");

    const types = [
        ['imageMessage', 'image'],
        ['videoMessage', 'video'],
        ['audioMessage', 'audio'],
        ['stickerMessage', 'sticker'],
        ['documentMessage', 'document']
    ];

    for (const [key, type] of types) {
        if (m[key]) {
            const stream = await downloadContentFromMessage(m[key], type);
            const chunks = [];
            for await (const chunk of stream) chunks.push(chunk);
            return {
                buffer: Buffer.concat(chunks),
                type,
                mimetype: m[key].mimetype || '',
                caption: m[key].caption || '',
                fileName: m[key].fileName || `media.${type}`,
                ptt: !!m[key].ptt
            };
        }
    }
    throw new Error("Replied message has no image, video, audio, or sticker.");
}

// 4. FFmpeg Converters
async function toWebpSticker(inputBuffer, isVideo = false) {
    const id = `stk_${Date.now()}`;
    const inPath = path.join(TEMP_DIR, `${id}.${isVideo ? 'mp4' : 'png'}`);
    const outPath = path.join(TEMP_DIR, `${id}.webp`);
    await fs.writeFile(inPath, inputBuffer);
    try {
        const args = isVideo
            ? ['-y', '-i', inPath, '-t', '6', '-vf', 'fps=15,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000', '-c:v', 'libwebp', '-loop', '0', '-preset', 'default', '-an', '-vsync', '0', outPath]
            : ['-y', '-i', inPath, '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000', '-c:v', 'libwebp', '-preset', 'default', '-q:v', '80', outPath];
        await runBin('ffmpeg', args, 60000);
        return await fs.readFile(outPath);
    } finally {
        fs.removeSync(inPath);
        fs.removeSync(outPath);
    }
}

async function webpToPng(inputBuffer) {
    const id = `img_${Date.now()}`;
    const inPath = path.join(TEMP_DIR, `${id}.webp`);
    const outPath = path.join(TEMP_DIR, `${id}.png`);
    await fs.writeFile(inPath, inputBuffer);
    try {
        await runBin('ffmpeg', ['-y', '-i', inPath, outPath], 30000);
        return await fs.readFile(outPath);
    } finally {
        fs.removeSync(inPath);
        fs.removeSync(outPath);
    }
}

async function videoToMp3(inputBuffer) {
    const id = `mp3_${Date.now()}`;
    const inPath = path.join(TEMP_DIR, `${id}.mp4`);
    const outPath = path.join(TEMP_DIR, `${id}.mp3`);
    await fs.writeFile(inPath, inputBuffer);
    try {
        await runBin('ffmpeg', ['-y', '-i', inPath, '-vn', '-ab', '192k', outPath], 120000);
        return await fs.readFile(outPath);
    } finally {
        fs.removeSync(inPath);
        fs.removeSync(outPath);
    }
}

setInterval(() => {
    const now = Date.now();
    for (const file of fs.readdirSync(TEMP_DIR)) {
        const fp = path.join(TEMP_DIR, file);
        try {
            if (now - fs.statSync(fp).mtimeMs > 25 * 60 * 1000) fs.removeSync(fp);
        } catch {}
    }
}, 25 * 60 * 1000).unref();

module.exports = {
    fetchMediaInfo,
    downloadMedia,
    extractMediaBuffer,
    toWebpSticker,
    webpToPng,
    videoToMp3,
    TEMP_DIR
};