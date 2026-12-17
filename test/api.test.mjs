import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {spawn} from 'node:child_process';
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'invicta-'));const data=path.join(dir,'local.json');const port=3199;const base=`http://127.0.0.1:${port}`;
const env={...process.env,PORT:String(port),INVICTA_DATA_FILE:data,SESSION_SECRET:'test-secret',NODE_ENV:'test'};delete env.DATABASE_URL;
// seed known test codes through script names then replace hashes via direct store import in child? Simpler: run seed and parse output.
const seed=spawn('node',['scripts/create-codes.mjs','Beatriz Alves','Davi','Simão'],{cwd:new URL('..',import.meta.url),env});let out='';seed.stdout.on('data',d=>out+=d);await new Promise((r,j)=>seed.on('close',c=>c?j(new Error(out)):r()));
const codes=[...out.matchAll(/(?:equipe|pareamento extensão): (\S+)/g)].map(m=>m[1]);const [managerWeb,daviWeb,daviPair,simaoWeb,simaoPair]=codes;assert.equal(codes.length,5,out);
const server=spawn('node',['server.js'],{cwd:new URL('..',import.meta.url),env,stdio:'ignore'});
try{
 for(let i=0;i<50;i++){try{if((await fetch(base+'/api/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const call=async(p,{method='POST',body={},token,cookie}={})=>{const r=await fetch(base+p,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{}),...(cookie?{Cookie:cookie}:{})},body:method==='GET'?undefined:JSON.stringify(body)});return{r,d:await r.json().catch(()=>({}))};};
 assert.equal((await call('/api/extension/heartbeat',{token:'errado'})).r.status,401);
 assert.equal((await call('/api/extension/heartbeat',{token:daviPair,body:{cvLoggedIn:true}})).r.status,200);
 const lead={cvcrmId:123,name:'Cliente Teste Local',phone:'+5511999999999',product:'WStay Perdizes',stage:'tentativa',dueAt:'2026-12-16T13:00:00.000Z'};
 assert.equal((await call('/api/extension/push-snapshot',{token:daviPair,body:{leads:[lead]}})).d.received,1);
 await call('/api/extension/push-snapshot',{token:simaoPair,body:{leads:[{...lead,cvcrmId:456,name:'Outro'}]}});
 const login=await call('/api/login',{body:{code:daviWeb}});const cookie=login.r.headers.get('set-cookie').split(';')[0];assert.equal(login.r.status,200);
 let state=(await call('/api/state',{method:'GET',cookie})).d;assert.deepEqual(state.leads.map(l=>l.cvcrmId),[123]);assert.equal(state.brokers[0].connected,true);
 const reg=await call('/api/register-update',{cookie,body:{cvcrmId:123,kind:'whatsapp',text:'Chamei o cliente no WhatsApp.'}});assert.equal(reg.r.status,201);
 state=(await call('/api/state',{method:'GET',cookie})).d;assert.equal(state.leads[0].dueAt,lead.dueAt,'registrar não pode segurar/mudar vencimento');
 const queueId=reg.d.item.id;
 assert.equal((await call('/api/extension/pull-queue',{token:simaoPair})).d.items.length,0,'fila isolada');
 assert.equal((await call('/api/extension/confirm-sync',{token:simaoPair,body:{queueId,ok:true}})).r.status,403);
 assert.equal((await call('/api/extension/pull-queue',{token:daviPair})).d.items.length,1);
 await call('/api/extension/confirm-sync',{token:daviPair,body:{queueId,ok:false,error:'CV caiu'}});
 state=(await call('/api/state',{method:'GET',cookie})).d;assert.equal(state.leads[0].dueAt,lead.dueAt,'falha mantém vencimento');assert.equal(state.queue[0].status,'failed');
 await call('/api/retry',{cookie,body:{queueId}});await call('/api/extension/pull-queue',{token:daviPair});
 await call('/api/extension/confirm-sync',{token:daviPair,body:{queueId,ok:true,annotationId:'999',dueAt:'2026-12-17T13:00:00.000Z'}});
 state=(await call('/api/state',{method:'GET',cookie})).d;assert.equal(state.leads[0].dueAt,'2026-12-17T13:00:00.000Z');assert.equal(state.queue[0].status,'confirmed');
 const mlogin=await call('/api/login',{body:{code:managerWeb}});const mcookie=mlogin.r.headers.get('set-cookie').split(';')[0];
 state=(await call('/api/state',{method:'GET',cookie:mcookie})).d;assert.equal(state.brokers.length,2);assert.equal(state.leads.length,2);
 // Regras versionadas + comandos (extensão fina)
 assert.equal((await call('/api/extension/rules',{method:'GET',token:'errado'})).r.status,401);
 const rules=(await call('/api/extension/rules',{method:'GET',token:daviPair})).d;
 assert.equal(rules.rules.safety.remoteCode,false);
 assert.deepEqual(rules.rules.safety.allowedActionTypes,['stage_task']);
 assert.ok(rules.rules.version);
 const created=await call('/api/extension/commands/test-luiz',{token:daviPair});
 assert.equal(created.r.status,201);assert.equal(created.d.item.lead.cvcrmId,27592);
 assert.equal(created.d.item.params.stage,'atendimento');assert.equal(created.d.item.params.task.time,'20:00');
 const dup=await call('/api/extension/commands/test-luiz',{token:daviPair});
 assert.equal(dup.d.duplicate,true);assert.equal(dup.d.item.id,created.d.item.id,'comando idempotente');
 assert.equal((await call('/api/extension/commands/pull',{token:simaoPair})).d.items.length,0,'comando isolado por corretor');
 const pulled=(await call('/api/extension/commands/pull',{token:daviPair})).d;
 assert.equal(pulled.items.length,1);assert.equal(pulled.rules.version,rules.rules.version);
 assert.equal((await call('/api/extension/commands/result',{token:simaoPair,body:{commandId:created.d.item.id,ok:true}})).r.status,403);
 const done=await call('/api/extension/commands/result',{token:daviPair,body:{commandId:created.d.item.id,ok:true,stageAfter:'atendimento',taskAt:'17/12/2026 20:00',taskConfirmed:true,dueAt:'2026-12-18T13:51:00.000Z'}});
 assert.equal(done.d.item.status,'confirmed');assert.equal(done.d.item.result.taskConfirmed,true);
 const bad=await call('/api/commands',{cookie,body:{cvcrmId:123,stage:'perdido',taskTime:'20:00'}});
 assert.equal(bad.r.status,400,'etapa fora da lista fechada recusada');
 const webCmd=await call('/api/commands',{cookie,body:{template:'luiz-test'}});
 assert.equal(webCmd.r.status,201);
 console.log('OK: auth, heartbeat, snapshot/fila isolados, confirmação cruzada recusada, falha mantém vencimento, sucesso atualiza, dash gerente.');
}finally{server.kill();}
