/* Shared by the extension page, service worker, content script and offline tests. */
(() => {
  const REDEEM_DELAY = 5;
  const RATE_LIMIT_DELAY = 10;
  const DEFAULT_DRAFT = Object.freeze({text: '', mode: 'text', view: 'redeem', server: 'America', character: 'Loivissa', columns: 0, lastOCRId: '', imageCollapsed: false});
  const normalize = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const ignored = new Set(['codigo', 'codigos', 'code', 'codes', 'resgate', 'redeem', 'rewards', 'reward', 'diamonds', 'bling', 'blings', 'validade', 'expira', 'infinity', 'nikki']);
  function parseCodes(text) {
    const found = [], seen = new Set();
    // Keep case, periods and ampersands: they appear in genuine redemption codes.
    const cleaned = String(text || '').replace(/https?:\/\/\S+/gi, '').replace(/^\s*\d+[.)]\s+/gm, '');
    for (const token of cleaned.split(/[\s,;|]+/)) {
      const code = token.replace(/^["'`“”‘’([{<:]+|["'`“”‘’)\]}>:]+$/g, '').trim();
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._&!\-]{2,63}[a-zA-Z0-9!]$/.test(code) || ignored.has(normalize(code)) || /^\d+$/.test(code) || seen.has(code)) continue;
      seen.add(code); found.push(code);
    }
    return found;
  }
  function classifyResult(message, successVisible = false) {
    const response = String(message || '').trim(), s = normalize(response);
    const result = (status, reason = status) => ({status, reason, response, message: response || (status === 'success' ? 'Resgate confirmado pelo site.' : 'O site não confirmou o resultado. Confira antes de repetir.')});
    if (successVisible) return result('success');
    if (/muitas tentativas|too many|frequent|tente mais tarde|try later|rate limit/.test(s)) return result('rate_limit');
    if (/sessao expir|session expired|log ?in|entre na conta|sign in|login expired/.test(s)) return result('login');
    if (/ja (?:foi )?(?:resgat|reivindic|utiliz|usad)|already (?:been )?(?:redeemed|claimed|used)|claimed already/.test(s)) return result('already');
    if (/expir/.test(s)) return result('rejected', 'expired');
    if (/invalid|invalido|nao existe|not exist/.test(s)) return result('rejected', 'invalid');
    if (/not available|nao disponivel/.test(s)) return result('rejected', 'unavailable');
    if (/requirements|requisitos|not qualified/.test(s)) return result('rejected', 'requirements');
    if (/limit|limite/.test(s)) return result('rejected', 'limit');
    return result('uncertain');
  }
  const resultLabels = {pending: 'Aguardando', processing: 'Enviando', success: 'Resgatado', already: 'Já usado', expired: 'Expirado', invalid: 'Inválido', unavailable: 'Indisponível', requirements: 'Requisito não atendido', limit: 'Limite atingido', rejected: 'Recusado', uncertain: 'Conferir no site'};
  function resultKind(item) {
    if (item.status !== 'rejected') return item.status;
    // Old queues already retain the response, so they can show the precise reason too.
    const reason = item.reason || classifyResult(item.response || item.message).reason;
    return ['expired','invalid','unavailable','requirements','limit'].includes(reason) ? reason : 'rejected';
  }
  function resultLabel(item) { return resultLabels[resultKind(item)] || 'Conferir no site'; }
  function resultCounts(items) {
    const counts = new Map();
    for (const item of items) if (finalStatuses.has(item.status)) {
      const kind = resultKind(item);
      counts.set(kind, (counts.get(kind) || 0) + 1);
    }
    return [...counts].map(([kind, count]) => ({kind, count, label: resultLabels[kind]}));
  }
  function buildReport(job) {
    const cell = value => String(value || '').replace(/[\t\r\n]+/g, ' ').trim();
    const done = job.items.filter(item => finalStatuses.has(item.status)).length;
    const state = job.status === 'completed' ? 'Concluída' : job.status === 'running' ? 'Em andamento' : 'Pausada';
    const rows = job.items.map(item => {
      // Older uncertain/pending records cannot prove that their message came from the site.
      const response = item.response ?? (['success','already','rejected'].includes(item.status) ? item.message : '');
      const observation = item.message !== response ? item.message : '';
      return [item.code, resultLabel(item), response, observation].map(cell).join('\t');
    });
    return [`Infinity Nikki — ${cell(job.server)} / ${cell(job.character)}`, `Fila: ${state} · ${done} de ${job.items.length}`, cell(job.message), '', 'Código\tResultado\tResposta do site\tObservação', ...rows].join('\r\n');
  }
  const finalStatuses = new Set(['success', 'already', 'rejected', 'uncertain']);
  globalThis.NikkiCore = Object.freeze({normalize, parseCodes, classifyResult, resultLabel, resultKind, resultCounts, buildReport, finalStatuses, REDEEM_DELAY, RATE_LIMIT_DELAY, DEFAULT_DRAFT});
})();
