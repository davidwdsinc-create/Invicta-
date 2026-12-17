(() => {
  const normalize = value => String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ').trim().toLowerCase();
  const pad = value => String(value).padStart(2, '0');

  function taskDateValues(date) {
    const dd = pad(date.getDate()), mm = pad(date.getMonth() + 1), yyyy = date.getFullYear();
    const hh = pad(date.getHours()), min = pad(date.getMinutes());
    return {
      brDate: `${dd}/${mm}/${yyyy}`,
      brDateTime: `${dd}/${mm}/${yyyy} ${hh}:${min}`,
      brDateTimeSeconds: `${dd}/${mm}/${yyyy} ${hh}:${min}:00`,
      isoDate: `${yyyy}-${mm}-${dd}`,
      isoDateTime: `${yyyy}-${mm}-${dd}T${hh}:${min}`,
      time: `${hh}:${min}`,
      timeSeconds: `${hh}:${min}:00`
    };
  }

  // Decide o formato pelo tipo/nome/placeholder/valor atual do campo do CV.
  function chooseDateValue(field, values) {
    const type = normalize(field?.type);
    const hint = normalize([field?.label, field?.name, field?.id, field?.placeholder].filter(Boolean).join(' '));
    const current = String(field?.value || '');
    if (type === 'datetime-local') return values.isoDateTime;
    if (type === 'date') return values.isoDate;
    if (type === 'time') return values.time;
    if (/^\d{4}-\d{2}-\d{2}T/.test(current)) return values.isoDateTime;
    if (/^\d{4}-\d{2}-\d{2}$/.test(current)) return values.isoDate;
    if (/^\d{2}:\d{2}/.test(current) || /\bhora\b|horario/.test(hint) && !/data/.test(hint)) return values.time;
    if (/data.*hora|hora.*data|agendamento|vencimento da tarefa|prazo/.test(hint)) return values.brDateTime;
    if (/^\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}/.test(current)) return values.brDateTime;
    return values.brDate;
  }

  function isExactLabel(text, labels) {
    const normalized = normalize(text);
    return labels.some(label => normalized === normalize(label));
  }

  // Validação local fechada: o servidor manda dado, nunca código. Qualquer
  // tipo/campo fora desta lista é recusado antes de tocar no CV (MV3).
  const ALLOWED_STAGES = ['tentativa', 'atendimento'];
  function validateStageTaskCommand(command) {
    if (!command || command.type !== 'stage_task') return 'Tipo de comando não permitido nesta extensão.';
    const leadId = Number(command.lead?.cvcrmId);
    if (!Number.isInteger(leadId) || leadId <= 0) return 'Comando sem lead válido.';
    const params = command.params || {};
    if (!ALLOWED_STAGES.includes(params.stage)) return 'Etapa do comando não permitida.';
    if (!Array.isArray(params.fromStages) || !params.fromStages.every(x => ALLOWED_STAGES.includes(x)))
      return 'Etapas de origem do comando não permitidas.';
    const task = params.task || {};
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(task.time || ''))) return 'Horário da tarefa inválido.';
    if (!String(task.text || '').trim() || String(task.text).length > 300) return 'Texto da tarefa inválido.';
    return null;
  }

  globalThis.InvictaDomHelpers = { normalize, taskDateValues, chooseDateValue, isExactLabel, validateStageTaskCommand };
})();
