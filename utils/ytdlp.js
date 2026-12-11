'use strict';
const fs=require('node:fs');
const path=require('node:path');
const cfg=require('../config');
const {run,diskCheck}=require('./jobs');
const {size,time,UserError,json,panel,numbered}=require('./ui');
const sources={
  youtube:['youtube.com','youtu.be','youtube-nocookie.com'],tiktok:['tiktok.com'],facebook:['facebook.com','fb.watch'],
  instagram:['instagram.com'],twitter:['x.com','twitter.com'],soundcloud:['soundcloud.com'],vimeo:['vimeo.com'],
  dailymotion:['dailymotion.com','dai.ly'],bandcamp:['bandcamp.com'],pinterest:['pinterest.com','pin.it'],threads:['threads.net','threads.com']
};
const engines='youtube.*,tiktok.*,facebook.*,instagram.*,twitter.*,soundcloud.*,vimeo.*,dailymotion.*,bandcamp.*,pinterest.*,threads.*';
const exe=process.env.YT_DLP_BIN || 'yt-dlp';
const matcher='!is_live & duration<=?'+cfg.maxSeconds+' & age_limit<=?13';
function sourceLink(raw,expected) {
  let u;try{u=new URL(raw);}catch{throw new UserError('Send a supported public HTTPS media link.');}
  const family=Object.keys(sources).find(key=>sources[key].some(host=>u.hostname===host || u.hostname.endsWith('.'+host)));
  if(u.protocol!=='https:' || u.username || u.password || u.port || !family || (expected && family!==expected) || raw.length>2048)
    throw new UserError('Use a public HTTPS link from one of the sources in the Downloads menu.');
  u.hash='';
  if(family==='youtube'){
    const id=u.hostname==='youtu.be'?u.pathname.slice(1).split('/')[0]:u.searchParams.get('v') || u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1];
    if(/^[\w-]{11}$/.test(id))return 'https://www.youtube.com/watch?v='+id;
  }
  return u.href;
}
function cookiesPath() {
  const candidates=[process.env.YT_DLP_COOKIES,path.join(cfg.STATE,'data','cookies.txt'),path.join(cfg.ROOT,'data','cookies.txt')].filter(Boolean);
  return candidates.find(file=>{try{return fs.statSync(file).isFile();}catch{return false;}});
}
function baseArgs() {
  const args=['--ignore-config','--no-cache-dir','--no-playlist','--no-warnings','--socket-timeout','20','--retries','2',
    '--fragment-retries','2','--age-limit','13','--js-runtimes','node','--use-extractors',engines];
  const cookies=cookiesPath();
  if(cookies) {
    const fd=fs.openSync(cookies,'r'),head=Buffer.alloc(128);
    try{fs.readSync(fd,head,0,128,0);}finally{fs.closeSync(fd);}
    if(!/^# (?:Netscape HTTP Cookie File|HTTP Cookie File)/.test(head.toString('utf8')))throw new UserError('The host cookies file must be in Netscape format.','COOKIES_FORMAT');
    args.push('--cookies',cookies);
  }
  if(process.env.YOUTUBE_PO_TOKEN)args.push('--extractor-args','youtube:po_token='+process.env.YOUTUBE_PO_TOKEN);
  if(process.env.YT_DLP_PROXY)args.push('--proxy',process.env.YT_DLP_PROXY);
  return args;
}
function eligible(info) {
  return info && !info.is_live && info.live_status!=='is_live' && info.availability!=='private' &&
    Number(info.age_limit || 0)<=13 && Number(info.duration || 0)<=cfg.maxSeconds;
}
async function inspect(url,dir) {
  const source=sourceLink(url);
  try {
    const out=await run(exe,[...baseArgs(),'--match-filter',matcher,'--skip-download','--dump-single-json','--',source],{cwd:dir,timeout:80_000,output:14*1024*1024});
    let info;try{info=JSON.parse(out);}catch{throw new UserError('No media matched this request.');}
    if(!eligible(info))throw new UserError('This item is outside the supported age, duration or live-stream limits.');
    if(!info.formats?.length)throw new UserError('The source has no available media formats.');
    return {...info,webpage_url:source};
  }catch(error){
    if(!['YOUTUBE_AUTH','SOURCE_403'].includes(error.code) || !source.includes('youtube.com/'))throw error;
    // Official oEmbed can still return the title and cover when the host needs download verification.
    let info;try{info=await json('https://www.youtube.com/oembed?format=json&url='+encodeURIComponent(source));}catch{throw error;}
    return {title:info.title,uploader:info.author_name,thumbnail:info.thumbnail_url,webpage_url:source,formats:[],verification:error.message};
  }
}
async function search(query,dir) {
  if(!query.trim() || query.length>180)throw new UserError('Use a short title or paste a public media link.');
  const out=await run(exe,[...baseArgs(),'--flat-playlist','--playlist-end','5','--dump-single-json','--','ytsearch5:'+query],{cwd:dir,timeout:65_000});
  let entries;try{entries=JSON.parse(out).entries || [];}catch{entries=[];}
  return entries.filter(v=>eligible(v) && /^[\w-]{11}$/.test(v.id)).map(v=>({title:String(v.title || 'Untitled').slice(0,140),duration:v.duration,
    thumbnail:v.thumbnails?.at(-1)?.url,url:'https://www.youtube.com/watch?v='+v.id}));
}
function bytes(format,duration) {
  return Number(format?.filesize || format?.filesize_approx) || Number(format?.tbr)*1000*Number(duration || 0)/8 || 0;
}
function choices(info) {
  const formats=(info.formats || []).filter(f=>!f.has_drm && f.format_id && /^[\w.-]+$/.test(f.format_id));
  const audio=formats.filter(f=>f.acodec && f.acodec!=='none').sort((a,b)=>(a.vcodec==='none'?0:1)-(b.vcodec==='none'?0:1) || (b.abr || b.tbr || 0)-(a.abr || a.tbr || 0))[0];
  const items=[];
  if(audio || info.verification) {
    const format=audio?.format_id || 'bestaudio/best';
    for(const [delivery,label,rate] of [['audio','Audio MP3',128],['ptt','Voice note',64],['document','Document MP3',128],['audio','Audio MP3 320 kbps',320]]) {
      items.push({kind:'audio',delivery,label,format,rate,estimate:Number(info.duration || 0)*rate*1000/8,sizeExact:false,sourceBytes:bytes(audio,info.duration)});
    }
  }
  const videos=formats.filter(f=>f.vcodec && f.vcodec!=='none' && f.height>0);
  for(const max of [360,480,720,1080]) {
    const video=videos.filter(f=>f.height<=max).sort((a,b)=>b.height-a.height || (a.ext==='mp4'?0:1)-(b.ext==='mp4'?0:1) || (b.tbr || 0)-(a.tbr || 0))[0];
    if(!video && !info.verification)continue;
    const height=video?.height || max;
    if(items.some(o=>o.height===height))continue;
    const separate=video && (!video.acodec || video.acodec==='none');
    const track=separate?formats.filter(f=>f.vcodec==='none' && f.acodec && f.acodec!=='none').sort((a,b)=>(a.ext==='m4a'?0:1)-(b.ext==='m4a'?0:1) || (b.abr || 0)-(a.abr || 0))[0]:null;
    if(separate && !track)continue;
    const vb=bytes(video,info.duration),ab=bytes(track,info.duration);
    const format=video?video.format_id+(separate?'+'+track.format_id:''):'bestvideo[height<='+max+']+bestaudio/best[height<='+max+']';
    items.push({kind:'video',height,format,label:'MP4 '+height+'p',estimate:vb && (!separate || ab)?vb+ab:0,
      sizeExact:Boolean(video?.filesize && (!separate || track?.filesize))});
  }
  return items.filter(o=>!(o.estimate>cfg.maxBytes));
}
function details(info,items) {
  const rows=[['Title',String(info.title || 'Untitled').slice(0,180)],['Channel',info.uploader || info.channel || 'Unknown'],['Duration',time(info.duration)]];
  const labels=items.map(o=>o.label+' · '+(o.estimate?(o.sizeExact?'source ':'about ')+size(o.estimate):'size after download'));
  let tail='*Reply to this card with a number*\n'+numbered(labels).join('\n')+'\n\nConverted sizes are final after processing.';
  if(info.verification)tail+='\n\n*Host verification required*\n'+info.verification;
  return panel('MEDIA INFO',rows,tail,true);
}
function downloadArgs(choice,dir) {
  const args=[...baseArgs(),'--match-filter',matcher,'--max-filesize',String(cfg.maxBytes),'--no-progress','--concurrent-fragments','1',
    '--postprocessor-args','ffmpeg:-threads 1','-f',choice.format,'-o',path.join(dir,'media.%(ext)s')];
  if(choice.kind==='audio')args.push('-x','--audio-format','mp3','--audio-quality',(choice.delivery==='ptt'?128:choice.rate)+'K');
  else args.push('--merge-output-format','mp4','--remux-video','mp4');
  return args;
}
async function download(url,choice,dir) {
  await diskCheck(dir,Math.max(choice.estimate || 0,choice.sourceBytes || 0));
  await run(exe,[...downloadArgs(choice,dir),'--',sourceLink(url)],{cwd:dir,timeout:30*60_000,output:512*1024});
  const ext=choice.kind==='audio'?'mp3':'mp4',file=path.join(dir,'media.'+ext);
  const stat=await fs.promises.stat(file).catch(()=>null);
  if(!stat?.size || stat.size>cfg.maxBytes)throw new UserError('The resulting file exceeds '+size(cfg.maxBytes)+'. Try a smaller format.');
  return {file,bytes:stat.size,ext};
}
module.exports={sources,sourceLink,cookiesPath,baseArgs,eligible,choices,details,search,inspect,download,downloadArgs};
