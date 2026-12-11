'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {transport}=require('../utils/transport');
const {Choices}=require('../utils/replyEngine');
const {failure}=require('../utils/jobs');
const yt=require('../utils/ytdlp');
const ui=require('../utils/ui');
const uploader=require('../utils/uploader');
test('temporary upload failure retries the same WhatsApp message ID',async()=>{
  const seen=[],delays=[];
  const sock={async sendMessage(chat,content,options){
    seen.push(options.messageId);
    if(seen.length===1)throw Object.assign(Error('retry'),{statusCode:503});
    return {key:{id:options.messageId},message:{conversation:'sent'}};
  }};
  const wire=transport(sock,undefined,async n=>delays.push(n));
  const message=await wire.send('self',{text:'test'});
  assert.equal(seen.length,2);assert.equal(seen[0],seen[1]);assert.deepEqual(delays,[2000]);
  assert.deepEqual(wire.cache.get(message.key.id),{conversation:'sent'});
});
test('outgoing message ID is registered before the own-event callback runs',async()=>{
  let wire;
  const sock={async sendMessage(chat,content,options){
    assert.ok(wire.outgoing.get(options.messageId));
    return {key:{id:options.messageId},message:{conversation:'test'}};
  }};
  wire=transport(sock);await wire.send('self',{text:'test'});
});
test('choice replies queue in order and continue past a failed option',async()=>{
  const choices=new Choices();const events=[];let release,tries=0;
  const blocked=new Promise(resolve=>{release=resolve;});
  choices.add('chat','sender','card',[
    async()=>{events.push('first');if(++tries===1){await blocked;throw Error('offline');}},
    async()=>{events.push('second');}
  ]);
  const ctx={chat:'chat',sender:'sender',quoteId:'card',reply:async text=>events.push(text)};
  const onError=async(error,number)=>events.push(`${number} ${error.message}`);
  const first=choices.run(ctx,'01\n02',onError);
  const retry=choices.run(ctx,'01',onError);
  await Promise.resolve();assert.deepEqual(events,['first']);release();
  assert.deepEqual(await Promise.all([first,retry]),[{ok:false},{ok:true}]);
  assert.deepEqual(events,['first','1 offline','second','first']);
  assert.deepEqual(await choices.run(ctx,'3, 1',onError),{ok:false});
  assert.match(events.at(-1),/Choose numbers/);
});
test('download failures retain the verification cause without leaking raw credentials',()=>{
  const err=failure('Sign in to confirm you’re not a bot. https://secret.invalid/?token=secret');
  assert.equal(err.code,'YOUTUBE_AUTH');assert.match(err.message,/cookies\.txt/);assert.doesNotMatch(err.message,/secret/);
  assert.equal(failure('ERROR: [TikTok] 123: Unexpected response from webpage request').code,'TIKTOK_RESPONSE');
  assert.equal(failure('ERROR: [facebook] 123: No video found. Check if this post is accessible without being logged-in.').code,'FACEBOOK_NO_VIDEO');
});
test('cookie path is supplied as an argument and never read as a command',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'knet-cookie-'));
  const file=path.join(dir,'a file.txt'),previous=process.env.YT_DLP_COOKIES;
  t.after(async()=>{if(previous===undefined)delete process.env.YT_DLP_COOKIES;else process.env.YT_DLP_COOKIES=previous;await fs.rm(dir,{recursive:true,force:true});});
  await fs.writeFile(file,'# Netscape HTTP Cookie File\n');
  process.env.YT_DLP_COOKIES=file;const args=yt.baseArgs();
  assert.equal(args[args.indexOf('--cookies')+1],file);
  for(const url of ['https://www.instagram.com/reel/test/','https://www.tiktok.com/@test/video/123','https://www.facebook.com/reel/123']) {
    assert.ok(!yt.baseArgs(url).includes('--cookies'));
  }
  await fs.writeFile(file,'broken');assert.throws(()=>yt.baseArgs(),/Netscape/);
});
test('song card offers audio, Opus voice and MP3 document with size qualification',()=>{
  const info={title:'A test',duration:60,formats:[{format_id:'140',acodec:'mp4a',vcodec:'none',ext:'m4a'}]};
  const opts=yt.choices(info);
  assert.deepEqual(opts.slice(0,3).map(o=>o.delivery),['audio','ptt','document']);
  const card=yt.details(info,opts);assert.match(card,/about/);assert.match(card.normalize('NFKC'),/MEDIA INFO/);
  assert.match(card,/©/);assert.doesNotMatch(card,/get app:/);
});
test('large video becomes a document and PTT carries its real waveform',()=>{
  const result={file:'/tmp/clip.mp4',ext:'mp4',bytes:65*1024*1024,meta:{duration:60}};
  const doc=uploader.payload({title:'A / test'},{kind:'video',label:'720p'},result,Buffer.from('thumb'));
  assert.ok(doc.document);assert.ok(doc.jpegThumbnail);assert.match(doc.fileName,/KanishkaNet\.mp4$/);
  assert.match(doc.caption.normalize('NFKC'),/📄 DOCUMENT/);
  const inline=uploader.payload({title:'Test'},{kind:'video',label:'720p'},{...result,bytes:1024});
  assert.match(inline.caption.normalize('NFKC'),/🎬 VIDEO/);
  assert.doesNotMatch(doc.fileName,/[\\/:*?"<>|]/);assert.doesNotMatch(doc.caption,/get app:/);
  const voice=uploader.payload({title:'Voice'},{kind:'audio',delivery:'ptt'}, {...result,waveform:new Uint8Array(64)},Buffer.alloc(10));
  assert.equal(voice.ptt,true);assert.equal(voice.waveform.length,64);
});
test('short social share links stay within their platform and use canonical reel URLs',async t=>{
  const request=t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:302,headers:{location:'https://www.facebook.com/reel/123?mibextid=test'}}));
  assert.equal(await yt.resolvePost('fb.watch/test/'),'https://www.facebook.com/reel/123');
  assert.equal(request.mock.calls[0].arguments[1].redirect,'manual');
  request.mock.mockImplementation(async()=>new Response(null,{status:302,headers:{location:'https://other.test/reel/123'}}));
  await assert.rejects(yt.resolvePost('fb.watch/test/'),/public HTTPS link/);
  assert.equal(yt.sourceLink('instagram.com/reel/VideoId/?igsh=test','instagram'),'https://www.instagram.com/reel/VideoId/');
  const args=yt.baseArgs('https://vm.tiktok.com/test/');
  assert.match(args[args.indexOf('--use-extractors')+1],/vm\\\.tiktok/);
});
test('vertical and silent videos remain selectable and compatible downloads take priority',()=>{
  const formats=[
    {format_id:'vertical',width:1080,height:1920,vcodec:'avc1',acodec:'mp4a',ext:'mp4',tbr:200},
    {format_id:'slow',width:1080,height:1920,vcodec:'vp9',acodec:'opus',ext:'webm',tbr:400},
    {format_id:'silent',width:720,height:1280,vcodec:'avc1',acodec:'none',ext:'mp4'}
  ];
  const videos=yt.choices({duration:5,formats}).filter(x=>x.kind==='video');
  assert.deepEqual(videos.map(x=>[x.height,x.format]),[[720,'silent'],[1080,'vertical']]);
});
test('system cards have the app footer and media captions have the clean footer',()=>{
  assert.match(ui.connected({prefix:'.',mode:'private'},10),/Kanishka MD connected/);
  assert.match(ui.connected({prefix:'.',mode:'private'},10),/get app:/);
  assert.equal(ui.footer(ui.footer('test')).match(/©/g).length,1);
});

test('a public video without reported dimensions can still offer a source MP4',()=>{
  const info={formats:[{format_id:'source',ext:'mp4',vcodec:'h264',acodec:'aac',filesize:10000}]};
  const choice=yt.choices(info).find(option=>option.kind==='video');
  assert.equal(choice.format,'source');
  assert.equal(choice.label,'Source MP4');
  assert.equal(choice.height,undefined);
  assert.equal(choice.estimate,10000);
});

test('format selection keeps a smaller stream when a larger one at the same resolution cannot fit',()=>{
  const {maxBytes}=require('../config');
  const info={formats:[
    {format_id:'large',ext:'mp4',width:1280,height:720,vcodec:'h264',acodec:'aac',tbr:2000,filesize:maxBytes+1},
    {format_id:'small',ext:'mp4',width:1280,height:720,vcodec:'h264',acodec:'aac',tbr:1000,filesize:10000}
  ]};
  assert.equal(yt.choices(info).find(option=>option.kind==='video').format,'small');
});
