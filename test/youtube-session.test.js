'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {withYouTubeAuth}=require('../utils/youtubeAuth');
const url='https://www.youtube.com/watch?v=jNQXAC9IVRw';
const jar=value=>'# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\t'+value+'\n';
function files(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yt-session-')),file=path.join(dir,'cookies.txt');
 fs.writeFileSync(file,jar('original'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 return {dir,file};
}
test('successful YouTube request retains refreshed cookies for the next job',async t=>{
 const {dir,file}=files(t);
 assert.equal(await withYouTubeAuth(url,dir,async auth=>{fs.writeFileSync(auth.cookieFile,jar('refreshed'));return 'downloaded';},file),'downloaded');
 assert.equal(fs.readFileSync(file,'utf8'),jar('refreshed'));
});
test('a fresh import during a download wins over the older job',async t=>{
 const {dir,file}=files(t);
 await withYouTubeAuth(url,dir,async auth=>{fs.writeFileSync(auth.cookieFile,jar('stale'));fs.writeFileSync(file,jar('new-import'));},file);
 assert.equal(fs.readFileSync(file,'utf8'),jar('new-import'));
});
test('failed authentication never replaces the original cookie jar',async t=>{
 const {dir,file}=files(t);
 await withYouTubeAuth(url,dir,async auth=>{if(auth.cookieFile){fs.writeFileSync(auth.cookieFile,jar('rejected'));throw Object.assign(Error(),{code:'YOUTUBE_AUTH'});}return 'public';},file);
 assert.equal(fs.readFileSync(file,'utf8'),jar('original'));
});
test('persistence contention does not break a successful download',async t=>{
 const {dir,file}=files(t);
 fs.writeFileSync(file+'.refresh.lock','busy');
 assert.equal(await withYouTubeAuth(url,dir,async auth=>{fs.writeFileSync(auth.cookieFile,jar('refresh'));return 'ok';},file),'ok');
 assert.equal(fs.readFileSync(file,'utf8'),jar('original'));
 assert.equal(fs.readFileSync(file+'.refresh.lock','utf8'),'busy');
});

test('an abandoned refresh lock can recover after a process interruption',async t=>{
 const {dir,file}=files(t),lock=file+'.refresh.lock';
 fs.writeFileSync(lock,'old');
 const before=new Date(Date.now()-300000);fs.utimesSync(lock,before,before);
 await withYouTubeAuth(url,dir,async auth=>{fs.writeFileSync(auth.cookieFile,jar('new-session'));},file);
 assert.equal(fs.readFileSync(file,'utf8'),jar('new-session'));
 assert.equal(fs.existsSync(lock),false);
});
