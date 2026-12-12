'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {catalog}=require('../index');
const {createRouter}=require('../utils/router');
const {settingsFrom}=require('../config');
const {archive}=require('../utils/archive');
const {createPairingServer}=require('../utils/pairing');
const self='10000000001@s.whatsapp.net',other='10000000002@s.whatsapp.net',group='123-456@g.us';
let seq=0;
function harness(patch={}){
  const events=[],settings={value:settingsFrom({mode:'public',...patch}),update(p){this.value=settingsFrom({...this.value,...p});}};
  const sock={user:{id:self},sendMessage:async(chat,payload)=>{const key={id:'s'+(++seq),remoteJid:chat};events.push({chat,payload,key});return {key};},
    sendPresenceUpdate:async(state,chat)=>{events.push({state,chat});},readMessages:async()=>{}};
  const router=createRouter(sock,settings,catalog,()=>['owner_main']);
  const run=(text,{chat=self,owner=true,payload}={})=>router.handle({key:{id:'u'+(++seq),remoteJid:chat,fromMe:owner},
    pushName:'Kanishka',message:payload||{conversation:text}});
  return {run,events,settings,sock,router};
}
test('v2 menu matches the requested branded layout, has live counts and preserves the app link',async()=>{
  const h=harness();await h.run('.menu');
  const text=h.events.find(e=>e.payload?.caption).payload.caption;
  assert.match(text,/乂  \*𝗞𝗔𝗡𝗜𝗦𝗛𝗞𝗔 𝗡𝗘𝗧\*  ·  \x60v2\x60/);
  assert.match(text,/╭──「  \*𝗠𝗔𝗜𝗡 𝗠𝗘𝗡𝗨\* 」/);
  assert.match(text,/│ ◦ \*ᴜꜱᴇʀ\* : \x60Kanishka\x60/);
  assert.match(text,/get app: https:\/\/www\.clip7\.online\/app$/);
  assert.doesNotMatch(text,/Movies|𝗠𝗼𝘃𝗶𝗲/);
  assert.equal(catalog.groups.size,8);
  assert.equal((text.match(/©/g)||[]).length,1);
});
test('owner controls persist and other contacts cannot change them',async()=>{
  const h=harness();await h.run('.antidelete on');await h.run('.antimsg on');await h.run('.autotyping on');await h.run('.presence online');
  assert.equal(h.settings.value.antiDelete,true);assert.equal(h.settings.value.antiMessage,true);
  assert.equal(h.settings.value.autoTyping,true);assert.equal(h.settings.value.presence,'online');
  assert.equal(h.settings.value.alwaysOnline,true);
  const presence=require('../utils/presenceEngine').initPresence(h.sock,h.settings);
  presence.connected();
  assert.ok(h.events.some(e=>e.state==='available'));
  presence.stop();
  await h.run('.antidelete off',{chat:other,owner:false});assert.equal(h.settings.value.antiDelete,true);
});
test('automatic AI answers the owner’s own normal messages and never loops on its own outbound IDs',async t=>{
  const h=harness({mode:'private',autoAI:true,autoTyping:true});
  await h.run('Who made you?');
  const response=h.events.find(e=>e.payload?.text);
  assert.match(response.payload.text,/AmilaKanishka/);
  assert.ok(h.events.some(e=>e.state==='composing'));assert.ok(h.events.some(e=>e.state==='paused'));
  const before=h.events.length;
  await h.router.handle({key:{...response.key,fromMe:true},message:{conversation:response.payload.text}});
  assert.equal(h.events.length,before);
});
test('anti-message ignores ordinary DMs while still allowing commands',async()=>{
  const h=harness({autoAI:true,antiMessage:true});
  await h.run('Who made you?',{chat:other,owner:false});assert.equal(h.events.length,0);
  await h.run('.ai Who made you?',{chat:other,owner:false});assert.ok(h.events.some(e=>e.payload?.text?.includes('AmilaKanishka')));
});
test('education and spelling aliases run real handlers; film commands are removed',()=>{
  for(const name of ['wiki','define','study','explain','summarize','calc','lyrics','lerycs','wether','spoty','csong','styker','apply','update','forward'])assert.equal(typeof catalog.names.get(name)?.run,'function',name);
  for(const name of ['movie','mv','series','trailer'])assert.equal(catalog.names.has(name),false);
});
test('forward accepts an explicit JID and refuses protected quoted content',async()=>{
  const h=harness();await h.run('.forward '+other+' hello');
  assert.ok(h.events.some(e=>e.chat===other&&e.payload?.text==='hello'));
  const n=h.events.filter(e=>e.chat===other).length;
  await h.run('',{payload:{extendedTextMessage:{text:'.forward '+other,contextInfo:{stanzaId:'p',participant:other,
    quotedMessage:{viewOnceMessageV2:{message:{imageMessage:{}}}}}}}});
  assert.equal(h.events.filter(e=>e.chat===other).length,n);
});
test('anti-delete recovers a normal message only to self, with source and timestamps, once',async()=>{
  const events=[],settings={value:settingsFrom({antiDelete:true})},sock={user:{id:self}};
  const a=archive(sock,settings,async(chat,payload)=>events.push({chat,payload}));
  const key={id:'original',remoteJid:other};a.observe({key,messageTimestamp:1700000000,message:{conversation:'our note'}});
  await Promise.all([a.recover(key),a.recover(key)]);assert.equal(events.length,1);
  assert.equal(events[0].chat,self);assert.match(events[0].payload.text,/our note/);assert.match(events[0].payload.text,/10000000002/);
  assert.match(events[0].payload.text,/\(LK\)/);assert.equal(a.size,0);
});
test('anti-delete excludes View Once, disappearing messages and cross-chat revokes',async()=>{
  const h=harness({antiDelete:true});
  for(const payload of [{viewOnceMessage:{message:{imageMessage:{}}}},{ephemeralMessage:{message:{conversation:'temporary'}}}]){
    await h.run('',{chat:other,owner:false,payload});
  }
  const events=[],a=archive({user:{id:self}},{value:settingsFrom({antiDelete:true})},async(c,p)=>events.push(p));
  a.observe({key:{id:'x',remoteJid:other},message:{conversation:'private'}});
  await a.recover({id:'x',remoteJid:group});assert.equal(events.length,0);
});
test('anti-delete metadata cache is bounded and disabled settings clear it',()=>{
  const settings={value:settingsFrom({antiDelete:true})},a=archive({user:{id:self}},settings,async()=>{});
  for(let i=0;i<600;i++)a.observe({key:{id:String(i),remoteJid:other},message:{conversation:'hello'}});
  assert.ok(a.size<=300);assert.ok(a.bytes<=2*1024*1024);
  settings.value.antiDelete=false;a.observe({});assert.equal(a.size,0);
});
test('AI uses the host key in headers, preserves identity and short context without writing secrets',async t=>{
  const old=process.env.GEMINI_API_KEY,groq=process.env.GROQ_API_KEY;
  process.env.GEMINI_API_KEY='test-key-not-live';delete process.env.GROQ_API_KEY;
  t.after(()=>{if(old===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=old;if(groq!==undefined)process.env.GROQ_API_KEY=groq;});
  const calls=[];t.mock.method(globalThis,'fetch',async(url,opts)=>{calls.push({url,opts});return new Response(JSON.stringify({candidates:[{content:{parts:[{text:'An explanation.'}]}}]}),{status:200});});
  const c={self,chat:'ai-test',sender:self},ai=require('../utils/ai');
  assert.equal(await ai.answer(c,'Explain gravity'),'An explanation.');await ai.answer(c,'An example?');
  const data=JSON.parse(calls[1].opts.body);
  assert.match(data.systemInstruction.parts[0].text,/AmilaKanishka/);assert.equal(data.contents.length,3);
  assert.equal(calls[0].opts.headers['x-goog-api-key'],'test-key-not-live');assert.doesNotMatch(calls[0].url,/test-key/);
  ai.clear(c);
});
async function pairing(t,options={}){
  const token='A'.repeat(48),states=[];
  const server=createPairingServer({token,toQR:async()=> 'data:image/png;base64,AA==',
    createSession:async input=>{states.push(input);input.onState({status:'qr',qr:'private-qr-token'});return ()=>{};},...options});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  return {base:'http://127.0.0.1:'+server.address().port,token,states};
}
test('QR API requires server authentication and account-owner consent',async t=>{
  const h=await pairing(t);
  const req=(auth,data)=>fetch(h.base+'/api/pairings',{method:'POST',headers:{Authorization:auth,'Content-Type':'application/json'},body:JSON.stringify(data)});
  assert.equal((await req('Bearer wrong',{consent:true})).status,401);
  assert.equal((await req('Bearer '+h.token,{consent:false})).status,400);
  assert.equal((await req('Bearer '+h.token,{consent:true,method:'pair',number:'bad'})).status,400);
  assert.equal(h.states.length,0);
});
test('QR tickets use separate secrets, emit images and expose no authentication session files',async t=>{
  const h=await pairing(t);
  const r=await fetch(h.base+'/api/pairings',{method:'POST',headers:{Authorization:'Bearer '+h.token},body:JSON.stringify({consent:true})});
  assert.equal(r.status,202);const ticket=await r.json();assert.notEqual(ticket.token,h.token);
  await new Promise(setImmediate);
  assert.equal((await fetch(h.base+'/api/pairings/'+ticket.id,{headers:{Authorization:'Bearer '+h.token}})).status,404);
  const state=await (await fetch(h.base+'/api/pairings/'+ticket.id,{headers:{Authorization:'Bearer '+ticket.token}})).json();
  assert.match(state.qr,/^data:image\/png/);assert.doesNotMatch(JSON.stringify(state),/creds|private-qr-token|signedIdentity/);
  h.states[0].onState({status:'connected'});
  const done=await (await fetch(h.base+'/api/pairings/'+ticket.id,{headers:{Authorization:'Bearer '+ticket.token}})).json();
  assert.equal(done.status,'connected');assert.equal(done.qr,undefined);
});
test('unlinked QR tickets expire and release their session',async t=>{
  let stopped=0;const h=await pairing(t,{ttl:20,createSession:async()=>()=>{stopped++;}});
  const ticket=await (await fetch(h.base+'/api/pairings',{method:'POST',headers:{Authorization:'Bearer '+h.token},body:JSON.stringify({consent:true})})).json();
  await new Promise(resolve=>setTimeout(resolve,35));
  const state=await (await fetch(h.base+'/api/pairings/'+ticket.id,{headers:{Authorization:'Bearer '+ticket.token}})).json();
  assert.equal(state.status,'expired');assert.equal(stopped,1);
});

test('TikTok backup validates CDN locations and never invents video resolution or exact sizes',()=>{
  const social=require('../utils/social');
  assert.equal(social.cdn('/video/media/test'),'https://www.tikwm.com/video/media/test');
  for(const input of ['http://www.tikwm.com/a','https://127.0.0.1/a','https://example.com/a','https://user:pass@www.tikwm.com/a'])assert.throws(()=>social.cdn(input));
  const choices=social.choices({duration:30,hd:'https://www.tikwm.com/hd'});
  assert.ok(choices.some(c=>c.format==='tikwm-hd'));assert.ok(choices.every(c=>!c.sizeExact));
  assert.ok(choices.filter(c=>c.kind==='video').every(c=>c.height===undefined));
});

test('creator identity does not hijack unrelated questions about other inventors',()=>{
  const {identityAnswer}=require('../plugins/tools_ai');
  assert.equal(identityAnswer('Who created Python?'),undefined);
  assert.equal(identityAnswer('Who made the first airplane?'),undefined);
  assert.match(identityAnswer('Who made you?'),/AmilaKanishka/);
});


test('web sessions ignore the host owner override',async t=>{
  const previous=process.env.OWNER_NUMBER;
  process.env.OWNER_NUMBER=other.split('@')[0];
  t.after(()=>{
    if(previous===undefined)delete process.env.OWNER_NUMBER;
    else process.env.OWNER_NUMBER=previous;
  });
  const {identity}=require('../utils/messages');
  const sock={user:{id:self}};
  const inbound={key:{id:'owner-override',remoteJid:other,fromMe:false}};
  assert.equal(identity(sock,inbound).isOwner,true);
  assert.equal(identity(sock,inbound,{allowConfiguredOwner:false}).isOwner,false);
  const local={key:{remoteJid:self,fromMe:true}};
  assert.equal(identity(sock,local,{allowConfiguredOwner:false}).isOwner,true);
});

test('pairing cancellation requires the ticket and frees the pending slot',async t=>{
  let stopped=0;
  const h=await pairing(t,{max:1,createSession:async()=>()=>{stopped++;}});
  const start=()=>fetch(h.base+'/api/pairings',{method:'POST',headers:{Authorization:'Bearer '+h.token},body:JSON.stringify({consent:true})});
  const first=await start();
  const ticket=await first.json();
  const endpoint=h.base+'/api/pairings/'+ticket.id;
  assert.equal(first.status,202);
  assert.equal((await start()).status,429);
  assert.equal((await fetch(endpoint,{method:'DELETE',headers:{Authorization:'Bearer '+h.token}})).status,404);
  const result=await fetch(endpoint,{method:'DELETE',headers:{Authorization:'Bearer '+ticket.token}});
  assert.equal(result.status,200);
  assert.equal((await result.json()).status,'cancelled');
  assert.equal(stopped,1);
  assert.equal((await start()).status,202);
});

test('a linked device cannot be cancelled with a website ticket',async t=>{
  const h=await pairing(t);
  const response=await fetch(h.base+'/api/pairings',{method:'POST',headers:{Authorization:'Bearer '+h.token},body:JSON.stringify({consent:true})});
  const ticket=await response.json();
  h.states[0].onState({status:'connected'});
  h.states[0].onState({status:'reconnecting'});
  const result=await fetch(h.base+'/api/pairings/'+ticket.id,{method:'DELETE',headers:{Authorization:'Bearer '+ticket.token}});
  assert.equal(result.status,409);
});

test('delete notices can recover a message still waiting in the command queue',async()=>{
  const h=harness({antiDelete:true});
  const original={key:{id:'waiting',remoteJid:other,fromMe:false},message:{conversation:'queued note'}};
  h.router.observe(original);
  await h.router.update([{key:original.key,update:{messageStubType:1}}]);
  assert.ok(h.events.some(e=>e.chat===self && e.payload?.text?.includes('queued note')));
});
