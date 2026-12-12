'use strict';
const {parts,direct,jid}=require('./messages');
const controllers=new WeakMap();

function initPresence(sock,settings){
  controllers.get(sock)?.stop();
  let open=false,heartbeat,offlineTimer;
  const active=new Map(),cooldowns=new Map();
  const safe=async(state,chat)=>{
    if(!open)return;
    try{await sock.sendPresenceUpdate(state,chat);}catch{}
  };
  function clearIndicators(){
    for(const [chat,timer] of active){
      clearTimeout(timer);
      void safe('paused',chat);
    }
    active.clear();
  }
  function apply(){
    clearInterval(heartbeat);
    heartbeat=undefined;
    const s=settings.value;
    clearIndicators();
    if(!open)return;
    if(s.alwaysOnline){
      void safe('available');
      heartbeat=setInterval(()=>{void safe('available');},40000);
      heartbeat.unref();
    }else if(s.alwaysOffline)void safe('unavailable');
  }
  function incoming(msg){
    const s=settings.value,key=msg?.key,chat=jid(key?.remoteJid);
    if(!open || key?.fromMe || s.alwaysOffline || (!s.autoTyping&&!s.autoRecording))return;
    const group=chat.endsWith('@g.us');
    if(!group&&!direct(chat))return;
    if((s.presenceScope==='dm'&&group)||(s.presenceScope==='group'&&!group))return;
    const raw=parts(msg.message);
    if(raw.protected||(!raw.text&&!['image','video','audio','document','sticker','contact','location'].some(k=>raw.body[k+'Message'])))return;
    const now=Date.now();
    for(const [id,until] of cooldowns)if(until<=now)cooldowns.delete(id);
    if(active.has(chat)||cooldowns.has(chat)||active.size>=200)return;
    if(cooldowns.size>=200)cooldowns.delete(cooldowns.keys().next().value);
    cooldowns.set(chat,now+8000);
    void safe(s.autoRecording?'recording':'composing',chat);
    const timer=setTimeout(()=>{
      active.delete(chat);
      void safe('paused',chat);
    },2500+Math.floor(Math.random()*2501));
    timer.unref();
    active.set(chat,timer);
  }
  function afterSend(){
    if(!open||!settings.value.alwaysOffline)return;
    clearTimeout(offlineTimer);
    offlineTimer=setTimeout(()=>{void safe('unavailable');},1500);
    offlineTimer.unref();
  }
  function stop(){
    open=false;
    clearInterval(heartbeat);
    clearTimeout(offlineTimer);
    for(const timer of active.values())clearTimeout(timer);
    active.clear();
    cooldowns.clear();
  }
  const controller={apply,incoming,afterSend,stop,connected(){open=true;apply();}};
  controllers.set(sock,controller);
  return controller;
}
function handleIncomingPresence(sock,msg){controllers.get(sock)?.incoming(msg);}
function applyPresenceMode(sock){controllers.get(sock)?.apply();}
function stopPresenceTimers(sock){controllers.get(sock)?.stop();}
function afterSend(sock){controllers.get(sock)?.afterSend();}
module.exports={initPresence,handleIncomingPresence,applyPresenceMode,stopPresenceTimers,afterSend};
