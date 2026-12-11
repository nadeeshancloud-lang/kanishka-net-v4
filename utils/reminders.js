'use strict';
const crypto=require('node:crypto');
const path=require('node:path');
const {readJson,writeJson}=require('../config');
const {UserError}=require('./ui');
function reminders(directory,clock=Date.now) {
  const file=path.join(directory,'reminders.json');
  let list=readJson(file,[]),busy=false;
  if(!Array.isArray(list)) throw Error('Check reminders.json');
  function save(next) {writeJson(file,next);list=next;}
  return {
    add(arg){
      const m=arg.match(/^(\d{1,4})\s+([\s\S]{1,500})$/);
      if(!m || Number(m[1])<1 || Number(m[1])>1440) throw new UserError('Use a time in minutes (1–1440), then your reminder.');
      if(list.length>=20) throw new UserError('This account has 20 pending reminders.');
      const entry={id:crypto.randomBytes(5).toString('hex'),messageId:'3EB0'+crypto.randomBytes(12).toString('hex').toUpperCase(),due:clock()+Number(m[1])*60_000,text:m[2]};
      save([...list,entry]);return entry.id;
    },
    list(){return list.map(r=>r.id+' · '+new Date(r.due).toISOString().slice(0,16).replace('T',' ')+' UTC · '+r.text.slice(0,50));},
    remove(id){if(!list.some(r=>r.id===id)) throw new UserError('Reminder ID not found.');save(list.filter(r=>r.id!==id));},
    async deliver(send){
      if(busy)return;busy=true;
      try{for(const entry of list.filter(r=>r.due<=clock())){
        if(!list.some(r=>r.id===entry.id))continue;
        await send({text:'Kanishka MD · Reminder\n'+entry.text},{messageId:entry.messageId});
        save(list.filter(r=>r.id!==entry.id));
      }}finally{busy=false;}
    }
  };
}
module.exports={reminders};
