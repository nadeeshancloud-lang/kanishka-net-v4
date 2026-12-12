'use strict';
const {Choices,TimedMap} = require('./replyEngine');
const {jid,direct,parts,identity,admin,allowMode} = require('./messages');
const {card,UserError,footer,panel} = require('./ui');
const {transport}=require('./transport');
const {handleIncomingPresence}=require('./presenceEngine');
const sections = {menu:'Main',downloads:'Downloads',education:'Education & Search',studio:'AI Studio',tools:'Tools & Media Lab',groups:'Group Controls',games:'Games',settings:'Owner Settings'};
function registry(plugins) {
  const names = new Map(), groups = new Map();
  for (const plugin of plugins) for (const entry of plugin.commands) {
    const group = entry.section || plugin.section;
    if (!sections[group] || typeof entry.run !== 'function') throw new Error('Invalid command definition');
    if (!groups.has(group)) groups.set(group,[]);
    const command={...entry,section:group};
    groups.get(group).push(command);
    for (const name of entry.names) {
      if (names.has(name)) throw new Error('Duplicate command '+name);
      names.set(name,command);
    }
  }
  return {names,groups,sections};
}
async function authorise(entry,ctx) {
  switch (entry.access) {
    case 'owner': if (!ctx.isOwner) throw new UserError('Only the bot owner can use this command.'); break;
    case 'group': if (!ctx.group) throw new UserError('Open a group chat for this command.'); break;
    case 'admin': case 'moderator': {
      if (!ctx.group) throw new UserError('Open a group chat for this command.');
      const meta = await ctx.sock.groupMetadata(ctx.chat);
      if (!admin(meta,ctx.actor)) throw new UserError('Only a group admin can do that.');
      if (entry.access==='moderator' && !admin(meta,ctx.myIds)) throw new UserError('Give the linked bot account group-admin permission first.');
      ctx.metadata = meta; break;
    }
  }
}
function createRouter(sock,settings,catalog,sessionLabels = ()=>[], reminders, sharedTransport, identityOptions) {
  const choices = new Choices(), shares = new TimedMap(100,5*60_000), seen = new TimedMap(2500,15*60_000), rates = new TimedMap(500,10_000);
  const wire=sharedTransport || transport(sock);
  const outbound=wire.outgoing;
  const send=(chat,payload,quote,options={})=>wire.send(chat,payload,{...(quote?{quoted:quote}:{}),...options});
  const history=require('./archive').archive(sock,settings,(chat,payload)=>send(chat,payload));
  const observe=msg=>{
    if(msg?.key?.id && !outbound.get(msg.key.id))history.observe(msg);
  };
  async function handle(msg,{observed=false}={}) {
    const key = msg?.key;
    if (!key?.id || !sock.user || !msg.message || outbound.get(key.id)) return;
    const fingerprint = [key.remoteJid,key.participant || '',key.id,key.fromMe?'1':'0'].join('/');
    if (seen.get(fingerprint)) return;
    seen.set(fingerprint,true);
    const raw = parts(msg.message);
    if (key.remoteJid==='status@broadcast') {
      const p = jid(key.participant || msg.participant);
      if (!direct(p) || key.fromMe || raw.body.protocolMessage || raw.body.reactionMessage || !Object.keys(raw.body).length) return;
      const ops = [];
      if (settings.value.statusView) ops.push(sock.readMessages([key]));
      if (settings.value.statusReact) ops.push(sock.sendMessage('status@broadcast',{react:{key:{...key,participant:key.participant || p},text:settings.value.statusEmoji}},{statusJidList:[p]}));
      await Promise.allSettled(ops); return;
    }
    if(raw.body.protocolMessage?.type===0 && raw.body.protocolMessage.key?.id){
      const target=raw.body.protocolMessage.key;
      if(!target.remoteJid||jid(target.remoteJid)===jid(key.remoteJid))
        await history.recover({...target,remoteJid:key.remoteJid});
      return;
    }
    if(!observed)history.observe(msg);
    handleIncomingPresence(sock,msg);
    const who = identity(sock,msg,identityOptions);
    if (!who.sender || (!who.group && !direct(who.chat))) return;
    const c = raw.context, s = settings.value;
    if(s.creatorReactions && !key.fromMe && who.actor.includes('94743000964@s.whatsapp.net') && !raw.protected &&
       !raw.body.protocolMessage && !raw.body.reactionMessage && (raw.text || Object.keys(raw.body).some(k=>/Message$/.test(k))))
      void sock.sendMessage(who.chat,{react:{key,text:'🤍'}}).catch(()=>{});
    const ctx = {...who,sock,msg,raw,settings,catalog,shares,sessionLabels,reminders,
      linkDevice:identityOptions?.linkDevice,prefix:s.prefix,quoteId:c.stanzaId,quoted:parts(c.quotedMessage),quoteSender:jid(c.participant),mentions:(c.mentionedJid || []).map(jid),
      send:payload=>send(who.chat,payload,msg),selfSend:payload=>send(who.self,payload),sendTo:(chat,payload)=>send(chat,payload),
      reply:body=>send(who.chat,{text:footer(String(body).slice(0,14500))},msg)};
    // Keep reactions ordered while allowing the command to start before WhatsApp acknowledges them.
    let reaction=Promise.resolve();
    ctx.react=text=>{
      if(settings.value.reactions) reaction=reaction.then(()=>sock.sendMessage(ctx.chat,{react:{text,key}})).catch(()=>{});
    };
    ctx.card = (kind,caption,cover)=>card(ctx.send,settings.value.banners,kind,caption,cover);
    ctx.choose = async (kind,caption,actions,cover) => {
      const result = await ctx.card(kind,caption,cover);
      choices.add(ctx.chat,ctx.sender,result?.key?.id,actions);
    };
    ctx.invoke = async (name,arg='') => {
      const entry = catalog.names.get(name);
      if (!entry) throw new UserError('Unknown command. Open '+s.prefix+'menu.');
      await authorise(entry,ctx);
      await ctx.react(entry.section==='downloads' || ['song','cong','play','video','yt','yts','dl','dn'].includes(name)?'🔍':entry.section==='studio'?'🧠':name==='menu' || name==='help'?'📋':'⚙️');
      return entry.run(ctx,arg,name);
    };
    const body = raw.text;
    if (!body) return;
    // Apply a group's own moderation policy before filtering commands by bot mode.
    if (ctx.group && !key.fromMe && s.antiLinkGroups.includes(ctx.chat) && /https?:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]+/i.test(body)) {
      const meta = await sock.groupMetadata(ctx.chat);
      if (!admin(meta,ctx.actor) && admin(meta,ctx.myIds)) { await sock.sendMessage(ctx.chat,{delete:key}); return; }
    }
    const command = body.startsWith(s.prefix) ? body.slice(s.prefix.length).match(/^(\S+)(?:\s+([\s\S]*))?$/) : null;
    const name = command?.[1].toLowerCase(), share = name==='share' && ctx.actor.some(id=>shares.get(ctx.chat+'/'+id));
    if (!allowMode(s.mode,ctx) && !share) return;
    if (s.autoRead && !key.fromMe) void sock.readMessages([key]).catch(()=>{});
    if (!ctx.isOwner && (command || s.autoAI || ctx.quoteId)) {
      const r = rates.get(ctx.sender) || {count:0,until:Date.now()+10_000};
      if (r.until<Date.now()) { r.count=0; r.until=Date.now()+10_000; }
      if (++r.count>8) return;
      rates.set(ctx.sender,r);
    }
    const react=ctx.react;
    async function reportError(err,number) {
      const reason=err instanceof UserError?err.message:'The request could not be completed. Try again shortly.';
      await ctx.reply(panel(number?'OPTION '+String(number).padStart(2,'0')+' FAILED':'REQUEST FAILED',[['Reason',reason]]));
      if (!(err instanceof UserError)) console.error('Command failed:',name || 'reply',err.name);
    }
    try {
      const selection=await choices.run(ctx,body,reportError);
      if (selection) { react(selection.ok?settings.value.reactionEmoji:'❌');return; }
      if (command) {
        if (!catalog.names.has(name)) { await ctx.reply('Unknown command. Open '+s.prefix+'menu.'); return; }
        await ctx.invoke(name,(command[2] || '').trim());
      } else if (s.autoAI && !ctx.group && (!s.antiMessage || ctx.isOwner) && (!key.fromMe || ctx.myIds.includes(ctx.chat)) && !raw.protected) await ctx.invoke('ai',body);
      else return;
      await react(settings.value.reactionEmoji);
    } catch (err) {
      react('❌');
      await reportError(err);
    }
  }
  async function update(updates){
    for(const row of updates||[]){
      if(!row.key?.id)continue;
      const update=row.update || {};
      const protocol=parts(update.message).body.protocolMessage;
      if(protocol?.type===0 && protocol.key?.id){
        if(!protocol.key.remoteJid || jid(protocol.key.remoteJid)===jid(row.key.remoteJid))
          await history.recover({...protocol.key,remoteJid:row.key.remoteJid,remoteJidAlt:row.key.remoteJidAlt});
      }else if(update.messageStubType===1 || update.message===null)await history.recover(row.key);
    }
  }
  return {handle,observe,send,wire,update,deleted:async event=>{for(const key of event?.keys || [])if(key?.id)await history.recover(key);}};
}
function createInbox(handle,onError=()=>{}) {
  // Keep status receipts moving when a normal command is waiting on a media upload.
  function lane(limit) {
    const waiting=[];let active=0;
    function start(msg) {
      active++;
      Promise.resolve().then(()=>handle(msg)).catch(onError).finally(()=>{
        active--;if(waiting.length)start(waiting.shift());
      });
    }
    return msg=>{
      if(active<limit) start(msg);
      else {if(waiting.length>=96)waiting.shift(); waiting.push(msg);}
    };
  }
  const statuses=lane(4),commands=lane(8);
  return msg=>(msg?.key?.remoteJid==='status@broadcast'?statuses:commands)(msg);
}
module.exports = {registry,authorise,createRouter,createInbox};
