'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');
if (fs.existsSync(path.join(__dirname,'.env'))) process.loadEnvFile(path.join(__dirname,'.env'));
const cfg = require('./config');
const {registry,createRouter,createInbox} = require('./utils/router');
const {jid} = require('./utils/messages');
const {connected} = require('./utils/ui');
const {transport,messageId}=require('./utils/transport');
const group = require('./plugins/group');
const {initPresence,stopPresenceTimers}=require('./utils/presenceEngine');
const catalog = registry([require('./plugins/owner'),require('./plugins/media'),require('./plugins/tools_ai'),require('./plugins/utilities'),require('./plugins/creative'),group]);
function labelOK(s) { return /^[a-zA-Z0-9_-]{1,64}$/.test(s); }
function options(argv) {
  const opt={};
  for(let i=0;i<argv.length;i++){
    if(!['--session','--pair','--test-upload','--test-youtube'].includes(argv[i]) || !argv[i+1]) throw Error('Use npm start or node index.js --session NAME [--pair NUMBER].');
    opt[argv[i].slice(2)]=argv[++i];
  }
  if (opt.session && !labelOK(opt.session)) throw Error('Invalid session name.');
  if (opt.pair) {
    opt.pair=opt.pair.replace(/[\s()+-]/g,'');
    if (!/^[1-9]\d{6,14}$/.test(opt.pair)) throw Error('Use an international WhatsApp number.');
  }
  if (opt['test-upload'] && !['all','video','audio','document','ptt'].includes(opt['test-upload'])) throw Error('Choose all, video, audio, document or ptt for --test-upload.');
  if(opt['test-youtube'])opt['test-youtube']=require('./utils/ytdlp').sourceLink(opt['test-youtube'],'youtube');
  return opt;
}
function canRelink(code,web,interactive,linked,alreadyTried) {
  return Number(code)===401 && !web && !!interactive && !!linked && !alreadyTried;
}
function freshLabel(){return 'owner_'+crypto.randomBytes(8).toString('hex');}
function labels(base, opt) {
  if(opt.session || opt.pair) return [opt.session || 'owner_main'];
  const existing=fs.readdirSync(base,{withFileTypes:true}).filter(e=>e.isDirectory() && labelOK(e.name)).map(e=>e.name).filter(n=>{
    if(fs.existsSync(path.join(base,n,".logged-out")))return false;
    const creds=cfg.readJson(path.join(base,n,'creds.json'),{});
    return Boolean(creds.me?.id || creds.registered);
  });
  return existing.length?existing:[fs.existsSync(path.join(base,'owner_main','.logged-out'))?freshLabel():'owner_main'];
}
async function lockDirectory(directory) {
  const hash=crypto.createHash('sha256').update(fs.realpathSync(directory)).digest('hex').slice(0,32);
  const endpoint=process.platform==='win32'?'\\\\.\\pipe\\kanishka-'+hash:process.platform==='linux'?'\0kanishka-'+hash:path.join(directory,'.run.sock');
  const server=net.createServer(s=>s.destroy());
  await new Promise((resolve,reject)=>{server.once('error',()=>reject(Error('This session is already running or its lock is unavailable.')));server.listen(endpoint,resolve);});
  return ()=>server.close();
}
function greetOnce(directory,settings) {
  // Each process start announces once. Reconnects reuse the same in-flight send.
  let delivered,pending;
  return async (account,identityBytes,send)=>{
    const id=crypto.createHash('sha256').update(account).update(Buffer.from(identityBytes || [])).digest('hex');
    if(delivered===id)return;
    if(pending)return pending;
    pending=(async()=>{
      const caption=connected(settings.value,catalog.names.size,account);
      for(const name of ['banner.jpg']){
        const url=path.join(cfg.ROOT,'assets',name);
        if(!fs.existsSync(url))continue;
        try {
          await send({image:{url},caption});
          delivered=id;
          return 'image';
        }catch(error){
          throw error;
        }
      }
      await send({text:caption});
      delivered=id;
      return 'text';
    })();
    try{return await pending;}finally{pending=undefined;}
  };
}
function reconnectDelay(attempt,random=Math.random) {
  return Math.min(60_000,1000*2**Math.min(6,attempt))+Math.floor(random()*500);
}
async function makeSocket(wa,state,logger,cache,settings) {
  const current = await wa.fetchLatestWaWebVersion({ signal: AbortSignal.timeout(10_000) });
  const resolved = current.isLatest ? current : await wa.fetchLatestBaileysVersion({ signal: AbortSignal.timeout(8_000) });
  if (!resolved.isLatest || !Array.isArray(resolved.version) || resolved.version.length !== 3 ||
      !resolved.version.every(Number.isInteger)) {
    throw new Error('Unable to resolve the WhatsApp Web version. Check the host connection and retry.');
  }
  return wa.default({version:resolved.version,auth:state,logger,browser:wa.Browsers.ubuntu('Chrome'),markOnlineOnConnect:Boolean(settings?.alwaysOnline),
    syncFullHistory:false,generateHighQualityLinkPreview:false,
    connectTimeoutMs:30_000,defaultQueryTimeoutMs:60_000,getMessage:async key=>cache?.get(key.id)});
}
async function startSession(wa,label,base,opt,logger,hooks={}) {
  const directory=path.join(base,label);
  fs.mkdirSync(directory,{recursive:true,mode:0o700});
  const webSession=opt.web || /^web_[a-f0-9]{32}$/.test(label);
  const settings=cfg.settingsStore(directory,{inheritDefaults:!webSession}),greet=greetOnce(directory,settings);
  if(opt.web)settings.update({communityUpdates:opt.community===true,creatorReactions:opt.creatorReactions===true});
  const unlock=await lockDirectory(directory);
  const reminders=require('./utils/reminders').reminders(directory);
  const cache=new (require('./utils/replyEngine').TimedMap)(500,20*60_000);
  const welcomeId=messageId();
  let stopped=false, timer, attempt=0, current, stopJoin, reminderTimer, testTimer, testStarted=false, presenceTimer;
  const stop=()=>{
    if(stopped) return;
    stopped=true; clearInterval(presenceTimer);hooks.onState?.({status:'closed'});clearTimeout(timer); clearTimeout(stopJoin); clearInterval(reminderTimer);clearTimeout(testTimer);
    if(current){stopPresenceTimers(current);current.end(undefined);}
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
    const linked=Boolean(state.creds.me?.id || state.creds.registered);
    const sock=await makeSocket(wa,state,logger,cache,settings.value);
    if (stopped) { sock.end(undefined); return; }
    current=sock;
    const presence=initPresence(sock,settings);
    const wire=transport(sock,cache);
    const router=createRouter(sock,settings,catalog,hooks.sessionLabels || (()=>[label]),reminders,wire,{allowConfiguredOwner:!webSession,linkDevice:hooks.linkDevice});
    const active=()=>current===sock && !stopped;
    const inbox=createInbox(msg=>active() && router.handle(msg,{observed:true}),e=>console.error('Message event:',e.name));
    const report=fn=>(...args)=>{if(active()) Promise.resolve().then(()=>fn(...args)).catch(e=>console.error('Session event:',label,e.name));};
    sock.ev.on('creds.update',report(saveCreds));
    let codeAsked=false, announced=false, opened=false, welcomeAttempts=0;
    const notify=async()=>{
      if(!active() || !opened)return;
      const self=jid(sock.user?.id || state.creds.me?.id);
      try {
        if(!self)throw Error('Account not ready');
        const kind=await greet(self,state.creds.signedIdentityKey?.public,payload=>wire.send(self,payload,{messageId:welcomeId,mediaUploadTimeoutMs:25000}));
        if(kind)console.log('Connected card sent · '+kind+' · '+label);
      }
      catch(error){
        console.error('Connected card pending:',label,error.code || error.output?.statusCode || error.name);
        if(!active())return;
        clearTimeout(stopJoin);
        if(++welcomeAttempts<4)stopJoin=setTimeout(notify,welcomeAttempts*3000);
        else if(self)await wire.send(self,{text:connected(settings.value,catalog.names.size,self)},{messageId:welcomeId})
          .then(()=>console.log('Connected card sent · text fallback · '+label),()=>console.warn('Connected message failed · '+label));
      }
    };
    sock.ev.on('connection.update',report(async({connection,lastDisconnect,qr,receivedPendingNotifications})=>{
      if(receivedPendingNotifications && opened && sock.user){clearTimeout(stopJoin);stopJoin=setTimeout(notify,1200);}
      if(connection==='close') {
        presence.stop();
        current=undefined; clearTimeout(stopJoin); clearInterval(reminderTimer);clearInterval(presenceTimer);
        hooks.onState?.({status:'reconnecting'});
        const code=lastDisconnect?.error?.output?.statusCode || lastDisconnect?.error?.statusCode;
        if(Number(code)===401 && linked){
          try { fs.writeFileSync(path.join(directory,'.logged-out'),'401'); }
          catch { console.warn('Could not mark logged-out session.'); }
        }
        if(!stopped && hooks.relink && canRelink(code,webSession,process.stdout.isTTY && process.stdin.isTTY,linked,opt.retried)){
          stop();
          console.log('WhatsApp logged out (401). Starting a fresh link in this terminal.');
          await hooks.relink();
          return;
        }
        if ([wa.DisconnectReason.loggedOut,wa.DisconnectReason.badSession,wa.DisconnectReason.connectionReplaced,wa.DisconnectReason.forbidden].filter(Boolean).includes(code)) {
          console.log('Session stopped ('+code+'). To link afresh, use a new --session name.'); stop(); return;
        }
        schedule(); return;
      }
      if(opt.web && qr && !state.creds.me?.id && hooks.onState){
        if(opt.pair && !codeAsked){
          codeAsked=true;
          try{const code=await sock.requestPairingCode(opt.pair);if(active())hooks.onState({status:'pair',code});}
          catch{codeAsked=false;hooks.onState({status:'waiting'});}
        }else if(!opt.pair)hooks.onState({status:'qr',qr});
      }
      if(!opt.web && qr && !state.creds.me?.id && process.stdout.isTTY) {
        if(opt.pair && !codeAsked) {
          codeAsked=true;
          try { const code=await sock.requestPairingCode(opt.pair); if(active()) console.log('Device pairing code: '+code); }
          catch { codeAsked=false; console.log('Pairing code expired. Waiting for the next challenge.'); }
        } else if(!opt.pair) {
          const code=await require('qrcode').toString(qr,{type:'terminal',small:true});
          if(active()) console.log('WhatsApp → Linked devices → Link a device\n'+code);
        }
      } else if(!opt.web && qr && !process.stdout.isTTY && !announced) {
        announced=true; console.log('First pairing needs a private interactive terminal. Run npm start in Codespaces, or docker compose run --rm bot on the VPS.');
      }
      if(connection==='open') {
        opened=true;
        attempt=0;
        const self=jid(sock.user?.id);
        const deliver=()=>reminders.deliver((p,o)=>wire.send(self,p,o)).catch(()=>console.error('Reminder delivery pending.'));
        clearInterval(reminderTimer); reminderTimer=setInterval(deliver,15_000); reminderTimer.unref(); void deliver();
        console.log('Connected · '+label);
        hooks.onState?.({status:'connected'});
        presence.connected();
        void require('./utils/community').joinUpdates(sock,settings).catch(()=>console.warn('Update group join pending. Use .updates on to retry.'));
        clearTimeout(stopJoin);stopJoin=setTimeout(notify,1800);
        if((opt['test-upload'] || opt['test-youtube']) && !testStarted){
          testStarted=true;
          testTimer=setTimeout(async()=>{
            let uploaded=0;
            const send=async payload=>{
              const result=await wire.send(self,payload);
              uploaded++;console.log('WhatsApp upload sent · '+Object.keys(payload).find(k=>['audio','video','document'].includes(k))+' · '+result.key.id);
              return result;
            };
            try{
              await require('./plugins/media')[opt['test-youtube']?'testYouTube':'testMedia']({self,sender:self,selfSend:send,react:async()=>{},
                reply:async text=>console.log(text),prefix:settings.value.prefix},opt['test-youtube'] || opt['test-upload']);
              console.log('LIVE UPLOAD PASSED · '+uploaded+' files sent to the linked account inbox');
            }catch(error){console.error('LIVE UPLOAD FAILED · '+error.message);process.exitCode=1;}
            finally{stop();}
          },7000);
        }
      }
    }));
    sock.ev.on('messages.upsert',report(async({messages,type})=>{
      if(!['notify','append'].includes(type)) return;
      for (const msg of messages) {
        if (!active()) break;
        router.observe(msg);
        if(msg.messageStubType===1)await router.update([{key:msg.key,update:{messageStubType:1}}]);
        if(type==='notify')inbox(msg);
        else await router.update([{key:msg.key,update:{message:msg.message,messageStubType:msg.messageStubType}}]);
      }
    }));
    sock.ev.on('messages.update',report(updates=>router.update(updates)));
    sock.ev.on('messages.delete',report(event=>router.deleted(event)));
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
  const live=new Map();let pairing;
  const max=cfg.bounded(process.env.MAX_SESSIONS,2,1,10);
  const links=require('./utils/deviceLink').createDeviceLinks({createSession:createLinkedSession});
  const sharedHooks={linkDevice:links.begin,sessionLabels:()=>[...live.keys()]};
  async function createLinkedSession({id,method,number,onState,community,creatorReactions}){
    if(live.size>=max || process.memoryUsage().rss>650*1024*1024)
      throw new (require('./utils/ui').UserError)('Session capacity reached. MAX_SESSIONS is '+max+'.');
    const label='web_'+id;let done=false,finish;
    live.set(label,()=>{done=true;finish?.();});
    const notify=event=>{onState(event);if(event.status==='closed')live.delete(label);};
    try{
      finish=await startSession(wa,label,base,{session:label,pair:method==='pair'?number:undefined,web:true,community,creatorReactions},logger,
        {...sharedHooks,onState:notify});
      if(done)finish();
      return ()=>{done=true;finish();live.delete(label);};
    }catch(error){live.delete(label);throw error;}
  }
  const shutdown=()=>{links.close();pairing?.close();for(const fn of live.values())fn();for(const fn of stop)fn();};
  process.once('SIGTERM',shutdown); process.once('SIGINT',shutdown);
  console.log('Kanishka NET v2 · '+catalog.names.size+' command names');
  try{
    const initial=labels(base,opt);
    for(const label of initial){
      const hooks={...sharedHooks,onState:event=>{if(event.status==='closed')live.delete(label);}};
      if(initial.length===1)hooks.relink=async()=>{
        const next=freshLabel();
        console.log('New session · '+next);
        live.set(next,await startSession(wa,next,base,{...opt,session:next,retried:true},logger,{
          ...sharedHooks,onState:event=>{if(event.status==='closed')live.delete(next);}
        }));
      };
      live.set(label,await startSession(wa,label,base,opt,logger,hooks));
    }
    if(process.env.PAIRING_ENABLED==='true'){
      const {createPairingServer,listen}=require('./utils/pairing');
      pairing=createPairingServer({max,createSession:createLinkedSession});
      await listen(pairing);console.log('Pairing API enabled on configured host and port.');
    }
  }catch(err){shutdown();throw err;}
}
if (require.main===module) main().catch(err=>{console.error('Startup:',err.message);process.exitCode=1;});
module.exports={canRelink,catalog,options,labels,greetOnce,reconnectDelay,lockDirectory,startSession,makeSocket};
