'use strict';
const cfg=require('../config');
const {cmd}=require('../utils/messages');
const {job,run}=require('../utils/jobs');
const {TimedMap}=require('../utils/replyEngine');
const media=require('../utils/ytdlp');
const uploader=require('../utils/uploader');
const ui=require('../utils/ui');
const {size,json,UserError}=ui;
const path=require('node:path');
const fs=require('node:fs/promises');
const families={tt:'tiktok',tiktok:'tiktok',fb:'facebook',facebook:'facebook',in:'instagram',ig:'instagram',insta:'instagram',twitter:'twitter',x:'twitter',soundcloud:'soundcloud',pin:'pinterest',pinterest:'pinterest',threads:'threads'};
const previews=new TimedMap(60,3*60_000);
function shortInfo(info) {
  return {title:info.title,uploader:info.uploader || info.channel,duration:info.duration,webpage_url:info.webpage_url,
    thumbnail:info.thumbnail || info.thumbnails?.at(-1)?.url,view_count:info.view_count,description:String(info.description || '').slice(0,500),verification:info.verification};
}
function detailCard(info) {
  return ui.panel('FULL DETAILS',[
    ['Title',info.title],['Channel',info.uploader || 'Unknown'],['Duration',ui.time(info.duration)],
    ['Views',Number.isFinite(info.view_count)?info.view_count.toLocaleString('en-US'):'Unknown']
  ],[info.description,info.webpage_url].filter(Boolean).join('\n\n'),true);
}
async function preview(c,url,kind) {
  let data=previews.get(url);
  if(!data) data=await job(c,async dir=>{
    const raw=await media.inspect(url,dir);
    const entry={info:shortInfo(raw),formats:media.choices(raw),cover:await uploader.thumbnail(raw)};
    if(!raw.verification)previews.set(url,entry);
    return entry;
  });
  const {info,cover}=data;
  const formats=data.formats.filter(x=>!kind || x.kind===kind);
  if(!formats.length)throw new UserError('No available format fits the '+size(cfg.maxBytes)+' upload limit.');
  const options=formats.flatMap(format=>format.kind==='video'?
    [{...format,delivery:'video'},{...format,delivery:'document',label:format.label+' document'}]:[format]);
  if(kind==='video')options.sort((a,b)=>Number(a.delivery==='document')-Number(b.delivery==='document'));
  const actions=options.map(option=>async next=>{
    await next.react('⬇️');
    try {
      await job(next,async dir=>{
        const result=await media.download(url,option,dir);
        await uploader.upload(next,result,option,info,dir,cover);
      });
    } catch(error) {
      if(error.code==='FORMAT_CHANGED')previews.take(url);
      throw error;
    }
  });
  actions.push(next=>next.card('downloads',detailCard(info),cover));
  if(c.isOwner)actions.push(async next=>{
    if(!next.isOwner)throw new UserError('Only the owner can publish a details card.');
    const destination=next.settings.value.channel;
    if(!destination)throw new UserError('Set the destination with '+next.prefix+'setjid first.');
    await next.sock.sendMessage(destination,{...(cover?{image:cover,caption:detailCard(info)}:{text:detailCard(info)})});
    await next.reply('Details card posted.');
  });
  const extra=['ℹ️ Full details'];
  if(c.isOwner)extra.push('📣 Post to saved channel');
  const title=kind==='audio'?'🎵 SONG INFO':kind==='video'?'🎬 VIDEO INFO':'MEDIA INFO';
  const text=media.details(info,options,title,extra);
  await c.choose('downloads',text,actions,cover);
}
async function source(c,arg,name) {
  const family=families[name],kind=['song','cong','play','ytmp3','ringtone'].includes(name)?'audio':['video','yt','ytmp4'].includes(name)?'video':undefined;
  if(!arg)throw new UserError('Usage ❯ '+c.prefix+name+(family?' <public post link>':' <title or HTTPS link>'));
  if(/^<?(?:[a-z][a-z\d+.-]*:|[\w.-]+\.[a-z]{2,}\/)/i.test(arg)) {
    const url=media.sourceLink(arg,family);
    return preview(c,await media.resolvePost(url),kind);
  }
  if(family)throw new UserError('Paste the public '+family+' post link after '+c.prefix+name+'.');
  const rows=await job(c,dir=>media.search(arg,dir));
  if(!rows.length)throw new UserError('No matching public media found.');
  await c.choose('downloads',ui.panel('SEARCH RESULTS',ui.numbered(rows.map(r=>r.title+' · '+ui.time(r.duration))),
    'Reply to this card with a number to open its formats.',true),rows.map(r=>next=>preview(next,r.url,kind)));
}
async function testMedia(c,arg='video') {
  const types=arg==='all'?['audio','document','ptt','video']:['audio','document','ptt','video'].includes(arg)?[arg]:[];
  if(!types.length)throw new UserError('Usage ❯ '+c.prefix+'testmedia video, audio, document, ptt or all');
  await job(c,async dir=>{
    const file=path.join(dir,'test.mp4');
    await c.react('⬇️');
    await run('ffmpeg',['-nostdin','-loglevel','error','-f','lavfi','-i','color=c=0x182a35:s=640x360:d=2','-f','lavfi','-i','sine=frequency=440:duration=2',
      '-shortest','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart','-threads','1',file],{cwd:dir});
    const audio=path.join(dir,'test.mp3');
    if(types.some(v=>v!=='video'))await run('ffmpeg',['-nostdin','-loglevel','error','-i',file,'-vn','-c:a','libmp3lame','-b:a','128k',audio],{cwd:dir});
    for(const delivery of types) {
      const video=delivery==='video',input=video?file:audio;
      const result={file:input,ext:video?'mp4':'mp3',bytes:(await fs.stat(input)).size};
      await uploader.upload({...c,send:c.selfSend},result,{kind:video?'video':'audio',delivery,label:video?'360p MP4':delivery+' MP3'},{title:'Kanishka NET upload test',duration:2},dir);
    }
  });
  await c.reply('Upload test sent to this linked account’s own inbox.');
}
async function checkMedia(c) {
  const binaries=[['yt-dlp',process.env.YT_DLP_BIN || 'yt-dlp','--version'],['FFmpeg','ffmpeg','-version'],['FFprobe','ffprobe','-version']];
  const values=await Promise.all(binaries.map(async ([name,exe,flag])=>{
    try{const v=await run(exe,[flag],{timeout:10_000,output:10000});return [name,v.split('\n')[0].slice(0,85)];}
    catch{return [name,'Missing or unavailable'];}
  }));
  values.push(['Bot','v5.1.0'],['Cookies',media.cookiesPath()?'Present on host':'Not configured'],['PO token',process.env.YOUTUBE_PO_TOKEN?'Configured':'Not configured'],
    ['Upload limit',size(cfg.maxBytes)],['Active media jobs',String(require('../utils/jobs').queue.active)]);
  await c.card('settings',ui.panel('MEDIA DIAGNOSTICS',values,'Use '+c.prefix+'testmedia all to check uploads independently of YouTube.'));
}
const familyRatings=new Set(['G','PG','PG-13','TV-Y','TV-Y7','TV-Y7-FV','TV-G','TV-PG','U','U/A 7+','U/A 13+']);
function rated(row) { return familyRatings.has(row.contentAdvisoryRating) && row.trackExplicitness!=='explicit' && row.collectionExplicitness!=='explicit'; }
async function movies(c,arg,name) {
  if (!arg || arg.length>130) throw new UserError('Enter a film or series title.');
  const tv=['tv','series'].includes(name);
  let rows=[];
  for (const country of ['LK','US']) {
    const qs=new URLSearchParams({term:arg,entity:tv?'tvSeason':'movie',country,limit:'16',explicit:'No'});
    const data=await json('https://itunes.apple.com/search?'+qs);
    rows=(data.results || []).filter(r=>rated(r) && (r.trackViewUrl || r.collectionViewUrl)).slice(0,5);
    if (rows.length) break;
  }
  if (!rows.length) throw new UserError('No titles with a supported family rating were found.');
  const label=r=>r.trackName || r.collectionName;
  const detail=(next,r)=>next.card('movies','*'+label(r)+'*\n'+[r.releaseDate?.slice(0,4),r.primaryGenreName,r.contentAdvisoryRating].filter(Boolean).join(' · ')+
    '\n\n'+String(r.longDescription || r.shortDescription || '').slice(0,400)+'\n\nApple TV · '+(r.trackViewUrl || r.collectionViewUrl)+
    (r.previewUrl?'\nOfficial trailer · '+r.previewUrl:'')+(name==='imdb'?'\nIMDb title search · https://www.imdb.com/find/?q='+encodeURIComponent(label(r)):''));
  if (rows.length===1) return detail(c,rows[0]);
  await c.choose('movies','*'+(tv?'TV series':'Movies')+'*\n\n'+rows.map((r,i)=>(i+1)+'. '+label(r)+' · '+(r.releaseDate || '').slice(0,4)).join('\n')+
    '\n\nReply to this card for ratings, details and available trailers.',rows.map(r=>next=>detail(next,r)));
}
module.exports={section:'downloads',rated,preview,testMedia,commands:[
  {...cmd('testmedia','Send an upload test to your own inbox',testMedia,'owner'),section:'settings'},
  {...cmd('checkmedia','Check host media tools',checkMedia,'owner'),section:'settings'},
  cmd('song cong play ytmp3 ringtone','Find MP3 audio and sizes',source),
  cmd('video yt ytmp4','Find MP4 video and sizes',source),
  cmd('yts','Search YouTube by title',source),cmd('dl dn','Choose audio or video',source),
  cmd('tt tiktok','TikTok links',source),cmd('fb facebook','Facebook links',source),cmd('in ig insta','Instagram links',source),
  cmd('twitter x','X video links',source),cmd('threads','Threads media links',source),cmd('soundcloud','SoundCloud audio',source),cmd('pin pinterest','Pinterest video links',source),
  {...cmd('mv movie imdb trailer','Film details and official trailers',movies),section:'movies'},
  {...cmd('series tv','Look up TV series',movies),section:'movies'}
]};
