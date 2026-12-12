'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {settingsStore,settingsFrom}=require('../config');
const {validateCookies,withYouTubeAuth}=require('../utils/youtubeAuth');
const {initPresence}=require('../utils/presenceEngine');
const {createRouter,registry}=require('../utils/router');
const {archive}=require('../utils/archive');
const self='10000000001@s.whatsapp.net',other='10000000002@s.whatsapp.net';

function folder(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kanishka-check-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
test('presence toggles migrate and apply mutual exclusion to saved settings',t=>{
  const dir=folder(t);
  fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({presence:'online',autoTyping:true}));
  const store=settingsStore(dir);
  assert.equal(store.value.alwaysOnline,true);
  store.update({alwaysOffline:true});
  assert.equal(store.value.alwaysOnline,false);
  assert.equal(store.value.autoTyping,false);
  store.update({autoRecording:true});
  assert.equal(store.value.alwaysOffline,false);
  store.update({autoTyping:true});
  assert.equal(store.value.autoRecording,false);
  store.update({presence:'offline'});
  assert.equal(store.value.autoTyping,false);
  assert.equal(settingsStore(dir).value.alwaysOffline,true);
});
test('presence heartbeat and indicators stop on mode change and disconnect',t=>{
  t.mock.timers.enable({apis:['setInterval','setTimeout']});
  const calls=[],settings={value:settingsFrom({presence:'online'})};
  const sock={sendPresenceUpdate:async(...args)=>calls.push(args)};
  const controller=initPresence(sock,settings);
  controller.connected();
  assert.deepEqual(calls.map(call=>call[0]),['available']);
  t.mock.timers.tick(40000);
  assert.equal(calls.length,2);
  settings.value=settingsFrom({presence:'auto',autoRecording:true,presenceScope:'dm'});
  controller.apply();
  const incoming={key:{id:'x',remoteJid:other},message:{conversation:'hello'}};
  controller.incoming(incoming);controller.incoming(incoming);
  assert.equal(calls.filter(c=>c[0]==='recording').length,1);
  controller.incoming({...incoming,key:{remoteJid:'123@g.us'}});
  assert.equal(calls.filter(c=>c[0]==='recording').length,1);
  settings.value=settingsFrom({presence:'offline'});
  controller.apply();
  assert.ok(calls.some(c=>c[0]==='paused'));
  assert.equal(calls.at(-1)[0],'unavailable');
  controller.stop();
  const length=calls.length;
  t.mock.timers.tick(100000);
  assert.equal(calls.length,length);
});
test('cookie checks handle BOM, expiry and authenticated rows without exposing values',t=>{
  const dir=folder(t),file=path.join(dir,'cookies.txt');
  fs.writeFileSync(file,'\uFEFF# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t1\tSID\told\n.youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\tprivate\n');
  const result=validateCookies(file);
  assert.equal(result.expired,1);
  assert.equal(result.usable,1);
  assert.equal(result.authenticated,true);
});
test('failed account cookies retry public media once using a per-job copy',async t=>{
  const dir=folder(t),source=path.join(dir,'cookies.txt');
  fs.writeFileSync(source,'# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tprivate\n');
  const original=fs.readFileSync(source,'utf8'),calls=[];
  const result=await withYouTubeAuth('https://www.youtube.com/watch?v=abcdefghijk',dir,async auth=>{
    calls.push(auth);
    if(calls.length===1){
      assert.notEqual(auth.cookieFile,source);
      assert.equal(fs.readFileSync(auth.cookieFile,'utf8'),original);
      throw Object.assign(Error('verification'),{code:'YOUTUBE_AUTH'});
    }
    assert.equal(auth.cookies,false);
    return 'public media';
  },source);
  assert.equal(result,'public media');
  assert.equal(calls.length,2);
  assert.equal(fs.readFileSync(source,'utf8'),original);
});
test('delete recovery matches verified LID aliases and rejects unrelated chats',async()=>{
  const events=[],settings={value:settingsFrom({antiDelete:true})};
  const cache=archive({user:{id:self}},settings,async(chat,payload)=>events.push({chat,payload}));
  cache.observe({key:{id:'alias',remoteJid:'123@lid',remoteJidAlt:other},message:{conversation:'original note'}});
  await cache.recover({id:'alias',remoteJid:'999@lid'});
  assert.equal(events.length,0);
  await cache.recover({id:'alias',remoteJid:other});
  assert.equal(events.length,1);
  assert.equal(events[0].chat,self);
  assert.match(events[0].payload.text,/original note/);
});
test('all supported revoke events recover a queued ordinary message once',async()=>{
  const sent=[],settings={value:settingsFrom({antiDelete:true})};
  const sock={user:{id:self},sendMessage:async(chat,payload)=>{sent.push({chat,payload});return {key:{id:'sent-'+sent.length}};}};
  const router=createRouter(sock,settings,registry([]));
  for(const type of ['null','stub','delete','protocol']){
    const key={id:type,remoteJid:other};
    router.observe({key,message:{conversation:'recover '+type}});
    if(type==='null')await router.update([{key,update:{message:null}}]);
    if(type==='stub')await router.update([{key,update:{messageStubType:1}}]);
    if(type==='delete')await router.deleted({keys:[key]});
    if(type==='protocol')await router.update([{key:{id:'notice',remoteJid:other},update:{message:{protocolMessage:{type:0,key}}}}]);
    await router.deleted({keys:[key]});
  }
  assert.equal(sent.length,4);
  assert.ok(sent.every(row=>row.chat===self && row.payload.text.includes('recover ')));
});
