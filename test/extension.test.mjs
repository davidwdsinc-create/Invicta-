import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('..', import.meta.url);
const helpersCode = await fs.readFile(new URL('extension/dom-helpers.js', root), 'utf8');
const sandbox = {};
vm.runInNewContext(helpersCode, sandbox);
const H = sandbox.InvictaDomHelpers;
assert.ok(H, 'helpers carregados');

const values = H.taskDateValues(new Date(2026, 11, 17, 20, 0, 0));
assert.deepEqual({ ...values }, {
  brDate: '17/12/2026',
  brDateTime: '17/12/2026 20:00',
  brDateTimeSeconds: '17/12/2026 20:00:00',
  isoDate: '2026-12-17',
  isoDateTime: '2026-12-17T20:00',
  time: '20:00',
  timeSeconds: '20:00:00'
});
assert.equal(H.chooseDateValue({ type: 'datetime-local' }, values), '2026-12-17T20:00');
assert.equal(H.chooseDateValue({ type: 'date' }, values), '2026-12-17');
assert.equal(H.chooseDateValue({ type: 'time' }, values), '20:00');
assert.equal(H.chooseDateValue({ type: 'text', label: 'Data' }, values), '17/12/2026');
assert.equal(H.chooseDateValue({ type: 'text', label: 'Data e hora' }, values), '17/12/2026 20:00');
assert.equal(H.chooseDateValue({ type: 'text', label: 'Hora' }, values), '20:00');
assert.equal(H.chooseDateValue({ type: 'text', value: '17/12/2026 09:00' }, values), '17/12/2026 20:00');
assert.equal(H.isExactLabel('  Em   Atendimento ', ['Em Atendimento']), true);
assert.equal(H.isExactLabel('Em Atendimento agora', ['Em Atendimento']), false);
assert.equal(H.normalize('ANOTAÇÃO'), 'anotacao');

const manifest = JSON.parse(await fs.readFile(new URL('extension/manifest.json', root), 'utf8'));
assert.equal(manifest.version, '1.2.0');
assert.deepEqual(manifest.content_scripts[0].js, ['dom-helpers.js', 'content.js']);

const content = await fs.readFile(new URL('extension/content.js', root), 'utf8');
assert.match(content, /INVICTA_EXECUTE_COMMAND/);
assert.match(content, /validateStageTaskCommand/);
assert.doesNotMatch(content, /TEST_LEAD_ID|27592/);
const background = await fs.readFile(new URL('extension/background.js', root), 'utf8');
assert.match(background, /commands\/test-luiz/);
assert.match(background, /commands\/pull/);
assert.match(background, /commands\/result/);
assert.match(background, /extension\/rules/);
for (const code of [content, background]) {
  assert.doesNotMatch(code, /\beval\s*\(|new Function|importScripts\s*\(\s*['"]https?:/);
}
// Validação local fechada de comando vindo do servidor.
const luiz = { type: 'stage_task', lead: { cvcrmId: 27592 }, params: { stage: 'atendimento', fromStages: ['tentativa', 'atendimento'], task: { text: 'Retomar atendimento hoje às 20h.', time: '20:00' } } };
assert.equal(H.validateStageTaskCommand(luiz), null);
assert.ok(H.validateStageTaskCommand({ ...luiz, type: 'eval' }));
assert.ok(H.validateStageTaskCommand({ ...luiz, params: { ...luiz.params, stage: 'perdido' } }));
assert.ok(H.validateStageTaskCommand({ ...luiz, params: { ...luiz.params, task: { text: 'x', time: '25:99' } } }));
assert.match(content, /button,a,span,div,label,li/);
assert.match(content, /findStageButton/);
assert.match(content, /situacao/);
assert.match(content, /inPopup/);

console.log('OK: helpers, manifest v1.2.0, executor genérico sem código remoto e validação fechada de comando.');
