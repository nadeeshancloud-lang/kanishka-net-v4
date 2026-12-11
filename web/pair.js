'use strict';
const form=document.querySelector('#form'),method=document.querySelector('#method'),phone=document.querySelector('#phone'),
  label=document.querySelector('#phoneLabel'),button=document.querySelector('#connect'),status=document.querySelector('#status'),
  qr=document.querySelector('#qr'),code=document.querySelector('#code');
let generation=0;
method.addEventListener('change',()=>{label.hidden=method.value!=='pair';button.textContent=method.value==='qr'?'Generate QR':'Generate pairing code';});
form.addEventListener('submit',async event=>{
  event.preventDefault();const own=++generation;
  button.disabled=true;qr.hidden=true;code.textContent='';status.textContent='Preparing your secure connection…';
  try{
    const response=await fetch('/connect',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({method:method.value,number:phone.value,consent:document.querySelector('#consent').checked})});
    const ticket=await response.json();
    if(!response.ok)throw Error(ticket.error||'Could not start linking.');
    const until=Date.now()+190000;
    while(generation===own&&Date.now()<until){
      const next=await fetch('/connect/'+ticket.id,{headers:{Authorization:'Bearer '+ticket.token},cache:'no-store'});
      const state=await next.json();if(!next.ok)throw Error(state.error||'Connection unavailable.');
      if(state.qr){qr.src=state.qr;qr.hidden=false;status.textContent='Scan this code in WhatsApp → Linked devices.';}
      if(state.code){code.textContent=state.code;status.textContent='Enter this code in WhatsApp → Linked devices → Link with phone number.';}
      if(state.status==='connected'){qr.hidden=true;code.textContent='';status.textContent='Connected successfully. Your private inbox will receive the welcome card.';return;}
      if(['expired','error','closed'].includes(state.status))throw Error(state.status==='expired'?'Code expired. Generate a new connection.':'Linking could not finish. Try again.');
      await new Promise(resolve=>setTimeout(resolve,1800));
    }
    throw Error('Code expired. Generate a new connection.');
  }catch(error){qr.hidden=true;code.textContent='';status.textContent=error.message;}
  finally{if(generation===own)button.disabled=false;}
});
