// Keep confirmed results when leaving the parallel version. Never repeat an
// acknowledged submission whose response was interrupted by the update.
export async function migrateSequentialState(api) {
  const {job, draft} = await api.storage.local.get(['job', 'draft']);
  const changes = {};
  if (draft && Object.hasOwn(draft, 'parallelism')) {
    const {parallelism, ...rest} = draft;
    changes.draft = rest;
  }
  if (job && (job.workers || job.tabIds || job.runId || job.parallelism)) {
    const {workers, tabIds, runId, runStartedAt, parallelism, pauseReason, ...rest} = job;
    const reason = 'Fila única restaurada. Confira os resultados antes de continuar.';
    let interrupted = false;
    const items = job.items.map(item => {
      if (!['reserved', 'processing'].includes(item.status)) return item;
      interrupted = true;
      const status = item.status === 'processing' ? 'uncertain' : 'pending';
      const message = status === 'uncertain' ? 'Envio interrompido na atualização. Confira no site antes de repetir.' : 'Preparação interrompida. Código ainda não enviado.';
      return {...item, status, message, attempts: (item.attempts || []).map(attempt => attempt.id === item.attemptId ? {...attempt, status, message, finishedAt: Date.now()} : attempt)};
    });
    changes.job = {...rest, tabId: rest.tabId || tabIds?.[0], items};
    if (interrupted || ['running','pausing'].includes(job.status)) Object.assign(changes.job, {status: 'paused', message: reason});
  }
  if (Object.keys(changes).length) await api.storage.local.set(changes);
}
