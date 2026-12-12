'use strict';
const os=require('node:os');
const {performance}=require('node:perf_hooks');
const cfg=require('../config');
const {cmd,direct}=require('../utils/messages');
const ui=require('../utils/ui');
const {UserError,panel,code}=ui;
const {CHOICE_MINUTES}=require('../utils/replyEngine');
const toggles={statusview:'statusView',statusreact:'statusReact',reactions:'reactions',banners:'banners',chat:'autoAI',
  anticall:'antiCall',autoread:'autoRead',antidelete:'antiDelete',antimsg:'antiMessage',autotyping:'autoTyping',online:'alwaysOnline',offline:'alwaysOffline',typing:'autoTyping',recording:'autoRecording',creatorreact:'creatorReactions'};
const visible=(e,c)=>e.access!=='owner'||c.isOwner;
const commands=(c,id)=>(c.catalog.groups.get(id)||[]).filter(e=>visible(e,c));
const sections=c=>Object.keys(c.catalog.sections).filter(id=>commands(c,id).length);
async function section(c,id){
  const list=commands(c,id);
  if(!list.length)throw new UserError('This section is available to the owner.');
  const body=list.map(e=>'│ *'+c.prefix+e.names[0]+'*\n│ '+e.desc).join('\n│\n');
  await c.card(id,ui.layout(c.catalog.sections[id],body,'Menu '+code(c.prefix+'menu')+' · All commands '+code(c.prefix+'allmenu')));
}
async function allmenu(c){
  const groups=sections(c),count=groups.reduce((n,id)=>n+commands(c,id).length,0);
  const body=groups.map(id=>'*'+ui.bold(c.catalog.sections[id])+'*\n'+commands(c,id).map(e=>e.names.map(n=>code(c.prefix+n)).join(' / ')).join('\n')).join('\n\n');
  await c.reply(ui.layout('ALL COMMANDS',count+' commands · '+groups.length+' categories\n_Aliases share a line._\n\n'+body,'Menu '+code(c.prefix+'menu')));
}
async function menu(c,arg){
  if(arg){
    const id=arg.toLowerCase().trim();
    if(!sections(c).includes(id))throw new UserError('Open '+c.prefix+'menu for available sections.');
    return section(c,id);
  }
  const groups=sections(c),count=groups.reduce((n,id)=>n+commands(c,id).length,0);
  const name=String(c.msg.pushName||'').replace(/[\r\n*_~\x60]/g,' ').trim().slice(0,48)||(c.isOwner?'Owner':'Guest');
  const details=ui.fields([['User',name],['Mode',c.settings.value.mode]])+
    '\n│ ◦ *ᴄᴏᴍᴍᴀɴᴅꜱ* : '+code(count)+' · _'+groups.length+' categories_\n'+
    ui.fields([['Uptime',ui.time(process.uptime())],['Prefix','[ '+c.prefix+' ]']]);
  const labels=groups.map(id=>'*'+ui.bold(c.catalog.sections[id])+'*');
  labels.push('*'+ui.bold('All Commands')+'*');
  const text=ui.footer(ui.header+'\n\n'+ui.box(' *'+ui.bold('MAIN MENU')+'*',details)+'\n\n'+
    ui.box('🗂️ *'+ui.bold('CATEGORIES')+'*',ui.numbered(labels).join('\n'))+'\n\n'+ui.choiceHint(labels.length)+
    '\n> _Reusable for '+CHOICE_MINUTES+' minutes._');
  await c.choose('menu',text,[...groups.map(id=>next=>section(next,id)),next=>next.invoke('allmenu')]);
}
async function preferences(c,arg){
  const [raw,...rest]=arg.trim().split(/\s+/),key=raw.toLowerCase(),value=rest.join(' ');
  if(!key){
    const keys=Object.keys(toggles).filter(k=>k!=='autotyping'),s=c.settings.value;
    const labels={statusview:'Status views',statusreact:'Status reactions',reactions:'Command reactions',banners:'Banner images',
      chat:'AI replies',anticall:'Reject calls',autoread:'Read receipts',antidelete:'Deleted message recovery',
      antimsg:'Ignore non-command DMs',autotyping:'Typing indicator',online:'Always online',offline:'Always offline',typing:'Auto typing',recording:'Auto recording',creatorreact:'Creator reactions'};
    return c.choose('settings',panel('⚙️ OWNER SETTINGS',[['Mode',s.mode],['Prefix',s.prefix],['Presence',s.presence],['Presence scope',s.presenceScope]],
      ui.numbered(keys.map(k=>labels[k]+' · '+(s[toggles[k]]?'🟢 ON':'🔴 OFF'))).join('\n')+'\n\n'+ui.choiceHint(keys.length)+
      '\n_Each choice toggles that setting. Open settings again to refresh the values._'),
      keys.map(k=>next=>next.invoke('settings',k+' '+(next.settings.value[toggles[k]]?'off':'on'))));
  }
  let patch;
  if(Object.hasOwn(toggles,key)&&['on','off'].includes(value))patch={[toggles[key]]:value==='on'};
  else if(key==='presencescope'&&['all','dm','group'].includes(value))patch={presenceScope:value};
  else if(key==='prefix'&&/^[.!?#/~_-]$/.test(value))patch={prefix:value};
  else if(['statusemoji','reactionemoji'].includes(key)&&cfg.validEmoji(value))patch={[key==='statusemoji'?'statusEmoji':'reactionEmoji']:value};
  else if(key==='presence'&&['online','offline','auto'].includes(value))patch={presence:value};
  else throw new UserError('Use on/off, presence online/offline/auto, a single supported prefix or a single emoji.');
  c.settings.update(cfg.settingsPatch(c.settings.value,patch));
  require('../utils/presenceEngine').applyPresenceMode(c.sock);
  await c.reply(panel('✅ SETTING SAVED',[[raw,value]],key==='chat'&&value==='on'?
    'AI replies in allowed direct chats. Use '+code(c.prefix+'mode inbox')+' for other contacts.':key==='antidelete'&&value==='on'?'New ordinary messages received while enabled can be recovered to this linked account’s Message yourself inbox.':''));
}
async function ping(c){
  const start=performance.now();
  try{await c.sock.query({tag:'iq',attrs:{to:'@s.whatsapp.net',type:'get',xmlns:'w:p'},content:[{tag:'ping',attrs:{}}]},8000);}
  catch{throw new UserError('The WhatsApp server did not answer the ping in time.');}
  await c.reply(panel('⚡ CONNECTION SPEED',[['Round trip',Math.round(performance.now()-start)+' ms'],['Route','VPS ↔ WhatsApp']]));
}
async function forward(c,arg){
  const [target,...rest]=arg.trim().split(/\s+/),text=rest.join(' ');
  if(!/^(?:[1-9]\d{6,14}@s\.whatsapp\.net|\d+@lid|[0-9-]+@g\.us|\d+@newsletter)$/.test(target))
    throw new UserError('Usage ❯ '+c.prefix+'forward <jid> <text>, or quote a regular message with '+c.prefix+'forward <jid>.');
  if(text)await c.sendTo(target,{text:text.slice(0,10000)});
  else{
    if(!c.quoteId||!c.raw.context.quotedMessage||c.raw.protected||c.quoted.protected)throw new UserError('Quote a regular message to forward.');
    await c.sendTo(target,{forward:{key:{remoteJid:c.chat,id:c.quoteId,fromMe:c.myIds.includes(c.quoteSender),
      ...(c.group?{participant:c.quoteSender}:{})},message:c.raw.context.quotedMessage}});
  }
  await c.reply(panel('✅ FORWARDED',[['Destination',target]]));
}
async function pair(c,arg){
  const request=require('../utils/deviceLink').parsePair(arg);
  if(request.method==='menu')return c.choose('settings',panel('LINK A DEVICE',[],
    ui.numbered(['Generate QR','Use phone pairing code']).join('\n')+'\n\n'+ui.choiceHint(2)),
    [next=>next.invoke('pair','qr'),next=>next.reply('Use '+code(next.prefix+'pair 947XXXXXXXX')+' to generate a phone pairing code.')]);
  if(!c.linkDevice)throw new UserError('Restart the updated bot process to enable device linking.');
  await c.linkDevice(c,request);
  if(c.chat!==c.self)await c.reply('Device linking details are sent to your Message yourself inbox.');
}
const system=[
  cmd('menu','Browse command sections',menu),
  cmd('help','Show a command description',async(c,arg)=>{
    if(!arg)return menu(c,'');
    const e=c.catalog.names.get(arg.replace(c.prefix,'').toLowerCase());
    if(!e||!visible(e,c))throw new UserError('Command not found. Open '+c.prefix+'menu.');
    await c.reply(panel('COMMAND HELP',[['Command',c.prefix+e.names[0]],['Description',e.desc],['Access',e.access]],
      '*Aliases*\n'+e.names.map(n=>code(c.prefix+n)).join(' ')));
  }),
  cmd('allmenu','List commands and aliases',allmenu),
  cmd('alive','Show online status',c=>c.card('connected',ui.connected(c.settings.value,c.catalog.names.size,c.self))),
  cmd('ping speed','Measure WhatsApp round-trip latency',ping),
  cmd('system runtime','Show process memory and uptime',c=>c.reply(panel('SYSTEM STATUS',[
    ['Platform',os.platform()+'/'+os.arch()],['Process RAM',ui.size(process.memoryUsage().rss)],
    ['CPU cores',os.availableParallelism()],['Uptime',ui.time(process.uptime())]]))),
  cmd('owner creator','Show the creator',c=>c.reply(panel('THE CREATOR',[['Bot',cfg.persona],['Created by',cfg.creator]]))),
  cmd('repo script','Open the project',c=>c.reply(cfg.repo)),
  cmd('jid','Show this chat ID',c=>c.reply(c.chat))
];
const owner=[
  cmd('settings setting apply','View or change preferences',preferences,'owner'),
  cmd('mode','Choose who can use commands',async(c,arg)=>{
    if(!cfg.MODES.includes(arg))throw new UserError('Use private, public, inbox or groups.');
    c.settings.update({mode:arg});await c.reply(panel('✅ MODE SAVED',[['Mode',arg]]));
  },'owner'),
  cmd('autostatus','Configure status views and reactions',async(c,arg)=>{
    if(!['on','off'].includes(arg))throw new UserError('Use '+c.prefix+'autostatus on or off.');
    c.settings.update({statusView:arg==='on',statusReact:arg==='on'});await c.reply('Status views and reactions · '+arg);
  },'owner'),
  ...['anticall','autoread','antidelete','antimsg','autotyping','online','offline','typing','recording','creatorreact'].map(k=>cmd(k,'Turn '+k+' on or off',(c,a)=>preferences(c,k+' '+a),'owner')),
  cmd('presencescope','Set all, dm or group presence',(c,a)=>preferences(c,'presencescope '+a),'owner'),
  cmd('updates','Join the bot update group with this account',async(c,a)=>{
    if(!['on','off'].includes(a))throw new UserError('Use '+c.prefix+'updates on to join the update group, or off to disable automatic joining. Group members can see your number.');
    c.settings.update({communityUpdates:a==='on'});
    if(a==='on')await require('../utils/community').joinUpdates(c.sock,c.settings);
    await c.reply(panel('UPDATE GROUP',[['Automatic joining',a]],require('../utils/community').UPDATE_GROUP));
  },'owner'),
  cmd('privacy','Check privacy and automation settings',c=>{
    const settings=c.settings.value;
    const state=enabled=>enabled?'On':'Off';
    return c.reply(panel('PRIVACY & AUTOMATION',[
      ['Mode',settings.mode],['Presence',settings.presence],['AI auto replies',state(settings.autoAI)],
      ['Ignore plain DMs',state(settings.antiMessage)],['Read receipts',state(settings.autoRead)],
      ['Status views',state(settings.statusView)],['Status reactions',state(settings.statusReact)],
      ['Reject calls',state(settings.antiCall)],['Delete recovery',state(settings.antiDelete)]
    ],'Change these with '+code(c.prefix+'settings')+'.'));
  },'owner'),
  cmd('chat aichat','Enable automatic AI replies',(c,a)=>preferences(c,'chat '+a),'owner'),
  cmd('presence','Set online, offline or auto presence',(c,a)=>preferences(c,'presence '+a),'owner'),
  cmd('alwaysonline','Keep the linked account available',c=>preferences(c,'presence online'),'owner'),
  cmd('alwaysoffline','Keep the linked account unavailable',c=>preferences(c,'presence offline'),'owner'),
  cmd('shedmsg remind','Schedule a reminder in your own inbox',async(c,a)=>{const id=c.reminders.add(a);await c.reply('Reminder scheduled · '+id);},'owner'),
  cmd('reminders','List pending reminders',c=>c.reply(c.reminders.list().join('\n')||'No pending reminders.'),'owner'),
  cmd('cancelreminder','Cancel a reminder',async(c,a)=>{c.reminders.remove(a);await c.reply('Reminder cancelled.');},'owner'),
  cmd('pair','Link another account with a phone code or QR',pair,'owner'),
  cmd('sessions','Show connected sessions',c=>c.reply('Connected · '+c.sessionLabels().join(', ')),'owner'),
  cmd('setjid','Save a group or channel destination',async(c,a)=>{
    if(a!=='off'&&!/^[0-9-]+@(newsletter|g\.us)$/.test(a))throw new UserError('Use a group/channel JID or off.');
    c.settings.update({channel:a==='off'?'':a});await c.reply('Destination saved.');
  },'owner'),
  cmd('fc','Post text to the saved destination',async(c,a)=>{
    if(!c.settings.value.channel||!a.trim())throw new UserError('Set '+c.prefix+'setjid, then send '+c.prefix+'fc <text>.');
    await c.sendTo(c.settings.value.channel,{text:a.slice(0,3500)});await c.reply('Post sent.');
  },'owner'),
  cmd('forward','Forward regular text/media to a JID',forward,'owner'),
  cmd('update','Check the installed and latest bot release',async c=>{
    const {run}=require('../utils/jobs');let installed='Unknown';
    try{installed=await run('git',['rev-parse','--short','HEAD'],{cwd:cfg.ROOT,timeout:6000});}catch{}
    const latest=await run('git',['ls-remote',cfg.repo+'.git','refs/heads/main'],{timeout:15000,output:2048});
    const sha=latest.split(/\s/)[0];if(!/^[0-9a-f]{40}$/.test(sha))throw new UserError('Could not read the latest release.');
    await c.reply(panel('⬆️ BOT UPDATE',[['Release',cfg.release],['Installed',installed],['Latest',sha.slice(0,7)]],
      'In your host terminal run:\n'+code('bash scripts/update.sh')+'\nSessions and settings are preserved.'));
  },'owner'),
  cmd('block unblock','Change blocking for this direct chat',async(c,a,name)=>{
    if(!direct(c.chat)||c.myIds.includes(c.chat))throw new UserError('Open the contact’s direct chat first.');
    await c.sock.updateBlockStatus(c.chat,name);await c.reply('Contact setting updated.');
  },'owner')
];
module.exports={section:'menu',commands:[...system,...owner.map(e=>({...e,section:'settings'}))]};
