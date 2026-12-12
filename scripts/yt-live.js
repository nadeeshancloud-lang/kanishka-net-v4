'use strict';
// Exercise the actual search, extractor and conversion paths without sending messages.
const fs=require('node:fs'),path=require('node:path');
const env=path.join(__dirname,'..','.env');
if(fs.existsSync(env))process.loadEnvFile(env);
const yt=require('../utils/ytdlp');
const {job,run}=require('../utils/jobs');
const ctx={self:'diagnostic',sender:'local'};
async function check(label,fn){
  const start=Date.now();
  try{console.log(label,await fn(),Date.now()-start+'ms');}
  catch(error){console.error(label,'FAILED',error.code||error.name);process.exitCode=1;}
}
async function main(){
  process.umask(0o077);
  console.log('Node',process.version,yt.cookiesSummary(yt.cookiesPath()));
  await check('yt-dlp',()=>run(yt.exe,['--version']));
  const source=yt.sourceLink(process.argv[2]||'https://youtu.be/jNQXAC9IVRw','youtube');
  await check('Search',()=>job(ctx,async dir=>{
    const rows=await yt.search('Me at the zoo Jawed',dir);
    if(!rows.length)throw Error('No results');
    return rows.length+' results';
  }));
  let choices;
  await check('Link',()=>job(ctx,async dir=>{
    const info=await yt.inspect(source,dir);
    choices=yt.choices(info);
    return choices.length+' options';
  }));
  if(!choices)return;
  for(const kind of ['audio','video']){
    const pick=choices.find(x=>x.kind===kind && x.estimate<15000000);
    if(!pick){console.error(kind,'No small format');process.exitCode=1;continue;}
    await check(kind,()=>job(ctx,async dir=>{
      const result=await yt.download(source,pick,dir);
      const codecs=await run('ffprobe',['-v','error','-show_entries','stream=codec_type','-of','csv=p=0',result.file]);
      if(!codecs.includes(kind))throw Error('Missing stream');
      return result.ext+' '+result.bytes+' bytes';
    }));
  }
}
main().catch(error=>{console.error('Diagnostic failed',error.code||error.name);process.exitCode=1;});
