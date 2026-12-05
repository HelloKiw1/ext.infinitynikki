import './core.js';
import {createOCRController} from './ocr-controller.js';
import {migrateSequentialState} from './redeem-migration.js';
import {createResetController} from './reset-controller.js';
import {connectRedeemTab, dispatchRedeemRun} from './tab-connection.js';

const REDEEM = 'https://infinitynikki.infoldgames.com/proj/redeem_code.html';
const reader = createOCRController(chrome);
const resetter = createResetController(chrome, reader);
const ready = migrateSequentialState(chrome);
let commandBusy = false;
let operationEpoch = 0;

async function officialTab(focus = false, preferredId) {
  if (preferredId) {
    try {
      const tab = await chrome.tabs.get(preferredId);
      if (tab.url?.startsWith(REDEEM)) {
        if (focus) await chrome.tabs.update(tab.id, {active: true});
        return tab;
      }
    } catch { /* A closed tab is recreated below. */ }
  }
  const tabs = await chrome.tabs.query({url: `${REDEEM}*`});
  const tab = tabs[0] || await chrome.tabs.create({url: REDEEM, active: true});
  if (focus) await chrome.tabs.update(tab.id, {active: true});
  return tab;
}

async function connectTab(tabId, epoch = operationEpoch) {
  return connectRedeemTab(chrome, tabId, () => {
    if (epoch !== operationEpoch) throw new Error('Operação cancelada pelo reinício.');
  });
}

async function handle(message) {
  await ready;
  const epoch = operationEpoch;
  if (resetter.busy && !['RESET_ALL','RESET_STATUS','OCR_STATUS'].includes(message.type)) throw new Error('Aguarde o reinício terminar.');
  const {job} = await chrome.storage.local.get('job');
  switch (message.type) {
    case 'RESET_ALL': {
      if (!resetter.busy) operationEpoch++;
      return resetter.reset();
    }
    case 'RESET_STATUS': return {reset: await resetter.inspect()};
    case 'OPEN_SITE': return {tabId: (await officialTab(true, job?.tabId)).id};
    case 'START': {
      if (job?.status === 'running') throw new Error('Já existe uma fila em andamento.');
      const codes = NikkiCore.parseCodes((message.codes || []).join('\n'));
      if (!codes.length) throw new Error('Adicione ao menos um código.');
      if (codes.length > 500) throw new Error('Use até 500 códigos por fila.');
      const character = String(message.character || 'Loivissa').trim();
      if (!character) throw new Error('Informe o personagem.');
      const tab = await officialTab(false);
      const connection = await connectTab(tab.id, epoch);
      if (connection.running) throw new Error('A página já está executando uma fila. Confira a Fila ou recarregue o site antes de iniciar outra.');
      if (epoch !== operationEpoch) throw new Error('Operação cancelada pelo reinício.');
      const next = {id: crypto.randomUUID(), tabId: tab.id, status: 'paused', message: 'Preparando o resgate…',
        server: String(message.server || 'America'), character,
        delay: NikkiCore.REDEEM_DELAY, createdAt: Date.now(),
        items: codes.map(code => ({code, status: 'pending', message: 'Aguardando'}))};
      await chrome.storage.local.set({job: next});
      if (epoch !== operationEpoch) throw new Error('Operação cancelada pelo reinício.');
      return dispatchRedeemRun(chrome, tab.id, next.id);
    }
    case 'RESUME': {
      if (!job || job.status === 'running') throw new Error('Não há fila pausada para continuar.');
      const tab = await officialTab(false, job.tabId);
      await connectTab(tab.id, epoch);
      if (epoch !== operationEpoch) throw new Error('Operação cancelada pelo reinício.');
      job.tabId = tab.id;
      delete job.retryAt;
      job.delay = NikkiCore.REDEEM_DELAY;
      for (const item of job.items) if (item.status === 'processing') Object.assign(item, {status: 'uncertain', message: 'A página foi interrompida. Confira o resgate antes de repetir.'});
      await chrome.storage.local.set({job});
      if (epoch !== operationEpoch) throw new Error('Operação cancelada pelo reinício.');
      return dispatchRedeemRun(chrome, tab.id, job.id);
    }
    case 'PAUSE': {
      if (job?.status !== 'running') return {};
      try { return await chrome.tabs.sendMessage(job.tabId, {type: 'NIKKI_PAUSE', jobId: job.id}); }
      catch {
        delete job.retryAt;
        job.status = 'paused'; job.message = 'Aba desconectada. Confira o último resultado antes de continuar.';
        for (const item of job.items) if (item.status === 'processing') item.status = 'uncertain';
        await chrome.storage.local.set({job}); return {};
      }
    }
    case 'RETRY_UNCERTAIN': {
      if (!job || job.status === 'running') throw new Error('Pause a fila primeiro.');
      for (const item of job.items) if (item.status === 'uncertain') Object.assign(item, {status: 'pending', message: 'Repetição solicitada por você.'});
      job.status = 'paused'; job.message = 'Códigos não confirmados preparados. Clique em Continuar.';
      await chrome.storage.local.set({job}); return {};
    }
    case 'OCR_START': return reader.start(message);
    case 'OCR_STATUS': return {ocr: await reader.inspect()};
    case 'OCR_RESET': return reader.reset();
    case 'OCR_DISMISS': {
      const {ocr} = await chrome.storage.local.get('ocr');
      if (ocr?.status !== 'running') await chrome.storage.local.remove('ocr');
      return {};
    }
    default: throw new Error('Comando desconhecido.');
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.target === 'ocr') return;
  if (message.target === 'background' && message.type === 'OCR_UPDATE' && sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL('offscreen.html')) {
    reader.update(message.ocr).then(() => respond({ok: true})).catch(error => respond({ok: false, error: error.message}));
    return true;
  }
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL('popup.html'))) return;
  if (['OCR_STATUS','OCR_RESET','OCR_START','RESET_STATUS','RESET_ALL','OPEN_SITE'].includes(message.type)) {
    handle(message).then(data => respond({ok: true, ...data})).catch(error => respond({ok: false, error: error.message}));
    return true;
  }
  if (commandBusy) { respond({ok: false, error: 'Conectando à página de resgate. Aguarde a conexão; se ela falhar, recarregue o site (F5) e tente novamente.'}); return; }
  commandBusy = true;
  handle(message).finally(() => { commandBusy = false; }).then(data => respond({ok: true, ...data}), error => respond({ok: false, error: error.message}));
  return true;
});

async function interrupt(tabId) {
  await ready;
  const {job} = await chrome.storage.local.get('job');
  if (job?.tabId !== tabId || job.status !== 'running') return;
  delete job.retryAt;
  job.status = 'paused'; job.message = 'A página foi fechada ou recarregada. Revise os resultados e continue.';
  for (const item of job.items) if (item.status === 'processing') Object.assign(item, {status: 'uncertain', message: 'Página interrompida durante o envio. Confira antes de repetir.'});
  await chrome.storage.local.set({job});
}
chrome.tabs.onRemoved.addListener(tabId => { void interrupt(tabId); });
chrome.tabs.onUpdated.addListener((tabId, change) => { if (change.status === 'loading') void interrupt(tabId); });
chrome.runtime.onStartup.addListener(async () => {
  await ready;
  const {job, ocr} = await chrome.storage.local.get(['job', 'ocr']);
  if (job?.status === 'running') await interrupt(job.tabId);
  if (ocr?.status === 'running') await chrome.storage.local.set({ocr: {...ocr, status: 'error', message: 'A leitura foi interrompida. Escolha a imagem novamente.'}});
});
chrome.runtime.onInstalled.addListener(async ({reason}) => {
  if (reason === 'update') {
    await ready;
    const {job} = await chrome.storage.local.get('job');
    if (job?.status === 'running') await interrupt(job.tabId);
    await reader.reset('A extensão foi atualizada. Escolha a imagem e tente novamente.');
  }
});
