'use strict';
const crypto=require('node:crypto');
const {UserError,panel}=require('./ui');
const {TimedMap}=require('./replyEngine');
function parsePair(input=''){
  const words=input.trim().split(/\s+/),mode=words.shift()?.toLowerCase();
  if(!mode)return {method:'menu'};
  if(mode==='cancel')return {method:'cancel'};
  if(mode==='qr' && !words.length)return {method:'qr'};
  const number=(mode==='code'?words.join(''):input).replace(/[\s()+-]/g,'');
  if(!/^[1-9]\d{6,14}$/.test(number))throw new UserError('Usage ❯ .pair <international number>, .pair qr or .pair cancel.');
  return {method:'pair',number};
}
function createDeviceLinks({createSession,ttl=180000,renderQR=qr=>require('qrcode').toBuffer(qr,{width:400,margin:3}),cooldown=30000}){
  const pending=new Map(),last=new TimedMap(100,cooldown);
  function finish(row,stop=true){
    if(row.done)return;
    row.done=true;row.linked=!stop;clearTimeout(row.timer);pending.delete(row.owner);
    if(stop)row.stop?.();
  }
  async function begin(ctx,request){
    if(!ctx.isOwner)throw new UserError('Only the bot owner can link a device.');
    if(request.method==='cancel'){
      const row=pending.get(ctx.self);
      if(!row)throw new UserError('No device link is waiting.');
      finish(row);
      return ctx.selfSend({text:panel('DEVICE LINK CANCELLED',[])});
    }
    if(!['pair','qr'].includes(request.method))throw new UserError('Choose a phone pairing code or QR.');
    if(request.method==='pair' && !/^[1-9]\d{6,14}$/.test(request.number||''))throw new UserError('Use an international phone number.');
    if(pending.has(ctx.self))throw new UserError('A device link is already waiting. Use .pair cancel before starting another.');
    if(last.get(ctx.self))throw new UserError('Wait 30 seconds between device-link requests.');
    last.set(ctx.self,true);
    const send=ctx.selfSend,owner=ctx.self;
    const row={owner,done:false,stop:null,tail:Promise.resolve(),challenge:'',generation:0};
    pending.set(owner,row);
    const fail=async()=>{
      if(row.done)return;
      finish(row);
      await send({text:panel('DEVICE LINK EXPIRED',[['Status','Run .pair again to request a new code or QR.']])}).catch(()=>{});
    };
    row.timer=setTimeout(()=>{void fail();},ttl);row.timer.unref();
    const onState=event=>{
      if(row.done)return;
      const generation=++row.generation;
      row.tail=row.tail.then(async()=>{
        if(row.done)return;
        if(event.status==='connected'){
          finish(row,false);
          await send({text:panel('DEVICE LINKED',[['Status','Connected successfully']],'The linked account receives its own main banner.')});
          return;
        }
        if(['error','closed','expired'].includes(event.status))return fail();
        if(event.status==='pair' && event.code && row.challenge!==event.code){
          row.challenge=event.code;
          await send({text:panel('DEVICE PAIRING CODE',[['Number',request.number],['Code',String(event.code).match(/.{1,4}/g).join('-')]],
            'On that phone open WhatsApp → Linked devices → Link a device → Link with phone number. Enter this code before it expires.')});
        }
        if(event.status==='qr' && event.qr && row.challenge!==event.qr){
          const image=await renderQR(event.qr);
          if(row.done || row.generation!==generation)return;
          row.challenge=event.qr;
          await send({image,caption:panel('LINK WITH QR',[],
            'Open WhatsApp → Linked devices → Link a device. Scan this QR before it expires.')});
        }
      }).catch(()=>{void fail();});
    };
    try{
      row.stop=await createSession({id:crypto.randomBytes(16).toString('hex'),method:request.method,number:request.number,onState});
      if(row.done && !row.linked)row.stop?.();
    }catch(error){
      finish(row);
      throw error instanceof UserError?error:new UserError('The server could not start a device link. Check .sessions and the host session limit.');
    }
  }
  function close(){for(const row of pending.values())finish(row);}
  return {begin,close,pending};
}
module.exports={parsePair,createDeviceLinks};
