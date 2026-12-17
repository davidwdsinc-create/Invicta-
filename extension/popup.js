const statusEl=document.getElementById('status'),detailEl=document.getElementById('detail');
async function refresh(){const d=await chrome.storage.local.get(['invictaEndpoint','invictaToken','invictaLastSync','invictaLastMessage','invictaLastOk','invictaRulesVersion']);if(!d.invictaEndpoint||!d.invictaToken){statusEl.textContent='Falta conectar';statusEl.className='status warn';detailEl.textContent='Configure o endereço do Invicta e seu código de pareamento.';return;}statusEl.textContent=d.invictaLastOk===false?'Não sincronizou':d.invictaLastSync?'Conectado':'Pronto para sincronizar';statusEl.className=`status ${d.invictaLastOk===false?'bad':'ok'}`;detailEl.textContent=d.invictaLastMessage||'Abra o CV logado e clique em sincronizar.';}
async function sync(){statusEl.textContent='Sincronizando…';statusEl.className='status warn';const r=await chrome.runtime.sendMessage({type:'INVICTA_SYNC_NOW'});statusEl.textContent=r.ok?'Sincronizado':'Não sincronizou';statusEl.className=`status ${r.ok?'ok':'bad'}`;detailEl.textContent=r.message;}
document.getElementById('connect').onclick=sync;document.getElementById('sync').onclick=sync;document.getElementById('options').onclick=()=>chrome.runtime.openOptionsPage();refresh();
const testDetail=document.getElementById('testDetail');
async function testStageTask(){
  const button=document.getElementById('testStageTask');
  button.disabled=true;testDetail.textContent='Pedindo comando ao servidor e executando no CV…';
  try{
    const r=await chrome.runtime.sendMessage({type:'INVICTA_TEST_LUIZ'});
    testDetail.textContent=r.message||r.error||'Sem resposta da extensão.';
  }catch(e){testDetail.textContent=e.message;}
  finally{button.disabled=false;}
}
document.getElementById('testStageTask').onclick=testStageTask;
