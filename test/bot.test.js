'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {catalog,options,labels,greetOnce,reconnectDelay,lockDirectory}=require('../index');
const {createRouter,authorise}=require('../utils/router');
const {BASE,settingsFrom,settingsStore,maxBytes}=require('../config');
const {Choices,TimedMap}=require('../utils/replyEngine');
const {jid,parts,ordinary,admin,allowMode}=require('../utils/messages');
const {JobQueue}=require('../utils/jobs');
const media=require('../utils/ytdlp');
const {identityAnswer}=require('../plugins/tools_ai');
const {calc}=require('../plugins/utilities');
const {UserError,cards}=require('../utils/ui');
const {makeSocket}=require('../index');
test('pairing announces the current WhatsApp Web version instead of a stale bundled version',async()=>{
  let socketOptions, versionRequest;
  const wa={
    fetchLatestWaWebVersion:async options=>{versionRequest=options;return {isLatest:true,version:[2,3000,1234567890]};},
    fetchLatestBaileysVersion:async()=>{throw Error('Unexpected fallback');},
    Browsers:{ubuntu:()=>['Ubuntu','Chrome','24']},
    default:options=>{socketOptions=options;return {};}
  };
  await makeSocket(wa,{},{});
  assert.deepEqual(socketOptions.version,[2,3000,1234567890]);
  assert.ok(versionRequest.signal instanceof AbortSignal);
  assert.equal(versionRequest.signal.aborted,false);
});
test('version resolution has a checked fallback and rejects an unresolved version',async()=>{
  let socketOptions;
  const wa={
    fetchLatestWaWebVersion:async()=>({isLatest:false}),
    fetchLatestBaileysVersion:async()=>({isLatest:true,version:[2,3000,1200000000]}),
    Browsers:{ubuntu:()=>['Ubuntu','Chrome','24']},
    default:options=>{socketOptions=options;return {};}
  };
  await makeSocket(wa,{},{});
  assert.deepEqual(socketOptions.version,[2,3000,1200000000]);
  wa.fetchLatestBaileysVersion=async()=>({isLatest:false});
  await assert.rejects(makeSocket(wa,{},{}),/Unable to resolve/);
});
const self='10000000001@s.whatsapp.net',alice='10000000002@s.whatsapp.net',bob='10000000003@s.whatsapp.net',group='101-102@g.us';
let serial=0;
function msg(chat,text,extra={},payload) { return {key:{id:'m'+(++serial),remoteJid:chat,...extra},message:payload || {conversation:text}}; }
function harness(overrides={}) {
  const events=[],store={value:settingsFrom({...BASE,mode:'public',...overrides}),update(p){return this.value=settingsFrom({...this.value,...p});}};
  const sock={user:{id:self.replace('@',':9@'),lid:'111@lid'},async sendMessage(chat,payload,opts){const key={id:'s'+(++serial),remoteJid:chat,fromMe:true};events.push({chat,payload,opts,key});return {key};},
    async readMessages(keys){events.push({read:keys});},async groupMetadata(){return {subject:'QA',participants:[{id:self,admin:'admin'},{id:alice,admin:null},{id:bob,admin:'admin'}]};},
    async groupParticipantsUpdate(chat,ids,action){events.push({change:action});return [{status:'200'}];}};
  const router=createRouter(sock,store,catalog,()=>['owner_main']);
  return {events,sock,store,run:m=>router.handle(m)};
}
function response(chat,sender,id,text) { return msg(chat,'',{participant:sender},{extendedTextMessage:{text,contextInfo:{stanzaId:id}}}); }
function scratch(t) {const d=fs.mkdtempSync(path.join(os.tmpdir(),'knet-test-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d;}
test('registry exposes unique runnable names and eight populated sections',()=>{
  assert.equal(catalog.groups.size,8);
  for(const rows of catalog.groups.values()) for(const r of rows) for(const n of r.names) assert.equal(catalog.names.get(n),r);
  for(const n of ['menu','song','video','vv','share','wiki','ai','settings','qr','autostatus']) assert.ok(catalog.names.has(n));
});
test('all category banners are genuine JPEG files',()=>{
  for(const name of Object.values(cards)) {
    const f=fs.readFileSync(path.join(__dirname,'..','assets',name+'.jpg'));
    assert.equal(f.readUInt16BE(),0xffd8);
    // Keep the owner's supplied main artwork; generated category cards stay compact.
    assert.ok(f.length<(name==='banner'?2*1024*1024:160000));
  }
});
test('old settings migrate and owner changes persist to the session',t=>{
  const s=settingsFrom({autoStatusView:false,autoDoneReact:false,statusEmojis:['🔥'],mode:'public'});
  assert.equal(s.statusView,false);assert.equal(s.statusEmoji,'🔥');assert.equal(s.reactions,false);assert.equal(s.mode,'public');
  const dir=scratch(t),store=settingsStore(dir);store.update({prefix:'!',statusEmoji:'👍'});assert.equal(settingsStore(dir).value.prefix,'!');
  assert.equal(settingsFrom({prefix:'$$'}).prefix,'.');
});
test('connection banner goes to self once per boot, including after a restart',async t=>{
  const dir=scratch(t),s={value:settingsFrom({})},events=[];
  const send=async payload=>events.push({chat:self,payload});
  const greet=greetOnce(dir,s);await Promise.all([greet(self,[1],send),greet(self,[1],send)]);
  await greet(self,[1],send);assert.equal(events.length,1);
  assert.match(events[0].payload.image.url,/connected\.jpg$/);
  await greetOnce(dir,s)(self,[1],send);assert.equal(events.length,2);assert.match(events[0].payload.caption,/Kanishka MD connected/);
  await greet(self,[2],send);assert.equal(events.length,3);
});
test('failed connected message is eligible for retry',async t=>{
  const f=greetOnce(scratch(t),{value:{banners:false,prefix:'.'}});await assert.rejects(f(self,[1],async()=>{throw Error();}));
  let sent=0;await f(self,[1],async()=>{sent++;});assert.equal(sent,1);
});
test('legacy QR sessions with me.id restore and directory input is checked',t=>{
  const dir=scratch(t);assert.deepEqual(labels(dir,{}),['owner_main']);fs.mkdirSync(path.join(dir,'old'));
  fs.writeFileSync(path.join(dir,'old','creds.json'),JSON.stringify({me:{id:self},registered:false}));
  assert.deepEqual(labels(dir,{}),['old']);assert.throws(()=>options(['--session','../bad']));
  assert.equal(options(['--session','second','--pair','+1 234567890']).pair,'1234567890');
});
test('only one process can own a session directory',async t=>{
  const d=scratch(t),unlock=await lockDirectory(d);
  try {await assert.rejects(lockDirectory(d));}finally{unlock();}
});
test('private mode and group or inbox mode obey sender and chat',()=>{
  for(const [mode,g,expected] of [['groups',true,true],['inbox',true,false],['private',false,false],['public',false,true]]) assert.equal(allowMode(mode,{group:g,isOwner:false}),expected);
  assert.ok(allowMode('private',{isOwner:true}));
});
test('status view and reaction are separately configurable and deduplicated',async()=>{
  const h=harness(),status=msg('status@broadcast','status',{participant:alice});
  await h.run(status);await h.run(status);
  assert.equal(h.events.filter(e=>e.read).length,1);
  const react=h.events.find(e=>e.payload?.react);assert.equal(react.chat,'status@broadcast');assert.deepEqual(react.opts.statusJidList,[alice]);
  h.store.update({statusView:false,statusReact:false});await h.run(msg('status@broadcast','another',{participant:bob}));assert.equal(h.events.length,2);
});
test('own statuses and protocol events produce no automation',async()=>{
  const h=harness();await h.run(msg('status@broadcast','test',{participant:self,fromMe:true}));
  await h.run(msg('status@broadcast','',{participant:alice},{protocolMessage:{}}));assert.equal(h.events.length,0);
});
test('group member cannot execute admin commands; real admin can',async()=>{
  const h=harness();await h.run(msg(group,'.kick 1234567890',{participant:alice}));assert.equal(h.events.some(e=>e.change),false);
  await h.run(msg(group,'.kick 1234567890',{participant:bob}));assert.equal(h.events.find(e=>e.change)?.change,'remove');
  assert.ok(admin({participants:[{id:'55@lid',jid:alice,admin:'admin'}]},[alice]));assert.equal(jid('55:4@lid'),'55@lid');
});
test('bot admin rights are checked separately',async()=>{
  await assert.rejects(authorise({access:'moderator'},{group:true,chat:group,actor:[alice],myIds:[self],sock:{groupMetadata:async()=>({participants:[{id:alice,admin:'admin'}]})}}),/linked bot account/);
});
test('the main menu accepts multiple numbers and stays reusable for its original requester',async()=>{
  const h=harness();await h.run(msg(group,'.menu',{participant:alice}));
  const main=h.events.find(e=>e.payload?.caption);const id=main?.key.id;assert.ok(id);
  assert.match(main.payload.caption.normalize('NFKC'),/MAIN MENU/);assert.match(main.payload.caption,/`1, 2`/);
  const before=h.events.length;await h.run(response(group,bob,id,'2'));await h.run(response('202-303@g.us',alice,id,'2'));assert.equal(h.events.length,before);
  await h.run(response(group,alice,id,'02, 03, 02'));
  const downloads=()=>h.events.filter(e=>e.payload?.caption?.normalize('NFKC').includes('「 *Downloads* 」'));
  assert.equal(downloads().length,1);assert.match(downloads()[0].payload.caption,/\.song/);
  assert.ok(h.events.some(e=>e.payload?.caption?.normalize('NFKC').includes('「 *Education & Search* 」')));
  await h.run(response(group,alice,id,'2'));assert.equal(downloads().length,2);
});
test('owner settings work from the paired account’s self-chat and persist immediately',async()=>{
  const h=harness({mode:'private'});await h.run(msg(self,'.settings prefix !',{fromMe:true}));assert.equal(h.store.value.prefix,'!');
  await h.run(msg(self,'!mode groups',{fromMe:true}));assert.equal(h.store.value.mode,'groups');
});
test('new and legacy View Once and disappearing attachments never reach media processing',()=>{
  const image={imageMessage:{url:'unused'}};
  for(const w of ['viewOnceMessage','viewOnceMessageV2','viewOnceMessageV2Extension','ephemeralMessage']){
    const p=parts({[w]:{message:image}});assert.equal(ordinary(p),undefined);
  }
  assert.equal(ordinary(parts({imageMessage:{viewOnce:true}})),undefined);
  assert.equal(ordinary(parts({imageMessage:{contextInfo:{expiration:600}}})),undefined);
  assert.equal(ordinary(parts(image)).type,'image');
});
test('copy request asks the sender, without fetching or forwarding the original',async()=>{
  const h=harness({mode:'private'});await h.run(msg(group,'',{fromMe:true},{extendedTextMessage:{text:'.vv',contextInfo:{participant:alice,stanzaId:'original',quotedMessage:{viewOnceMessageV2:{message:{imageMessage:{}}}}}}}));
  assert.ok(h.events.some(e=>e.chat===group && e.payload?.text?.includes('If you agree')));assert.equal(h.events.some(e=>e.chat===self),false);
  await h.run(msg(group,'',{participant:bob},{imageMessage:{caption:'.share'}}));assert.equal(h.events.some(e=>e.chat===self),false);
});
test('scoped choices expire and caches cannot grow without bound',async()=>{
  let now=0;const cache=new TimedMap(2,10,()=>now);
  cache.set('a',1);cache.set('b',2);cache.set('c',3);assert.equal(cache.get('a'),undefined);
  now=11;assert.equal(cache.get('c'),undefined);
  const choices=new Choices(()=>now);
  const ctx={chat:'test',sender:'test',quoteId:'card'};
  choices.add(ctx.chat,ctx.sender,ctx.quoteId,[()=>assert.fail('expired action ran')]);
  now+=31*60_000;
  assert.equal(await choices.run(ctx,'1'),undefined);
});
test('public media URLs require supported HTTPS hosts',()=>{
  assert.equal(media.sourceLink('https://youtu.be/123#x'),'https://youtu.be/123');
  for(const value of ['file:///a','http://youtu.be/x','https://example.test/media','https://foo.youtube.com.example.test/x','https://a:b@youtube.com/x','https://youtube.com:8443/x']) assert.throws(()=>media.sourceLink(value),UserError);
  assert.throws(()=>media.sourceLink('https://vimeo.com/123','youtube'),UserError);
});
test('MP3 sizes reflect target bitrate and MP4 includes separate audio bytes',()=>{
  const meta={duration:60,formats:[{format_id:'140',ext:'m4a',vcodec:'none',acodec:'mp4a',filesize:500000},{format_id:'22',ext:'mp4',vcodec:'avc1.1',acodec:'none',height:720,filesize:3200000}]};
  const opts=media.choices(meta);assert.equal(opts[0].estimate,960000);assert.equal(opts.at(-1).estimate,3700000);assert.equal(opts.at(-1).format,'22+140');
  assert.match(media.details(meta,opts),/about/);assert.equal(media.choices({...meta,formats:meta.formats.map(f=>({...f,has_drm:true}))}).length,0);
  meta.formats[1].filesize=maxBytes+1;assert.equal(media.choices(meta).some(o=>o.kind==='video'),false);
});
test('media filters reject live and age-restricted items',()=>{
  assert.equal(media.eligible({age_limit:18}),false);assert.equal(media.eligible({is_live:true}),false);
  assert.equal(catalog.names.has('movie'),false);assert.equal(catalog.names.has('series'),false);
});
test('media flow handles a real menu reply, sends the file before cleanup and reports actual bytes',async t=>{
  const h=harness();const inspect=t.mock.method(media,'inspect',async()=>({title:'Our test clip',duration:1,formats:[{format_id:'140',vcodec:'none',acodec:'mp4a',ext:'m4a'}]}));
  let audioPath;
  const cover=Buffer.from('preview-cover');
  const thumbnail=t.mock.method(require('../utils/uploader'),'thumbnail',async()=>cover);
  t.mock.method(require('../utils/uploader'),'upload',async(next,result,choice,info,dir,previewCover)=>{
    assert.equal(previewCover,cover);await next.send({audio:{url:result.file}});await next.reply(result.bytes+' bytes');
  });
  t.mock.method(media,'download',async(url,option,dir)=>{audioPath=path.join(dir,'media.mp3');fs.writeFileSync(audioPath,'sample');return {file:audioPath,bytes:6,ext:'mp3'};});
  await h.run(msg(alice,'.song https://youtu.be/abcdefghijk'));
  await h.run(msg(alice,'.song youtube.com/watch?v=abcdefghijk'));
  assert.equal(inspect.mock.callCount(),1);assert.equal(thumbnail.mock.callCount(),1);
  const id=h.events.find(e=>e.payload?.caption)?.key.id;
  await h.run(response(alice,alice,id,'1'));assert.ok(h.events.some(e=>e.payload?.audio));
  assert.ok(h.events.some(e=>e.payload?.text?.includes('6 bytes')));assert.equal(fs.existsSync(audioPath),false);
});
test('pending reaction acknowledgements do not hold up a command reply',async t=>{
  const h=harness();let acknowledge;const send=h.sock.sendMessage.bind(h.sock);
  const blocked=new Promise(resolve=>{acknowledge=resolve;});t.after(acknowledge);
  t.mock.method(h.sock,'sendMessage',async(chat,payload,options)=>{
    if(payload.react)await blocked;
    return send(chat,payload,options);
  });
  await h.run(msg(alice,'.calc 2+2'));
  assert.ok(h.events.some(e=>e.payload?.text?.includes('4')));
});
test('queue bounds simultaneous jobs and releases the slot after errors',async()=>{
  const queue=new JobQueue(1,1);let done;
  const a=queue.use('a',()=>new Promise(r=>{done=r;}));const b=queue.use('b',async()=>42);
  await assert.rejects(queue.use('a',async()=>0),/previous/);await assert.rejects(queue.use('c',async()=>0),/full/);
  done();await a;assert.equal(await b,42);await assert.rejects(queue.use('d',async()=>{throw Error('x');}));assert.equal(queue.active,0);
});
test('creator identity works offline in English, Sinhala and Singlish',()=>{
  for(const phrase of ['Who made you?','Who is your creator?','oyawa hadapu kenā kauda?','ඔයාව හැදුවේ කවුද?']) assert.match(identityAnswer(phrase),/AmilaKanishka/);
});
test('local calculator handles precedence and invalid input',()=>{
  assert.equal(calc('(12-2)*3/2'),15);assert.equal(calc('2+3*4'),14);assert.throws(()=>calc('1/0'));assert.throws(()=>calc('2++'));assert.throws(()=>calc('Math.random()'));
});
test('backoff is bounded and does not report artificial network latency',()=>{
  assert.equal(reconnectDelay(0,()=>0),1000);assert.equal(reconnectDelay(40,()=>0),60000);
});

test('ping times a server response and handles a timed-out query',async()=>{
  const h=harness();let request;
  h.sock.query=async(node,timeout)=>{request={node,timeout};return {tag:'iq'};};
  await h.run(msg(alice,'.ping'));assert.equal(request.node.content[0].tag,'ping');assert.equal(request.timeout,8000);
  assert.ok(h.events.some(e=>e.payload?.text?.includes(' ms')));
  h.sock.query=async()=>{throw Error('timeout');};await h.run(msg(alice,'.ping'));assert.ok(h.events.some(e=>e.payload?.text?.includes('did not answer')));
});
test('status ingress proceeds while ordinary commands wait',async()=>{
  const {createInbox}=require('../utils/router');const order=[],releases=[];
  const submit=createInbox(async m=>{order.push(m.key.remoteJid);if(m.key.remoteJid===alice)await new Promise(r=>releases.push(r));});
  for(let i=0;i<12;i++)submit(msg(alice,'queued'));
  submit(msg('status@broadcast','live',{participant:bob}));await new Promise(setImmediate);
  assert.equal(releases.length,8);assert.ok(order.includes('status@broadcast'));
  releases.splice(0).forEach(fn=>fn());await new Promise(setImmediate);releases.splice(0).forEach(fn=>fn());
});
test('saved reminders survive restarts and retry delivery with the same WhatsApp message ID',async t=>{
  const {reminders}=require('../utils/reminders');const dir=scratch(t);let now=1000;
  const first=reminders(dir,()=>now),id=first.add('1 test reminder');assert.match(first.list()[0],new RegExp(id));
  const fresh=reminders(dir,()=>now);now+=60001;const ids=[];
  await assert.rejects(fresh.deliver(async(p,o)=>{ids.push(o.messageId);throw Error();}));
  await fresh.deliver(async(p,o)=>{ids.push(o.messageId);assert.match(p.text,/test reminder/);});
  assert.equal(ids[0],ids[1]);assert.deepEqual(reminders(dir).list(),[]);
});
test('reminder cancellation works before delivery',t=>{
  const {reminders}=require('../utils/reminders');const r=reminders(scratch(t));r.remove(r.add('1 note'));
  assert.deepEqual(r.list(),[]);assert.throws(()=>r.add('0 now'));assert.throws(()=>r.remove('missing'));
});
test('photo PDF has valid byte offsets and a JPEG stream',()=>{
  const {photoPdf}=require('../plugins/creative');const jpg=fs.readFileSync(path.join(__dirname,'..','assets','banner.jpg'));
  const pdf=photoPdf(jpg,960,540),txt=pdf.toString('latin1');
  assert.match(txt,/^%PDF-1.4/);assert.ok(pdf.indexOf(jpg)>0);
  const start=Number(txt.match(/startxref\n(\d+)/)[1]);assert.equal(txt.slice(start,start+4),'xref');
  const rows=txt.slice(start).split('\n').slice(3,8);
  rows.forEach((r,i)=>assert.ok(txt.slice(Number(r.slice(0,10))).startsWith((i+1)+' 0 obj')));
});
test('website preview accepts public HTTPS and rejects private address forms',()=>{
  const {publicPage}=require('../plugins/creative');assert.equal(publicPage('clip7.online'),'https://clip7.online/');
  for(const input of ['http://example.com','https://localhost','https://192.168.1.2','https://host.internal','https://a:b@example.com','https://[::1]'])assert.throws(()=>publicPage(input));
});
test('image commands report a missing provider key without sending media',async()=>{
  const prev=process.env.GEMINI_API_KEY;delete process.env.GEMINI_API_KEY;
  try{const h=harness();await h.run(msg(alice,'.imagine a beach'));assert.ok(h.events.some(e=>e.payload?.text?.includes('GEMINI_API_KEY')));}
  finally{if(prev!==undefined)process.env.GEMINI_API_KEY=prev;}
});
test('all media delivery options use fixed argument arrays and the configured output limits',()=>{
  const args=media.downloadArgs({kind:'audio',format:'140',rate:128},'sandbox');
  for(const v of ['--ignore-config','--age-limit','--max-filesize','--audio-format','mp3','--match-filter'])assert.ok(args.includes(v));
});

test('connected card keeps the main banner on retries',async t=>{
  const send=greetOnce(scratch(t),{value:{prefix:'.',mode:'private'}});
  const files=[];
  const deliver=async payload=>{files.push(path.basename(payload.image.url));if(files.length===1)throw Error('upload error');};
  await assert.rejects(send(self,[1],deliver));
  await send(self,[1],deliver);
  assert.deepEqual(files,['banner.jpg','banner.jpg']);
});
test('titles with colons use search and share results across YouTube commands',async t=>{
  const h=harness();
  const search=t.mock.method(media,'search',async()=>[{title:'Ocean',duration:30,url:'https://www.youtube.com/watch?v=abCDef12345'}]);
  for(const name of ['song','yt','video'])await h.run(msg(alice,'.'+name+' Ocean: waves'));
  assert.equal(search.mock.callCount(),1);
  assert.equal(search.mock.calls[0].arguments[0],'Ocean: waves');
});
test('verification-only metadata never creates download actions',()=>{
  assert.deepEqual(media.choices({verification:'unavailable',formats:[]}),[]);
});

test('live check distinguishes rejected playback from a cookie file and removes the job',async t=>{
  let temp;
  t.mock.method(media,'inspect',async(url,dir)=>{temp=dir;throw new UserError('sensitive upstream output','YOUTUBE_AUTH');});
  const result=await require('../plugins/media').probeYouTube({self,sender:self},true);
  assert.deepEqual(result,[['YouTube formats','Host verification required']]);
  assert.equal(fs.existsSync(temp),false);
});
test('cookie importer only retains current, nonempty YouTube rows',t=>{
  const file=path.join(scratch(t),'cookies.txt');
  const rows=['# Netscape HTTP Cookie File','#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tcurrent',
    '.example.org\tTRUE\t/\tTRUE\t0\tSID\tother','.youtube.com\tTRUE\t/\tTRUE\t1\tSID\texpired','.youtube.com\tTRUE\t/\tTRUE\t0\tSID\t'];
  fs.writeFileSync(file,rows.join('\n'));
  const checked=require('../utils/youtubeAuth').validateCookies(file);
  assert.ok(checked.authenticated);
  assert.equal(checked.text,rows.slice(0,2).join('\n')+'\n');
});
