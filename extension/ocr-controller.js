const INITIALIZATION_TIMEOUT = 12000;
const READING_TIMEOUT = 125000;

function timeout(promise, milliseconds, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error(message)), milliseconds); })
  ]).finally(() => clearTimeout(timer));
}

export function createOCRController(api) {
  let creating;
  let checking;
  let generation = 0;
  const url = () => api.runtime.getURL('offscreen.html');
  const contexts = () => api.runtime.getContexts({contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url()]});

  async function ping() {
    try {
      const result = await timeout(api.runtime.sendMessage({target: 'ocr', type: 'OCR_PING'}), 2500, 'O leitor não respondeu.');
      return result?.ready && result.protocol === 1 ? result : null;
    } catch { return null; }
  }

  async function close() {
    if ((await contexts()).length) await timeout(api.offscreen.closeDocument(), 3000, 'Não foi possível fechar o leitor. Recarregue a extensão.');
  }

  async function ensureReader() {
    if (!creating) creating = (async () => {
      if ((await contexts()).length) {
        if (await ping()) return;
        await close();
      }
      await timeout(api.offscreen.createDocument({
        url: 'offscreen.html', reasons: ['WORKERS'], justification: 'Reconhecer códigos da imagem localmente, mesmo com o popup fechado.'
      }), 8000, 'O Chrome não conseguiu iniciar o leitor. Recarregue a extensão e tente novamente.');
      // A loaded document may still be finishing its module initialization.
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        if (await ping()) return;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw new Error('O leitor de imagens não iniciou. Recarregue a extensão e tente novamente.');
    })().finally(() => { creating = null; });
    await creating;
  }

  async function fail(id, message, code) {
    const {ocr} = await api.storage.local.get('ocr');
    if (ocr?.id !== id || ocr.status !== 'running') return;
    await api.storage.local.set({ocr: {...ocr, status: 'error', phase: 'error', message, errorCode: code, updatedAt: Date.now()}});
    await close().catch(() => {});
  }

  async function inspect() {
    if (!checking) checking = (async () => {
      const {ocr} = await api.storage.local.get('ocr');
      if (ocr?.status !== 'running') return ocr;
      const elapsed = Date.now() - (Number(ocr.startedAt) || 0);
      if (elapsed > READING_TIMEOUT) {
        await fail(ocr.id, 'A leitura foi interrompida ou demorou demais. Escolha a imagem e tente novamente.', 'OCR_TIMEOUT');
      } else if (ocr.phase === 'starting') {
        if (elapsed > INITIALIZATION_TIMEOUT) await fail(ocr.id, 'O leitor não confirmou o início da leitura. Clique em Reiniciar leitura e tente novamente.', 'OCR_NOT_STARTED');
      } else if (!ocr.phase) {
        // Repair records left by older versions, including the perpetual “Preparando” state.
        const reader = await ping();
        if (!reader?.busy || reader.activeId !== ocr.id) await fail(ocr.id, 'A leitura anterior foi interrompida. Escolha a imagem e tente novamente.', 'OCR_INTERRUPTED');
      } else if (!(await contexts()).length) {
        await fail(ocr.id, 'O leitor foi encerrado pelo Chrome. Escolha a imagem e tente novamente.', 'OCR_READER_CLOSED');
      }
      return (await api.storage.local.get('ocr')).ocr;
    })().finally(() => { checking = null; });
    return checking;
  }

  async function start(message) {
    const previous = await inspect();
    if (previous?.status === 'running') throw new Error('Uma leitura já está em andamento. Você pode aguardar ou reiniciá-la.');
    if (typeof message.image !== 'string' || !/^data:image\/(png|jpeg|webp|bmp);base64,/.test(message.image) || message.image.length > 20_000_000) throw new Error('Escolha uma imagem PNG, JPG, WebP ou BMP de até 12 MB.');
    const id = crypto.randomUUID();
    const startedAt = Date.now();
    await api.storage.local.set({ocr: {id, status: 'running', phase: 'starting', progress: 0, startedAt, updatedAt: startedAt, message: 'Iniciando o leitor de imagens…'}});
    try {
      await ensureReader();
      const {ocr} = await api.storage.local.get('ocr');
      if (ocr?.id !== id || ocr.status !== 'running') throw new Error('A leitura foi cancelada. Escolha a imagem e tente novamente.');
      const response = await timeout(api.runtime.sendMessage({target: 'ocr', type: 'RECOGNIZE', id, image: message.image, columns: Number(message.columns) || 0}), 3000, 'O leitor não confirmou o recebimento da imagem. Tente novamente.');
      if (!response?.accepted) throw new Error('O leitor está ocupado ou não recebeu a imagem. Clique em Reiniciar leitura.');
      return {id};
    } catch (error) {
      await fail(id, error.message || 'Não foi possível iniciar a leitura. Tente novamente.', 'OCR_START_FAILED');
      throw error;
    }
  }

  async function update(next) {
    const currentGeneration = generation;
    const {ocr} = await api.storage.local.get('ocr');
    // Late replies after cancellation/reload must not revive a stopped task.
    if (currentGeneration !== generation || ocr?.id !== next?.id || ocr.status !== 'running') return;
    await api.storage.local.set({ocr: {...next, startedAt: ocr.startedAt, phase: next.phase || next.status, updatedAt: Date.now()}});
  }

  async function reset(message = 'Leitor reiniciado. Escolha a imagem e clique em Ler códigos.') {
    generation++;
    const {ocr} = await api.storage.local.get('ocr');
    if (ocr?.status === 'running') await fail(ocr.id, message, 'OCR_RESET');
    else await close().catch(() => {});
    return {message};
  }

  return {start, inspect, update, reset};
}
