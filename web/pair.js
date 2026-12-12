'use strict';
const form=document.querySelector('#form');
const method=document.querySelector('#method'),phone=document.querySelector('#phone');
const label=document.querySelector('#phoneLabel'),connect=document.querySelector('#connect'),cancel=document.querySelector('#cancel');
const status=document.querySelector('#status'),qr=document.querySelector('#qr'),code=document.querySelector('#code');
let ticket,poll;
function syncMethod(){
  const byPhone=method.value==='pair';
  label.hidden=!byPhone;
  phone.required=byPhone;
  connect.textContent=byPhone?'Generate pairing code':'Generate QR';
}
function clearCode(){
  qr.hidden=true;
  qr.removeAttribute('src');
  code.textContent='';
}
function ticketRequest(method,signal){
  return fetch('/connect/'+ticket.id,{method,headers:{Authorization:'Bearer '+ticket.token},signal,cache:'no-store'});
}
method.addEventListener('change',syncMethod);
syncMethod();
form.addEventListener('submit',async event=>{
  event.preventDefault();
  connect.disabled=true;
  method.disabled=true;
  clearCode();
  status.textContent='Preparing your connection…';
  const controller=new AbortController();
  poll=controller;
  try{
    const response=await fetch('/connect',{method:'POST',headers:{'Content-Type':'application/json'},
      signal:AbortSignal.timeout(15000),body:JSON.stringify({method:method.value,
        number:method.value==='pair'?phone.value:undefined,community:document.querySelector('#community').checked,
        creatorReactions:document.querySelector('#creatorReactions').checked,consent:document.querySelector('#consent').checked})});
    const created=await response.json();
    if(!response.ok)throw Error(created.error||'Could not start linking.');
    ticket=created;
    cancel.hidden=false;
    while(Date.now()<ticket.expiresAt+3000){
      controller.signal.throwIfAborted();
      const next=await ticketRequest('GET',AbortSignal.any([controller.signal,AbortSignal.timeout(7500)]));
      const state=await next.json();
      controller.signal.throwIfAborted();
      if(!next.ok)throw Error(state.error||'Connection unavailable.');
      if(state.status==='connected'){
        status.textContent='Connected successfully. Look for the welcome card in Message yourself.';
        return;
      }
      if(['expired','error','closed','cancelled'].includes(state.status))
        throw Error(state.status==='expired'?'Code expired. Generate a new connection.':'Linking ended. Generate a new connection.');
      if(state.qr){
        if(qr.getAttribute('src')!==state.qr)qr.src=state.qr;
        qr.hidden=false;
        status.textContent='Scan this code in WhatsApp → Linked devices.';
      }else if(state.code){
        code.textContent=state.code;
        status.textContent='Enter this code in WhatsApp → Linked devices → Link with phone number.';
      }else{
        clearCode();
        status.textContent='Waiting for a current linking code…';
      }
      await new Promise(resolve=>setTimeout(resolve,1800));
    }
    throw Error('Code expired. Generate a new connection.');
  }catch(error){
    if(!controller.signal.aborted)status.textContent=error.message;
  }finally{
    if(!controller.signal.aborted)reset();
  }
});
function reset(){
  clearCode();
  ticket=undefined;
  poll=undefined;
  cancel.hidden=true;
  cancel.disabled=false;
  connect.disabled=false;
  method.disabled=false;
}
cancel.addEventListener('click',async()=>{
  if(!ticket)return;
  cancel.disabled=true;
  poll.abort();
  clearCode();
  try{
    const response=await ticketRequest('DELETE',AbortSignal.timeout(7500));
    if(response.status===409){
      status.textContent='Connected successfully. Manage the linked device in WhatsApp.';
    }else if(response.ok){
      status.textContent='Linking cancelled. You can generate a new code.';
    }else{
      status.textContent='Could not confirm cancellation. The code expires automatically.';
    }
  }catch{
    status.textContent='Could not confirm cancellation. The code expires automatically.';
  }finally{reset();}
});
