import {getStore,hashCode,newCode,id,addActivity} from '../lib/store.js';
// Uso: npm run seed -- "Beatriz Alves" Davi Jonnatha Patricia Simão Osiris Tramontina "Maria Eduarda" André
// Imprime os códigos uma única vez no terminal de quem executa. Guarde em local seguro e entregue individualmente.
const names=process.argv.slice(2); if(names.length<2){console.error('Informe gerente e pelo menos um corretor.');process.exit(1);}
const store=getStore(); const created=[];
await store.tx(data=>{
  names.forEach((name,i)=>{
    if(data.principals.some(p=>p.name.toLowerCase()===name.toLowerCase())){console.log(`${name}: já existe, código não alterado.`);return;}
    const webCode=newCode(i===0?'GERENTE':'EQUIPE'); const extensionCode=i===0?null:newCode('PAREAR');
    data.principals.push({id:id(),name,role:i===0?'manager':'broker',active:true,webCodeHash:hashCode(webCode),extensionCodeHash:extensionCode?hashCode(extensionCode):null,lastHeartbeatAt:null,lastSnapshotAt:null});
    created.push({name,role:i===0?'gerente':'corretor',webCode,extensionCode});
  });
  addActivity(data,'sistema','Códigos iniciais criados.');
});
console.log('\nCÓDIGOS — copie agora e entregue individualmente. Eles não ficam salvos em texto puro:\n');
for(const c of created)console.log(`${c.name} (${c.role})\n  equipe: ${c.webCode}${c.extensionCode?`\n  pareamento extensão: ${c.extensionCode}`:''}`);
