'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {cmd}=require('../utils/messages');
const {UserError,json,choiceHint,panel,numbered}=require('../utils/ui');
const {job,run}=require('../utils/jobs');
const {pick,inputFile}=require('../utils/attachments');
function query(arg,example,cap=180) { if (!arg || arg.length>cap) throw new UserError(example); return arg; }
async function wiki(c,arg) {
  query(arg,'Enter a topic, optionally starting with si or en.');
  const m=arg.match(/^(?:(si|en)\s+)?(.+)$/),lang=m[1] || (/[අ-෴]/u.test(arg)?'si':'en');
  const qs=new URLSearchParams({action:'query',format:'json',formatversion:'2',generator:'search',gsrsearch:m[2],gsrlimit:'1',prop:'extracts|info',exintro:'1',explaintext:'1',exsentences:'2',inprop:'url'});
  const r=await json('https://'+lang+'.wikipedia.org/w/api.php?'+qs), item=r.query?.pages?.[0];
  if (!item) throw new UserError('No Wikipedia article found.');
  await c.reply(panel('📚 WIKIPEDIA',[['Topic',item.title]],String(item.extract || '').slice(0,900)+'\n\n'+item.fullurl));
}
async function weather(c,arg) {
  query(arg,'Enter a city, for example Colombo.');
  const place=(await json('https://geocoding-api.open-meteo.com/v1/search?count=1&name='+encodeURIComponent(arg))).results?.[0];
  if (!place) throw new UserError('City not found.');
  const qs=new URLSearchParams({latitude:place.latitude,longitude:place.longitude,current:'temperature_2m,relative_humidity_2m,wind_speed_10m',timezone:'auto'});
  const r=await json('https://api.open-meteo.com/v1/forecast?'+qs),v=r.current;
  if (!v) throw new UserError('No current weather returned.');
  await c.reply('*'+place.name+', '+place.country+'*\n'+v.temperature_2m+' °C · humidity '+v.relative_humidity_2m+'% · wind '+v.wind_speed_10m+' km/h\n'+v.time+' · '+r.timezone+'\nOpen-Meteo');
}
async function currency(c,arg) {
  const m=arg.toUpperCase().match(/^(\d+(?:\.\d+)?)\s+([A-Z]{3})\s+([A-Z]{3})$/);
  if (!m || !Number.isFinite(Number(m[1]))) throw new UserError('Example: '+c.prefix+'currency 10 USD LKR');
  const r=await json('https://open.er-api.com/v6/latest/'+m[2]), rate=r.rates?.[m[3]];
  if (!rate) throw new UserError('Unsupported currency.');
  await c.reply(m[1]+' '+m[2]+' = '+(Number(m[1])*rate).toLocaleString('en-US',{maximumFractionDigits:2})+' '+m[3]+'\nRate updated · '+r.time_last_update_utc+'\nExchangeRate-API · https://www.exchangerate-api.com');
}
function calc(input) {
  const tokens=input.match(/\d+(?:\.\d+)?|\.\d+|[()+*/%-]/g) || [];
  if (!tokens.length || tokens.length>80 || tokens.join('')!==input.replace(/\s/g,'')) throw new UserError('Use numbers, parentheses and + − * / %.');
  let i=0;
  function atom() {
    const token=tokens[i++];
    if (token==='-') return -atom();
    if (token==='+') return atom();
    if (token==='(') { const n=sum(); if(tokens[i++]!==')') throw new UserError('Check the parentheses.'); return n; }
    if (!token || !/^[.\d]/.test(token)) throw new UserError('Check the expression.');
    return Number(token);
  }
  function product(){let n=atom();while(['*','/','%'].includes(tokens[i])) { const op=tokens[i++],b=atom(); n=op==='*'?n*b:op==='/'?n/b:n%b; }return n;}
  function sum(){let n=product();while(['+','-'].includes(tokens[i])){const op=tokens[i++],b=product();n=op==='+'?n+b:n-b;}return n;}
  const n=sum(); if(i!==tokens.length || !Number.isFinite(n)) throw new UserError('The expression has no finite result.'); return n;
}
async function qr(c,arg) {
  query(arg,'Enter up to 500 characters.',500);
  const png=await require('qrcode').toBuffer(arg,{width:420,margin:4});
  await c.send({image:png,caption:'QR code'});
}
async function readQr(c) {
  const media=pick(c); if (media?.type!=='image') throw new UserError('Attach or quote a regular QR image.');
  return job(c,async dir=>{
    const result=await run('zbarimg',['-q','--raw',await inputFile(media,dir)],{cwd:dir,timeout:8000,output:4096});
    return c.reply('QR content\n'+result.slice(0,1000));
  });
}
async function tts(c,arg) {
  const match=arg.match(/^(?:(si|en)\s+)?([\s\S]{1,450})$/);
  if(!match) throw new UserError('Example: '+c.prefix+'tts si ආයුබෝවන්');
  await job(c,async dir=>{
    const input=path.join(dir,'speech.txt'),wav=path.join(dir,'speech.wav'),out=path.join(dir,'speech.ogg');
    await fs.writeFile(input,match[2]); await run('espeak-ng',['-v',match[1] || (/[අ-෴]/u.test(arg)?'si':'en'),'-f',input,'-w',wav],{cwd:dir,timeout:12_000});
    await run('ffmpeg',['-nostdin','-loglevel','error','-i',wav,'-c:a','libopus','-b:a','36k',out],{cwd:dir,timeout:25_000});
    await c.send({audio:{url:out},mimetype:'audio/ogg; codecs=opus',ptt:true});
  });
}
async function translate(c,arg) {
  const m=arg.match(/^([a-z]{2})(?:-([a-z]{2}))?\s+([\s\S]{1,350})$/i);
  if(!m) throw new UserError('Examples: '+c.prefix+'tr si Good morning or '+c.prefix+'tr si-en සුබ උදෑසනක්');
  const src=m[2]?m[1]:/[අ-෴]/u.test(m[3])?'si':'en', dst=m[2] || m[1];
  if(src===dst) return c.reply(m[3]);
  if(Buffer.byteLength(m[3])>500) throw new UserError('Shorten the text to 500 UTF-8 bytes.');
  const qs=new URLSearchParams({q:m[3],langpair:src+'|'+dst});
  const r=await json('https://api.mymemory.translated.net/get?'+qs);
  if (Number(r.responseStatus)!==200 || !r.responseData?.translatedText) throw new UserError('Translation is unavailable.');
  await c.reply(r.responseData.translatedText);
}
const styles={neon:['#10252a','#76ffdb'],glitch:['#202037','#ff73ad'],cyber:['#111a2d','#66daff'],'3d':['#273145','#f5dfaf'],fire:['#30170f','#ffb363'],gold:['#252218','#e4bf6f'],matrix:['#0a180e','#82e38c']};
async function logo(c,arg,name) {
  if(name==='logo' || name==='ttp') {
    query(arg,'Enter the text for your logo.',32);
    if(name==='logo') return c.choose('tools',panel('🎨 TEXT LOGO',numbered(Object.keys(styles)),choiceHint(Object.keys(styles).length)),
      Object.keys(styles).map(s=>next=>logo(next,arg,s)));
  }
  query(arg,'Enter up to 32 characters.',32);
  await job(c,async dir=>{
    const [bg,fg]=styles[name] || styles.cyber, txt=arg.replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[k]));
    const width=name==='ttp'?512:900,height=name==='ttp'?512:500;
    const font=Math.min(105,Math.floor(width*1.35/Math.max(4,[...arg].length)));
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'"><rect width="100%" height="100%" fill="'+bg+'"/><text x="50%" y="54%" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-size="'+font+'" font-weight="bold" fill="'+fg+'">'+txt+'</text></svg>';
    const img=require('sharp')(Buffer.from(svg));
    if (name==='ttp') await c.send({sticker:await img.webp().toBuffer()});
    else await c.send({image:await img.png().toBuffer(),caption:'Kanishka NET · '+name});
  });
}
async function dictionary(c,arg){
  if(!/^[a-z][a-z'-]{0,40}$/i.test(arg))throw new UserError('Usage ❯ '+c.prefix+'define <English word>');
  const data=await json('https://api.dictionaryapi.dev/api/v2/entries/en/'+encodeURIComponent(arg));
  const entry=data[0],meaning=entry?.meanings?.[0],definition=meaning?.definitions?.[0];
  if(!definition?.definition)throw new UserError('No definition found.');
  await c.reply(panel('📖 DICTIONARY',[['Word',entry.word],['Type',meaning.partOfSpeech]],definition.definition+
    (definition.example?'\n\nExample: '+definition.example:'')+'\n\n'+(entry.sourceUrls?.[0]||'https://dictionaryapi.dev/')));
}
async function lyrics(c,arg){
  query(arg,'Usage ❯ '+c.prefix+'lyrics <song and artist>',150);
  const data=await json('https://lrclib.net/api/search?q='+encodeURIComponent(arg));
  const rows=Array.isArray(data)?data.filter(r=>r.trackName&&r.artistName).slice(0,5):[];
  if(!rows.length)throw new UserError('No matching lyrics found.');
  await c.choose('tools',panel('🎵 LYRICS SEARCH',numbered(rows.map(r=>r.trackName+' · '+r.artistName)),choiceHint(rows.length)),
    rows.map(r=>next=>next.reply(panel('🎵 LYRICS',[['Song',r.trackName],['Artist',r.artistName]],
      (r.instrumental?'Instrumental track.':String(r.plainLyrics||r.syncedLyrics||'No lyrics text is available.').slice(0,9000))+'\n\nSource: https://lrclib.net/'))));
}
module.exports={section:'tools',calc,commands:[
  {...cmd('wiki wikipedia','Look up a topic in Sinhala or English',wiki),section:'education'},
  {...cmd('define dictionary','English meanings and examples',dictionary),section:'education'},
  {...cmd('lyrics lerycs','Find lyrics by song and artist',lyrics),section:'education'},
  cmd('weather wether','Current city weather',weather),cmd('currency','Convert currency',currency),
  {...cmd('calc math','Calculate an expression',(c,a)=>c.reply(panel('🧮 CALCULATOR',[['Expression',a],['Result',String(calc(a.replace(/−/g,'-')))]]))),section:'education'},
  cmd('qr toqr','Make a QR code',qr),cmd('readqr','Read a QR image',readQr),cmd('tts','Make a Sinhala or English voice note',tts),
  cmd('tr translate','Translate a short text',translate),cmd('logo neon glitch cyber 3d fire gold matrix ttp','Make a text logo or sticker',logo),
  cmd('github','Look up a GitHub user',async(c,a)=>{
    if(!/^[\w-]{1,39}$/.test(a)) throw new UserError('Enter a GitHub username.');
    const r=await json('https://api.github.com/users/'+a);await c.reply((r.name || r.login)+'\n'+r.public_repos+' public repositories · '+r.followers+' followers\n'+r.html_url);
  }),
  cmd('npm','Look up an npm package',async(c,a)=>{
    if(!/^(?:@[\w.-]+\/)?[\w.-]{1,100}$/.test(a)) throw new UserError('Enter an npm package name.');
    const r=await json('https://registry.npmjs.org/'+encodeURIComponent(a)+'/latest');
    await c.reply(r.name+' · '+r.version+'\n'+String(r.description || '').slice(0,300)+'\nhttps://www.npmjs.com/package/'+a);
  }),
  {...cmd('quiz mathgame','Play a quick arithmetic round',async c=>{
    const {randomInt}=require('node:crypto'), a=randomInt(2,20),b=randomInt(2,15),n=a*b,opts=[n-2,n+3,n],slot=randomInt(3);
    [opts[2],opts[slot]]=[opts[slot],opts[2]];
    await c.choose('games',panel('🧮 QUICK MATHS',[['Question',a+' × '+b+' = ?']],numbered(opts).join('\n')+'\n\n'+choiceHint(opts.length)),opts.map(v=>next=>next.reply(v===n?'Correct · '+n:'The answer is '+n+'.')));
  }),section:'games'}
]};
