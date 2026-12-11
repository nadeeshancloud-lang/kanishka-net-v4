'use strict';
const fs=require('node:fs/promises');
const os=require('node:os'),path=require('node:path'),http=require('node:http');
const {run}=require('../utils/jobs');
const {downloadArgs}=require('../utils/ytdlp');
async function main() {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'kanishka-smoke-'));
  const video=path.join(dir,'sample.mp4');
  let server;
  try {
    await run('ffmpeg',['-nostdin','-loglevel','error','-f','lavfi','-i','color=c=navy:s=160x90:d=1','-f','lavfi','-i','sine=frequency=440:duration=1','-shortest','-threads','1','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',video],{cwd:dir});
    const data=await fs.readFile(video);
    server=http.createServer((req,res)=>{res.writeHead(200,{'content-type':'video/mp4','content-length':data.length});res.end(data);});
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    const url='http://127.0.0.1:'+server.address().port+'/clip.mp4', info=path.join(dir,'fixture.json');
    await fs.writeFile(info,JSON.stringify({id:'fixture',title:'Kanishka test clip',extractor:'generic',extractor_key:'Generic',duration:1,age_limit:0,webpage_url:url,formats:[{format_id:'fixture',url,ext:'mp4',vcodec:'avc1',acodec:'aac',height:90}]}));
    const exe=process.env.YT_DLP_BIN || 'yt-dlp';
    for (const [kind,ext,codec] of [['audio','mp3','mp3'],['video','mp4','h264']]) {
      const jobDir=path.join(dir,kind);await fs.mkdir(jobDir);
      await run(exe,[...downloadArgs({kind,format:'fixture',rate:128},jobDir),'--load-info-json',info],{cwd:jobDir});
      const output=path.join(jobDir,'media.'+ext);
      const codecs=await run('ffprobe',['-v','error','-show_entries','stream=codec_name','-of','csv=p=0',output],{cwd:jobDir});
      if(!codecs.split(/\s+/).includes(codec) || !(await fs.stat(output)).size)throw Error('Invalid '+ext+' output');
    }
    const deliveries=[];
    await require('../plugins/media').testMedia({
      self:'test',sender:'test',prefix:'.',react:async()=>{},
      selfSend:async payload=>{
        const file=(payload.audio || payload.video || payload.document)?.url;
        if(!file || !(await fs.stat(file)).size)throw Error('The upload payload has no disk file');
        if(payload.document && (!payload.jpegThumbnail || payload.jpegThumbnail.length>=40000))throw Error('Document thumbnail unavailable');
        if(payload.ptt && payload.waveform?.length!==64)throw Error('Voice waveform unavailable');
        deliveries.push(payload);return {key:{id:'fixture-'+deliveries.length}};
      },reply:async()=>{}
    },'all');
    if(deliveries.length!==4 || !deliveries.some(p=>p.document) || !deliveries.some(p=>p.ptt))throw Error('Delivery routing failed');
    const extractors=await run(exe,['--ignore-config','--js-runtimes','node','--list-extractors']);
    if(!/^youtube$/im.test(extractors))throw Error('YouTube extractor unavailable');
    console.log('Media smoke passed · yt-dlp transfer, H.264/AAC MP4, MP3, covered document and real Opus waveform');
  } finally {
    if(server?.listening) await new Promise(resolve=>server.close(resolve));
    await fs.rm(dir,{recursive:true,force:true});
  }
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
