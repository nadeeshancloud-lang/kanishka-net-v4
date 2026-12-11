'use strict';
const {spawnSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
async function main() {
  const wa=await import('@whiskeysockets/baileys');
  for (const key of ['default','useMultiFileAuthState','downloadContentFromMessage']) if(typeof wa[key]!=='function') throw Error('Baileys export unavailable: '+key);
  const qr=await require('qrcode').toBuffer('kanishka-test');
  if (!qr.length) throw Error('QR rendering unavailable');
  const sharp=require('sharp');
  const {catalog}=require('../index');
  for(const file of Object.values(require('../utils/ui').cards)){
    const where=path.join(__dirname,'..','assets',file+'.jpg');
    if(!fs.existsSync(where)) throw Error('Missing banner: '+file);
    const image=await sharp(where).metadata();
    if(image.format!=='jpeg' || !(image.width>=320 && image.width<=4096) ||
      !(image.height>=120 && image.height<=4096)) throw Error('Invalid banner: '+file);
  }
  const tools=[[process.env.YT_DLP_BIN || 'yt-dlp','--version'],['ffmpeg','-version'],['ffprobe','-version'],['espeak-ng','--version'],['zbarimg','--version']];
  for(const [exe,flag] of tools) {
    const r=spawnSync(exe,[flag],{encoding:'utf8',timeout:12_000});
    if (r.status!==0) throw Error('Missing or incompatible '+exe);
    console.log((r.stdout || r.stderr).split(/\r?\n/)[0]);
  }
  console.log('Ready · QR, media tools, '+Object.keys(require('../utils/ui').cards).length+' banners, '+catalog.names.size+' command names');
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
