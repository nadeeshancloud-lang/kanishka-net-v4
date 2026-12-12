'use strict';
const {parts,ordinary,jid,direct}=require('./messages');
const {panel,UserError}=require('./ui');
const {job}=require('./jobs');
const {inputFile}=require('./attachments');
const fs=require('node:fs/promises');
const LIMIT=2*1024*1024,TTL=60*60_000,MEDIA_LIMIT=25*1024*1024;
function stamp(value){
  const seconds=Number(value?.toNumber?.()??value);
  const ms=Number.isFinite(seconds)&&seconds>0?seconds*1000:Date.now();
  return new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Colombo',dateStyle:'short',timeStyle:'medium'}).format(new Date(ms))+' (LK)';
}
function archive(sock,settings,send,now=Date.now){
  const rows=new Map(),pending=new Set();let bytes=0;
  const keyOf=key=>jid(key.remoteJid)+'/'+key.id;
  function remove(key){const row=rows.get(key);if(row){bytes-=row.bytes;rows.delete(key);}return row;}
  function prune(){
    for(const [key,row] of rows)if(row.until<=now())remove(key);
    while(rows.size>300||bytes>LIMIT)remove(rows.keys().next().value);
  }
  function observe(msg){
    if(!settings.value.antiDelete){rows.clear();bytes=0;return;}
    const key=msg?.key,raw=parts(msg?.message),chat=jid(key?.remoteJid);
    if(!key?.id||!chat||(!direct(chat)&&!chat.endsWith('@g.us'))||raw.protected||raw.body.protocolMessage||raw.body.reactionMessage)return;
    const attachment=ordinary(raw);
    if(!raw.text&&!attachment)return;
    let size;try{size=Buffer.byteLength(JSON.stringify(msg.message));}catch{return;}
    if(size>64*1024)return;
    const id=keyOf(key);remove(id);
    rows.set(id,{id:key.id,chats:[chat,jid(key.remoteJidAlt)].filter(Boolean),bytes:size,until:now()+TTL,chat,displayChat:chat.endsWith('@g.us')?chat:jid(key.remoteJidAlt)||chat,
      sender:jid(key.fromMe?sock.user?.id:key.participantAlt||key.participant||key.remoteJidAlt||key.remoteJid),
      text:raw.text.slice(0,10000),attachment,sentAt:stamp(msg.messageTimestamp)});
    bytes+=size;prune();
  }
  async function recover(key){
    if(!settings.value.antiDelete)return;
    prune();
    let id=keyOf(key),row=rows.get(id);
    if(!row){
      const chats=[jid(key.remoteJid),jid(key.remoteJidAlt)].filter(Boolean);
      const match=[...rows].find(([,item])=>item.id===key.id && item.chats.some(chat=>chats.includes(chat)));
      if(match)[id,row]=match;
    }
    const self=jid(sock.user?.id);
    if(!row||pending.has(id)||!self)return;
    pending.add(id);
    try{
      const body=panel('🗑️ DELETED MESSAGE',[
        ['Chat',row.displayChat],['Sender',row.sender],['Sent',row.sentAt],['Deleted',stamp(now()/1000)]
      ],row.text||'Regular media attachment',true);
      await send(self,{text:body});
      remove(id);
      if(row.attachment){
        try{
          const n=Number(row.attachment.node.fileLength);
          if(!Number.isFinite(n)||n<=0||n>MEDIA_LIMIT)throw new UserError('Recovery media limit is 25 MiB.');
          await job({self,sender:'archive'},async dir=>{
            const file=await inputFile(row.attachment,dir);
            if((await fs.stat(file)).size>MEDIA_LIMIT)throw new UserError('Recovery media is too large.');
            const kind=row.attachment.type;
            await send(self,{[kind]:{url:file},...(kind==='audio'?{mimetype:row.attachment.node.mimetype||'audio/mpeg'}:kind==='sticker'?{}:
              kind==='document'?{mimetype:row.attachment.node.mimetype||'application/octet-stream',fileName:String(row.attachment.node.fileName||'Recovered file').replace(/[\\/:*?"<>|\u0000-\u001f]/g,' ').slice(0,100),caption:body}:{caption:body})});
          });
        }catch{
          await send(self,{text:'The deleted message details were recovered. Its media is unavailable, over 25 MiB, or the media queue is busy.'});
        }
      }
    }finally{pending.delete(id);}
  }
  return {observe,recover,get size(){return rows.size;},get bytes(){return bytes;}};
}
module.exports={archive,stamp};
