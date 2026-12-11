'use strict';
// This check never prints a linking token and never links an account.
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {makeSocket}=require('../index');
async function main() {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'kanishka-qr-'));
  let sock,timer;
  try {
    const wa=await import('@whiskeysockets/baileys');
    const {state}=await wa.useMultiFileAuthState(dir);
    sock=await makeSocket(wa,state,require('pino')({level:'silent'}));
    const challenge=await new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error('Timed out waiting for WhatsApp to offer pairing.')),30_000);
      sock.ev.on('connection.update',u=>{
        if(u.qr) resolve(u.qr);
        else if(u.connection==='close') reject(Error('WhatsApp closed the pre-link connection ('+(u.lastDisconnect?.error?.output?.statusCode || 'upstream')+').'));
      });
    });
    if(!(await require('qrcode').toBuffer(challenge,{width:420})).length)throw Error('QR rendering failed');
    console.log('WhatsApp offered a live QR. It was rendered in memory and discarded.');
  } finally {
    clearTimeout(timer);if(sock)sock.end(undefined);
    await fs.rm(dir,{recursive:true,force:true});
  }
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
