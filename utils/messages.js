'use strict';
function jid(value) { return typeof value === 'string' ? value.replace(/:\d+(?=@)/,'') : ''; }
function direct(value) { return /@(s\.whatsapp\.net|lid)$/.test(value || ''); }
function parts(message) {
  let body = message || {}, temporary = false;
  for (let i=0;i<6;i++) {
    if (Object.keys(body).some(k=>/^viewOnceMessage/.test(k))) return {body:{},protected:true,text:'',context:{}};
    if (body.ephemeralMessage) { temporary = true; body = body.ephemeralMessage.message || {}; }
    else if (body.documentWithCaptionMessage) body = body.documentWithCaptionMessage.message || {};
    else break;
  }
  const node = body.extendedTextMessage || body.imageMessage || body.videoMessage || body.audioMessage || body.stickerMessage || body.documentMessage || {};
  if (node.viewOnce) return {body:{},protected:true,text:'',context:{}};
  return {body,protected:temporary || Number(node.contextInfo?.expiration)>0,
    text: String(body.conversation || node.text || node.caption || '').trim(),context:node.contextInfo || {}};
}
function ordinary(part) {
  if (!part || part.protected) return;
  for (const type of ['image','video','audio','sticker','document']) {
    const node = part.body[type+'Message'];
    if (node && !node.viewOnce) return {type,node};
  }
}
function identity(sock,msg,{allowConfiguredOwner=true}={}) {
  const key = msg.key, me = jid(sock.user?.id), myLid = jid(sock.user?.lid);
  const chat = jid(key.remoteJid), group = chat.endsWith('@g.us');
  const ids = key.fromMe ? [me,myLid] : group ? [key.participant,key.participantAlt] : [key.remoteJid,key.remoteJidAlt];
  const actor = [...new Set(ids.map(jid).filter(direct))];
  const ownerNumber = allowConfiguredOwner ? process.env.OWNER_NUMBER?.trim() : undefined;
  const configured = /^\+?[1-9]\d{6,14}$/.test(ownerNumber || '') ? ownerNumber.replace('+','')+'@s.whatsapp.net' : '';
  return {chat,group,self:me,myIds:[me,myLid].filter(Boolean),sender:actor[0],actor,
    isOwner:Boolean(key.fromMe || actor.some(id=>id===me || id===myLid || (configured && id===configured)))};
}
function admin(meta, ids) {
  return meta.participants.some(p => (p.admin || p.isAdmin || p.isSuperAdmin) && [p.id,p.lid,p.jid,p.phoneNumber].map(jid).some(v=>v && ids.includes(v)));
}
function allowMode(mode,ctx) {
  return ctx.isOwner || mode==='public' || (mode==='groups' && ctx.group) || (mode==='inbox' && !ctx.group);
}
function cmd(names,desc,run,access='any') { return {names:names.split(' '),desc,run,access}; }
module.exports = {jid,direct,parts,ordinary,identity,admin,allowMode,cmd};
