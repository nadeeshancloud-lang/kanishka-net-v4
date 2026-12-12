'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const env=path.resolve(__dirname,'../.env');
if(require('node:fs').existsSync(env))process.loadEnvFile(env);
const cfg=require('../config');
const {validateCookies,cookiesSummary}=require('../utils/youtubeAuth');
async function main(){
  const source=process.argv[2];
  if(!source)throw Error('Usage: node scripts/import-youtube-cookies.js /private/path/cookies.txt');
  const checked=validateCookies(path.resolve(source));
  if(!checked.usable || !checked.authenticated)throw Error('Export fresh signed-in YouTube cookies in Netscape format.');
  const target=process.env.YT_DLP_COOKIES?path.resolve(cfg.ROOT,process.env.YT_DLP_COOKIES):path.join(cfg.STATE,'data','cookies.txt');
  await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});
  const temp=target+'.'+require('node:crypto').randomUUID()+'.tmp';
  try{
    await fs.writeFile(temp,checked.text,{mode:0o600,flag:'wx'});
    await fs.rename(temp,target);
  }finally{await fs.rm(temp,{force:true});}
  console.log('YouTube cookies installed privately at '+target+'. '+cookiesSummary(target)+'.');
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
