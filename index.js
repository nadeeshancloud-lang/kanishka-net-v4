'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');
if (fs.existsSync(path.join(__dirname,'.env'))) process.loadEnvFile(path.join(__dirname,'.env'));
const cfg = require('./config');
const {registry,createRouter,createInbox} = require('./utils/router');
const {jid} = require('./utils/messages');
const {card} = require('./utils/ui');
const group = require('./plugins/group');
const catalog = registry([require('./plugins/owner'),require('./plugins/media'),require('./plugins/tools_ai'),require('./plugins/utilities'),require('./plugins/creative'),group]);
function labelOK(s) { return /^[a-zA-Z0-9_-]{1,64}$/.test(s); }
function options(argv) {
  const opt={};
  for(let i=0;i<argv.length;i++){
    if(!['--session','--pair'].includes(argv[i]) || !argv[i+1]) throw Error('Use npm start or node index.js --session NAME [--pair NUMBER].');
    opt[argv[i].slice(2)]=argv[++i];
  }
  if (opt.session && !labelOK(opt.session)) throw Error('Invalid session name.');
  if (opt.pair) {
    opt.pair=opt.pair.replace(/[\s()+-]/g,'');
    if (!/^[1-9]\d{6,14}$/.test(opt.pair)) throw Error('Use an international WhatsApp number.');
  }
  return opt;
}
function labels(base, opt) {
  if(opt.session || opt.pair) return [opt.session || 'owner_main'];
  const existing=fs.readdirSync(base,{withFileTypes:true}).filter(e=>e.isDirectory() && labelOK(e.name)).map(e=>e.name).filter(n=>{
    const creds=cfg.readJson(path.join(base,n,'creds.json'),{});
    return Boolean(creds.me?.id || creds.registered);
  });
  return existing.length?existing:['owner_main'];
}
async function lockDirectory(directory) {
  const hash=crypto.createHash('sha256').update(fs.realpathSync(directory)).digest('hex').slice(0,32);
  const endpoint=process.platform==='win32'?'\\\\.\\pipe\\kanishka-'+hash:process.platform==='linux'?'\0kanishka-'+hash:path.join(directory,'.run.sock');
  const server=net.createServer(s=>s.destroy());
  await new Promise((resolve,reject)=>{server.once('error',()=>reject(Error('This session is already running or its lock is unavailable.')));server.listen(endpoint,resolve);});
  return ()=>server.close();
}
function greetOnce(directory,settings) {
  const file=path.join(directory,'welcome.json');
  let pending;
  return async (account,identityBytes,send)=>{
    const id=crypto.createHash('sha256').update(account).update(Buffer.from(identityBytes || [])).digest('hex');
    if (cfg.readJson(file,{}).id===id) return;
    if (pending) return pending;
    pending=(async()=>{
      await card(send,settings.value.banners,'connected','*Kanishka MD connected*\nThis WhatsApp account is linked to Kanishka NET.\n\n'+
        settings.value.prefix+'menu  ·  Browse commands\n'+settings.value.prefix+'settings  ·  Owner controls');
      cfg.writeJson(file,{id});
    })();
    try { await pending; } finally { pending=undefined; }
  };
}
function reconnectDelay(attempt,random=Math.random) {
  return Math.min(60_000,1000*2**Math.min(6,attempt))+Math.floor(random()*500);
}
async function makeSocket(wa,state,logger) {
  const current = await wa.fetchLatestWaWebVersion({ timeout: 10_000 });
  const resolved = current.isLatest ? current : await wa.fetchLatestBaileysVersion({ timeout: 8_000 });
  if (!resolved.isLatest || !Array.isArray(resolved.version) || resolved.version.length !== 3 ||
      !resolved.version.every(Number.isInteger)) {
    throw new Error('Unable to resolve the WhatsApp Web version. Check the host connection and retry.');
  }
  return wa.default({version:resolved.version,auth:state,logger,browser:wa.Browsers.ubuntu('Chrome'),markOnlineOnConnect:false,
    syncFullHistory:false,shouldSyncHistoryMessage:()=>false,generateHighQualityLinkPreview:false,
    connectTimeoutMs:30_000,defaultQueryTimeoutMs:30_000,getMessage:async()=>undefined});
}
async function startSession(wa,label,base,opt,logger) {
  const directory=path.join(base,label);
  fs.mkdirSync(directory,{recursive:true,mode:0o700});
  const unlock=await lockDirectory(directory), settings=cfg.settingsStore(directory), greet=greetOnce(directory,settings);
  const reminders=require('./utils/reminders').reminders(directory);
  let stopped=false, timer, attempt=0, current, stopJoin, reminderTimer;
  const stop=()=>{
    if(stopped) return;
    stopped=true; clearTimeout(timer); clearTimeout(stopJoin); clearInterval(reminderTimer);
    if(current) current.end(undefined);
    unlock();
  };
  const schedule=()=>{
    if(stopped || timer) return;
    timer=setTimeout(()=>{timer=undefined;connect().catch(recover);},reconnectDelay(attempt++));
  };
  function recover(err) { if (!stopped) { console.error('Session unavailable:',label,err.name); schedule(); } }
  async function connect() {
    const {state,saveCreds}=await wa.useMultiFileAuthState(directory);
    if(stopped) return;
    const sock=await makeSocket(wa,state,logger);
    if (stopped) { sock.end(undefined); return; }
    current=sock;
    const router=createRouter(sock,settings,catalog,()=>[label],reminders);
    const active=()=>current===sock && !stopped;
    const inbox=createInbox(msg=>active() && router.handle(msg),e=>console.error('Message event:',e.name));
    const report=fn=>(...args)=>{if(active()) Promise.resolve().then(()=>fn(...args)).catch(e=>console.error('Session event:',label,e.name));};
    sock.ev.on('creds.update',report(saveCreds));
    let codeAsked=false, announced=false;
    sock.ev.on('connection.update',report(async({connection,lastDisconnect,qr})=>{
      if(connection==='close') {
        current=undefined; clearTimeout(stopJoin); clearInterval(reminderTimer);
        const code=lastDisconnect?.error?.output?.statusCode || lastDisconnect?.error?.statusCode;
        if ([wa.DisconnectReason.loggedOut,wa.DisconnectReason.badSession,wa.DisconnectReason.connectionReplaced,wa.DisconnectReason.forbidden].filter(Boolean).includes(code)) {
          console.log('Session stopped ('+code+'). To link afresh, use a new --session name.'); stop(); return;
        }
        schedule(); return;
      }
      if(qr && !state.creds.me?.id && process.stdout.isTTY) {
        if(opt.pair && !codeAsked) {
          codeAsked=true;
          try { const code=await sock.requestPairingCode(opt.pair); if(active()) console.log('Device pairing code: '+code); }
          catch { codeAsked=false; console.log('Pairing code expired. Waiting for the next challenge.'); }
        } else if(!opt.pair) {
          const code=await require('qrcode').toString(qr,{type:'terminal',small:true});
          if(active()) console.log('WhatsApp → Linked devices → Link a device\n'+code);
        }
      } else if(qr && !process.stdout.isTTY && !announced) {
        announced=true; console.log('First pairing needs a private interactive terminal. Run npm start in Codespaces, or docker compose run --rm bot on the VPS.');
      }
      if(connection==='open') {
        attempt=0;
        const self=jid(sock.user?.id);
        const notify=()=>greet(self,state.creds.signedIdentityKey?.public,payload=>router.send(self,payload));
        const deliver=()=>reminders.deliver((p,o)=>sock.sendMessage(self,p,o)).catch(()=>console.error('Reminder delivery pending.'));
        clearInterval(reminderTimer); reminderTimer=setInterval(deliver,15_000); reminderTimer.unref(); void deliver();
        console.log('Connected · '+label);
        try { await notify(); } catch { if(active()) stopJoin=setTimeout(()=>{if(active()) notify().catch(()=>console.error('Connected banner pending.'));},3500); }
      }
    }));
    sock.ev.on('messages.upsert',report(async({messages,type})=>{
      if(type!=='notify') return;
      for (const msg of messages) {
        if (!active()) break;
        inbox(msg);
      }
    }));
    sock.ev.on('group-participants.update',report(e=>group.changes(sock,settings,e)));
    sock.ev.on('call',report(async calls=>{
      if(settings.value.antiCall) for(const call of calls) if(call.status==='offer') await sock.rejectCall(call.id,call.from);
    }));
  }
  try { await connect(); } catch(err) { stop(); throw err; }
  return stop;
}
async function main() {
  process.umask(0o077);
  const opt=options(process.argv.slice(2)), base=path.join(cfg.STATE,'sessions');
  fs.mkdirSync(base,{recursive:true,mode:0o700});
  const wa=await import('@whiskeysockets/baileys'), logger=require('pino')({level:'silent'}), stop=[];
  const shutdown=()=>{ for(const fn of stop) fn(); };
  process.once('SIGTERM',shutdown); process.once('SIGINT',shutdown);
  console.log('Kanishka NET · '+catalog.names.size+' command names');
  try { for(const label of labels(base,opt)) stop.push(await startSession(wa,label,base,opt,logger)); }
  catch(err) { shutdown(); throw err; }
}
if (require.main===module) main().catch(err=>{console.error('Startup:',err.message);process.exitCode=1;});
module.exports={catalog,options,labels,greetOnce,reconnectDelay,lockDirectory,startSession,makeSocket};
