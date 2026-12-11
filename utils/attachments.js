'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {Transform}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const cfg=require('../config');
const {ordinary}=require('./messages');
const {run,job}=require('./jobs');
const {UserError,fileTypes,panel,size}=require('./ui');
const {INLINE_LIMIT}=require('./uploader');
async function inputFile(media,dir) {
  if (!media || Number(media.node.fileLength)>cfg.maxBytes) throw new UserError('Use a regular attachment within the media size limit.');
  const {downloadContentFromMessage}=await import('@whiskeysockets/baileys');
  const stream=await downloadContentFromMessage(media.node,media.type,{options:{timeout:30_000}});
  const file=path.join(dir,'input'), max=cfg.maxBytes;
  let used=0;
  const cap=new Transform({transform(chunk,encoding,callback) {
    used+=chunk.length; callback(used>max?new UserError('The attachment is too large.'):null,used>max?undefined:chunk);
  }});
  await pipeline(stream,cap,fs.createWriteStream(file,{flags:'wx',mode:0o600}),{signal:AbortSignal.timeout(65_000)});
  return file;
}
function pick(c) {
  if (c.raw.protected || c.quoted.protected) throw new UserError('Please send a regular attachment for this operation.');
  return ordinary(c.raw) || ordinary(c.quoted);
}
async function sendCopy(c,media) {
  if (!media || !['image','video'].includes(media.type)) throw new UserError('Send a regular photo or video with this command as its caption.');
  return job(c,async dir=>{
    const file=await inputFile(media,dir);
    const bytes=(await fs.promises.stat(file)).size;
    const asDocument=media.type==='video' && bytes>INLINE_LIMIT;
    const kind=asDocument?'document':media.type, type=fileTypes[kind];
    const caption=panel(type.icon+' '+type.title,[['Size',size(bytes)],['Sender',c.msg?.key?.fromMe && ordinary(c.raw) ? c.sender : c.quoteSender || c.sender],['Chat',c.chat]],'Saved to Kanishka MD.',true);
    await c.selfSend({[kind]:{url:file},caption,...(asDocument?{mimetype:'video/mp4',fileName:'Kanishka MD shared video.mp4'}:{})});
    if(!c.isOwner)await c.reply('Saved in the linked account’s private inbox.');
  });
}
async function requestShare(c) {
  const attached=ordinary(c.raw);
  if (c.msg.key.fromMe && attached && ['image','video'].includes(attached.type)) return sendCopy(c,attached);
  if (!c.quoteId) throw new UserError('Use this command as the caption of your own regular photo or video, or reply to another sender to request a new copy.');
  if(c.myIds.includes(c.quoteSender) || (!c.group && c.myIds.includes(c.chat)))return sendCopy(c,ordinary(c.quoted));
  const target=c.quoteSender || (!c.group && c.chat!==c.self ? c.chat : '');
  if (!target || c.myIds.includes(target)) throw new UserError('Reply to another sender’s message.');
  await c.reply('The owner would like a copy in their private Kanishka MD inbox. If you agree, send a new regular photo or video here with '+c.prefix+'share as its caption within five minutes.');
  c.shares.set(c.chat+'/'+target,true);
}
async function acceptShare(c) {
  const key=(c.actor || [c.sender]).map(id=>c.chat+'/'+id).find(id=>c.shares.get(id));
  const media=ordinary(c.raw);
  if (!media || !['image','video'].includes(media.type) || !c.shares.take(key)) throw new UserError('Sharing requires a current request and a new regular photo or video from its sender.');
  try { await sendCopy(c,media); } catch (e) { c.shares.set(key,true); throw e; }
}
const recipes={
  sticker:{types:['image','video'],ext:'webp',args:['-t','6','-vf','fps=10,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000','-c:v','libwebp','-quality','68','-loop','0','-an'],kind:'sticker'},
  toimg:{types:['sticker','image'],ext:'png',args:['-frames:v','1'],kind:'image'},
  tomp3:{types:['audio','video'],ext:'mp3',args:['-vn','-c:a','libmp3lame','-b:a','192k'],kind:'audio'},
  tovn:{types:['audio','video'],ext:'ogg',args:['-vn','-c:a','libopus','-b:a','48k'],kind:'audio'},
  tovideo:{types:['sticker'],ext:'mp4',args:['-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2','-pix_fmt','yuv420p','-c:v','libx264','-t','8'],kind:'video'}
};
const effects={bass:'bass=g=8',nightcore:'asetrate=48000*1.2,aresample=48000',slow:'atempo=0.8',fast:'atempo=1.25',robot:'aecho=0.8:0.6:35:0.5',reverse:'areverse'};
async function convert(c,arg,name) {
  const key=({s:'sticker',styker:'sticker',toptt:'tovn'})[name] || name, effect=effects[key];
  const recipe=effect?{...recipes.tomp3,args:['-vn','-af',effect,'-c:a','libmp3lame','-b:a','128k']}:recipes[key];
  const media=pick(c);
  if (!media || !recipe.types.includes(media.type)) throw new UserError('Attach or quote a regular '+recipe.types.join(' or ')+'.');
  await job(c,async dir=>{
    const file=await inputFile(media,dir), out=path.join(dir,'result.'+recipe.ext);
    await run('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-protocol_whitelist','file,pipe','-threads','1','-filter_threads','1','-max_pixels','16000000','-i',file,
      '-t',String(effect?60:cfg.maxSeconds),...recipe.args,'-threads','1','-fs',String(cfg.maxBytes),out],{cwd:dir,timeout:90_000});
    const stat=await fs.promises.stat(out);
    if (!stat.size || stat.size>=cfg.maxBytes || (recipe.kind==='sticker' && stat.size>500*1024)) throw new UserError('The converted file is too large. Try a shorter or smaller attachment.');
    const extra=recipe.kind==='audio'?{mimetype:recipe.ext==='ogg'?'audio/ogg; codecs=opus':'audio/mpeg',ptt:key==='tovn'}:{};
    const visual=['image','video'].includes(recipe.kind);
    const type=fileTypes[recipe.kind];
    const caption=visual?panel(type.icon+' '+type.title,[['Format',recipe.ext.toUpperCase()],['Size',size(stat.size)]],'',true):undefined;
    await c.send({[recipe.kind]:{url:out},...(visual?{caption}:{}),...extra});
  });
}
module.exports={pick,inputFile,sendCopy,requestShare,acceptShare,convert};
