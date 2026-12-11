'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const cfg=require('../config');
const {run}=require('./jobs');
const ui=require('./ui');
const INLINE_LIMIT=64*1024*1024;
function filename(title,quality,ext) {
  const clean=String(title || 'Media').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').replace(/[. ]+$/,'').trim().slice(0,90) || 'Media';
  return clean+' ['+String(quality).replace(/[^\w p-]/g,'').slice(0,20)+'] • KanishkaNet.'+ext;
}
async function thumbnail(info={},file,dir) {
  const allowed=/(^|\.)(ytimg\.com|youtube\.com|tiktokcdn\.com|tiktokcdn-us\.com|fbcdn\.net|cdninstagram\.com|sndcdn\.com|pinimg\.com|vimeocdn\.com|dmcdn\.net)$/i;
  let source;
  try {
    const url=new URL(info.thumbnail || info.thumbnails?.at(-1)?.url);
    if(url.protocol==='https:' && !url.username && !url.password && !url.port && allowed.test(url.hostname)){
      const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(2500)});
      if(r.ok && Number(r.headers.get('content-length'))<2_000_000){
        const chunks=[];let used=0;
        for await(const chunk of r.body){used+=chunk.length;if(used>2_000_000)break;chunks.push(chunk);}
        if(used<=2_000_000)source=Buffer.concat(chunks);
      }
    }
  }catch{}
  if(!source && file && dir) {
    const poster=path.join(dir,'poster.jpg');
    try{
      await run('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-i',file,'-frames:v','1','-vf','scale=300:300:force_original_aspect_ratio=decrease','-threads','1',poster],{cwd:dir,timeout:15_000});
      source=await fs.readFile(poster);
    }catch{}
  }
  if(!source)source=await fs.readFile(path.join(cfg.ROOT,'assets','downloads.jpg'));
  try{
    const sharp=require('sharp');
    for(const quality of [66,50,35]) {
      const cover=await sharp(source,{limitInputPixels:16_000_000}).rotate().resize(300,300,{fit:'cover'}).jpeg({quality}).toBuffer();
      if(cover.length<40000)return cover;
    }
    const cover=await sharp(source).resize(240,240,{fit:'cover'}).jpeg({quality:30}).toBuffer();
    return cover.length<40000?cover:undefined;
  }catch{return undefined;}
}
async function probe(file,dir) {
  const raw=await run('ffprobe',['-v','error','-show_entries','format=duration:stream=codec_name,codec_type,width,height','-of','json',file],{cwd:dir,timeout:15_000});
  const data=JSON.parse(raw);
  return {duration:Number(data.format?.duration || 0),video:data.streams?.find(s=>s.codec_type==='video'),audio:data.streams?.find(s=>s.codec_type==='audio')};
}
async function waveform(file,duration,dir) {
  const sums=new Float64Array(64),counts=new Uint32Array(64);
  let index=0,last;
  const total=Math.max(64,Math.ceil(duration*100));
  await run('ffmpeg',['-nostdin','-loglevel','error','-i',file,'-vn','-ac','1','-ar','100','-f','s16le','pipe:1'],{
    cwd:dir,timeout:90_000,onData(data){
      const chunk=last===undefined?data:Buffer.concat([Buffer.from([last]),data]);last=undefined;
      const length=chunk.length-(chunk.length%2);
      for(let i=0;i<length;i+=2){const bucket=Math.min(63,Math.floor(index++*64/total));sums[bucket]+=Math.abs(chunk.readInt16LE(i));counts[bucket]++;}
      if(length<chunk.length)last=chunk[length];
    }});
  const values=Array.from(sums,(n,i)=>counts[i]?n/counts[i]:0),peak=Math.max(...values,1);
  return Uint8Array.from(values,n=>Math.round(n*100/peak));
}
async function prepare(result,choice,dir) {
  let file=result.file,meta=await probe(file,dir),ext=result.ext;
  if(choice.delivery==='ptt') {
    file=path.join(dir,'voice.ogg');ext='ogg';
    await run('ffmpeg',['-nostdin','-loglevel','error','-i',result.file,'-vn','-c:a','libopus','-b:a','64k','-threads','1',file],{cwd:dir,timeout:15*60_000});
  } else if(choice.kind==='video') {
    file=path.join(dir,'playable.mp4');ext='mp4';
    const videoCodec=meta.video?.codec_name==='h264'?['-c:v','copy']:['-c:v','libx264','-preset','veryfast','-crf','23','-pix_fmt','yuv420p'];
    const audioCodec=!meta.audio || meta.audio.codec_name==='aac'?['-c:a','copy']:['-c:a','aac','-b:a','128k'];
    await run('ffmpeg',['-nostdin','-loglevel','error','-i',result.file,'-map','0:v:0','-map','0:a:0?',...videoCodec,...audioCodec,
      '-movflags','+faststart','-threads','1',file],{cwd:dir,timeout:30*60_000});
  }
  const bytes=(await fs.stat(file)).size;
  if(!bytes || bytes>cfg.maxBytes)throw new ui.UserError('The processed file exceeds '+ui.size(cfg.maxBytes)+'. Select a smaller format.');
  return {...result,file,ext,bytes,meta,waveform:choice.delivery==='ptt'?await waveform(file,meta.duration,dir):undefined};
}
function caption(info,choice,result,delivery) {
  const type=ui.fileTypes[delivery || choice.delivery || choice.kind];
  return ui.panel(type.icon+' '+type.title,[
    ['Title',String(info.title || 'Media').slice(0,180)],['Format',choice.label],
    ['Duration',ui.time(result.meta?.duration || info.duration)],
    ['Size',ui.size(result.bytes)+' ('+result.bytes.toLocaleString('en-US')+' bytes)']
  ],'',true);
}
function payload(info,choice,result,cover) {
  const asDocument=choice.delivery==='document' || (choice.kind==='video' && result.bytes>INLINE_LIMIT);
  const name=filename(info.title,choice.label,result.ext);
  const body=caption(info,choice,result,asDocument?'document':undefined);
  const common={fileName:name,fileLength:result.bytes,...(cover?{jpegThumbnail:cover}:{})};
  if(asDocument)
    return {...common,document:{url:result.file},mimetype:choice.kind==='audio'?'audio/mpeg':'video/mp4',caption:body};
  if(choice.kind==='video')return {...common,video:{url:result.file},mimetype:'video/mp4',caption:body,seconds:Math.round(result.meta.duration)};
  if(choice.delivery==='ptt')return {audio:{url:result.file},mimetype:'audio/ogg; codecs=opus',ptt:true,seconds:Math.round(result.meta.duration),waveform:result.waveform};
  return {audio:{url:result.file},mimetype:'audio/mpeg',ptt:false,fileName:name,seconds:Math.round(result.meta.duration),
    contextInfo:{externalAdReply:{title:'🎵 '+String(info.title || 'Audio').slice(0,96),
      body:'MP3 · '+ui.time(result.meta.duration)+' · '+ui.size(result.bytes),mediaType:1,renderLargerThumbnail:true,
      ...(cover?{thumbnail:cover}:{}),sourceUrl:info.webpage_url}}};
}
async function upload(c,result,choice,info,dir,previewCover) {
  const ready=await prepare(result,choice,dir);
  const cover=previewCover || (choice.delivery==='ptt'?undefined:await thumbnail(info,ready.file,dir));
  await c.react('⬆️');
  const content=payload(info,choice,ready,cover);
  try{return await c.send(content);}
  catch(error){
    // A document also delivers playable media rejected by the inline media validator.
    const status=Number(error?.output?.statusCode || error?.statusCode || error?.response?.status);
    if((!content.video && !content.audio) || content.ptt || ![400,413,415].includes(status))throw error;
    return c.send(payload(info,{...choice,delivery:'document'},ready,cover));
  }
}
module.exports={INLINE_LIMIT,filename,thumbnail,probe,waveform,prepare,payload,caption,upload};
