'use strict';
// Synthetic local clip exercises the installed codec pipeline without linking an account.
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {run}=require('../utils/jobs');
async function main() {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'kanishka-smoke-'));
  try {
    const video=path.join(dir,'sample.mp4'),audio=path.join(dir,'sample.mp3');
    await run('ffmpeg',['-nostdin','-loglevel','error','-f','lavfi','-i','color=c=navy:s=160x90:d=1','-f','lavfi','-i','sine=frequency=440:duration=1','-shortest','-threads','1','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',video],{cwd:dir});
    await run('ffmpeg',['-nostdin','-loglevel','error','-i',video,'-vn','-c:a','libmp3lame','-b:a','128k',audio],{cwd:dir});
    const probe=await run('ffprobe',['-v','error','-show_entries','stream=codec_name','-of','csv=p=0',audio],{cwd:dir});
    if (probe.trim()!=='mp3' || !(await fs.stat(video)).size) throw Error('Invalid outputs');
    const ie=await run(process.env.YT_DLP_BIN || 'yt-dlp',['--ignore-config','--js-runtimes','node','--list-extractors']);
    if (!/^youtube$/im.test(ie)) throw Error('YouTube extractor unavailable');
    console.log('Media smoke passed · MP4, MP3 and yt-dlp extractor');
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
