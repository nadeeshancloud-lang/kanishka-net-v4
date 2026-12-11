'use strict';
// Run this web backend on the bot VPS. Keep its admin API token on the server.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
if(fs.existsSync(path.join(root,'.env')))process.loadEnvFile(path.join(root,'.env'));
const token=process.env.PAIRING_API_TOKEN,backend=process.env.PAIRING_BACKEND||'http://127.0.0.1:8787';
if(!token||token.length<32)throw Error('Set PAIRING_API_TOKEN in the private .env first.');
const limits=new Map();
function send(res,status,data){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
async function handle(req,res){
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if(req.method==='GET'&&(req.url==='/'||req.url==='/pair.js')){
    res.setHeader('Content-Type',req.url==='/'?'text/html; charset=utf-8':'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control','no-store');return fs.createReadStream(path.join(root,'web',req.url==='/'?'pair.html':'pair.js')).pipe(res);
  }
  const creation=req.method==='POST'&&req.url==='/connect';
  const ticket=['GET','DELETE'].includes(req.method)&&/^\/connect\/[0-9a-f]{32}$/.test(req.url||'');
  if(!creation&&!ticket)return send(res,404,{error:'Not found.'});
  if((creation||req.method==='DELETE') && req.headers.origin && new URL(req.headers.origin).host!==req.headers.host)
    return send(res,403,{error:'Origin not allowed.'});
  let body;
  if(creation){
    if(!req.headers['content-type']?.startsWith('application/json'))return send(res,415,{error:'Use JSON.'});
    const ip=req.socket.remoteAddress,now=Date.now(),rate=limits.get(ip);
    if(rate&&now<rate.until&&rate.count>=4)return send(res,429,{error:'Wait a minute before trying again.'});
    if(limits.size>1000)for(const [key,value]of limits)if(value.until<=now)limits.delete(key);
    if(limits.size>1000&&!rate)return send(res,429,{error:'Try again later.'});
    limits.set(ip,rate&&rate.until>now?{...rate,count:rate.count+1}:{count:1,until:now+60000});
    body='';for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>2048)return send(res,413,{error:'Request too large.'});}
  }
  const auth=creation?'Bearer '+token:req.headers.authorization||'';
  const response=await fetch(backend+req.url.replace(/^\/connect/,'/api/pairings'),{method:req.method,
    headers:{Authorization:auth,'Content-Type':'application/json'},...(creation?{body}:{}),signal:AbortSignal.timeout(12000),redirect:'error'});
  const data=await response.json();send(res,response.status,data);
}
const server=http.createServer((req,res)=>{handle(req,res).catch(()=>send(res,502,{error:'The connection service is unavailable.'}));});
server.requestTimeout=15000;server.headersTimeout=15000;
server.listen(Number(process.env.WEB_PORT)||3000,process.env.WEB_HOST||'127.0.0.1',()=>console.log('Kanishka QR website is listening on the configured address.'));
