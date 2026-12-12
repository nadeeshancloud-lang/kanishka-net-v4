'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = __dirname;
const STATE = path.resolve(process.env.BOT_STATE_DIR || ROOT);
const BASE = { mode:'private', prefix:'.', statusView:true, statusReact:true, statusEmoji:'🤍',
  reactions:true, reactionEmoji:'✅', banners:true, autoAI:false, antiCall:false, autoRead:false,
  antiDelete:false, antiMessage:false, autoTyping:false, autoRecording:false, alwaysOnline:false, alwaysOffline:true, presenceScope:'all', presence:'offline',
  communityUpdates:false, communityJoined:'', creatorReactions:false,
  antiLinkGroups:[], welcomeGroups:[], goodbyeGroups:[], channel:'' };
const MODES = ['private','public','inbox','groups'];
const BOOL_KEYS = ['statusView','statusReact','reactions','banners','autoAI','antiCall','autoRead','antiDelete','antiMessage','autoTyping','autoRecording','alwaysOnline','alwaysOffline','communityUpdates','creatorReactions'];
function validEmoji(value) {
  return typeof value === 'string' && value.length <= 20 && /\p{Extended_Pictographic}/u.test(value) &&
    [...new Intl.Segmenter().segment(value)].length === 1;
}
function settingsFrom(raw = {}) {
  const out = { ...BASE };
  if (MODES.includes(raw.mode)) out.mode = raw.mode;
  if (['online','offline','auto'].includes(raw.presence)) out.presence=raw.presence;
  const prefix = raw.prefix ?? process.env.PREFIX;
  if (typeof prefix === 'string' && /^[.!?#/~_-]$/.test(prefix)) out.prefix = prefix;
  const legacy = { statusView:'autoStatusView', statusReact:'autoStatusReact', reactions:'autoDoneReact' };
  for (const key of BOOL_KEYS) {
    const value = raw[key] ?? raw[legacy[key]];
    if (typeof value === 'boolean') out[key] = value;
  }
  out.alwaysOnline=typeof raw.alwaysOnline==='boolean'?raw.alwaysOnline:out.presence==='online';
  out.alwaysOffline=typeof raw.alwaysOffline==='boolean'?raw.alwaysOffline:out.presence==='offline';
  if(out.alwaysOffline){out.alwaysOnline=false;out.autoTyping=false;out.autoRecording=false;}
  if(out.autoRecording)out.autoTyping=false;
  out.presence=out.alwaysOffline?'offline':out.alwaysOnline?'online':'auto';
  if(['all','dm','group'].includes(raw.presenceScope))out.presenceScope=raw.presenceScope;
  for (const key of ['statusEmoji','reactionEmoji']) {
    const value = raw[key] ?? (key === 'statusEmoji' && raw.statusEmojis?.[0]);
    if (validEmoji(value)) out[key] = value;
  }
  for (const key of ['antiLinkGroups','welcomeGroups','goodbyeGroups']) {
    out[key] = Array.isArray(raw[key]) ? [...new Set(raw[key].filter(j => typeof j === 'string' && /^[0-9-]+@g\.us$/.test(j)))].slice(0,1000) : [];
  }
  if(typeof raw.communityJoined==='string' && /^[0-9-]+@g\.us$/.test(raw.communityJoined))out.communityJoined=raw.communityJoined;
  const channel = raw.channel || raw.defaultChannelJid;
  if (typeof channel === 'string' && /^[0-9-]+@(newsletter|g\.us)$/.test(channel)) out.channel = channel;
  return out;
}
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw new Error('Check the JSON in ' + path.basename(file)); }
}
function writeJson(file, value) {
  const { randomUUID } = require('node:crypto');
  fs.mkdirSync(path.dirname(file), { recursive:true, mode:0o700 });
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { mode:0o600, flag:'wx' });
    fs.renameSync(temp, file);
  } finally { fs.rmSync(temp, { force:true }); }
}
function settingsPatch(current,patch){
      const merged={...current,...patch};
      if(Object.hasOwn(patch,'presence')){
        merged.alwaysOnline=patch.presence==='online';
        merged.alwaysOffline=patch.presence==='offline';
      }
      if(patch.alwaysOnline)merged.alwaysOffline=false;
      if(patch.alwaysOffline){merged.alwaysOnline=false;merged.autoTyping=false;merged.autoRecording=false;}
      if(patch.autoTyping){merged.autoRecording=false;merged.alwaysOffline=false;}
      if(patch.autoRecording){merged.autoTyping=false;merged.alwaysOffline=false;}
      return settingsFrom(merged);
}
function settingsStore(directory,{inheritDefaults=true}={}) {
  const file = path.join(directory, 'settings.json');
  let value = settingsFrom(readJson(file, undefined) ?? (inheritDefaults ? readJson(path.join(STATE,'data','settings.json'), {}) : {}));
  return { get value() { return value; },
    update(patch) {
      const next=settingsPatch(value,patch);
      writeJson(file,next);
      value=next;
      return next;
    } };
}
function bounded(value, fallback, min, max) {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}
module.exports = { ROOT,STATE,BASE,MODES,BOOL_KEYS,settingsFrom,settingsPatch,settingsStore,validEmoji,bounded,readJson,writeJson,
  brand:'Kanishka NET', persona:'Kanishka Net-MD', creator:'AmilaKanishka', release:'v2',
  repo:'https://github.com/nadeeshancloud-lang/kanishka-net-v4',
  maxBytes:Math.min(1_950_000_000,bounded(process.env.MAX_MEDIA_MB,1860,4,1860)*1024*1024),
  maxSeconds:bounded(process.env.MAX_MEDIA_SECONDS,7200,15,14400), jobs:bounded(process.env.MEDIA_CONCURRENCY,1,1,3) };
