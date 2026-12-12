'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {UserError}=require('./ui');
function validateCookies(file,now=Date.now()){
  const stat=fs.statSync(file);
  if(!stat.isFile() || stat.size>512*1024)throw new UserError('Use a Netscape cookies file smaller than 512 KiB.','COOKIES_FORMAT');
  const text=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
  if(!/^# (?:Netscape HTTP Cookie File|HTTP Cookie File)/.test(text))
    throw new UserError('The host cookies file must be in Netscape format.','COOKIES_FORMAT');
  const rows=['# Netscape HTTP Cookie File'];
  let usable=0,expired=0,authenticated=false;
  for(let line of text.split(/\r?\n/)){
    const raw=line;
    line=line.replace(/^#HttpOnly_/,'');
    if(!line || line.startsWith('#'))continue;
    const fields=line.split('\t');
    if(fields.length!==7)throw new UserError('The cookies file contains an invalid Netscape row.','COOKIES_FORMAT');
    const [domain,,,,expiry,name]=fields;
    if(!/(^|\.)youtube\.com$/i.test(domain))continue;
    if(!/^\d+$/.test(expiry))throw new UserError('The cookies file contains an invalid expiry.','COOKIES_FORMAT');
    if(Number(expiry)>0 && Number(expiry)*1000<=now){expired++;continue;}
    if(!fields[6])continue;
    rows.push(raw);
    usable++;
    if(/^(?:SID|SAPISID|__Secure-(?:1P|3P)SID)$/.test(name))authenticated=true;
  }
  return {usable,expired,authenticated,text:rows.join('\n')+'\n'};
}
function cookiesSummary(file){
  if(!file)return 'Not configured';
  try{
    const {usable,expired,authenticated}=validateCookies(file);
    if(!usable)return expired?'Expired YouTube cookies':'No YouTube cookies';
    return authenticated?'YouTube sign-in cookies present':'Public cookies only';
  }catch(error){return error.code==='COOKIES_FORMAT'?'Invalid Netscape file':'Cookies file unreadable';}
}
function retainSession(source,working,original){
  // Only persist a successful job's refreshed session when its source is unchanged.
  let lock,temp,fd;
  try{
    const fresh=validateCookies(working);
    const prior=validateCookies(source);
    if(!fresh.usable || (prior.authenticated && !fresh.authenticated))return;
    if(fresh.text===prior.text)return;
    lock=source+'.refresh.lock';
    try{fd=fs.openSync(lock,'wx',0o600);}
    catch(error){
      if(error.code!=='EEXIST' || Date.now()-fs.statSync(lock).mtimeMs<120000)throw error;
      fs.unlinkSync(lock);
      fd=fs.openSync(lock,'wx',0o600);
    }
    if(fs.readFileSync(source,'utf8')!==original)return;
    temp=source+'.'+crypto.randomUUID()+'.tmp';
    fs.writeFileSync(temp,fresh.text,{mode:0o600,flag:'wx'});
    if(fs.readFileSync(source,'utf8')!==original)return;
    fs.renameSync(temp,source);
  }catch{
    // Cookie persistence must not discard an otherwise successful download.
  }finally{
    if(temp)try{fs.unlinkSync(temp);}catch{}
    if(fd!==undefined){fs.closeSync(fd);try{fs.unlinkSync(lock);}catch{}}
  }
}
async function withYouTubeAuth(url,dir,operation,cookieFile){
  const youtube=!url || new URL(url).hostname==='www.youtube.com';
  if(!youtube)return operation({});
  let options={cookies:false},original;
  if(cookieFile){
    try{
      original=fs.readFileSync(cookieFile,'utf8');
      const checked=validateCookies(cookieFile);
      if(checked.usable){
        const destination=path.join(dir,'youtube-session-cookies.txt');
        await fs.promises.writeFile(destination,checked.text,{mode:0o600});
        options={cookieFile:destination};
      }
    }catch(error){
      if(!['COOKIES_FORMAT','ENOENT','EACCES'].includes(error.code))throw error;
    }
  }
  try{
    const result=await operation(options);
    if(options.cookieFile)retainSession(cookieFile,options.cookieFile,original);
    return result;
  }
  catch(error){
    if(options.cookies===false || !['YOUTUBE_AUTH','SOURCE_403','SOURCE_LOGIN','FORMAT_CHANGED','COOKIES_FORMAT','COOKIES_EXPIRED'].includes(error.code))throw error;
    // A public request can succeed when an exported account session has expired.
    return operation({cookies:false});
  }
}
module.exports={retainSession,validateCookies,cookiesSummary,withYouTubeAuth};
