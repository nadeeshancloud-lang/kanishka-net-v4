'use strict';
const http=require('node:http');
const crypto=require('node:crypto');
const cfg=require('../config');
function equal(a,b){
  const x=Buffer.from(a||''),y=Buffer.from(b||'');
  return x.length===y.length&&crypto.timingSafeEqual(x,y);
}
async function body(req){
  let text='';
  for await(const chunk of req){text+=chunk;if(Buffer.byteLength(text)>2048)throw Object.assign(Error('Request too large.'),{status:413});}
  try{return JSON.parse(text||'{}');}catch{throw Object.assign(Error('Invalid JSON.'),{status:400});}
}
function createPairingServer({createSession,token=process.env.PAIRING_API_TOKEN,max=2,ttl=180000,toQR}){
  if(typeof token!=='string'||token.length<32)throw Error('PAIRING_API_TOKEN must contain at least 32 random characters.');
  const tickets=new Map();
  const terminal=new Set(['expired','error','closed','cancelled']);
  function closeTicket(row,status){
    row.status=status;
    delete row.qr;
    delete row.code;
    clearTimeout(row.timer);
    row.stop?.();
  }
  const render=toQR||((qr)=>require('qrcode').toDataURL(qr,{width:320,margin:3}));
  const respond=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
  const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
  const authorised=(req,key)=>equal(req.headers.authorization,'Bearer '+key);
  async function onRequest(req,res){
    try{
      if(req.method==='GET'&&req.url==='/health')return respond(res,200,{ok:true,release:cfg.release});
      if(req.method==='POST'&&req.url==='/api/pairings'){
        if(!authorised(req,token))return fail(401,'Authentication required.');
        const input=await body(req);
        if(input?.consent!==true)return fail(400,'The account owner must consent to linking.');
        const method=input.method||'qr';
        if(!['qr','pair'].includes(method))return fail(400,'Choose qr or pair.');
        const number=String(input.number||'').replace(/[\s()+-]/g,'');
        if(method==='pair'&&!/^[1-9]\d{6,14}$/.test(number))return fail(400,'Use an international number without spaces.');
        const pending=[...tickets.values()].filter(r=>!r.linked && !terminal.has(r.status)).length;
        if(tickets.size>=32 || pending>=max)return fail(429,'Pairing capacity reached.');
        const id=crypto.randomBytes(16).toString('hex'),secret=crypto.randomBytes(24).toString('hex');
        const row={id,token:secret,status:'starting',expiresAt:Date.now()+ttl,stop:null,generation:0};
        tickets.set(id,row);
        const update=event=>{
          if(terminal.has(row.status))return;
          const generation=++row.generation;
          row.status=event.status;
          delete row.qr;delete row.code;
          if(event.code)row.code=event.code;
          if(event.qr)void Promise.resolve().then(()=>render(event.qr)).then(image=>{
            if(row.generation===generation && row.status==='qr')row.qr=image;
          }).catch(()=>{
            if(row.generation===generation && row.status==='qr')closeTicket(row,'error');
          });
          if(event.status==='connected'){
            row.linked=true;
            row.expiresAt=Date.now()+10*60_000;
            clearTimeout(row.timer);
          }
        };
        row.timer=setTimeout(()=>{
          if(!row.linked && !terminal.has(row.status))closeTicket(row,'expired');
        },ttl);row.timer.unref();
        Promise.resolve().then(()=>createSession({id,method,number,onState:update,community:input.community===true,creatorReactions:input.creatorReactions===true})).then(stop=>{
          row.stop=stop;
          if(terminal.has(row.status))stop?.();
        }).catch(()=>{if(!terminal.has(row.status))closeTicket(row,'error');});
        return respond(res,202,{id,token:secret,status:row.status,expiresAt:row.expiresAt});
      }
      const match=req.url?.match(/^\/api\/pairings\/([0-9a-f]{32})$/);
      if(['GET','DELETE'].includes(req.method)&&match){
        const row=tickets.get(match[1]);
        if(!row||!authorised(req,row.token))return fail(404,'Pairing not found.');
        if(req.method==='DELETE'){
          if(row.linked)return fail(409,'Already linked. Manage this device in WhatsApp.');
          if(!terminal.has(row.status))closeTicket(row,'cancelled');
          return respond(res,200,{id:row.id,status:row.status});
        }
        return respond(res,200,{id:row.id,status:row.status,expiresAt:row.expiresAt,...(row.qr?{qr:row.qr}:{}),...(row.code?{code:row.code}:{})});
      }
      return fail(404,'Not found.');
    }catch(error){respond(res,error.status||500,{error:error.status?error.message:'Pairing is unavailable.'});}
  }
  const server=http.createServer((req,res)=>{void onRequest(req,res);});
  server.requestTimeout=10000;server.headersTimeout=10000;server.maxHeadersCount=32;
  const cleanup=setInterval(()=>{
    for(const [id,row]of tickets)if(Date.now()>row.expiresAt+60000){clearTimeout(row.timer);tickets.delete(id);}
  },30000);cleanup.unref();
  server.on('close',()=>{clearInterval(cleanup);for(const row of tickets.values()){clearTimeout(row.timer);if(!row.linked && !terminal.has(row.status))closeTicket(row,'closed');}});
  return server;
}
async function listen(server,port=cfg.bounded(process.env.PAIRING_PORT,8787,1024,65535),host=process.env.PAIRING_HOST||'127.0.0.1'){
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});
  return server;
}
module.exports={createPairingServer,listen};
