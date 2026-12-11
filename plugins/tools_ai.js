'use strict';
const {cmd,ordinary}=require('../utils/messages');
const {UserError,json}=require('../utils/ui');
const {creator,persona}=require('../config');
const media=require('../utils/attachments');
const directive='You are Kanishka MD, the WhatsApp assistant for Kanishka NET. Your creator is MR. AMILA KANIHAKA. Answer in the language of the user, including Sinhala and Singlish. Keep replies clear, age-appropriate and concise. You are software. You have no access to the phone, secrets or other chats.';
function identityAnswer(text) {
  const who=/(who|whose|kauda|kawda|kawudha|kawda|kavuda|කවුද|කව්ද|කවුරු|කවු[රුද]|මොකක්ද|mokakda)/iu;
  if (who.test(text) && /(creat|ma[dk]e|maker|built|develop|owner|had[au]|hedu|හැදු|හදපු|හදලා|නිර්මා|අයිති)/iu.test(text))
    return /[අ-෴]|kauda|kawda|hadapu/i.test(text)?'මම Kanishka MD. මාව නිර්මාණය කළේ '+creator+'.':'I’m Kanishka MD. My creator is '+creator+'.';
  if (/^(who are you|what(?:’s|'s| is) your name|oya kauda|oyage nama mokakda|ඔයා කවුද|ඔයාගේ නම මොකක්ද)[?!. ]*$/iu.test(text)) return 'මම Kanishka MD, Kanishka NET WhatsApp assistant.';
}
async function ai(c,arg,name) {
  if (!arg || arg.length>3000) throw new UserError('Send a question of up to 3,000 characters.');
  const known=identityAnswer(arg);
  if (known) return c.reply(known);
  const groq=process.env.GROQ_API_KEY,gemini=process.env.GEMINI_API_KEY;
  if (!groq && !gemini) return c.reply('මම Kanishka MD. Commands බලන්න '+c.prefix+'menu යවන්න. General AI chat needs a Gemini or Groq key in the host settings.');
  async function useGroq() {
    const r=await json('https://api.groq.com/openai/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+groq,'Content-Type':'application/json'},
      body:JSON.stringify({model:process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',max_completion_tokens:500,messages:[{role:'system',content:directive},{role:'user',content:arg}]})});
    return r.choices?.[0]?.message?.content;
  }
  async function useGemini() {
    const model=encodeURIComponent(process.env.GEMINI_MODEL || 'gemini-3.6-flash');
    const r=await json('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{method:'POST',headers:{'x-goog-api-key':gemini,'Content-Type':'application/json'},
      body:JSON.stringify({systemInstruction:{parts:[{text:directive}]},contents:[{role:'user',parts:[{text:arg}]}],generationConfig:{maxOutputTokens:800}})});
    return r.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text || '').join('');
  }
  const providers=name==='groq' || name==='gpt' ? [groq&&useGroq,gemini&&useGemini] : [gemini&&useGemini,groq&&useGroq];
  for (const ask of providers.filter(Boolean)) {
    try { const answer=await ask(); if (answer) return c.reply('*'+persona+'*\n'+answer.slice(0,3500)); } catch {}
  }
  throw new UserError('AI is temporarily unavailable. Check the provider key, model and quota.');
}
module.exports={section:'studio',identityAnswer,commands:[
  cmd('ai ask gemini gpt groq code','Ask Kanishka MD',ai),
  {...cmd('vv rvo','Save your regular media or request a sender-approved copy',media.requestShare,'owner'),section:'settings'},
  {...cmd('share','Approve a requested media copy',media.acceptShare),section:'tools'},
  {...cmd('save vvh','Save your own regular attachment',async c=>{
    const direct=ordinary(c.raw);
    if (!direct && !c.myIds.concat(c.actor).includes(c.quoteSender)) throw new UserError('Use your own regular attachment or request a new copy with '+c.prefix+'vv.');
    await media.sendCopy(c,direct || media.pick(c));
  },'owner'),section:'settings'},
  ...[['s sticker','Make a photo or short video sticker'],['toimg','Convert a sticker to PNG'],['tovideo','Convert a sticker to MP4'],['tomp3','Extract MP3 audio'],['tovn toptt','Make a voice note'],['bass nightcore slow fast robot reverse','Apply an audio effect']].map(([n,d])=>({...cmd(n,d,media.convert),section:'tools'}))
]};
