'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),media=require('../utils/ytdlp'),uploader=require('../utils/uploader');
const {downloadSelected}=require('../plugins/media');
const {UserError}=require('../utils/ui');
const url='https://www.youtube.com/watch?v=jNQXAC9IVRw';
const ctx={self:'delivery-test',sender:'owner'};
test('changed YouTube audio format is refreshed once and keeps document delivery',async t=>{
 let directory;
 const option={kind:'audio',delivery:'document',format:'old',rate:128,label:'Document MP3'};
 const download=t.mock.method(media,'download',async(_url,choice,dir)=>{
  directory=dir;
  if(choice.format==='old')throw new UserError('Changed','FORMAT_CHANGED');
  assert.equal(choice.format,'new');return {file:dir+'/media.mp3',bytes:1,ext:'mp3'};
 });
 t.mock.method(media,'inspect',async()=>({title:'Fresh title',duration:1,formats:[{format_id:'new',acodec:'aac',vcodec:'none'}]}));
 t.mock.method(uploader,'thumbnail',async()=>Buffer.from('cover'));
 const uploaded=t.mock.method(uploader,'upload',async(_ctx,_file,choice,info)=>{
  assert.equal(choice.delivery,'document');assert.equal(info.title,'Fresh title');
 });
 await downloadSelected(ctx,url,option,{title:'Old'},undefined);
 assert.equal(download.mock.callCount(),2);assert.equal(uploaded.mock.callCount(),1);
 assert.equal(fs.existsSync(directory),false);
});
test('changed video formats never silently lower the requested resolution',async t=>{
 const option={kind:'video',height:720,delivery:'video',format:'old'};
 const download=t.mock.method(media,'download',async()=>{throw new UserError('Changed','FORMAT_CHANGED');});
 t.mock.method(media,'inspect',async()=>({duration:1,formats:[{format_id:'360',height:360,width:640,vcodec:'avc1',acodec:'aac',ext:'mp4'}]}));
 const uploaded=t.mock.method(uploader,'upload',async()=>{throw Error('Unexpected upload');});
 await assert.rejects(downloadSelected(ctx,url,option,{}),/quality is no longer available/);
 assert.equal(download.mock.callCount(),1);assert.equal(uploaded.mock.callCount(),0);
});
test('YouTube authentication failures are preserved without repeating downloads',async t=>{
 const download=t.mock.method(media,'download',async()=>{throw new UserError('Verification needed','YOUTUBE_AUTH');});
 const inspect=t.mock.method(media,'inspect',async()=>{throw Error('Unexpected inspection');});
 await assert.rejects(downloadSelected(ctx,url,{kind:'audio'},{}),e=>e.code==='YOUTUBE_AUTH');
 assert.equal(download.mock.callCount(),1);assert.equal(inspect.mock.callCount(),0);
});
test('yt-dlp is configured with the selected YouTube JavaScript runtime',()=>{
 const args=media.baseArgs(undefined,{cookies:false});
 assert.equal(args[args.indexOf('--js-runtimes')+1],'node:'+media.jsRuntime);
});
