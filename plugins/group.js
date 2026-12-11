'use strict';
const {cmd,jid,direct}=require('../utils/messages');
const {UserError}=require('../utils/ui');
function target(c,arg) {
  const number=arg.replace(/[\s()+-]/g,'');
  const id=c.mentions[0] || c.quoteSender || (/^[1-9]\d{6,14}$/.test(number)?number+'@s.whatsapp.net':'');
  if (!direct(id)) throw new UserError('Reply to a member, mention them, or enter their international number.');
  return id;
}
async function participants(c,arg,name) {
  const action=({kick:'remove',remove:'remove',add:'add',promote:'promote',demote:'demote'})[name];
  const id=target(c,arg);
  const result=await c.sock.groupParticipantsUpdate(c.chat,[id],action);
  const row=result?.[0];
  if (Number(row?.status)!==200) throw new UserError('WhatsApp did not apply this change. Check the member, privacy settings and group permissions.');
  await c.reply('Group membership updated · '+action);
}
async function groupChange(c,arg,name) {
  const closed=['mute','lock'].includes(name);
  await c.sock.groupSettingUpdate(c.chat,closed?'announcement':'not_announcement');
  await c.reply(closed?'Group posting · admins only':'Group posting · all members');
}
async function toggle(c,arg,name) {
  const key=({antilink:'antiLinkGroups',welcome:'welcomeGroups',goodbye:'goodbyeGroups'})[name];
  const list=c.settings.value[key];
  if (!['on','off'].includes(arg)) return c.reply(name+' is '+(list.includes(c.chat)?'on':'off')+'. Use on or off.');
  c.settings.update({[key]:arg==='on'?[...new Set([...list,c.chat])]:list.filter(id=>id!==c.chat)});
  await c.reply(name+' · '+arg);
}
async function changes(sock,store,event) {
  const join=event.action==='add', leave=event.action==='remove';
  if (!(join && store.value.welcomeGroups.includes(event.id) || leave && store.value.goodbyeGroups.includes(event.id))) return;
  const n=event.participants?.length || 0;
  if (n) await sock.sendMessage(event.id,{text:join?'Welcome to the group · '+n+' joined.':n+' left the group.'});
}
module.exports={section:'groups',changes,commands:[
  cmd('ginfo gcinfo','Group info and admin count',async c=>{
    const m=await c.sock.groupMetadata(c.chat);
    await c.card('groups','*'+m.subject+'*\n'+m.participants.length+' members · '+m.participants.filter(p=>p.admin).length+' admins\nPosting · '+(m.announce?'admins only':'all members'));
  },'group'),
  cmd('add kick remove promote demote','Manage a member',participants,'moderator'),
  cmd('mute lock unmute unlock','Change group posting access',groupChange,'moderator'),
  cmd('antilink','Moderate group invite links',toggle,'moderator'),cmd('welcome goodbye','Toggle arrival or departure notices',toggle,'admin'),
  cmd('link gclink','Show the group invite link',async c=>c.reply('https://chat.whatsapp.com/'+await c.sock.groupInviteCode(c.chat)),'moderator'),
  cmd('revoke','Reset the group invite link',async c=>{await c.sock.groupRevokeInvite(c.chat);await c.reply('Invite link reset.');},'moderator'),
  cmd('setname setdesc','Change group name or description',async(c,arg,n)=>{
    if (!arg || arg.length>(n==='setname'?100:1500)) throw new UserError('Enter a name or a shorter description.');
    if (n==='setname') await c.sock.groupUpdateSubject(c.chat,arg); else await c.sock.groupUpdateDescription(c.chat,arg);
    await c.reply('Group details updated.');
  },'moderator'),
  cmd('tagall','Make a visible member announcement',async(c,arg)=>{
    if (!arg || arg.length>500) throw new UserError('Add the announcement text.');
    const members=c.metadata.participants.map(p=>jid(p.id));
    if (members.length>250) throw new UserError('Member announcements support up to 250 participants.');
    await c.send({text:arg+'\n\n'+members.map(id=>'@'+id.split('@')[0]).join(' '),mentions:members});
  },'admin'),
  cmd('poll','Create a poll with | between choices',async(c,arg)=>{
    const [name,...opts]=arg.split('|').map(t=>t.trim());
    if (!name || name.length>150 || opts.length<2 || opts.length>10 || opts.some(o=>!o || o.length>80) || new Set(opts).size!==opts.length) throw new UserError('Example: '+c.prefix+'poll Meeting day | Friday | Saturday');
    await c.send({poll:{name,values:opts,selectableCount:1}});
  },'group'),
  cmd('del delete','Remove a quoted group message',async c=>{
    if (!c.quoteId || !c.quoteSender) throw new UserError('Reply to the message to remove.');
    await c.sock.sendMessage(c.chat,{delete:{remoteJid:c.chat,id:c.quoteId,participant:c.quoteSender,fromMe:c.myIds.includes(c.quoteSender)}});
  },'moderator')
]};
