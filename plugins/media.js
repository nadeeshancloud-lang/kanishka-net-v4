'use strict';
const cfg=require('../config');
const {cmd}=require('../utils/messages');
const {job,lookup,run}=require('../utils/jobs');
const {TimedMap}=require('../utils/replyEngine');
const media=require('../utils/ytdlp');
const uploader=require('../utils/uploader');
const ui=require('../utils/ui');
const {size,json,UserError}=ui;
const path=require('node:path');
const fs=require('node:fs/promises');
const families={tt:'tiktok',tiktok:'tiktok',fb:'facebook',facebook:'facebook',in:'instagram',ig:'instagram',insta:'instagram',twitter:'twitter',x:'twitter',soundcloud:'soundcloud',pin:'pinterest',pinterest:'pinterest',threads:'threads'};
const previews=new TimedMap(60,3*60_000);
const inspections=new Map();
const searches=new TimedMap(40,90_000);
const pendingSearches=new Map();
async function searchTitle(c,query){
  const key=query.trim().replace(/\s+/g,' ').toLowerCase();
  const cached=searches.get(key);
  if(cached)return cached;
  if(pendingSearches.has(key))return pendingSearches.get(key);
  const request=lookup(c,dir=>media.search(query,dir));
  pendingSearches.set(key,request);
  try{
    const rows=await request;
    if(rows.length)searches.set(key,rows);
    return rows;
  }finally{pendingSearches.delete(key);}
}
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
async function inspectForPreview(c,url) {
  const cached=previews.get(url);
  if(cached)return cached;
  const pending=inspections.get(url);
  if(pending)return pending;
  const inspection=lookup(c,async dir=>{
    const raw=await media.inspect(url,dir);
    const entry={info:shortInfo(raw),formats:media.choices(raw),cover:await uploader.thumbnail(raw)};
    if(!raw.verification)previews.set(url,entry);
    return entry;
  });
  inspections.set(url,inspection);
  try{return await inspection;}
  finally{inspections.delete(url);}
}
async function downloadSelected(c,url,option,info,cover){
  return job(c,async dir=>{
    let selected=option,details=info,poster=cover,result;
    try{result=await media.download(url,selected,dir);}
    catch(error){
      if(error.code!=='FORMAT_CHANGED' || !url.startsWith('https://www.youtube.com/'))throw error;
      previews.take(url);
      const fresh=await media.inspect(url,dir);
      const replacement=media.choices(fresh).find(item=>item.kind===option.kind &&
        (option.kind==='video'?item.height===option.height:item.delivery===option.delivery && item.rate===option.rate));
      if(!replacement)throw new UserError('The selected quality is no longer available. Open a new media card.','FORMAT_CHANGED');
      selected={...replacement,delivery:option.delivery,label:option.label};
      details=shortInfo(fresh);
      poster=await uploader.thumbnail(fresh);
      result=await media.download(url,selected,dir);
    }
    await uploader.upload(c,result,selected,details,dir,poster);
  });
}
async function preview(c,url,kind) {
  const data=await inspectForPreview(c,url);
  const {info,cover}=data;
  const formats=data.formats.filter(x=>!kind || x.kind===kind);
  if(info.verification)throw new UserError(info.verification,'YOUTUBE_AUTH');
  if(!formats.length)throw new UserError('No available format fits the '+size(cfg.maxBytes)+' upload limit.');
  const options=formats.flatMap(format=>format.kind==='video'?
    [{...format,delivery:'video'},{...format,delivery:'document',label:format.label+' document'}]:[format]);
  if(kind==='video')options.sort((a,b)=>Number(a.delivery==='document')-Number(b.delivery==='document'));
  const actions=options.map(option=>async next=>{
    await next.react('⬇️');
    try {
      await downloadSelected(next,url,option,info,cover);
    } catch(error) {
      if(['FORMAT_CHANGED','SOURCE_403','SOURCE_UNAVAILABLE','YOUTUBE_AUTH','COOKIES_EXPIRED'].includes(error.code))previews.take(url);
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
  const family=families[name],kind=['song','cong','csong','play','ytmp3','ringtone'].includes(name)?'audio':['video','yt','ytmp4'].includes(name)?'video':undefined;
  if(!arg)throw new UserError('Usage ❯ '+c.prefix+name+(family?' <public post link>':' <title or HTTPS link>'));
  if(/^<?(?:[a-z][a-z\d+.-]*:\/\/|[\w.-]+\.[a-z]{2,}\/)/i.test(arg)) {
    const url=media.sourceLink(arg,family);
    return preview(c,await media.resolvePost(url),kind);
  }
  if(family)throw new UserError('Paste the public '+family+' post link after '+c.prefix+name+'.');
  const rows=await searchTitle(c,arg);
  if(!rows.length)throw new UserError('No matching public media found.');
  await c.choose('downloads',ui.panel('SEARCH RESULTS',ui.numbered(rows.map(r=>r.title+' · '+ui.time(r.duration))),
    ui.choiceHint(rows.length),true),rows.map(r=>next=>preview(next,r.url,kind)));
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
async function testYouTube(c,arg){
  const source=media.sourceLink(arg || 'https://youtu.be/jNQXAC9IVRw','youtube');
  await job(c,async dir=>{
    const info=await media.inspect(source,dir);
    if(!info.duration || info.duration>60)throw new UserError('Use a public clip under 60 seconds for this upload diagnostic.');
    const choices=media.choices(info),cover=await uploader.thumbnail(info);
    const context={...c,send:c.selfSend};
    const audio=choices.find(x=>x.kind==='audio' && x.delivery==='audio' && x.rate===128);
    const video=choices.find(x=>x.kind==='video' && x.estimate<15000000);
    if(!audio || !video)throw new UserError('This diagnostic needs small audio and video formats.');
    const result=await media.download(source,audio,dir);
    for(const delivery of ['audio','document','ptt'])
      await uploader.upload(context,result,{...audio,delivery},info,dir,cover);
    const movie=await media.download(source,video,dir);
    await uploader.upload(context,movie,{...video,delivery:'video'},info,dir,cover);
  });
}
async function probeYouTube(c,full=false){
  const source='https://www.youtube.com/watch?v=jNQXAC9IVRw';
  const rows=[];
  let choices;
  const issue=error=>['YOUTUBE_AUTH','SOURCE_LOGIN','SOURCE_403','COOKIES_EXPIRED'].includes(error.code)
    ?'Host verification required':error.code || 'Check failed';
  try{
    choices=await lookup(c,async dir=>media.choices(await media.inspect(source,dir)));
    rows.push(['YouTube formats',choices.length?choices.length+' available':'None available']);
  }catch(error){return [['YouTube formats',issue(error)]];}
  if(full)for(const kind of ['audio','video']){
    const label=kind==='audio'?'MP3 test':'MP4 test';
    const option=choices.find(item=>item.kind===kind && item.estimate<15000000);
    if(!option){rows.push([label,'No small format']);continue;}
    try{
      const bytes=await job(c,async dir=>{
        const result=await media.download(source,option,dir);
        const codecs=await run('ffprobe',['-v','error','-show_entries','stream=codec_type','-of','csv=p=0',result.file]);
        if(!codecs.includes(kind))throw new UserError('Missing stream','MISSING_STREAM');
        return result.bytes;
      });
      rows.push([label,'OK · '+size(bytes)]);
    }catch(error){rows.push([label,issue(error)]);}
  }
  return rows;
}
async function checkMedia(c,arg='') {
  if(arg && arg!=='full')throw new UserError('Usage ❯ '+c.prefix+'checkmedia [full]');
  const binaries=[['YouTube Node',media.jsRuntime,'--version'],['yt-dlp',media.exe,'--version'],['FFmpeg','ffmpeg','-version'],['FFprobe','ffprobe','-version']];
  const values=await Promise.all(binaries.map(async ([name,exe,flag])=>{
    try{const v=await run(exe,[flag],{timeout:10_000,output:10000});return [name,v.split('\n')[0].slice(0,85)];}
    catch{return [name,'Missing or unavailable'];}
  }));
  values.push(['Bot',cfg.release],['Cookies file',media.cookiesPath() || 'No file on this host'],
    ['Cookies updated',media.cookiesPath()?new Date((await fs.stat(media.cookiesPath())).mtimeMs).toISOString():'Never'],
    ['Cookies',media.cookiesSummary(media.cookiesPath())],['PO token',process.env.YOUTUBE_PO_TOKEN?'Configured':'Not configured'],
    ['Upload limit',size(cfg.maxBytes)],['Active media jobs',String(require('../utils/jobs').queue.active)]);
  values.push(...await probeYouTube(c,arg==='full'));
  const hint=arg==='full'?'Use '+c.prefix+'testmedia all to check WhatsApp uploads.':'Use '+c.prefix+'checkmedia full to download and verify a short MP3 and MP4 on the host.';
  await c.card('settings',ui.panel('MEDIA DIAGNOSTICS',values,hint));
}
async function spotify(c,arg){
  if(!arg||arg.length>180)throw new UserError('Usage ❯ '+c.prefix+'spoty <song name or public Spotify track URL>');
  if(!/^https?:\/\//i.test(arg))return source(c,arg,'song');
  let url;try{url=new URL(arg);}catch{}
  if(!url||url.protocol!=='https:'||url.hostname!=='open.spotify.com'||!/^\/(?:intl-[a-z]+\/)?track\/[A-Za-z0-9]+\/?$/.test(url.pathname))
    throw new UserError('Use an open.spotify.com track link or search by song name.');
  const info=await json('https://open.spotify.com/oembed?url='+encodeURIComponent(url.origin+url.pathname));
  if(!info.title)throw new UserError('No public Spotify track details were returned.');
  await c.choose('downloads',ui.panel('🎵 SPOTIFY TRACK',[['Title',info.title]],
    ui.numbered(['Find public audio on YouTube']).join('\n')+'\n\n'+ui.choiceHint(1)+'\n_Spotify metadata only; downloads use the selected public YouTube result._',true),
    [next=>source(next,info.title,'song')]);
}
module.exports={section:'downloads',downloadSelected,preview,testMedia,testYouTube,probeYouTube,commands:[
  {...cmd('testmedia','Send an upload test to your own inbox',testMedia,'owner'),section:'settings'},
  {...cmd('checkmedia','Check host media tools',checkMedia,'owner'),section:'settings'},
  cmd('song cong csong play ytmp3 ringtone','Find MP3 audio and sizes',source),
  cmd('video yt ytmp4','Find MP4 video and sizes',source),
  cmd('yts','Search YouTube by title',source),cmd('dl dn','Choose audio or video',source),
  cmd('tt tiktok','TikTok links',source),cmd('fb facebook','Facebook links',source),cmd('in ig insta','Instagram links',source),
  cmd('twitter x','X video links',source),cmd('threads','Threads media links',source),cmd('soundcloud','SoundCloud audio',source),cmd('pin pinterest','Pinterest video links',source),
  cmd('spoty spotify','Read Spotify track details and find public audio',spotify)
]};
