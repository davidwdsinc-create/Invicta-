// Extensão fina Invicta v1.2.0: pareamento + transporte + primitivas locais.
// Comandos e regras (rótulos/seletores) vêm do servidor como dado versionado;
// nenhum código remoto é executado (MV3). Sem senha do CV, sem API oficial.
const CV = 'https://wdsconstrutora.cvcrm.com.br/*';
const CV_ORIGIN = 'https://wdsconstrutora.cvcrm.com.br';
let running = false;
async function config() {
  const d = await chrome.storage.local.get(['invictaEndpoint', 'invictaToken']);
  return { endpoint: (d.invictaEndpoint || '').replace(/\/$/, ''), token: d.invictaToken || '' };
}
async function api(path, payload = {}, method = 'POST') {
  const { endpoint, token } = await config();
  if (!endpoint || !token) throw new Error('Configure endereço e código de pareamento.');
  const r = await fetch(endpoint + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: method === 'GET' ? undefined : JSON.stringify(payload)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Invicta respondeu ${r.status}`);
  return d;
}
async function cvTab() {
  const tabs = await chrome.tabs.query({ url: CV });
  return tabs.find(t => t.active) || tabs[0] || null;
}
async function toCv(tab, message) {
  try { return await chrome.tabs.sendMessage(tab.id, message); }
  catch { throw new Error('Recarregue a aba do CV uma vez e tente de novo.'); }
}
async function fetchRules() {
  const d = await api('/api/extension/rules', {}, 'GET');
  await chrome.storage.local.set({ invictaRules: d.rules, invictaRulesVersion: d.rules?.version || null });
  return d.rules;
}
async function fichaTab(leadId) {
  const url = `${CV_ORIGIN}/corretor/comercial/leads/${leadId}/administrar`;
  const tabs = await chrome.tabs.query({ url: CV });
  const open = tabs.find(t => t.url?.includes(`/leads/${leadId}/administrar`));
  if (open) return open;
  const tab = await chrome.tabs.create({ url, active: false });
  await new Promise(resolve => {
    const timer = setTimeout(resolve, 20000);
    const listener = (tabId, info) => {
      if (tabId === tab.id && info.status === 'complete') {
        clearTimeout(timer); chrome.tabs.onUpdated.removeListener(listener); resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
  return chrome.tabs.get(tab.id);
}
async function runCommands(rules) {
  const pulled = await api('/api/extension/commands/pull', {});
  const effectiveRules = pulled.rules || rules;
  let confirmed = 0, failed = 0;
  const results = [];
  for (const command of pulled.items || []) {
    let result;
    try {
      if (command.type !== 'stage_task') throw new Error(`Tipo de comando não permitido: ${command.type}`);
      const tab = await fichaTab(command.lead.cvcrmId);
      result = await toCv(tab, { type: 'INVICTA_EXECUTE_COMMAND', command, rules: effectiveRules });
    } catch (e) { result = { ok: false, error: e.message }; }
    await api('/api/extension/commands/result', { commandId: command.id, ...result });
    result.ok ? confirmed++ : failed++;
    results.push({ command, result });
  }
  return { confirmed, failed, results };
}
async function sync(reason = 'auto') {
  if (running) return { ok: true, message: 'Sincronização já em andamento.' };
  running = true;
  try {
    const tab = await cvTab(); let loggedIn = false;
    if (tab) { const s = await toCv(tab, { type: 'INVICTA_STATUS' }).catch(() => null); loggedIn = !!s?.loggedIn; }
    await api('/api/extension/heartbeat', { cvLoggedIn: loggedIn, reason });
    const rules = await fetchRules();
    if (!tab || !loggedIn) throw new Error(tab ? 'Faça login no CV normalmente.' : 'Abra o CV neste navegador e faça login normalmente.');
    const snap = await toCv(tab, { type: 'INVICTA_SNAPSHOT' }); if (!snap.ok) throw new Error(snap.error);
    await api('/api/extension/push-snapshot', { leads: snap.leads, cvLoggedIn: true });
    const queue = await api('/api/extension/pull-queue', {});
    let confirmed = 0, failed = 0;
    for (const item of queue.items || []) {
      const result = await toCv(tab, { type: 'INVICTA_LAUNCH', item }).catch(e => ({ ok: false, error: e.message }));
      await api('/api/extension/confirm-sync', { queueId: item.id, ...result });
      result.ok ? confirmed++ : failed++;
    }
    const commands = await runCommands(rules);
    confirmed += commands.confirmed; failed += commands.failed;
    const message = `${snap.leads.length} lead(s) sincronizado(s). ${confirmed} lançamento(s)/comando(s) confirmado(s) no CV${failed ? `, ${failed} falhou(aram) e continua(m) urgente(s)` : ''}. Regras ${rules?.version || '?'}.`;
    await chrome.storage.local.set({ invictaLastSync: new Date().toISOString(), invictaLastMessage: message, invictaLastOk: true });
    return { ok: true, message };
  } catch (e) {
    await chrome.storage.local.set({ invictaLastSync: new Date().toISOString(), invictaLastMessage: e.message, invictaLastOk: false });
    return { ok: false, message: e.message };
  } finally { running = false; }
}
// Teste Luiz: o comando nasce no servidor; a extensão só cria, busca e executa.
async function testLuiz() {
  if (running) return { ok: false, message: 'Sincronização em andamento. Aguarde alguns segundos e tente de novo.' };
  running = true;
  try {
    const created = await api('/api/extension/commands/test-luiz', {});
    const rules = await fetchRules();
    const { results } = await runCommands(rules);
    const mine = results.find(r => r.command.id === created.item.id) || results[0];
    if (!mine) return { ok: false, message: 'Comando criado no servidor, mas não voltou na busca. Clique em sincronizar.' };
    const r = mine.result;
    if (!r.ok) return { ok: false, message: r.error || 'Comando não confirmou no CV.' };
    const due = r.dueAt ? new Date(r.dueAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : 'não lido';
    return { ok: true, message: `Confirmado pelo servidor (regras ${rules?.version}): etapa ${r.stageAfter}, tarefa ${r.taskAt}${r.taskAlready ? ' (já existia)' : ''}, vencimento ${due}.` };
  } catch (e) { return { ok: false, message: e.message }; }
  finally { running = false; }
}
chrome.runtime.onInstalled.addListener(() => chrome.alarms.create('invicta-sync', { periodInMinutes: 1 }));
chrome.runtime.onStartup.addListener(() => chrome.alarms.create('invicta-sync', { periodInMinutes: 1 }));
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'invicta-sync') sync('heartbeat'); });
chrome.runtime.onMessage.addListener((msg, _sender, send) => {
  if (msg.type === 'INVICTA_SYNC_NOW') { sync('manual').then(send); return true; }
  if (msg.type === 'INVICTA_TEST_LUIZ') { testLuiz().then(send); return true; }
  return false;
});
