'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parsePair,createDeviceLinks}=require('../utils/deviceLink');
const {registry,createRouter}=require('../utils/router');
const {settingsFrom}=require('../config');
const self='10000000001@s.whatsapp.net',group='123-456@g.us';
function harness(options={}){
 const events=[],requests=[];let stopped=0;
 const service=createDeviceLinks({cooldown:1,...options,createSession:options.createSession|| (async request=>{requests.push(request);return ()=>stopped++;})});
 const ctx={self,isOwner:true,selfSend:async payload=>{events.push(payload);return {key:{id:'sent'}};}};
 return {service,events,requests,ctx,get stopped(){return stopped;}};
}
test('pair parser accepts QR, cancel and formatted international numbers',()=>{
 assert.deepEqual(parsePair(''),{method:'menu'});
 assert.deepEqual(parsePair('qr'),{method:'qr'});
 assert.deepEqual(parsePair('cancel'),{method:'cancel'});
 assert.deepEqual(parsePair('+94 743-000-964'),{method:'pair',number:'94743000964'});
 assert.deepEqual(parsePair('code 94743000964'),{method:'pair',number:'94743000964'});
 for(const bad of ['0743000964','qr 12','abc','123','94<script>'])assert.throws(()=>parsePair(bad));
});
test('server-generated phone code goes to self and linked sessions remain running',async t=>{
 const h=harness();t.after(()=>h.service.close());
 await h.service.begin(h.ctx,parsePair('94743000964'));
 const row=h.service.pending.get(self),request=h.requests[0];
 assert.equal(request.method,'pair');assert.equal(request.number,'94743000964');
 request.onState({status:'pair',code:'ABCD1234'});await row.tail;
 assert.match(h.events[0].text,/ABCD-1234/);
 request.onState({status:'connected'});await row.tail;
 assert.equal(h.service.pending.size,0);assert.equal(h.stopped,0);
 assert.match(h.events.at(-1).text,/Connected successfully/);
});
test('QR payload is rendered and cancellation releases the unlinked socket',async t=>{
 const h=harness({renderQR:async value=>Buffer.from('rendered '+value)});t.after(()=>h.service.close());
 await h.service.begin(h.ctx,parsePair('qr'));
 const row=h.service.pending.get(self);
 h.requests[0].onState({status:'qr',qr:'private-challenge'});await row.tail;
 assert.equal(h.events[0].image.toString(),'rendered private-challenge');
 await h.service.begin(h.ctx,parsePair('cancel'));
 assert.equal(h.stopped,1);assert.equal(h.service.pending.size,0);
});
test('nonowners and duplicate requests never open extra sockets',async t=>{
 const h=harness();t.after(()=>h.service.close());
 await assert.rejects(h.service.begin({...h.ctx,isOwner:false},parsePair('qr')),/owner/);
 assert.equal(h.requests.length,0);
 await h.service.begin(h.ctx,parsePair('qr'));
 await assert.rejects(h.service.begin(h.ctx,parsePair('qr')),/already waiting/);
 assert.equal(h.requests.length,1);
});
test('cancel while socket creation is pending closes the late socket',async()=>{
 let complete,stopped=0;
 const h=harness({createSession:()=>new Promise(resolve=>{complete=resolve;})});
 const starting=h.service.begin(h.ctx,parsePair('qr'));
 await h.service.begin(h.ctx,parsePair('cancel'));
 complete(()=>stopped++);await starting;
 assert.equal(stopped,1);assert.equal(h.service.pending.size,0);
});
test('group pair command sends credentials only to the session owner inbox',async t=>{
 const h=harness();t.after(()=>h.service.close());
 const settings={value:settingsFrom({mode:'public'}),update(){}},sent=[];
 const sock={user:{id:self},async sendMessage(chat,payload){sent.push({chat,payload});return {key:{id:'out'+sent.length}};}};
 const catalog=registry([require('../plugins/owner')]);
 const router=createRouter(sock,settings,catalog,()=>[],undefined,undefined,{linkDevice:h.service.begin});
 await router.handle({key:{id:'cmd',remoteJid:group,fromMe:true,participant:self},message:{conversation:'.pair 94743000964'}});
 const request=h.requests[0],row=h.service.pending.get(self);
 assert.ok(request);
 request.onState({status:'pair',code:'ABCD1234'});await row.tail;
 const codes=sent.filter(e=>e.payload.text?.includes('ABCD-1234'));
 assert.equal(codes.length,1);assert.equal(codes[0].chat,self);
});
test('link timeout stops an unused session and reports the expiry',async()=>{
 const h=harness({ttl:15});
 await h.service.begin(h.ctx,parsePair('qr'));
 await new Promise(resolve=>setTimeout(resolve,30));
 assert.equal(h.stopped,1);assert.equal(h.service.pending.size,0);
 assert.match(h.events[0].text,/Run \.pair again/);
});

test('a full server releases the pending request and keeps its capacity error',async()=>{
 const {UserError}=require('../utils/ui');
 const h=harness({createSession:async()=>{throw new UserError('Session capacity reached.');}});
 await assert.rejects(h.service.begin(h.ctx,parsePair('qr')),/capacity/);
 assert.equal(h.service.pending.size,0);
});
