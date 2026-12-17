const endpoint=document.getElementById('endpoint'),token=document.getElementById('token'),result=document.getElementById('result');
chrome.storage.local.get(['invictaEndpoint','invictaToken']).then(d=>{endpoint.value=d.invictaEndpoint||'';token.value=d.invictaToken||'';});
document.getElementById('save').onclick=async()=>{
 const clean=endpoint.value.trim().replace(/\/$/,'');
 try{
  const u=new URL(clean);if(u.protocol!=='https:'&&u.hostname!=='localhost'&&u.hostname!=='127.0.0.1')throw new Error('Use o endereço público https do Invicta.');
  await chrome.permissions.request({origins:[`${u.origin}/*`]}).catch(()=>false);
  await chrome.storage.local.set({invictaEndpoint:clean,invictaToken:token.value.trim()});
  const r=await chrome.runtime.sendMessage({type:'INVICTA_SYNC_NOW'});
  result.textContent=r.ok?r.message:`Salvo. ${r.message}`;
 }catch(e){result.textContent=e.message;}
};
