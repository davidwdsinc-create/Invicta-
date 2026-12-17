import crypto from 'node:crypto';
import {getStore,hashCode,verifyCode,newCode,publicPrincipal,addActivity,now,id,storageKind} from '../lib/store.js';
import {RULES,RULES_VERSION,luizTestCommand,validateStageTaskRequest} from '../lib/rules.js';

const secret=()=>process.env.SESSION_SECRET||(process.env.NODE_ENV==='production'?'':'invicta-local-dev-secret-change-me');
function sign(v){return crypto.createHmac('sha256',secret()).update(v).digest('base64url');}
function makeSession(p){const body=Buffer.from(JSON.stringify({sub:p.id,exp:Date.now()+7*864e5})).toString('base64url');return `${body}.${sign(body)}`;}
function readSession(req){try{const cookie=req.headers.cookie||'';const token=cookie.split(';').map(x=>x.trim()).find(x=>x.startsWith('invicta_session='))?.slice(16);if(!token||!secret())return null;const [body,sig]=token.split('.');if(sign(body)!==sig)return null;const data=JSON.parse(Buffer.from(body,'base64url'));return data.exp>Date.now()?data.sub:null;}catch{return null;}}
async function body(req){if(req.body&&typeof req.body==='object')return req.body;let s='';for await(const c of req){s+=c;if(s.length>2_000_000)throw new Error('payload grande');}return s?JSON.parse(s):{};}
function send(res,status,data,headers={}){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers});res.end(JSON.stringify(data));}
const clean=(v,n=500)=>String(v??'').trim().slice(0,n);
const stages=new Set(['aguardando','tentativa','atendimento','cancelado']);
function normalizeLead(x,brokerId){const cvcrmId=Number(x.cvcrmId||x.id);if(!cvcrmId||!stages.has(x.stage))return null;return{id:`${brokerId}:${cvcrmId}`,brokerId,cvcrmId,name:clean(x.name,160)||`Lead #${cvcrmId}`,phone:clean(x.phone,40)||null,product:clean(x.product,220)||null,stage:x.stage,dueAt:x.dueAt&&!Number.isNaN(Date.parse(x.dueAt))?new Date(x.dueAt).toISOString():null,dueLabel:clean(x.dueLabel,120)||null,url:clean(x.url,500)||null,snapshotAt:now()};}
async function principalByCode(data,code,field){return data.principals.find(p=>p.active!==false&&verifyCode(code,p[field]));}
async function extensionAuth(req,data){const code=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');const p=await principalByCode(data,code,'extensionCodeHash');return p?.role==='broker'?p:null;}
function ensureShape(data){for(const k of ['principals','leads','queue','activity','commands'])if(!Array.isArray(data[k]))data[k]=[];return data;}
function enqueueCommand(data,command){const dup=data.commands.find(c=>c.brokerId===command.brokerId&&c.type===command.type&&c.lead?.cvcrmId===command.lead.cvcrmId&&['pending','processing'].includes(c.status));if(dup)return{item:dup,duplicate:true};const item={...command,id:id(),status:'pending',attempts:0,createdAt:now(),leasedAt:null,confirmedAt:null,error:null,result:null};data.commands.push(item);addActivity(data,command.createdBy,`Comando ${command.type} para ${command.lead.name} aguardando a extensão.`);return{item,duplicate:false};}

export default async function handler(req,res){
  const url=new URL(req.url,'http://invicta.local'); const route=url.pathname.replace(/\/$/,'')||'/';
  try{
    if(route==='/api/health')return send(res,200,{ok:true,storage:storageKind(),time:now()});
    const store=getStore();
    if(route==='/api/login'&&req.method==='POST'){
      const {code}=await body(req); const result=await store.read(async data=>{const p=await principalByCode(data,code,'webCodeHash');return p?{p}:null;});
      if(!result)return send(res,401,{error:'Código não reconhecido.'});
      return send(res,200,{user:publicPrincipal(result.p)},{'Set-Cookie':`invicta_session=${makeSession(result.p)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${process.env.NODE_ENV==='production'?'; Secure':''}`});
    }
    if(route==='/api/logout'&&req.method==='POST')return send(res,200,{ok:true},{'Set-Cookie':'invicta_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'});

    // Extension contract (same names used by painel artifact)
    if(route.startsWith('/api/extension/')){
      const payload=req.method==='POST'?await body(req):{};
      const result=await store.tx(async data=>{ensureShape(data);
        const broker=await extensionAuth(req,data); if(!broker)return{status:401,data:{error:'Código de pareamento inválido ou revogado.'}};
        broker.lastHeartbeatAt=now(); if(typeof payload.cvLoggedIn==='boolean')broker.cvLoggedIn=payload.cvLoggedIn;
        if(route==='/api/extension/heartbeat')return{status:200,data:{ok:true,broker:publicPrincipal(broker),serverTime:now()}};
        if(route==='/api/extension/push-snapshot'){
          const leads=(Array.isArray(payload.leads)?payload.leads:[]).map(x=>normalizeLead(x,broker.id)).filter(Boolean);
          data.leads=data.leads.filter(l=>l.brokerId!==broker.id).concat(leads); broker.lastSnapshotAt=now(); broker.cvLoggedIn=true;
          addActivity(data,broker.name,`Sincronizou ${leads.length} lead(s) do CV.`);
          return{status:200,data:{ok:true,received:leads.length,snapshotAt:broker.lastSnapshotAt}};
        }
        if(route==='/api/extension/rules'){
          broker.rulesVersion=RULES_VERSION;
          return{status:200,data:{ok:true,rules:RULES}};
        }
        if(route==='/api/extension/commands/test-luiz'&&req.method==='POST'){
          const {item,duplicate}=enqueueCommand(data,luizTestCommand(broker.id,broker.name));
          return{status:duplicate?200:201,data:{ok:true,item,duplicate,rulesVersion:RULES_VERSION}};
        }
        if(route==='/api/extension/commands/pull'&&req.method==='POST'){
          const items=data.commands.filter(c=>c.brokerId===broker.id&&['pending','failed'].includes(c.status)&&(c.nextTryAt?Date.parse(c.nextTryAt)<=Date.now():true)).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)).slice(0,5);
          for(const c of items){c.status='processing';c.attempts=(c.attempts||0)+1;c.leasedAt=now();c.rulesVersion=RULES_VERSION;}
          return{status:200,data:{ok:true,items,rules:RULES}};
        }
        if(route==='/api/extension/commands/result'&&req.method==='POST'){
          const c=data.commands.find(x=>x.id===payload.commandId);if(!c)return{status:404,data:{error:'Comando não encontrado.'}};
          if(c.brokerId!==broker.id)return{status:403,data:{error:'Este comando pertence a outro corretor.'}};
          if(payload.ok){
            c.status='confirmed';c.confirmedAt=now();c.error=null;
            c.result={stageAfter:clean(payload.stageAfter,40)||null,taskAt:clean(payload.taskAt,40)||null,taskCreated:!!payload.taskCreated,taskAlready:!!payload.taskAlready,taskConfirmed:!!payload.taskConfirmed,dueAt:payload.dueAt&&!Number.isNaN(Date.parse(payload.dueAt))?new Date(payload.dueAt).toISOString():null,attempts:Array.isArray(payload.attempts)?payload.attempts.map(x=>clean(x,80)).slice(0,5):[]};
            const lead=data.leads.find(l=>l.brokerId===broker.id&&l.cvcrmId===c.lead.cvcrmId);
            if(lead){if(stages.has(c.result.stageAfter))lead.stage=c.result.stageAfter;if(c.result.dueAt)lead.dueAt=c.result.dueAt;lead.confirmedAt=now();}
            addActivity(data,broker.name,`Confirmou no CV o comando ${c.type} de ${c.lead.name}.`);
          }else{
            c.status='failed';c.error=clean(payload.error,500)||'Falha ao executar comando no CV.';c.nextTryAt=new Date(Date.now()+5*60*1000).toISOString();
            addActivity(data,broker.name,`Falhou o comando ${c.type} de ${c.lead.name}: ${c.error}`);
          }
          return{status:200,data:{ok:true,item:c}};
        }
        if(route==='/api/extension/pull-queue'){
          const items=data.queue.filter(q=>q.brokerId===broker.id&&['pending','failed'].includes(q.status)&&(q.nextTryAt?Date.parse(q.nextTryAt)<=Date.now():true)).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)).slice(0,10);
          for(const q of items){q.status='processing';q.attempts=(q.attempts||0)+1;q.leasedAt=now();}
          return{status:200,data:{ok:true,items}};
        }
        if(route==='/api/extension/confirm-sync'){
          const q=data.queue.find(x=>x.id===payload.queueId); if(!q)return{status:404,data:{error:'Item não encontrado.'}};
          if(q.brokerId!==broker.id)return{status:403,data:{error:'Este item pertence a outro corretor.'}};
          if(payload.ok){
            q.status='confirmed';q.confirmedAt=now();q.annotationId=clean(payload.annotationId,80)||null;q.error=null;
            const lead=data.leads.find(l=>l.brokerId===broker.id&&l.cvcrmId===q.cvcrmId);
            if(lead){if(payload.dueAt&&!Number.isNaN(Date.parse(payload.dueAt)))lead.dueAt=new Date(payload.dueAt).toISOString();if(stages.has(payload.stage))lead.stage=payload.stage;lead.confirmedAt=now();}
            addActivity(data,broker.name,`Confirmou no CV a atualização de ${q.leadName}.`);
          }else{
            q.status='failed';q.error=clean(payload.error,500)||'Falha ao lançar no CV.';q.nextTryAt=new Date(Date.now()+5*60*1000).toISOString();
            addActivity(data,broker.name,`Falhou o lançamento de ${q.leadName}: ${q.error}`);
          }
          return{status:200,data:{ok:true,item:q}};
        }
        return{status:404,data:{error:'Rota não encontrada.'}};
      });
      return send(res,result.status,result.data);
    }

    const userId=readSession(req); if(!userId)return send(res,401,{error:'Entre com seu código.'});
    const result=await store.tx(async data=>{ensureShape(data);
      const user=data.principals.find(p=>p.id===userId&&p.active!==false); if(!user)return{status:401,data:{error:'Sessão inválida.'}};
      const visibleBrokerIds=user.role==='manager'?data.principals.filter(p=>p.role==='broker').map(p=>p.id):[user.id];
      if(route==='/api/state'&&req.method==='GET'){
        const brokers=data.principals.filter(p=>p.role==='broker'&&visibleBrokerIds.includes(p.id)).map(publicPrincipal);
        const leads=data.leads.filter(l=>visibleBrokerIds.includes(l.brokerId)).sort((a,b)=>(a.dueAt||'9999').localeCompare(b.dueAt||'9999'));
        const queue=data.queue.filter(q=>visibleBrokerIds.includes(q.brokerId)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,100);
        const commands=data.commands.filter(c=>visibleBrokerIds.includes(c.brokerId)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,100);
        return{status:200,data:{user:publicPrincipal(user),brokers,leads,queue,commands,rulesVersion:RULES_VERSION,activity:data.activity.slice(0,50),serverTime:now(),storage:storageKind()}};
      }
      if(route==='/api/register-update'&&req.method==='POST'){
        const p=await body(req); const brokerId=user.role==='manager'?p.brokerId:user.id;
        const lead=data.leads.find(l=>l.brokerId===brokerId&&l.cvcrmId===Number(p.cvcrmId));
        if(!lead)return{status:404,data:{error:'Lead não encontrado nesta carteira.'}};
        if(!['whatsapp','ligacao','anotacao','organizacao'].includes(p.kind)||!clean(p.text,4000))return{status:400,data:{error:'Escolha o tipo e escreva o que aconteceu.'}};
        const item={id:id(),brokerId,cvcrmId:lead.cvcrmId,leadName:lead.name,kind:p.kind,text:clean(p.text,4000),status:'pending',attempts:0,createdAt:now(),createdBy:user.name,error:null};
        data.queue.push(item); addActivity(data,user.name,`Registrou ${p.kind} para ${lead.name}; aguardando confirmação no CV.`);
        return{status:201,data:{ok:true,item,warning:'Registrado no Invicta — ainda não segurado no CV.'}};
      }
      if(route==='/api/commands'&&req.method==='POST'){
        const p=await body(req);const brokerId=user.role==='manager'?p.brokerId:user.id;
        if(!data.principals.some(x=>x.id===brokerId&&x.role==='broker'))return{status:404,data:{error:'Corretor não encontrado.'}};
        const built=p.template==='luiz-test'?{command:luizTestCommand(brokerId,user.name)}:validateStageTaskRequest(p,brokerId,user.name);
        if(built.error)return{status:400,data:{error:built.error}};
        const {item,duplicate}=enqueueCommand(data,built.command);
        return{status:duplicate?200:201,data:{ok:true,item,duplicate,warning:'Comando criado — só confirma depois que a extensão executar e reler o CV.'}};
      }
      if(route==='/api/retry'&&req.method==='POST'){
        const p=await body(req);const q=data.queue.find(x=>x.id===p.queueId&&visibleBrokerIds.includes(x.brokerId));if(!q)return{status:404,data:{error:'Item não encontrado.'}};
        q.status='pending';q.nextTryAt=null;q.error=null;return{status:200,data:{ok:true,item:q}};
      }
      if(user.role!=='manager')return{status:403,data:{error:'Somente a gerente pode fazer isso.'}};
      if(route==='/api/brokers'&&req.method==='POST'){
        const p=await body(req);if(!clean(p.name,100))return{status:400,data:{error:'Informe o nome.'}};
        const webCode=newCode('EQUIPE'),extensionCode=newCode('PAREAR');
        const broker={id:id(),name:clean(p.name,100),role:'broker',active:true,webCodeHash:hashCode(webCode),extensionCodeHash:hashCode(extensionCode),lastHeartbeatAt:null,lastSnapshotAt:null};
        data.principals.push(broker);addActivity(data,user.name,`Cadastrou ${broker.name}.`);
        return{status:201,data:{broker:publicPrincipal(broker),webCode,extensionCode,warning:'Copie agora: os códigos não serão mostrados de novo.'}};
      }
      if(route==='/api/brokers/code'&&req.method==='POST'){
        const p=await body(req);const broker=data.principals.find(x=>x.id===p.brokerId&&x.role==='broker');if(!broker)return{status:404,data:{error:'Corretor não encontrado.'}};
        if(p.action==='revoke'){broker.extensionCodeHash=null;broker.lastHeartbeatAt=null;addActivity(data,user.name,`Revogou o pareamento de ${broker.name}.`);return{status:200,data:{ok:true,broker:publicPrincipal(broker)}};}
        const extensionCode=newCode('PAREAR');broker.extensionCodeHash=hashCode(extensionCode);addActivity(data,user.name,`Gerou novo pareamento para ${broker.name}.`);
        return{status:200,data:{ok:true,broker:publicPrincipal(broker),extensionCode,warning:'Copie agora: o código não será mostrado de novo.'}};
      }
      return{status:404,data:{error:'Rota não encontrada.'}};
    });
    return send(res,result.status,result.data);
  }catch(e){console.error(e);return send(res,500,{error:'Erro interno do Invicta.',detail:process.env.NODE_ENV==='production'?undefined:e.message});}
}
