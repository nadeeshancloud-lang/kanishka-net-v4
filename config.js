require('dotenv').config();
const fs = require('fs-extra');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
fs.ensureDirSync(DATA_DIR);

const DEFAULT_SETTINGS = {
    mode: "private", // "public" | "private"
    autoStatusView: true,
    autoStatusReact: true,
    statusEmojis: ["💚", "🔥", "⚡", "❤️", "👑", "✨"],
    antiDelete: true,
    antiCall: false,
    autoVV: false,
    autoDoneReact: true,
    defaultChannelJid: "",
    antiLinkGroups: []
};

function loadSettings() {
    try {
        if (!fs.existsSync(SETTINGS_FILE)) {
            fs.writeJsonSync(SETTINGS_FILE, DEFAULT_SETTINGS, { spaces: 2 });
            return { ...DEFAULT_SETTINGS };
        }
        return { ...DEFAULT_SETTINGS, ...fs.readJsonSync(SETTINGS_FILE) };
    } catch {
        return { ...DEFAULT_SETTINGS };
    }
}

const settings = loadSettings();

function saveSettings() {
    fs.writeJsonSync(SETTINGS_FILE, settings, { spaces: 2 });
}

const BANNER_PATH = path.join(__dirname, 'assets', 'banner.jpg');
const BANNER_BUFFER = fs.existsSync(BANNER_PATH) ? fs.readFileSync(BANNER_PATH) : null;

module.exports = {
    BOT_NAME: "ＫＡＮＩＳＨＫＡ  ＮＥＴ",
    VERSION: "v4.5",
    OWNER_NAME: process.env.OWNER_NAME || "Kanishka",
    OWNER_NUMBER: (process.env.OWNER_NUMBER || "94743000964").replace(/[^0-9]/g, ''),
    PREFIX: process.env.PREFIX || ".",
    COOKIES_PATH: path.join(__dirname, 'data', 'cookies.txt'),
    BANNER_BUFFER,

    // Dual-Footer System (Text/Menu = App Link | File Upload = Clean Only)
    TEXT_FOOTER: `\n\n>  *© ᴋᴀɴɪꜱʜᴋᴀ ɴᴇᴛ • ᴘʀᴏ*\nget app: https://www.clip7.online/app`,
    FILE_FOOTER: `\n\n>  *© ᴋᴀɴɪꜱʜᴋᴀ ɴᴇᴛ • ᴘʀᴏ*`,

    settings,
    saveSettings
};