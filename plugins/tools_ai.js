'use strict';
const {cmd,ordinary}=require('../utils/messages');
const {UserError}=require('../utils/ui');
const {creator,persona}=require('../config');
const media=require('../utils/attachments');
function identityAnswer(text) {
  const who=/(who|whose|kauda|kawda|kawudha|kawda|kavuda|කවුද|කව්ද|කවුරු|කවු[රුද]|මොකක්ද|mokakda)/iu;
  if (/(?:\b(?:you|your|bot|kanishka|oya|oyawa|oyage|obawa|ube)\b|ඔයා|ඔබ|උඹ|නුඹ)/iu.test(text) && who.test(text) && /(creat|ma[dk]e|maker|built|develop|owner|had[au]|hedu|හැදු|හදපු|හදලා|නිර්මා|අයිති)/iu.test(text))
    return /[අ-෴]|kauda|kawda|hadapu/i.test(text)?'මම '+persona+'. මාව නිර්මාණය කළේ '+creator+'.':'I’m '+persona+'. My creator is '+creator+'.';
  if (/^(who are you|what(?:’s|'s| is) your name|oya kauda|oyage nama mokakda|ඔයා කවුද|ඔයාගේ නම මොකක්ද)[?!. ]*$/iu.test(text)) return 'මම '+persona+', Kanishka NET WhatsApp assistant.';
}
async function ai(c,arg,name) {
  if (!arg || arg.length>3000) throw new UserError('Send a question of up to 3,000 characters.');
  const known=identityAnswer(arg);
  if (known) return c.reply(known);
  const answer=await require('../utils/ai').answer(c,arg,['groq','gpt'].includes(name)?'groq':'gemini');
  await c.reply('*'+persona+'*\n\n'+answer);
}
module.exports={section:'studio',identityAnswer,commands:[
  cmd('ai ask gemini gpt groq code','Ask Kanishka Net-MD',ai),
  cmd('clearai','Forget your short AI conversation',c=>{require('../utils/ai').clear(c);return c.reply('Your AI conversation memory was cleared.');}),
  ...[['study explain','Explain a topic step by step'],['summarize summary','Summarize text you provide']].map(([names,desc])=>({...cmd(names,desc,(c,a,n)=>{
    if(!a)throw new UserError('Usage ❯ '+c.prefix+n+' <topic or text>');
    return ai(c,(n==='study'||n==='explain'?'Explain this topic step by step with a short example: ':'Summarize the following text, keeping the key facts: ')+a,'ai');
  }),section:'education'})),
  {...cmd('vv rvo','Save your regular media or request a sender-approved copy',media.requestShare,'owner'),section:'settings'},
  {...cmd('share','Approve a requested media copy',media.acceptShare),section:'tools'},
  {...cmd('save vvh','Save your own regular attachment',async c=>{
    const direct=ordinary(c.raw);
    if (!direct && !c.myIds.concat(c.actor).includes(c.quoteSender)) throw new UserError('Use your own regular attachment or request a new copy with '+c.prefix+'vv.');
    await media.sendCopy(c,direct || media.pick(c));
  },'owner'),section:'settings'},
  ...[['s sticker styker','Make a photo or short video sticker'],['toimg','Convert a sticker to PNG'],['tovideo','Convert a sticker to MP4'],['tomp3','Extract MP3 audio'],['tovn toptt','Make a voice note'],['bass nightcore slow fast robot reverse','Apply an audio effect']].map(([n,d])=>({...cmd(n,d,media.convert),section:'tools'}))
]};
