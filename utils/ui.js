'use strict';
const path=require('node:path');
const fs=require('node:fs');
const cfg=require('../config');
const cards={menu:'banner',connected:'connected',downloads:'downloads',studio:'studio',tools:'tools',education:'tools',groups:'groups',settings:'settings',games:'games'};
const signature='> *© ᴋᴀɴɪꜱʜᴋᴀ ɴᴇᴛ • ᴘʀᴏ*';
const appLink='get app: https://www.clip7.online/app';
const tick=String.fromCharCode(96);
const header='乂  *𝗞𝗔𝗡𝗜𝗦𝗛𝗞𝗔 𝗡𝗘𝗧*  ·  '+tick+cfg.release+tick;
function bold(value) {
  return String(value).replace(/[A-Za-z0-9]/g,c=>String.fromCodePoint(c>='A'&&c<='Z'?0x1d5d4+c.charCodeAt(0)-65:c>='a'&&c<='z'?0x1d5ee+c.charCodeAt(0)-97:0x1d7ec+c.charCodeAt(0)-48));
}
function small(value) {
  const normal='abcdefghijklmnopqrstuvwxyz',caps='ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ';
  return String(value).toLowerCase().replace(/[a-z]/g,c=>caps[normal.indexOf(c)]);
}
const inline=value=>String(value).replace(/[\x60\r\n]/g,' ').trim();
const code=value=>tick+inline(value)+tick;
function size(bytes) {
  if(!Number.isFinite(bytes)||bytes<0)return 'unknown';
  if(bytes<1024)return bytes+' B';
  const units=['KiB','MiB','GiB'];let value=bytes/1024,index=0;
  while(value>=1024&&index<units.length-1){value/=1024;index++;}
  return value.toFixed(1)+' '+units[index];
}
function time(sec) {
  if(!Number.isFinite(sec)||sec<0)return 'unknown';
  const n=Math.floor(sec);
  return n>=3600?[Math.floor(n/3600),Math.floor(n%3600/60),n%60].map((x,i)=>i?String(x).padStart(2,'0'):x).join(':'):
    Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
}
function footer(body,media=false) {
  if(body.includes(signature))return body;
  return body+'\n\n'+signature+(media?'':'\n'+appLink);
}
const box=(title,body)=>'╭──「 '+title+' 」\n'+body+'\n╰────────────────────';
function fields(rows) {
  return rows.filter(Boolean).map(row=>Array.isArray(row)?'│ ◦ *'+small(row[0])+'* : '+code(row[1]):String(row).startsWith('│')?String(row):'│ '+row).join('\n');
}
function layout(title,body,tail='',media=false) {
  return footer(header+'\n\n'+box('*'+bold(title)+'*',body)+(tail?'\n\n'+tail:''),media);
}
function panel(title,rows,tail='',media=false){return layout(title,fields(rows),tail,media);}
function numbered(labels){return labels.map((v,i)=>'│ '+code(String(i+1).padStart(2,'0'))+' ❯ '+v);}
function choiceHint(count){
  return '> 🔢 _ʀᴇᴘʟʏ ᴡɪᴛʜ ᴀ ɴᴜᴍʙᴇʀ_\n> '+(count>1?'One: '+code('1')+' · Multiple: '+code('1, 2'):'Choose: '+code('1'));
}
function connected(settings,count,account=''){
  return panel('✅ CONNECTED SUCCESSFULLY',[
    ['Status','Kanishka MD connected'],['Account',account.replace(/@.*$/,'')||'Linked account'],
    ['Creator',cfg.creator],['Mode',settings.mode],['Prefix','[ '+settings.prefix+' ]'],
    ['Status view',settings.statusView?'ON':'OFF'],['Status react',settings.statusReact?'ON':'OFF'],['Command names',count]
  ],'> *'+cfg.persona+' is ready.*\nOpen '+code(settings.prefix+'menu')+' to explore your commands.');
}
const fileTypes={video:{icon:'🎬',title:'VIDEO'},audio:{icon:'🎵',title:'AUDIO'},document:{icon:'📄',title:'DOCUMENT'},
  ptt:{icon:'🎙️',title:'VOICE NOTE'},image:{icon:'🖼️',title:'PHOTO'},sticker:{icon:'🎨',title:'STICKER'}};
async function card(send,enabled,kind,caption,cover){
  const body=footer(caption,kind==='downloads'),file=path.join(cfg.ROOT,'assets',(cards[kind]||cards.menu)+'.jpg');
  if(enabled&&(cover||fs.existsSync(file))) {
    try{return await send({image:cover||{url:file},caption:body});}catch{}
  }
  return send({text:body});
}
class UserError extends Error {constructor(message,code){super(message);this.name='UserError';this.code=code;}}
async function json(url,options={}){
  const response=await fetch(url,{...options,signal:AbortSignal.timeout(14_000),
    headers:{'User-Agent':'KanishkaNET/5.2 (+https://github.com/nadeeshancloud-lang/kanishka-net-v4)',...options.headers}});
  if(!response.ok)throw new UserError(response.status===429?'The provider is busy. Try again shortly.':'The provider could not complete this request ('+response.status+').');
  return response.json();
}
module.exports={cards,fileTypes,size,time,card,json,UserError,header,signature,footer,bold,small,inline,code,box,fields,layout,panel,numbered,connected,choiceHint};
