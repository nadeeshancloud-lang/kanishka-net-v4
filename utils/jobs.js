'use strict';
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const cfg=require('../config');
const {UserError}=require('./ui');
class JobQueue {
  constructor(limit,waiting=3){this.limit=limit;this.waiting=waiting;this.active=0;this.keys=new Set();this.line=[];}
  async use(key,fn) {
    if(this.keys.has(key))throw new UserError('Your previous media request is still running.');
    if(this.active>=this.limit && this.line.length>=this.waiting)throw new UserError('The media queue is full. Try again shortly.');
    this.keys.add(key);
    if(this.active>=this.limit)await new Promise(resolve=>this.line.push(resolve));else this.active++;
    try{return await fn();}
    finally{this.keys.delete(key);const next=this.line.shift();if(next)next();else this.active--;}
  }
}
const queue=new JobQueue(cfg.jobs);
const lookupQueue=new JobQueue(2);
function failure(stderr) {
  if(/cookies.*(?:expired|invalid)|failed to load cookies|does not look like a Netscape/i.test(stderr))
    return new UserError('The YouTube cookies file is expired or invalid. Replace it privately on the host.','COOKIES_EXPIRED');
  if(/confirm.*not a bot|sign in to confirm|\[youtube[^\]]*\].*(login_required|cookies.*needed)/i.test(stderr))
    return new UserError('YouTube requires host verification. Use .checkmedia, then import fresh signed-in YouTube cookies privately with node scripts/import-youtube-cookies.js FILE to update data/cookies.txt. Some hosts also require a YouTube PO token.','YOUTUBE_AUTH');
  if(/unsupported url/i.test(stderr))return new UserError('This link has no supported video extractor. Try the original public video or Reel link.','UNSUPPORTED_LINK');
  if(/\[(?:vm\.)?tiktok[^\]]*\].*unexpected response from webpage/i.test(stderr))
    return new UserError('TikTok did not return playable media for this link. Try an original public video that plays while signed out.','TIKTOK_RESPONSE');
  if(/\[facebook[^\]]*\].*no video found/i.test(stderr))
    return new UserError('Facebook did not return a playable video. Try a public video or Reel you can open while signed out.','FACEBOOK_NO_VIDEO');
  if(/login_required|login is required|requires login|login to view|log in|cookies.*needed/i.test(stderr))
    return new UserError('The platform requires a sign-in to open this post. Try a public video that plays while signed out.','SOURCE_LOGIN');
  if(/HTTP Error 403|status code 403|Forbidden/i.test(stderr))
    return new UserError('The platform denied the media request (403). Try the original public video link. Use .checkmedia for host diagnostics.','SOURCE_403');
  if(/requested format.*not available/i.test(stderr))return new UserError('This format changed at the source. Open a new media card and select again.','FORMAT_CHANGED');
  if(/no space left|ENOSPC/i.test(stderr))return new UserError('The host has insufficient temporary disk space.','DISK_FULL');
  if(/not available in your country|geo.restricted/i.test(stderr))return new UserError('This source is unavailable in the host’s region.','SOURCE_REGION');
  if(/private video|video unavailable|removed|does not exist/i.test(stderr))return new UserError('This item is private, removed or unavailable.','SOURCE_UNAVAILABLE');
  return new UserError('The media tool could not complete this file. Run .checkmedia and inspect the host log.','MEDIA_PROCESS');
}
function run(exe,args,{cwd,timeout=120_000,output=4*1024*1024,diskLimit=cfg.maxBytes*3,onData}={}) {
  return new Promise((resolve,reject)=>{
    const posix=process.platform!=='win32',child=spawn(exe,args,{cwd,shell:false,detached:posix,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let problem,length=0,stderr='',chunks=[];
    const stop=message=>{
      if(problem)return;problem=new UserError(message);
      try{if(posix)process.kill(-child.pid,'SIGKILL');else child.kill('SIGKILL');}catch{}
    };
    const timer=setTimeout(()=>stop('The media job reached its time limit.'),timeout);
    const watch=cwd && setInterval(()=>{
      try{
        const used=fs.readdirSync(cwd,{withFileTypes:true}).filter(e=>e.isFile()).reduce((sum,e)=>sum+fs.statSync(path.join(cwd,e.name)).size,0);
        if(used>diskLimit)stop('The media job exceeds the temporary storage limit.');
      }catch{}
    },1500);
    const clear=()=>{clearTimeout(timer);if(watch)clearInterval(watch);};
    child.stdout.on('data',data=>{
      if(onData){onData(data);return;}
      length+=data.length;if(length>output)stop('The provider returned too much metadata.');else chunks.push(data);
    });
    child.stderr.on('data',data=>{stderr=(stderr+data.toString('utf8')).slice(-16000);});
    child.once('error',err=>{clear();reject(new UserError(err.code==='ENOENT'?'A media tool is missing. Run npm run doctor on the host.':'The media tool could not start.','TOOL_MISSING'));});
    child.once('close',code=>{
      clear();
      if(problem || code!==0)return reject(problem || failure(stderr));
      resolve(Buffer.concat(chunks).toString('utf8').trim());
    });
  });
}
async function diskCheck(dir,expected=0) {
  const stats=await fs.promises.statfs(dir);
  const needed=Math.max(128*1024*1024,expected*2.6+128*1024*1024);
  if(stats.bavail*stats.bsize<needed)throw new UserError('The host needs more temporary disk space for this format.','DISK_FULL');
}
function runJob(workQueue,ctx,fn) {
  return workQueue.use(ctx.self+'/'+ctx.sender,async()=>{
    const dir=await fs.promises.mkdtemp(path.join(os.tmpdir(),'kanishka-'));
    try{await diskCheck(dir);return await fn(dir);}
    finally{await fs.promises.rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:300});}
  });
}
const job=(ctx,fn)=>runJob(queue,ctx,fn);
const lookup=(ctx,fn)=>runJob(lookupQueue,ctx,fn);
module.exports={JobQueue,queue,run,job,lookup,diskCheck,failure};
