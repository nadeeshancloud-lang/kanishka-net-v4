'use strict';
const UPDATE_GROUP='https://chat.whatsapp.com/KCoOIUitKZF5KztrNlW5vX';
const pending=new WeakMap();
async function joinUpdates(sock,settings){
  if(!settings.value.communityUpdates || settings.value.communityJoined)return;
  if(pending.has(sock))return pending.get(sock);
  const task=(async()=>{
    const group=await sock.groupAcceptInvite(UPDATE_GROUP.split('/').pop());
    if(typeof group==='string' && /^[0-9-]+@g\.us$/.test(group))settings.update({communityJoined:group});
  })();
  pending.set(sock,task);
  try{await task;}finally{pending.delete(sock);}
}
module.exports={UPDATE_GROUP,joinUpdates};
