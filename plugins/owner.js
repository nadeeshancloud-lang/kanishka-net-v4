'use strict';
const os = require('node:os');
const {performance} = require('node:perf_hooks');
const cfg = require('../config');
const {cmd,direct} = require('../utils/messages');
const {size,time,UserError,panel,numbered,connected,header,footer,choiceHint} = require('../utils/ui');
const {CHOICE_MINUTES} = require('../utils/replyEngine');
const toggles = {statusview:'statusView',statusreact:'statusReact',reactions:'reactions',banners:'banners',chat:'autoAI',anticall:'antiCall',autoread:'autoRead'};
const visible = (entry,c) => entry.access!=='owner' || c.isOwner;
function sections(c) { return Object.keys(c.catalog.sections).filter(k=>c.catalog.groups.get(k)?.some(e=>visible(e,c))); }
async function section(c,id) {
  const list = (c.catalog.groups.get(id)||[]).filter(e=>visible(e,c));
  if (!list.length) throw new UserError('This section is available to the owner.');
  const lines=list.map(e=>c.prefix+e.names[0]+'  '+e.desc);
  if (id==='downloads') lines.push('','Public YouTube, TikTok, Instagram, Facebook, X, SoundCloud, Vimeo, Dailymotion, Bandcamp and Pinterest links. Formats depend on the source.');
  await c.card(id,panel(c.catalog.sections[id],lines.map(l=>'◦ '+l),'Type '+c.prefix+'menu to go back.'));
}
async function menu(c,text) {
  if (text) {
    const id = text.toLowerCase().trim();
    if (!sections(c).includes(id)) throw new UserError('Open '+c.prefix+'menu to see available sections.');
    return section(c,id);
  }
  const groups=sections(c);
  const names=[...c.catalog.groups.values()].flat().filter(e=>visible(e,c)).length;
  const name=String(c.msg.pushName || '').replace(/[\r\n*_~`]/g,' ').trim().slice(0,48);
  const title=footer([
    header,
    '*MAIN MENU*'+(name?'\n'+name:''),
    names+' commands · '+groups.length+' categories\n'+
      '*Mode* '+c.settings.value.mode+'  ·  *Uptime* '+time(process.uptime()),
    '*Browse categories*\n'+numbered(groups.map(id=>c.catalog.sections[id])).join('\n'),
    choiceHint(groups.length)+'\nUse this card for '+CHOICE_MINUTES+' minutes.\nAll commands  `'+c.prefix+'allmenu`'
  ].join('\n\n'));
  await c.choose('menu',title,groups.map(id=>next=>section(next,id)));
}
async function preferences(c,arg) {
  const [raw,...rest] = arg.trim().split(/\s+/), key=raw.toLowerCase(), value=rest.join(' ');
  if (!key) {
    const keys=Object.keys(toggles), s=c.settings.value;
    return c.choose('settings',panel('OWNER SETTINGS',[['Mode',s.mode]],numbered(keys.map(k=>k+' · '+(s[toggles[k]]?'ON':'OFF'))).join('\n')+'\n\n'+choiceHint(keys.length)),
      keys.map(k=>next=>next.invoke('settings',k+' '+(next.settings.value[toggles[k]]?'off':'on'))));
  }
  let patch;
  if (Object.hasOwn(toggles,key) && ['on','off'].includes(value)) patch={[toggles[key]]:value==='on'};
  else if (key==='prefix' && /^[.!?#/~_-]$/.test(value)) patch={prefix:value};
  else if (['statusemoji','reactionemoji'].includes(key) && cfg.validEmoji(value)) patch={[key==='statusemoji'?'statusEmoji':'reactionEmoji']:value};
  else throw new UserError('Use a setting with on/off, a single supported prefix, or a single reaction emoji.');
  c.settings.update(patch); await c.reply('Saved · '+raw+' '+value);
}
async function mode(c,arg) {
  if (!cfg.MODES.includes(arg)) throw new UserError('Mode is '+c.settings.value.mode+'. Use private, public, inbox or groups.');
  c.settings.update({mode:arg}); await c.reply('Bot mode · '+arg);
}
async function ping(c) {
  const start=performance.now();
  try { await c.sock.query({tag:'iq',attrs:{to:'@s.whatsapp.net',type:'get',xmlns:'w:p'},content:[{tag:'ping',attrs:{}}]},8000); }
  catch { throw new UserError('The WhatsApp server did not answer the ping in time.'); }
  await c.reply('VPS ↔ WhatsApp · '+Math.round(performance.now()-start)+' ms round trip');
}
const system = [
  cmd('menu help','Browse command sections',menu),
  cmd('allmenu','List commands and aliases',async c=>{
    let text=sections(c).map(id=>'*'+c.catalog.sections[id]+'*\n'+c.catalog.groups.get(id).filter(e=>visible(e,c)).map(e=>e.names.map(n=>c.prefix+n).join(' / ')).join('\n')).join('\n\n');
    await c.reply(text);
  }),
  cmd('alive','Show online status',c=>c.card('connected',connected(c.settings.value,c.catalog.names.size))),
  cmd('ping speed','Measure WhatsApp round-trip latency',ping),
  cmd('system runtime','Show process memory and uptime',c=>c.reply('Kanishka NET · '+os.platform()+'/'+os.arch()+'\nProcess RAM · '+size(process.memoryUsage().rss)+'\nCPU cores visible · '+os.availableParallelism()+'\nUptime · '+time(process.uptime()))),
  cmd('owner creator','Show the creator',c=>c.reply('Kanishka MD was created by '+cfg.creator+'.')),
  cmd('repo script','Open the project',c=>c.reply(cfg.repo)),
  cmd('jid','Show this chat ID',c=>c.reply(c.chat))
];
const owner = [
  cmd('settings setting','View or change preferences',preferences,'owner'),cmd('mode','Choose who can use commands',mode,'owner'),
  cmd('autostatus','Configure status views and reactions',async(c,arg)=>{
    if (!['on','off'].includes(arg)) throw new UserError('Use '+c.prefix+'autostatus on or off. Set each option separately in settings.');
    c.settings.update({statusView:arg==='on',statusReact:arg==='on'}); await c.reply('Status views and reactions · '+arg);
  },'owner'),
  ...['anticall','autoread'].map(k=>cmd(k,'Turn '+k+' on or off',(c,arg)=>preferences(c,k+' '+arg),'owner')),
  cmd('shedmsg remind','Schedule a reminder in your own inbox',async(c,arg)=>{const id=c.reminders.add(arg);await c.reply('Reminder scheduled · '+id);},'owner'),
  cmd('reminders','List your pending reminders',c=>c.reply(c.reminders.list().join('\n') || 'No pending reminders.'),'owner'),
  cmd('cancelreminder','Cancel a reminder by ID',async(c,arg)=>{c.reminders.remove(arg);await c.reply('Reminder cancelled.');},'owner'),
  cmd('pair','Open device-linking instructions',c=>c.reply('In your private host terminal run npm start for QR pairing. For a second account run node index.js --session second --pair YOUR_NUMBER. Enter its code in WhatsApp → Linked devices.'),'owner'),
  cmd('sessions','Show the connected session',c=>c.reply('This account is connected · '+c.sessionLabels().join(', ')),'owner'),
  cmd('setjid','Set a destination group or channel',async(c,arg)=>{
    if (arg!=='off' && !/^[0-9-]+@(newsletter|g\.us)$/.test(arg)) throw new UserError('Use a group/channel JID or off.');
    c.settings.update({channel:arg==='off'?'':arg}); await c.reply('Destination saved.');
  },'owner'),
  cmd('fc forward','Publish your text to the saved destination',async(c,arg)=>{
    if (!c.settings.value.channel || !arg.trim()) throw new UserError('Set a destination with '+c.prefix+'setjid, then send '+c.prefix+'fc followed by your post.');
    await c.sock.sendMessage(c.settings.value.channel,{text:arg.slice(0,3500)}); await c.reply('Post sent.');
  },'owner'),
  cmd('block unblock','Change blocking for this direct chat',async(c,arg,name)=>{
    if (!direct(c.chat) || c.myIds.includes(c.chat)) throw new UserError('Open the direct chat of the contact first.');
    await c.sock.updateBlockStatus(c.chat,name); await c.reply('Contact setting updated.');
  },'owner')
];
module.exports={section:'menu',commands:[...system,...owner.map(e=>({...e,section:'settings'}))]};
