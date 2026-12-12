'use strict';
const crypto=require('node:crypto');
const {setTimeout:wait}=require('node:timers/promises');
const {TimedMap}=require('./replyEngine');
function messageId() { return '3EB0'+crypto.randomBytes(12).toString('hex').toUpperCase(); }
function transient(error) {
  const status=error?.output?.statusCode || error?.statusCode || error?.response?.status;
  return [408,429,500,502,503,504].includes(Number(status)) || ['ECONNRESET','ETIMEDOUT','EPIPE'].includes(error?.code);
}
function transport(sock,cache=new TimedMap(500,20*60_000),sleep=wait) {
  const outgoing=new TimedMap(1000,20*60_000);
  async function send(chat,payload,options={}) {
    const id=options.messageId || messageId();
    // Mark before relay to ignore our own event even when it races the returned promise.
    outgoing.set(id,true);
    const opts={mediaUploadTimeoutMs:30*60_000,...options,messageId:id};
    for(let attempt=0;attempt<2;attempt++) {
      try {
        const sent=await sock.sendMessage(chat,payload,opts);
        if(!sent?.key?.id)throw Error('WhatsApp did not return a message ID.');
        outgoing.set(sent.key.id,true);
        if(sent.message)cache.set(sent.key.id,sent.message);
        require('./presenceEngine').afterSend(sock);
        return sent;
      } catch(error) {
        if(attempt || !transient(error))throw error;
        await sleep(2000);
      }
    }
  }
  return {send,cache,outgoing};
}
module.exports={messageId,transient,transport};
