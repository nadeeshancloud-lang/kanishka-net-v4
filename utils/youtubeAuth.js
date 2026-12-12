'use strict';
const fs=require('node:fs');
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
async function withYouTubeAuth(url,dir,operation,cookieFile){
  const youtube=!url || new URL(url).hostname==='www.youtube.com';
  if(!youtube)return operation({});
  let options={cookies:false};
  if(cookieFile){
    try{
      const checked=validateCookies(cookieFile);
      if(checked.usable){
        const destination=require('node:path').join(dir,'youtube-session-cookies.txt');
        await fs.promises.writeFile(destination,checked.text,{mode:0o600});
        options={cookieFile:destination};
      }
    }catch(error){
      if(!['COOKIES_FORMAT','ENOENT','EACCES'].includes(error.code))throw error;
    }
  }
  try{return await operation(options);}
  catch(error){
    if(options.cookies===false || !['YOUTUBE_AUTH','SOURCE_403','SOURCE_LOGIN','FORMAT_CHANGED','COOKIES_FORMAT','COOKIES_EXPIRED'].includes(error.code))throw error;
    // A public request can succeed when an exported account session has expired.
    return operation({cookies:false});
  }
}
module.exports={validateCookies,cookiesSummary,withYouTubeAuth};
