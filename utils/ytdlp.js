'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const cfg = require('../config');
const { run } = require('./jobs');
const { size,time,UserError } = require('./ui');
const sources = {
  youtube:['youtube.com','youtu.be','youtube-nocookie.com'], tiktok:['tiktok.com'],
  facebook:['facebook.com','fb.watch'], instagram:['instagram.com'], twitter:['x.com','twitter.com'],
  soundcloud:['soundcloud.com'], vimeo:['vimeo.com'], dailymotion:['dailymotion.com','dai.ly'],
  bandcamp:['bandcamp.com'], pinterest:['pinterest.com','pin.it'], threads:['threads.net','threads.com']
};
const engines = 'youtube.*,tiktok.*,facebook.*,instagram.*,twitter.*,soundcloud.*,vimeo.*,dailymotion.*,bandcamp.*,pinterest.*,threads.*';
const base = ['--ignore-config','--no-plugin-dirs','--no-cache-dir','--no-playlist','--no-warnings',
  '--socket-timeout','12','--retries','1','--fragment-retries','1','--age-limit','13',
  '--js-runtimes','node','--use-extractors',engines];
const matcher = '!is_live & duration<=?' + cfg.maxSeconds + ' & age_limit<=?13';
const exe = process.env.YT_DLP_BIN || 'yt-dlp';
function sourceLink(raw, expected) {
  let u; try { u = new URL(raw); } catch { throw new UserError('Send a supported public HTTPS media link.'); }
  const family = Object.keys(sources).find(key => sources[key].some(host => u.hostname === host || u.hostname.endsWith('.'+host)));
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !family || (expected && expected !== family) || raw.length > 2048)
    throw new UserError('Use a public HTTPS link from one of the sources in the Downloads menu.');
  u.hash = '';
  return u.href;
}
function eligible(info) {
  return info && !info.is_live && info.live_status !== 'is_live' && info.availability !== 'private' &&
    Number(info.age_limit || 0) <= 13 && Number(info.duration || 0) <= cfg.maxSeconds;
}
function parseInfo(out) {
  let value; try { value = JSON.parse(out); } catch { throw new UserError('No available media matched this request.'); }
  if (!eligible(value)) throw new UserError('This item is outside the supported age, duration or live-stream limits.');
  return value;
}
async function inspect(url, dir) {
  const out = await run(exe,[...base,'--match-filter',matcher,'--skip-download','--dump-single-json','--',sourceLink(url)],{cwd:dir,timeout:50_000,output:12*1024*1024});
  const info = parseInfo(out);
  if (!Array.isArray(info.formats) || !info.formats.length) throw new UserError('This link has no available audio or video formats.');
  return info;
}
async function search(query, dir) {
  if (!query.trim() || query.length > 180) throw new UserError('Use a short title or paste a public media link.');
  const out = await run(exe,[...base,'--flat-playlist','--playlist-end','5','--dump-single-json','--','ytsearch5:'+query],{cwd:dir,timeout:40_000});
  let list; try { list = JSON.parse(out).entries || []; } catch { list=[]; }
  return list.filter(v=>eligible(v) && /^[\w-]{11}$/.test(v.id)).map(v=>({title:String(v.title || 'Untitled').slice(0,120),url:'https://www.youtube.com/watch?v='+v.id}));
}
function bytes(format,duration) {
  return Number(format?.filesize || format?.filesize_approx) || (Number(format?.tbr)*1000*duration/8) || 0;
}
function choices(info) {
  const formats = (info.formats || []).filter(f => !f.has_drm && f.format_id && /^[\w.-]+$/.test(f.format_id));
  const audios = formats.filter(f=>f.acodec && f.acodec!=='none');
  const standalone = audios.filter(f=>f.vcodec==='none');
  const rankedAudio = [...standalone].sort((a,b)=>(b.abr || b.tbr || 0)-(a.abr || a.tbr || 0));
  const compatible = rankedAudio.find(f=>f.ext==='m4a' || /^mp4a/.test(f.acodec));
  const audio = rankedAudio[0] || audios[0];
  const items = [];
  if (audio) for (const rate of [128,320]) items.push({kind:'audio',format:audio.format_id,rate,label:'MP3 '+rate+' kbps',estimate:info.duration*rate*1000/8});
  const videos = formats.filter(f=>f.vcodec && /^((avc|h264)|hev1|hvc1)/i.test(f.vcodec) && f.ext==='mp4' && f.height>0 &&
    ((f.acodec && f.acodec!=='none') || compatible));
  for (const max of [360,480,720,1080]) {
    const f = videos.filter(f=>f.height<=max).sort((a,b)=>b.height-a.height || (b.tbr||0)-(a.tbr||0))[0];
    if (!f || items.some(o=>o.height===f.height)) continue;
    const split = !f.acodec || f.acodec==='none';
    const vb = bytes(f,info.duration), ab = split ? bytes(compatible,info.duration) : 0;
    items.push({kind:'video',height:f.height,label:'MP4 '+f.height+'p',format:f.format_id+(split?'+'+compatible.format_id:''),estimate:vb && (!split || ab) ? vb+ab : 0});
  }
  return items.filter(o=>!(o.estimate > cfg.maxBytes));
}
function details(info,items) {
  const lines = [String(info.title || 'Untitled').slice(0,170),[info.uploader || info.channel,time(info.duration)].filter(Boolean).join(' · '),''];
  items.forEach((o,i)=>lines.push((i+1)+'. '+o.label+' · '+(o.estimate>0?'about '+size(o.estimate):'size available after download')));
  lines.push('','Reply to this card with a number. The exact file size appears after conversion.');
  return lines.join('\n');
}
function downloadArgs(choice,dir) {
  const args = [...base,'--match-filter',matcher,'--max-filesize',String(cfg.maxBytes),'--no-progress',
    '--concurrent-fragments','1','--postprocessor-args','ffmpeg:-threads 1','-f',choice.format,
    '-o',path.join(dir,'media.%(ext)s')];
  if (choice.kind === 'audio') args.push('-x','--audio-format','mp3','--audio-quality',choice.rate+'K');
  else args.push('--merge-output-format','mp4','--remux-video','mp4');
  return args;
}
async function download(url,choice,dir) {
  await run(exe,[...downloadArgs(choice,dir),'--',sourceLink(url)],{cwd:dir,timeout:300_000,output:256*1024});
  const ext = choice.kind==='audio'?'mp3':'mp4', file = path.join(dir,'media.'+ext);
  const stat = await fs.stat(file).catch(()=>null);
  if (!stat || !stat.size || stat.size>cfg.maxBytes) throw new UserError('This format is unavailable or exceeds the '+size(cfg.maxBytes)+' upload limit. Try a smaller format.');
  return {file,bytes:stat.size,ext};
}
module.exports = {sources,sourceLink,eligible,choices,details,search,inspect,download,downloadArgs};
