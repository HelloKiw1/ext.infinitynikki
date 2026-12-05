import './core.js';

function deadline(promise, milliseconds) {
  let timer;
  return Promise.race([promise, new Promise((resolve,reject) => {
    timer = setTimeout(() => reject(new Error('A fila não confirmou a parada. Recarregue a página do site e tente reiniciar novamente.')), milliseconds);
  })]).finally(() => clearTimeout(timer));
}

export function createResetController(api, reader) {
  let task;
  async function perform() {
    const reset = {id: crypto.randomUUID(), status: 'running', startedAt: Date.now(), message: 'Reiniciando…'};
    await api.storage.local.set({reset});
    try {
      const {job} = await api.storage.local.get('job');
      if (job?.tabId != null) {
        if (job.status === 'running') {
          reset.message = 'Aguardando a resposta atual antes de reiniciar…';
          await api.storage.local.set({reset});
        }
        let response;
        try { response = await deadline(api.tabs.sendMessage(job.tabId, {type: 'NIKKI_STOP', jobId: job.id}), 30000); }
        catch (error) {
          let exists;
          try { exists = await api.tabs.get(job.tabId); } catch { /* A closed tab has no writer left. */ }
          if (exists && job.status === 'running') throw error;
          response = {stopped: true};
        }
        if (!response?.stopped && job.status === 'running') throw new Error('Recarregue a página do site para encerrar a fila e clique em Reiniciar tudo novamente.');
      }
      await reader.reset('Leitura cancelada pelo reinício completo.');
      await api.storage.local.remove(['job','ocr']);
      const draft = {...NikkiCore.DEFAULT_DRAFT, mode: 'image'};
      Object.assign(reset, {status: 'done', message: 'Tudo reiniciado.', finishedAt: Date.now()});
      await api.storage.local.set({draft, reset});
      return {reset};
    } catch (error) {
      Object.assign(reset, {status: 'error', message: error.message, finishedAt: Date.now()});
      await api.storage.local.set({reset});
      throw error;
    }
  }
  return {
    get busy() { return !!task; },
    reset() {
      if (!task) task = perform().finally(() => {task = null;});
      return task;
    },
    async inspect() {
      const {reset} = await api.storage.local.get('reset');
      if (reset?.status === 'running' && !task) {
        Object.assign(reset, {status: 'error', message: 'O reinício foi interrompido. Clique em Reiniciar tudo novamente.'});
        await api.storage.local.set({reset});
      }
      return reset;
    }
  };
}
