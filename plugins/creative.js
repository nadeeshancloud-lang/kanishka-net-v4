'use strict';
const {cmd}=require('../utils/messages');
const {UserError,json}=require('../utils/ui');
const {job}=require('../utils/jobs');
const {pick,inputFile}=require('../utils/attachments');
const {creator}=require('../config');

async function imageJob(c,fn) {
  const media=pick(c);
  if (media?.type!=='image') throw new UserError('Attach or quote a regular photo.');
  return job(c,async dir=>fn(require('sharp')(await inputFile(media,dir),{limitInputPixels:20_000_000}).rotate()));
}
const safetySettings=['HARM_CATEGORY_SEXUALLY_EXPLICIT','HARM_CATEGORY_DANGEROUS_CONTENT','HARM_CATEGORY_HARASSMENT','HARM_CATEGORY_HATE_SPEECH'].map(category=>({category,threshold:'BLOCK_MEDIUM_AND_ABOVE'}));
async function gemini(parts,model,options={}) {
  if(!process.env.GEMINI_API_KEY) throw new UserError('Set GEMINI_API_KEY on the host to use this feature.');
  const url='https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent';
  const r=await json(url,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':process.env.GEMINI_API_KEY},
    body:JSON.stringify({contents:[{role:'user',parts}],safetySettings,generationConfig:options})});
  return r.candidates?.[0]?.content?.parts || [];
}
async function vision(c,arg,name) {
  if(!process.env.GEMINI_API_KEY) throw new UserError('Set GEMINI_API_KEY on the host for image analysis.');
  const instruction=['ocr','img2txt'].includes(name)?'Transcribe the visible text.':arg.slice(0,650) || 'Describe this picture.';
  return imageJob(c,async img=>{
    const buf=await img.resize({width:1100,height:1100,fit:'inside',withoutEnlargement:true}).jpeg({quality:80}).toBuffer();
    const parts=await gemini([{text:'You are Kanishka MD, created by '+creator+'. Give an age-appropriate response. '+instruction},
      {inlineData:{mimeType:'image/jpeg',data:buf.toString('base64')}}],process.env.GEMINI_MODEL || 'gemini-3.6-flash',{maxOutputTokens:750});
    const reply=parts.filter(p=>p.text && !p.thought).map(p=>p.text).join('\n');
    if(!reply) throw new UserError('No image description was available.');
    await c.reply('*Kanishka MD*\n'+reply.slice(0,3200));
  });
}
async function imagine(c,arg) {
  if(!arg || arg.length>600) throw new UserError('Enter an image description of up to 600 characters.');
  if(!process.env.GEMINI_API_KEY) throw new UserError('Set GEMINI_API_KEY on the host for AI images.');
  return job(c,async()=>{
    const result=await gemini([{text:'Create a family-friendly illustration appropriate for young audiences, with no sexual, graphic or hateful content. Subject: '+arg}],
      process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-image',{responseModalities:['TEXT','IMAGE']});
    const data=result.map(p=>p.inlineData).find(d=>d && ['image/png','image/jpeg','image/webp'].includes(d.mimeType));
    if(!data || data.data.length>12*1024*1024) throw new UserError('The provider did not return a supported image.');
    await c.send({image:Buffer.from(data.data,'base64'),caption:'Kanishka MD · AI studio'});
  });
}
function photoPdf(jpeg,w,h) {
  const length=Buffer.byteLength, pw=595,ph=842;
  const scale=Math.min((pw-40)/w,(ph-40)/h),dw=Math.round(w*scale),dh=Math.round(h*scale);
  const draw='q '+dw+' 0 0 '+dh+' '+Math.round((pw-dw)/2)+' '+Math.round((ph-dh)/2)+' cm /Photo Do Q';
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Photo 4 0 R >> >> /Contents 5 0 R >>',
    Buffer.concat([Buffer.from('<< /Type /XObject /Subtype /Image /Width '+w+' /Height '+h+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>\nstream\n'),jpeg,Buffer.from('\nendstream')]),
    '<< /Length '+length(draw)+' >>\nstream\n'+draw+'\nendstream'];
  const out=[Buffer.from('%PDF-1.4\n')], offsets=[0];let count=out[0].length;
  for(const [i,obj] of objects.entries()) {
    offsets.push(count);const entry=Buffer.concat([Buffer.from((i+1)+' 0 obj\n'),Buffer.from(obj),Buffer.from('\nendobj\n')]);out.push(entry);count+=entry.length;
  }
  out.push(Buffer.from('xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(v=>String(v).padStart(10,'0')+' 00000 n \n').join('')+
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+count+'\n%%EOF\n'));
  return Buffer.concat(out);
}
async function photo(c,arg,name) {
  return imageJob(c,async img=>{
    if(name==='pdf'){
      const r=await img.resize({width:2000,height:2000,fit:'inside',withoutEnlargement:true}).toColourspace('srgb').removeAlpha().jpeg({quality:86}).toBuffer({resolveWithObject:true});
      return c.send({document:photoPdf(r.data,r.info.width,r.info.height),mimetype:'application/pdf',fileName:'photo.pdf'});
    }
    const image=await img.resize({width:2160,height:2160,fit:'inside'}).sharpen().jpeg({quality:90}).toBuffer();
    await c.send({image,caption:'Enhanced photo'});
  });
}
function publicPage(arg) {
  let u;try{u=new URL(arg.includes('://')?arg:'https://'+arg);}catch{}
  if(!u || u.protocol!=='https:' || u.port || u.username || u.password || u.href.length>600 ||
    !/^(?:[\da-z-]+\.)+[a-z]{2,24}$/i.test(u.hostname) || /\.(local|localhost|internal|test|invalid|onion)$/i.test(u.hostname))
    throw new UserError('Enter a public HTTPS website address.');
  return u.href;
}
async function screenshot(c,arg) {
  const page=publicPage(arg);await job(c,async()=>{
    let endpoint=new URL('https://s.wordpress.com/mshots/v1/'+encodeURIComponent(page)+'?w=960');
    for(let i=0;i<4;i++){
      const r=await fetch(endpoint,{redirect:'manual',signal:AbortSignal.timeout(15_000)});
      if([301,302,303,307,308].includes(r.status)){
        const next=new URL(r.headers.get('location') || '/',endpoint);
        if(next.protocol!=='https:' || !/(^|\.)(wp\.com|wordpress\.com)$/.test(next.hostname)) break;
        endpoint=next;continue;
      }
      if(r.status!==200 || !r.headers.get('content-type')?.startsWith('image/') || Number(r.headers.get('content-length'))>3_000_000) break;
      const chunks=[];let length=0;
      for await(const chunk of r.body){length+=chunk.length;if(length>3_000_000) throw new UserError('The preview is too large.');chunks.push(chunk);}
      return c.send({image:Buffer.concat(chunks),caption:page});
    }
    throw new UserError('The public preview is still being prepared or unavailable. Try again shortly.');
  });
}
function xmlText(v) {
  return v.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').trim();
}
async function news(c) {
  const r=await fetch('https://www.adaderana.lk/rss.php',{signal:AbortSignal.timeout(12_000)});
  if(!r.ok) throw new UserError('Ada Derana headlines are temporarily unavailable.');
  const xml=(await r.text()).slice(0,400000);
  const rows=[...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].slice(0,4).map(m=>{
    const title=xmlText(m[1].match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '');
    const link=xmlText(m[1].match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '');
    return title && /^https?:\/\/(?:www\.)?adaderana\.lk\//i.test(link) ? title.slice(0,170)+'\n'+link : '';
  }).filter(Boolean);
  if(!rows.length) throw new UserError('No headlines available.');
  await c.reply('*Ada Derana · Sri Lanka*\n\n'+rows.join('\n\n'));
}
module.exports={section:'tools',publicPage,photoPdf,commands:[
  {...cmd('vision readimg ocr img2txt','Describe a photo or read its text',vision),section:'studio'},
  {...cmd('imagine imgai flux','Generate an illustration',imagine),section:'studio'},
  cmd('hd remini pdf','Enhance a photo or make a one-page PDF',photo),
  cmd('ss screenshot','Preview a public website',screenshot),cmd('news derana','Sri Lankan headlines',news),
  cmd('google','Open a web search',async(c,arg)=>{if(!arg || arg.length>200) throw new UserError('Enter a search term.');await c.reply('Google search\nhttps://www.google.com/search?safe=active&q='+encodeURIComponent(arg));}),
  cmd('getpp','Show your visible profile or group photo',async c=>{
    let url;try{url=await c.sock.profilePictureUrl(c.group?c.chat:c.sender,'image');}catch{}
    if(!url) throw new UserError('This profile photo is unavailable.');
    await c.send({image:{url},caption:c.group?'Group photo':'Your profile photo'});
  })
]};
