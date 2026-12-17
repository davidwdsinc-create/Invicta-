(() => {
  const clean=v=>(v||'').replace(/\s+/g,' ').trim();
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const STAGES={2:'aguardando',15:'tentativa',4:'atendimento',16:'cancelado'};
  function isLogin(doc=document){const t=clean(doc.body?.innerText).toLowerCase();return location.pathname==='/'||(/acesse sua conta|painéis de acesso|faça login/.test(t)&&!!doc.querySelector('input[type="password"],a[href="/corretor"]'));}
  function parseExact(v){const m=String(v||'').match(/(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?/);if(!m)return null;return new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6]||'00'}-03:00`).toISOString();}
  function parseRows(doc,stage){
    const out=[];
    for(const row of doc.querySelectorAll('table tbody tr')){
      const open=row.querySelector('a[href*="/corretor/comercial/leads/"][href*="/administrar"]');const m=open?.getAttribute('href')?.match(/\/leads\/(\d+)\/administrar/);if(!m)continue;
      const cvcrmId=Number(m[1]);const cells=[...row.querySelectorAll('td')].map(c=>clean(c.innerText||c.textContent));const text=clean(row.innerText||row.textContent);
      const contact=cells.find(c=>c.includes(`#${cvcrmId}`))||text;
      const titled=[...row.querySelectorAll('[title],[aria-label],[data-original-title],[data-bs-original-title]')].map(e=>e.getAttribute('title')||e.getAttribute('aria-label')||e.getAttribute('data-original-title')||e.getAttribute('data-bs-original-title')).find(v=>/\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}/.test(v||''));
      out.push({cvcrmId,name:clean(contact.split(`- #${cvcrmId}`)[0])||null,phone:contact.match(/\+\d{12,13}/)?.[0]||null,product:cells.find(c=>/Boulevard|Sem empreendimento/i.test(c))||null,stage,dueAt:parseExact(titled),dueLabel:text.match(/(Vencimento em|Vencido há)\s+[^|]+?(?=\s+(Lead sem tarefa|Tarefa vencida|Abrir|$))/i)?.[0]||(text.includes('--')?'--':null),url:new URL(open.getAttribute('href'),location.origin).href});
    }
    return out;
  }
  async function readStage(code){
    const leads=[];const seen=new Set();
    for(let page=1;page<=100;page++){
      const q=new URLSearchParams();q.append('q[999|idsituacao][]',String(code));q.set('q[999|ord_campo]','data_vencimento');q.set('q[999|ordenacao]','ASC');q.set('qtd','30');q.set('pag',String(page));
      const r=await fetch(`/corretor/comercial/leads?${q}`,{credentials:'include',cache:'no-store'});if(!r.ok)throw new Error(`CV respondeu ${r.status} ao ler leads.`);
      const doc=new DOMParser().parseFromString(await r.text(),'text/html');if(isLogin(doc))throw new Error('Sessão do CV caída para a tela de login.');
      const rows=parseRows(doc,STAGES[code]);let fresh=0;for(const lead of rows)if(!seen.has(lead.cvcrmId)){seen.add(lead.cvcrmId);leads.push(lead);fresh++;}
      if(rows.length<30||fresh===0)break;
    }
    return leads;
  }
  async function snapshot(){if(isLogin())throw new Error('Faça login no CV normalmente e tente de novo.');const all=[];for(const code of [2,15,4,16])all.push(...await readStage(code));return all;}
  function setNative(el,value){const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}
  async function launch(item){
    if(isLogin())throw new Error('CV na tela de login.');
    const iframe=document.createElement('iframe');iframe.style.cssText='position:fixed;width:2px;height:2px;opacity:0;pointer-events:none;left:-10px;top:-10px';iframe.src=`/corretor/comercial/leads/${item.cvcrmId}/administrar`;document.body.appendChild(iframe);
    try{
      await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(new Error('A ficha do CV demorou para abrir.')),20000);iframe.onload=()=>{clearTimeout(t);resolve();};});
      await sleep(1200);const doc=iframe.contentDocument;if(!doc||isLogin(doc))throw new Error('Não consegui abrir a ficha logada no CV.');
      const tabName={whatsapp:'WHATSAPP',ligacao:'LIGAÇÃO',anotacao:'ANOTAÇÃO',organizacao:'ANOTAÇÃO'}[item.kind];
      const tab=[...doc.querySelectorAll('[role="tab"],a,button')].find(e=>clean(e.innerText||e.textContent).toUpperCase()===tabName);
      if(tab){tab.click();await sleep(700);}
      const textarea=doc.querySelector('textarea[placeholder="Digite aqui..."],textarea');if(!textarea)throw new Error(`Campo de ${tabName} não encontrado na FAC.`);
      setNative(textarea,item.text);
      const save=[...doc.querySelectorAll('button,input[type="submit"]')].find(e=>clean(e.innerText||e.value)==='Salvar');if(!save)throw new Error('Botão Salvar não encontrado na FAC.');
      save.click();
      const snippet=clean(item.text).slice(0,80);
      for(let i=0;i<20;i++){await sleep(700);const d=iframe.contentDocument;const text=clean(d?.body?.innerText);if(text.includes(snippet)){
        const info=text.match(/Vencimento\s+(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2})/i);
        const ann=text.match(/#\s*(\d{4,})\b/);
        return{ok:true,annotationId:ann?.[1]||null,dueAt:parseExact(info?.[1])};
      }}
      throw new Error('Salvei no CV, mas não confirmei o texto na ficha. Confira antes de repetir.');
    }finally{iframe.remove();}
  }
  // ---- Executor genérico de comandos do servidor (extensão fina) ----
  // O servidor manda comando + regras como DADO versionado; aqui só existem
  // primitivas DOM locais validadas. Sem eval/código remoto (MV3), sem API
  // oficial, sem senha e sem criar cliente. Confirma etapa pela lista
  // filtrada do próprio CV.
  const H=globalThis.InvictaDomHelpers;
  const DEFAULT_RULES={actions:{stage_task:{
    stageCodes:{aguardando:2,tentativa:15,atendimento:4,cancelado:16},
    stageLabels:{tentativa:'Tentativa de contato',atendimento:'Em Atendimento'},
    candidateSelector:'button,a,span,div,label,li,[role="button"],[role="tab"],input[type="button"],input[type="submit"]',
    popupSelector:'.modal,[role="dialog"],[role="alertdialog"],.popover,.dropdown-menu',
    taskButtonLabels:['TAREFA','Tarefa'],annotationTabLabels:['ANOTAÇÃO','Anotação'],
    taskTogglePattern:'adicionar tarefa|cadastrar tarefa|criar tarefa|^tarefa$',
    saveLabels:['Salvar','Cadastrar','Adicionar','Agendar'],noTaskText:'Nenhuma tarefa cadastrada'
  }}};
  const rulesOf=r=>r?.actions?.stage_task?r:DEFAULT_RULES;
  const visible=el=>!!el&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden'&&getComputedStyle(el).display!=='none';
  const labelOf=el=>clean(el?.innerText||el?.textContent||el?.value||el?.getAttribute?.('aria-label')||el?.getAttribute?.('title')||'');
  const inPopup=(el,rules)=>!!el?.closest?.(rulesOf(rules).actions.stage_task.popupSelector);
  const areaOf=el=>{const r=el.getBoundingClientRect();return Math.max(1,r.width*r.height);};
  function exactCandidates(labels,root=document,rules){const R=rulesOf(rules).actions.stage_task;
    // O CV desenha alguns comandos como span/div clicável, não <button>.
    // Texto exato normalizado + menor área evita pegar o contêiner inteiro.
    const seen=new Set(),out=[];
    for(const el of root.querySelectorAll(R.candidateSelector)){
      if(!visible(el)||inPopup(el,rules)||!H.isExactLabel(labelOf(el),labels))continue;
      const target=el.closest?.('button,a,[role="button"],[role="tab"],label')||el;
      if(seen.has(target)||!visible(target)||inPopup(target,rules))continue;
      seen.add(target);out.push(target);
    }
    return out;
  }
  function findExact(labels,root=document,rules){
    return exactCandidates(labels,root,rules).sort((a,b)=>areaOf(a)-areaOf(b))[0]||null;
  }
  function findStageButton(stageLabel,rules){
    const score=el=>{
      let s=0,node=el;
      for(let i=0;node&&i<7;i++,node=node.parentElement){
        const t=H.normalize(clean(node.innerText||node.textContent));
        if(/\bsituacao\b/.test(t))s+=60-i*4;
        if(/\bperdido\b/.test(t)&&/\bvisita\b/.test(t))s+=35-i*2;
        if(/\btentativa de contato\b/.test(t))s+=15;
      }
      if(/^(BUTTON|A|INPUT)$/.test(el.tagName))s+=18;
      if(el.getAttribute?.('role')==='button')s+=14;
      if(getComputedStyle(el).cursor==='pointer')s+=20;
      if(/\b(btn|button|badge|chip|label)\b/i.test(String(el.className||'')))s+=12;
      if(el.hasAttribute?.('onclick')||[...(el.attributes||[])].some(a=>/^data-/.test(a.name)))s+=8;
      return s-Math.log10(areaOf(el))*4;
    };
    return exactCandidates([stageLabel],document,rules).sort((a,b)=>score(b)-score(a))[0]||null;
  }
  function fieldHint(el){
    const byId=el.id?document.querySelector(`label[for="${CSS.escape(el.id)}"]`):null;
    return clean([byId?.innerText,el.closest('label')?.innerText,el.getAttribute('aria-label'),el.placeholder,el.name,el.id].filter(Boolean).join(' '));
  }
  function clickReal(el){
    el.scrollIntoView({block:'center'});el.focus?.();
    const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
    const opts={bubbles:true,cancelable:true,composed:true,clientX:x,clientY:y,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true};
    el.dispatchEvent(new PointerEvent('pointerdown',opts));
    el.dispatchEvent(new MouseEvent('mousedown',opts));
    el.dispatchEvent(new PointerEvent('pointerup',{...opts,buttons:0}));
    el.dispatchEvent(new MouseEvent('mouseup',{...opts,buttons:0}));
    el.click();
  }
  async function activate(el){
    // Se o botão for link/formulário de verdade, chama o próprio destino do
    // CV sem navegar (preserva a resposta do teste). Senão, clique no DOM.
    const anchor=el.closest?.('a[href]')||(el.tagName==='A'?el:null);
    const href=anchor?.getAttribute('href');
    if(href&&!/^(javascript:|#)/i.test(href)){
      const url=new URL(href,location.origin);
      if(url.origin===location.origin&&url.pathname!==location.pathname){
        const r=await fetch(url,{credentials:'include',cache:'no-store'});
        if(!r.ok)throw new Error(`CV respondeu ${r.status} ao trocar a etapa.`);
        return 'link do CV';
      }
    }
    const form=el.closest?.('form');
    const formText=clean(form?.innerText);
    if(form&&(el.type==='submit'||!el.type)&&/Tentativa de contato/.test(formText)&&/Perdido/.test(formText)&&form.querySelectorAll('input,select,textarea').length<=12){
      const action=new URL(form.getAttribute('action')||location.pathname,location.origin);
      if(action.origin===location.origin){
        const method=(form.getAttribute('method')||'get').toUpperCase();
        const data=new FormData(form);
        if(el.name)data.set(el.name,el.value||'');
        const r=method==='GET'
          ?await fetch(`${action.pathname}?${new URLSearchParams(data)}`,{credentials:'include',cache:'no-store'})
          :await fetch(action,{method,body:data,credentials:'include',cache:'no-store'});
        if(!r.ok)throw new Error(`CV respondeu ${r.status} ao trocar a etapa.`);
        return 'formulário do CV';
      }
    }
    clickReal(el);return 'clique na página';
  }
  async function stageOfLead(leadId,fromStages,rules){
    const codes=rulesOf(rules).actions.stage_task.stageCodes;
    for(const stage of [...new Set(['atendimento','tentativa',...(fromStages||[])])]){
      const lead=(await readStage(codes[stage])).find(l=>l.cvcrmId===leadId);
      if(lead)return lead;
    }
    return null;
  }
  async function waitStage(leadId,wanted,fromStages,rules,timeoutMs=12000){
    const end=Date.now()+timeoutMs;let last=null;
    while(Date.now()<end){last=await stageOfLead(leadId,fromStages,rules).catch(()=>last);if(last?.stage===wanted)return last;await sleep(900);}
    return last;
  }
  function fichaDue(doc=document){
    const text=clean(doc.body?.innerText);
    return parseExact(text.match(/Vencimento\s+(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2})/i)?.[1]);
  }
  async function fetchFicha(leadId){
    const r=await fetch(`/corretor/comercial/leads/${leadId}/administrar`,{credentials:'include',cache:'no-store'});
    if(!r.ok)throw new Error(`CV respondeu ${r.status} ao reler a ficha.`);
    const doc=new DOMParser().parseFromString(await r.text(),'text/html');
    if(isLogin(doc))throw new Error('Sessão do CV caída para a tela de login.');
    return doc;
  }
  function taskAlreadyThere(text,values,taskText,rules){
    const noTask=rulesOf(rules).actions.stage_task.noTaskText;
    return text.includes(taskText)||(text.includes(values.brDate)&&text.includes(values.time)&&!text.toLowerCase().includes(noTask.toLowerCase()));
  }
  function setSelect(el,wanted){
    if(!el||el.value)return false;
    const option=[...el.options].find(o=>wanted.some(w=>H.normalize(o.text).includes(H.normalize(w))));
    if(!option)return false;
    el.value=option.value;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true;
  }
  async function createTask(values,ctx){const R=rulesOf(ctx.rules).actions.stage_task;
    const before=clean((await fetchFicha(ctx.leadId)).body?.innerText);
    if(taskAlreadyThere(before,values,ctx.taskText,ctx.rules))return{created:false,already:true};
    let openedVia=null;
    const taskButton=findExact(R.taskButtonLabels,document,ctx.rules);
    if(taskButton&&!taskButton.disabled&&taskButton.getAttribute('aria-disabled')!=='true'){
      clickReal(taskButton);openedVia='botão Tarefa';await sleep(900);
    }
    const findFields=()=>{
      const isDate=el=>['date','time','datetime-local'].includes(el.type)||/data|hora|agendamento|prazo/.test(H.normalize(fieldHint(el)));
      const isDesc=el=>(el.tagName==='TEXTAREA'||el.type==='text')&&/descricao|tarefa|retorno|atividade/.test(H.normalize(fieldHint(el)));
      // Só aceita formulário/modal que pareça de tarefa, para não preencher
      // um campo de data qualquer da ficha.
      const roots=[...document.querySelectorAll('form,.modal,[role="dialog"]')].filter(visible)
        .filter(root=>{const t=H.normalize(clean(root.innerText));return/tarefa/.test(t)&&/prioridade|situacao|descricao/.test(t);});
      for(const root of roots){
        const fields=[...root.querySelectorAll('input,textarea,select')].filter(visible);
        const dateFields=fields.filter(isDate);
        if(dateFields.length)return{fields,dateFields,desc:fields.find(isDesc),root};
      }
      const fields=[...document.querySelectorAll('input,textarea,select')].filter(visible)
        .filter(el=>/tarefa|task/.test(H.normalize(`${fieldHint(el)} ${el.name} ${el.id}`)));
      return{fields,dateFields:fields.filter(isDate),desc:fields.find(isDesc),root:document};
    };
    let found=findFields();
    if(!found.dateFields.length){
      // Fallback documentado pelo CV: tarefa dentro de uma interação.
      const tab=findExact(R.annotationTabLabels,document,ctx.rules);
      if(tab){clickReal(tab);await sleep(800);openedVia='tarefa na anotação';}
      const toggle=[...document.querySelectorAll('button,a,label,[role="button"]')].filter(visible)
        .filter(el=>!el.disabled&&el.getAttribute('aria-disabled')!=='true')
        .find(el=>new RegExp(R.taskTogglePattern).test(H.normalize(labelOf(el))));
      if(toggle&&toggle!==tab){clickReal(toggle);await sleep(800);}
      const checkbox=[...document.querySelectorAll('input[type="checkbox"]')].filter(visible)
        .find(el=>/tarefa/.test(H.normalize(fieldHint(el)))&&!/recalcular/.test(H.normalize(fieldHint(el))));
      if(checkbox&&!checkbox.checked){clickReal(checkbox);await sleep(600);}
      found=findFields();
    }
    if(!found.dateFields.length){
      const state=taskButton?`botão Tarefa ${taskButton.disabled?'desabilitado':'sem abrir formulário'}`:'botão Tarefa não encontrado';
      throw new Error(`Não achei o formulário de tarefa (${state}). Nada foi salvo.`);
    }
    const root=found.root;
    if(found.desc&&!clean(found.desc.value))setNative(found.desc,ctx.taskText);
    for(const el of found.dateFields){
      const value=H.chooseDateValue({type:el.type,label:fieldHint(el),name:el.name,id:el.id,placeholder:el.placeholder,value:el.value},values);
      setNative(el,value);
      if(el.value!==value)throw new Error(`O campo "${fieldHint(el)||el.type}" não aceitou ${value}. Nada foi salvo.`);
    }
    const selects=[...root.querySelectorAll('select')].filter(visible);
    for(const el of selects){
      const hint=H.normalize(fieldHint(el));
      if(/prioridade/.test(hint))setSelect(el,['Alta','Normal']);
      else if(/situacao|status/.test(hint))setSelect(el,['Pendente','Em andamento']);
      else if(/tipo.*responsavel/.test(hint))setSelect(el,['Corretor']);
      else if(/responsavel/.test(hint))setSelect(el,['David','Davi']);
    }
    // Não recalcular vencimento por causa da tarefa, se essa opção existir.
    const recalc=[...document.querySelectorAll('input[type="checkbox"]')].filter(visible)
      .find(el=>/recalcular vencimento/.test(H.normalize(fieldHint(el))));
    if(recalc?.checked)clickReal(recalc);
    // Se a tarefa nasceu dentro da anotação e o texto da interação é
    // obrigatório, registra só o fato interno, sem alegar contato.
    if(openedVia==='tarefa na anotação'){
      const note=[...document.querySelectorAll('textarea')].filter(visible)
        .find(el=>el!==found.desc&&/digite aqui/.test(H.normalize(el.placeholder)));
      if(note&&!clean(note.value))setNative(note,`Tarefa agendada para hoje às ${values.time}.`);
    }
    const saveCandidates=[...root.querySelectorAll('button,input[type="submit"]')].filter(visible)
      .filter(el=>H.isExactLabel(labelOf(el),R.saveLabels));
    const anchor=found.dateFields[found.dateFields.length-1];
    const save=saveCandidates.find(el=>anchor?.closest('form')&&el.closest('form')===anchor.closest('form'))
      ||saveCandidates.find(el=>anchor&&(anchor.compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING))
      ||saveCandidates[0]||null;
    if(!save||save.disabled)throw new Error('Botão Salvar da tarefa não encontrado/habilitado. Nada foi salvo.');
    clickReal(save);
    for(let i=0;i<18;i++){
      await sleep(800);
      const text=clean((await fetchFicha(ctx.leadId).catch(()=>null))?.body?.innerText);
      if(text&&taskAlreadyThere(text,values,ctx.taskText,ctx.rules))return{created:true,already:false,openedVia};
      const pageText=clean(document.body?.innerText);
      if(/erro|obrigat[óo]rio|preencha/i.test(pageText)&&i>3)break;
    }
    throw new Error('Cliquei em Salvar na tarefa, mas não confirmei na ficha. Confira antes de repetir para não duplicar.');
  }
  async function executeStageTask(command,rules){
    const invalid=H.validateStageTaskCommand(command);
    if(invalid)throw new Error(invalid);
    if(isLogin())throw new Error('Faça login no CV normalmente e tente de novo.');
    const leadId=Number(command.lead.cvcrmId),params=command.params;
    const id=Number(location.pathname.match(/\/corretor\/comercial\/leads\/(\d+)\/administrar/)?.[1]);
    if(id!==leadId)throw new Error(`Abra a ficha do lead #${leadId} e execute de novo.`);
    const [hh,mm]=params.task.time.split(':').map(Number);
    const when=new Date();when.setHours(hh,mm,0,0);
    const values=H.taskDateValues(when);
    const ctx={leadId,taskText:params.task.text,rules};
    const before=await stageOfLead(leadId,params.fromStages,rules);
    if(!before)throw new Error(`Lead #${leadId} não apareceu em Tentativa nem em Em Atendimento. Parei sem alterar nada.`);
    const attempts=[];
    let lead=before,task=null;
    const tryStage=async()=>{
      if(lead?.stage===params.stage)return true;
      let button=findStageButton(params.stageLabel,rules);
      for(let i=0;!button&&i<4;i++){await sleep(700);button=findStageButton(params.stageLabel,rules);}
      if(!button)throw new Error(`Botão ${params.stageLabel} não encontrado na ficha.`);
      if(button.disabled||button.getAttribute('aria-disabled')==='true')
        throw new Error(`Botão ${params.stageLabel} desabilitado${button.title?`: ${button.title}`:''}.`);
      attempts.push(await activate(button));
      lead=await waitStage(leadId,params.stage,params.fromStages,rules);
      return lead?.stage===params.stage;
    };
    if(!(await tryStage())){
      // A ajuda do CV diz que a troca pode exigir tarefa prévia: cria a
      // tarefa e tenta a etapa outra vez, uma única vez.
      task=await createTask(values,ctx);
      if(!(await tryStage()))
        throw new Error(`Etapa não mudou (segue ${lead?.stage||'desconhecida'}) mesmo após ${attempts.join(' + ')}${task?.created?' e tarefa criada':''}.`);
    }
    if(!task)task=await createTask(values,ctx);
    const finalLead=await stageOfLead(leadId,params.fromStages,rules);
    const ficha=await fetchFicha(leadId);
    const text=clean(ficha.body?.innerText);
    return{
      ok:true,leadId,
      stageBefore:before.stage,stageAfter:finalLead?.stage||lead?.stage||null,
      taskCreated:!!task.created,taskAlready:!!task.already,taskAt:`${values.brDate} ${values.time}`,
      dueAt:finalLead?.dueAt||fichaDue(ficha),attempts,
      taskConfirmed:taskAlreadyThere(text,values,params.task.text,rules)
    };
  }
  chrome.runtime.onMessage.addListener((msg,_sender,send)=>{
    const run=async()=>{
      if(msg.type==='INVICTA_STATUS')return{ok:true,loggedIn:!isLogin()};
      if(msg.type==='INVICTA_SNAPSHOT')return{ok:true,leads:await snapshot()};
      if(msg.type==='INVICTA_LAUNCH'){try{return await launch(msg.item);}catch(e){return{ok:false,error:e.message};}}
      if(msg.type==='INVICTA_EXECUTE_COMMAND'){try{return await executeStageTask(msg.command,msg.rules);}catch(e){return{ok:false,error:e.message};}}
      return{ok:false,error:'Comando desconhecido.'};
    };
    run().then(send).catch(e=>send({ok:false,error:e.message}));return true;
  });
})();
