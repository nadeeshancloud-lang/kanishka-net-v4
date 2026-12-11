'use strict';
const cfg=require('../config');
const {cmd}=require('../utils/messages');
const {job}=require('../utils/jobs');
const media=require('../utils/ytdlp');
const {size,json,UserError}=require('../utils/ui');
const families={tt:'tiktok',tiktok:'tiktok',fb:'facebook',facebook:'facebook',in:'instagram',ig:'instagram',insta:'instagram',twitter:'twitter',x:'twitter',soundcloud:'soundcloud',pin:'pinterest',pinterest:'pinterest',threads:'threads'};
async function preview(c,url,kind) {
  const info=await job(c,dir=>media.inspect(url,dir));
  const items=media.choices(info).filter(x=>!kind || x.kind===kind);
  if (!items.length) throw new UserError('No compatible format fits the '+size(cfg.maxBytes)+' upload limit.');
  const title=String(info.title || 'Media').replace(/[\\/:*?"<>|\u0000-\u001f]/g,' ').slice(0,85).trim() || 'Media';
  await c.choose('downloads',media.details(info,items),items.map(opt=>next=>job(next,async dir=>{
    const result=await media.download(url,opt,dir);
    const caption=title+'\n'+opt.label+' · '+size(result.bytes)+' ('+result.bytes.toLocaleString('en-US')+' bytes)';
    if (opt.kind==='audio') {
      try { await next.send({audio:{url:result.file},mimetype:'audio/mpeg',fileName:title+'.mp3'}); }
      catch { await next.send({document:{url:result.file},mimetype:'audio/mpeg',fileName:title+'.mp3',caption}); return; }
      await next.reply(caption);
    } else {
      try { await next.send({video:{url:result.file},mimetype:'video/mp4',fileName:title+'.mp4',caption}); }
      catch { await next.send({document:{url:result.file},mimetype:'video/mp4',fileName:title+'.mp4',caption}); }
    }
  })));
}
async function source(c,arg,name) {
  const family=families[name], kind=['song','cong','play','ytmp3','ringtone'].includes(name)?'audio':['video','yt','ytmp4'].includes(name)?'video':undefined;
  if (!arg) throw new UserError('Send '+c.prefix+name+' followed by '+(family?'a public '+family+' link.':'a title or supported HTTPS link.'));
  if (/^[a-z][a-z\d+.-]*:/i.test(arg)) return preview(c,media.sourceLink(arg,family),kind);
  if (family) throw new UserError('Use a public '+family+' link with '+c.prefix+name+'.');
  const rows=await job(c,dir=>media.search(arg,dir));
  if (!rows.length) throw new UserError('No matching videos found.');
  return c.choose('downloads','*YouTube search*\n\n'+rows.map((r,i)=>(i+1)+'. '+r.title).join('\n')+'\n\nReply to this card to see formats and sizes.',
    rows.map(r=>next=>preview(next,r.url,kind)));
}
const familyRatings=new Set(['G','PG','PG-13','TV-Y','TV-Y7','TV-Y7-FV','TV-G','TV-PG','U','U/A 7+','U/A 13+']);
function rated(row) { return familyRatings.has(row.contentAdvisoryRating) && row.trackExplicitness!=='explicit' && row.collectionExplicitness!=='explicit'; }
async function movies(c,arg,name) {
  if (!arg || arg.length>130) throw new UserError('Enter a film or series title.');
  const tv=['tv','series'].includes(name);
  let rows=[];
  for (const country of ['LK','US']) {
    const qs=new URLSearchParams({term:arg,entity:tv?'tvSeason':'movie',country,limit:'16',explicit:'No'});
    const data=await json('https://itunes.apple.com/search?'+qs);
    rows=(data.results || []).filter(r=>rated(r) && (r.trackViewUrl || r.collectionViewUrl)).slice(0,5);
    if (rows.length) break;
  }
  if (!rows.length) throw new UserError('No titles with a supported family rating were found.');
  const label=r=>r.trackName || r.collectionName;
  const detail=(next,r)=>next.card('movies','*'+label(r)+'*\n'+[r.releaseDate?.slice(0,4),r.primaryGenreName,r.contentAdvisoryRating].filter(Boolean).join(' · ')+
    '\n\n'+String(r.longDescription || r.shortDescription || '').slice(0,400)+'\n\nApple TV · '+(r.trackViewUrl || r.collectionViewUrl)+
    (r.previewUrl?'\nOfficial trailer · '+r.previewUrl:'')+(name==='imdb'?'\nIMDb title search · https://www.imdb.com/find/?q='+encodeURIComponent(label(r)):''));
  if (rows.length===1) return detail(c,rows[0]);
  await c.choose('movies','*'+(tv?'TV series':'Movies')+'*\n\n'+rows.map((r,i)=>(i+1)+'. '+label(r)+' · '+(r.releaseDate || '').slice(0,4)).join('\n')+
    '\n\nReply to this card for ratings, details and available trailers.',rows.map(r=>next=>detail(next,r)));
}
module.exports={section:'downloads',rated,commands:[
  cmd('song cong play ytmp3 ringtone','Find MP3 audio and sizes',source),
  cmd('video yt ytmp4','Find MP4 video and sizes',source),
  cmd('yts','Search YouTube by title',source),cmd('dl dn','Choose audio or video',source),
  cmd('tt tiktok','TikTok links',source),cmd('fb facebook','Facebook links',source),cmd('in ig insta','Instagram links',source),
  cmd('twitter x','X video links',source),cmd('soundcloud','SoundCloud audio',source),cmd('pin pinterest','Pinterest video links',source),
  {...cmd('mv movie imdb trailer','Film details and official trailers',movies),section:'movies'},
  {...cmd('series tv','Look up TV series',movies),section:'movies'}
]};
