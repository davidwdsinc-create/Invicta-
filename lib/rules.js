// Regras declarativas versionadas do Invicta.
//
// Isto é DADO, nunca código: a extensão MV3 só aceita tipos de ação que já
// conhece localmente e valida cada campo contra uma lista fechada. Corrigir
// rótulo/seletor aqui e fazer deploy atualiza todos os corretores sem novo ZIP.
export const RULES_VERSION = '2026-12-17.1';
export const MIN_EXTENSION_VERSION = '1.2.0';

export const RULES = {
  version: RULES_VERSION,
  minExtensionVersion: MIN_EXTENSION_VERSION,
  safety: {
    allowedHosts: ['wdsconstrutora.cvcrm.com.br'],
    allowedActionTypes: ['stage_task'],
    remoteCode: false
  },
  actions: {
    stage_task: {
      // Códigos de situação do CV usados só para confirmar pela lista filtrada.
      stageCodes: { aguardando: 2, tentativa: 15, atendimento: 4, cancelado: 16 },
      stageLabels: {
        tentativa: 'Tentativa de contato',
        atendimento: 'Em Atendimento'
      },
      // Contexto que identifica a caixa Situação na ficha.
      situationContextLabels: ['Situação', 'Perdido', 'Visita'],
      candidateSelector:
        'button,a,span,div,label,li,[role="button"],[role="tab"],input[type="button"],input[type="submit"]',
      popupSelector: '.modal,[role="dialog"],[role="alertdialog"],.popover,.dropdown-menu',
      taskButtonLabels: ['TAREFA', 'Tarefa'],
      annotationTabLabels: ['ANOTAÇÃO', 'Anotação'],
      taskTogglePattern: 'adicionar tarefa|cadastrar tarefa|criar tarefa|^tarefa$',
      saveLabels: ['Salvar', 'Cadastrar', 'Adicionar', 'Agendar'],
      noTaskText: 'Nenhuma tarefa cadastrada'
    }
  }
};

const clean = (v, n = 500) => String(v ?? '').trim().slice(0, n);

// Comando de teste pedido pelo Davi/VP: Luiz gastronomia #27592,
// Em Atendimento + tarefa hoje às 20h. Nasce no servidor, não na extensão.
export function luizTestCommand(brokerId, createdBy) {
  return {
    brokerId,
    type: 'stage_task',
    version: 1,
    rulesVersion: RULES_VERSION,
    lead: { cvcrmId: 27592, name: 'Luiz gastronomia' },
    params: {
      stage: 'atendimento',
      stageLabel: RULES.actions.stage_task.stageLabels.atendimento,
      fromStages: ['tentativa', 'atendimento'],
      task: {
        text: 'Retomar atendimento hoje às 20h.',
        date: 'today',
        time: '20:00',
        timezone: 'America/Sao_Paulo'
      },
      confirm: { stage: true, task: true, due: true }
    },
    createdBy: clean(createdBy, 100) || 'Invicta'
  };
}

// Valida um pedido de comando vindo da web. Só stage_task, só etapas e
// horários bem-formados; qualquer outro tipo é recusado.
export function validateStageTaskRequest(p, brokerId, createdBy) {
  const cvcrmId = Number(p?.cvcrmId);
  const stage = clean(p?.stage, 30) || 'atendimento';
  const time = clean(p?.taskTime, 5) || '20:00';
  const text = clean(p?.taskText, 300) || 'Retomar atendimento.';
  if (!Number.isInteger(cvcrmId) || cvcrmId <= 0) return { error: 'Informe o lead do CV.' };
  if (!['tentativa', 'atendimento'].includes(stage)) return { error: 'Etapa não permitida neste comando.' };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: 'Horário da tarefa inválido (HH:MM).' };
  return {
    command: {
      brokerId,
      type: 'stage_task',
      version: 1,
      rulesVersion: RULES_VERSION,
      lead: { cvcrmId, name: clean(p?.leadName, 160) || `Lead #${cvcrmId}` },
      params: {
        stage,
        stageLabel: RULES.actions.stage_task.stageLabels[stage],
        fromStages: ['tentativa', 'atendimento'],
        task: { text, date: 'today', time, timezone: 'America/Sao_Paulo' },
        confirm: { stage: true, task: true, due: true }
      },
      createdBy: clean(createdBy, 100) || 'Invicta'
    }
  };
}
