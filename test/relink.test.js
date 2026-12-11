const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {canRelink,labels}=require('../index');
test('relink only one logged-out interactive owner',()=>{
  assert.equal(canRelink(401,false,true,true,false),true);
  for(const args of [[401,true,true,true,false],[401,false,false,true,false],[401,false,true,false,false],[401,false,true,true,true],[403,false,true,true,false],[440,false,true,true,false]])
    assert.equal(canRelink(...args),false);
});
test('restart skips stale owner even after interrupted QR',t=>{
  const base=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'relink-'));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const old=path.join(base,'owner_main');
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old,'creds.json'),'{"registered":true}');
  fs.writeFileSync(path.join(old,'.logged-out'),'401');
  const [next]=labels(base,{});
  assert.match(next,/^owner_[a-f0-9]{16}$/);
  fs.mkdirSync(path.join(base,next));
  fs.writeFileSync(path.join(base,next,'creds.json'),'{"registered":true}');
  assert.deepEqual(labels(base,{}),[next]);
  assert.ok(fs.existsSync(path.join(old,'creds.json')));
});
