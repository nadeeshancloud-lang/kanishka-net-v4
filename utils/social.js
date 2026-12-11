'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {Transform}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const {TimedMap}=require('./replyEngine');
const {json,UserError}=require('./ui');
const {run,diskCheck}=require('./jobs');
const cfg=require('../config');
const cache=new TimedMap(20,90_000);
function cdn(value){
  let u;try{u=new URL(value,'https://www.tikwm.com');}catch{}
  if(!u||u.protocol!=='https:'||u.username||u.password||u.port||
    !/(^|\.)(tikwm\.com|tiktokcdn\.com|tiktokcdn-us\.com|tiktokv\.com|byteoversea\.com|ibytedtos\.com|muscdn\.com)$/.test(u.hostname))
    throw new UserError('TikTok returned an unsupported media location.');
  return u.href;
}
async function inspectTikTok(url){
  const hit=cache.get(url);if(hit)return hit;
  const r=await json('https://www.tikwm.com/api/?'+new URLSearchParams({url,hd:'1'}));
  const data=r.data;
  if(r.code!==0||!data?.play||data.images?.length||Number(data.duration)>cfg.maxSeconds)
    throw new UserError('No supported public TikTok video was returned. Try the original public video link.','TIKTOK_RESPONSE');
  const source=cdn(data.play),hd=data.hdplay?cdn(data.hdplay):'';
  const result={provider:'tikwm',title:String(data.title||'TikTok video').slice(0,180),uploader:data.author?.nickname||'TikTok',
    duration:Number(data.duration)||undefined,view_count:Number(data.play_count)||undefined,thumbnail:data.cover,webpage_url:url,
    source,hd,formats:[]};
  cache.set(url,result);return result;
}
function choices(info){
  const audio=[['audio','Audio MP3',128],['document','Document MP3',128],['ptt','Voice note',64]].map(([delivery,label,rate])=>({
    kind:'audio',delivery,label,rate,format:'tikwm-audio',estimate:Number(info.duration||0)*rate*1000/8,sizeExact:false}));
  return [...audio,{kind:'video',format:'tikwm-video',label:'TikTok source MP4',estimate:0,sizeExact:false},
    ...(info.hd?[{kind:'video',format:'tikwm-hd',label:'TikTok HD MP4',estimate:0,sizeExact:false}]:[])];
}
async function download(url,choice,dir){
  const info=await inspectTikTok(url);let source=cdn(choice.format==='tikwm-hd'?info.hd:info.source),response;
  for(let hop=0;hop<4;hop++){
    response=await fetch(source,{redirect:'manual',signal:AbortSignal.timeout(20000)});
    if(response.status>=300&&response.status<400){
      const location=response.headers.get('location');await response.body?.cancel();
      if(!location)throw new UserError('TikTok media location expired.');
      source=cdn(new URL(location,source).href);continue;
    }
    break;
  }
  if(!response?.ok||!response.body||!response.headers.get('content-type')?.match(/video|octet-stream/))
    throw new UserError('TikTok did not return a video file.');
  const length=Number(response.headers.get('content-length'))||0;
  if(length>cfg.maxBytes){await response.body.cancel();throw new UserError('This video exceeds the upload size limit.');}
  await diskCheck(dir,length);
  let used=0;
  const cap=new Transform({transform(chunk,enc,callback){used+=chunk.length;callback(used>cfg.maxBytes?new UserError('This video exceeds the upload size limit.'):null,used>cfg.maxBytes?undefined:chunk);}});
  const input=path.join(dir,'tikwm-source.mp4');
  await pipeline(response.body,cap,fs.createWriteStream(input,{flags:'wx',mode:0o600}),{signal:AbortSignal.timeout(5*60_000)});
  if(!used)throw new UserError('The downloaded TikTok video was empty.');
  if(choice.kind!=='audio')return {file:input,ext:'mp4',bytes:used};
  const file=path.join(dir,'media.mp3');
  await run('ffmpeg',['-nostdin','-loglevel','error','-i',input,'-vn','-c:a','libmp3lame','-b:a',(choice.rate||128)+'k','-threads','1','-fs',String(cfg.maxBytes),file],{cwd:dir,timeout:180000});
  const bytes=(await fs.promises.stat(file)).size;
  if(!bytes||bytes>=cfg.maxBytes)throw new UserError('The resulting audio exceeds the upload limit.');
  return {file,ext:'mp3',bytes};
}
module.exports={cdn,inspectTikTok,choices,download};
