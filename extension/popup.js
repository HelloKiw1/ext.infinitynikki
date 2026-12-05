const $ = id => document.getElementById(id);
const {parseCodes, finalStatuses, resultLabel, resultKind, resultCounts, buildReport, DEFAULT_DRAFT} = NikkiCore;
let job, ocr, imageSource, resetState;
let uiGeneration = 0, appliedResetId, resetting = false;
let checkingOCR = false;
let startingOCR = false;
let pendingQueueCommand;
let renderedReview;
let renderedItems;
let draft = {...DEFAULT_DRAFT};

function notice(message = '') { $('notice').textContent = message; $('notice').hidden = !message; }
async function command(type, data = {}) {
  const queueCommand = ['START','RESUME'].includes(type);
  if (queueCommand && pendingQueueCommand) return;
  if (queueCommand) { pendingQueueCommand = type; render(); }
  notice();
  try {
    const result = await chrome.runtime.sendMessage({type, ...data});
    if (!result?.ok) throw new Error(result?.error || 'Não foi possível conectar à extensão. Feche e abra novamente.');
    return result;
  } finally {
    if (queueCommand) { pendingQueueCommand = undefined; render(); }
  }
}
function act(fn) { return async () => { const generation = uiGeneration; try { await fn(); } catch (error) { if (generation === uiGeneration) notice(error.message); } }; }
function saveDraft() {
  if (resetting) return;
  if (resetState?.status === 'done') { resetState = undefined; void chrome.storage.local.remove('reset'); }
  draft = {...draft, text: $('codes').value, server: $('server').value, character: $('character').value,
    columns: Number($('columns').value)};
  // Save immediately: a browser popup may close without a beforeunload event.
  void chrome.storage.local.set({draft});
}
function view(next, save = true) {
  draft.view = ['account','queue'].includes(next) && (next !== 'queue' || job) ? next : 'redeem';
  render(); if (save) saveDraft();
}
function renderView() {
  if (draft.view === 'queue' && !job) draft.view = 'redeem';
  $('tab-queue').hidden = !job;
  document.body.classList.toggle('queue-view', draft.view === 'queue');
  for (const value of ['redeem','queue','account']) {
    $(`tab-${value}`).classList.toggle('active', value === draft.view);
    $(`tab-${value}`).setAttribute('aria-selected', String(value === draft.view));
    $(`tab-${value}`).tabIndex = value === draft.view ? 0 : -1;
    $(`panel-${value}`).hidden = value !== draft.view;
  }
}
function mode(next, save = true) {
  draft.mode = next;
  for (const value of ['text', 'image']) {
    $(`tab-${value}`).classList.toggle('active', value === next);
    $(`tab-${value}`).setAttribute('aria-selected', String(value === next));
    $(`tab-${value}`).tabIndex = value === next ? 0 : -1;
    $(`panel-${value}`).hidden = value !== next;
  }
  notice(); render();
  if (save) saveDraft();
}
function renderImageInput() {
  const collapsed = draft.mode === 'image' && draft.imageCollapsed && ocr?.status !== 'error';
  $('source-tabs').hidden = collapsed;
  $('image-input').hidden = collapsed;
  $('image-summary').hidden = !collapsed;
  $('image-settings').hidden = !imageSource;
  $('change-image').disabled = resetting || ocr?.status === 'running';
  $('change-image').setAttribute('aria-expanded', String(!collapsed));
}
function renderQueueStatus() {
  if (!job) return;
  const cooling = job.status === 'running' && !!job.retryAt;
  const title = cooling ? 'Pausa automática' : job.status === 'running' ? 'Resgatando seus desejos' : job.status === 'completed' ? 'Fila concluída' : 'Fila pausada';
  const seconds = Math.max(0, Math.ceil((job.retryAt - Date.now()) / 1000));
  const message = cooling ? (seconds ? `Excesso de tentativas. Continuando em ${seconds} s…` : 'Retomando o resgate…') : job.status === 'completed' ? 'Recompensas confirmadas no correio do jogo.' : job.message;
  if ($('queue-title').textContent !== title) $('queue-title').textContent = title;
  if ($('queue-message').textContent !== message) $('queue-message').textContent = message;
}
function render() {
  renderView();
  const codes = parseCodes($('codes').value), running = job?.status === 'running';
  const waitingForImage = draft.mode === 'image' && (!draft.imageCollapsed || ocr?.status !== 'done' || startingOCR);
  $('code-editor').hidden = waitingForImage;
  $('redemption-actions').hidden = waitingForImage;
  $('footer').hidden = true;
  $('code-count').textContent = `${codes.length} código${codes.length === 1 ? '' : 's'}`;
  $('start').disabled = !codes.length || codes.length > 500 || running || resetting || !!pendingQueueCommand || !$('character').value.trim();
  for (const id of ['server','character']) $(id).disabled = running || resetting;
  for (const id of ['codes','columns','image-file','clear','reset-ocr','change-image','tab-text','tab-image','tab-redeem','tab-queue','tab-account','pause','resume','retry','export','new-list']) $(id).disabled = resetting;
  for (const id of ['resume','retry']) $(id).disabled = resetting || !!pendingQueueCommand;
  $('resume').textContent = pendingQueueCommand === 'RESUME' ? 'Conectando ao site…' : 'Continuar fila';
  $('reset-all').disabled = resetting;
  $('reset-all').textContent = resetting ? 'Reiniciando…' : 'Reiniciar tudo';
  $('reset-message').hidden = !resetState?.message;
  $('reset-message').textContent = resetState?.message || '';
  $('start').firstChild.textContent = pendingQueueCommand === 'START' ? 'Conectando ao site… ' : codes.length === 1 ? 'Resgatar código ' : 'Resgatar códigos ';
  $('read-image').disabled = !imageSource || ocr?.status === 'running' || resetting;
  $('ocr-status').hidden = ocr?.status !== 'running';
  $('ocr-message').textContent = ocr?.message || 'Lendo sua imagem…';
  $('ocr-progress').value = ocr?.progress || 0;
  $('ocr-actions').hidden = !['running','error'].includes(ocr?.status);
  renderImageInput();
  renderOCRReview(!waitingForImage);
  $('queue').hidden = !job;
  $('queue-indicator').classList.toggle('running', running);
  $('queue-indicator').classList.toggle('paused', job?.status === 'paused');
  if (!job) return;
  const total = job.items.length, done = job.items.filter(item => finalStatuses.has(item.status)).length;
  const percent = total ? Math.round(done / total * 100) : 0;
  renderQueueStatus();
  const serverName = [...$('server').options].find(option => option.value === job.server)?.textContent || job.server;
  $('queue-account').textContent = `${serverName} · ${job.character}`;
  $('queue-count').textContent = `${done} de ${total} códigos`;
  $('queue-percent').textContent = `${percent}%`;
  const pending = job.items.filter(item => ['pending','processing'].includes(item.status)).length;
  $('queue-pending').textContent = pending ? `${pending} restante${pending === 1 ? '' : 's'}` : '';
  $('queue-loader').hidden = !running;
  $('queue-progress').value = total ? done / total * 100 : 0;
  $('queue-progress').setAttribute('aria-valuetext', `${percent}% · ${done} de ${total} códigos`);
  $('pause').hidden = !running;
  $('pause').textContent = running && job.retryAt ? 'Pausar fila' : 'Pausar após este código';
  $('resume').hidden = running || !job.items.some(i => i.status === 'pending');
  $('retry').hidden = running || !job.items.some(i => i.status === 'uncertain');
  $('export').hidden = running;
  $('new-list').hidden = job.status !== 'completed';
  $('summary').replaceChildren(...resultCounts(job.items).map(({kind, count, label}) => {
    const span = document.createElement('span'); span.textContent = `${count} · ${label}`;
    span.className = kind === 'success' ? 'good' : kind === 'already' ? '' : 'bad'; return span;
  }));
  const signature = JSON.stringify([job.id, job.items]);
  if (signature === renderedItems) return;
  renderedItems = signature;
  const scrollTop = $('results').scrollTop;
  $('results').replaceChildren(...job.items.map(item => {
    const li = document.createElement('li'), row = document.createElement('div'), code = document.createElement('code'), status = document.createElement('span');
    row.className = 'result-row'; status.className = 'result-status';
    code.textContent = item.code; status.textContent = resultLabel(item);
    li.className = `${item.status} ${resultKind(item)}`; row.append(code, status); li.append(row);
    if (item.response || (item.message && !['pending','processing'].includes(item.status))) {
      const response = document.createElement('p'); response.className = 'result-message';
      response.textContent = item.response || item.message; li.append(response);
    }
    return li;
  }));
  $('results').scrollTop = scrollTop;
}
function renderOCRReview(showResult = true) {
  const review = ocr?.status === 'done' ? ocr.review || [] : [];
  const rawText = ocr?.status === 'done' ? ocr.rawText || '' : '';
  $('ocr-text').hidden = !rawText || !showResult;
  $('ocr-review').hidden = !review.length || !$('codes').value.trim();
  if (renderedReview === ocr) return;
  renderedReview = ocr;
  $('recognized-text').value = rawText;
  if (rawText && !ocr.codes.length) $('ocr-text').open = true;
  $('ocr-review-title').textContent = `Conferir ${review.length} trecho${review.length === 1 ? '' : 's'} com dúvida`;
  $('ocr-review-list').replaceChildren(...review.map(result => {
    const li = document.createElement('li'), label = document.createElement('strong');
    label.textContent = `Trecho ${result.line}`; li.append(label);
    if (/^data:image\/png;base64,/.test(result.preview || '')) {
      const img = document.createElement('img'); img.src = result.preview;
      img.alt = `Recorte do trecho ${result.line} para conferir os caracteres`; li.append(img);
    }
    const chosen = document.createElement('code'); chosen.textContent = result.text || 'Nenhum código reconhecido'; li.append(chosen);
    if (result.corrections?.length) {
      const corrections = document.createElement('p');
      corrections.textContent = `Releitura ajustou: ${result.corrections.map(change => `${change.from} → ${change.to} (posição ${change.index + 1})`).join('; ')}. Confira no recorte.`;
      li.append(corrections);
    }
    if (result.alternatives.length) {
      const alternatives = document.createElement('p');
      alternatives.textContent = `Outras leituras: ${result.alternatives.join(' / ')}`; li.append(alternatives);
    }
    return li;
  }));
}
async function applyOCR() {
  if (resetting) return;
  if (ocr?.status === 'done' && ocr.id !== draft.lastOCRId) {
    $('codes').value = ocr.codes.join('\n');
    draft.imageCollapsed = true;
    draft.lastOCRId = ocr.id; saveDraft();
    const doubts = ocr.review?.length || 0;
    notice(ocr.codes.length ? `${ocr.codes.length} ${ocr.codes.length === 1 ? 'código encontrado' : 'códigos encontrados'}.${doubts ? ` Confira ${doubts} trecho${doubts === 1 ? '' : 's'} com dúvida abaixo da lista.` : ' Revise antes de resgatar.'}` : ocr.rawText ? 'Texto reconhecido. Abra o texto extraído para copiar.' : 'Nenhum texto reconhecido. Tente uma imagem mais nítida ou recortada.');
  }
  if (ocr?.status === 'error') notice(`Falha na leitura: ${ocr.message}`);
}
async function checkOCR() {
  if (checkingOCR || ocr?.status !== 'running') return;
  checkingOCR = true;
  const generation = uiGeneration;
  let timer;
  try {
    const result = await Promise.race([
      chrome.runtime.sendMessage({type: 'OCR_STATUS'}),
      new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('O leitor não respondeu. Clique em Reiniciar leitura.')), 8000); })
    ]);
    if (!result?.ok) throw new Error(result?.error || 'O leitor não respondeu. Reinicie a leitura.');
    if (generation !== uiGeneration) return;
    ocr = result.ocr;
    await applyOCR(); render();
  } catch (error) { notice(error.message); }
  finally { clearTimeout(timer); checkingOCR = false; }
}
async function selectFile(file) {
  if (!file || resetting) return;
  const generation = uiGeneration;
  if (!['image/png','image/jpeg','image/webp','image/bmp'].includes(file.type) || file.size > 12 * 1024 * 1024) throw new Error('Escolha PNG, JPG, WebP ou BMP com até 12 MB.');
  const source = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('Não foi possível abrir a imagem.')); reader.readAsDataURL(file); });
  if (generation !== uiGeneration || resetting) return;
  imageSource = source;
  $('file-name').textContent = file.name || 'Imagem colada';
  $('preview').src = imageSource; $('image-preview').hidden = false;
  draft.imageCollapsed = false;
  mode('image'); notice(); render();
}
$('tab-text').onclick = () => mode('text'); $('tab-image').onclick = () => mode('image');
$('tab-redeem').onclick = () => view('redeem'); $('tab-queue').onclick = () => view('queue'); $('tab-account').onclick = () => view('account');
$('app-tabs').addEventListener('keydown', event => {
  if (resetting || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  const tabs = ['redeem', ...(job ? ['queue'] : []), 'account'];
  view(tabs[(tabs.indexOf(draft.view) + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]);
  $(`tab-${draft.view}`).focus();
});
document.querySelector('.tabs').addEventListener('keydown', event => {
  if (['ArrowLeft','ArrowRight'].includes(event.key)) { event.preventDefault(); mode(draft.mode === 'text' ? 'image' : 'text'); $(`tab-${draft.mode}`).focus(); }
});
for (const id of ['codes','character','server','columns']) $(id).addEventListener('input', () => { saveDraft(); render(); });
$('clear').onclick = () => { $('codes').value = ''; saveDraft(); notice(); render(); };
$('open-site').onclick = act(() => command('OPEN_SITE'));
$('start').onclick = act(async () => { const codes = parseCodes($('codes').value); saveDraft(); await command('START', {codes, server: draft.server, character: draft.character}); });
$('pause').onclick = act(async () => { await command('PAUSE'); $('pause').disabled = true; $('pause').textContent = job?.retryAt ? 'Pausando fila…' : 'Aguardando a resposta atual…'; });
$('resume').onclick = act(() => command('RESUME'));
$('retry').onclick = act(() => command('RETRY_UNCERTAIN'));
$('new-list').onclick = () => { $('codes').value = ''; draft.imageCollapsed = false; mode('text', false); view('redeem'); $('codes').focus(); };
$('read-image').onclick = act(async () => {
  const generation = uiGeneration;
  startingOCR = true;
  draft.imageCollapsed = true; saveDraft(); render();
  $('image-summary').focus({preventScroll: true});
  try { await command('OCR_START', {image: imageSource, columns: Number($('columns').value)}); }
  catch (error) {
    if (generation !== uiGeneration) throw error;
    draft.imageCollapsed = false; saveDraft(); render(); $('read-image').focus();
    throw error;
  }
  finally { if (generation === uiGeneration) { startingOCR = false; render(); } }
});
$('change-image').onclick = () => {
  draft.imageCollapsed = false; saveDraft(); notice(); render(); $('drop-zone').focus();
};
$('reset-ocr').onclick = act(async () => {
  const result = await command('OCR_RESET');
  ({ocr} = await chrome.storage.local.get('ocr'));
  render(); notice(result.message);
});
$('reset-all').onclick = act(async () => {
  uiGeneration++; resetting = true; notice(); render();
  try { await command('RESET_ALL'); }
  finally {
    const stored = await chrome.storage.local.get(['draft','reset']);
    resetState = stored.reset; resetting = resetState?.status === 'running';
    if (resetState?.status === 'done' && appliedResetId !== resetState.id) applyFullReset(stored.draft, resetState.id);
    render();
  }
});
$('image-file').onchange = act(() => selectFile($('image-file').files[0]));
$('drop-zone').onkeydown = event => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); $('image-file').click(); } };
for (const type of ['dragenter','dragover']) $('drop-zone').addEventListener(type, event => { event.preventDefault(); $('drop-zone').classList.add('dragover'); });
for (const type of ['dragleave','drop']) $('drop-zone').addEventListener(type, event => { event.preventDefault(); $('drop-zone').classList.remove('dragover'); });
$('drop-zone').addEventListener('drop', async event => { try { await selectFile(event.dataTransfer.files[0]); } catch (error) { notice(error.message); } });
document.addEventListener('paste', async event => {
  const file = [...event.clipboardData.items].find(item => item.type.startsWith('image/'))?.getAsFile();
  if (file) { event.preventDefault(); try { await selectFile(file); } catch (error) { notice(error.message); } }
});
$('export').onclick = () => {
  if (!job) return;
  const text = buildReport(job);
  const url = URL.createObjectURL(new Blob([text], {type: 'text/plain;charset=utf-8'}));
  const link = document.createElement('a'); link.href = url; link.download = 'infinity-nikki-resgates.txt'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
};
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local') return;
  if (changes.job) {
    const previous = job; job = changes.job.newValue;
    if (job && (job.id !== previous?.id || (job.status === 'running' && previous?.status !== 'running'))) { draft.view = 'queue'; saveDraft(); }
    if (job?.status !== 'running') { $('pause').disabled = false; $('pause').textContent = 'Pausar após este código'; }
  }
  if (changes.ocr) { ocr = changes.ocr.newValue; await applyOCR(); }
  if (changes.reset) {
    resetState = changes.reset.newValue; resetting = resetState?.status === 'running';
    if (resetting) uiGeneration++;
    if (resetState?.status === 'done' && appliedResetId !== resetState.id) applyFullReset(changes.draft?.newValue, resetState.id);
  }
  render();
});
function applyFullReset(nextDraft, id) {
  appliedResetId = id; uiGeneration++; job = undefined; ocr = undefined; imageSource = undefined; renderedReview = null; renderedItems = undefined;
  startingOCR = false;
  draft = {...DEFAULT_DRAFT, mode: 'image', ...nextDraft};
  $('codes').value = draft.text; $('server').value = draft.server; $('character').value = draft.character; $('columns').value = String(draft.columns);
  $('image-file').value = ''; $('file-name').textContent = 'Escolher uma imagem'; $('preview').removeAttribute('src'); $('image-preview').hidden = true;
  $('results').replaceChildren(); $('summary').replaceChildren(); $('queue-message').textContent = ''; $('queue-count').textContent = ''; $('queue-progress').value = 0;
  for (const id of ['image-preview','ocr-text','ocr-review']) $(id).open = false;
  notice(); mode(draft.mode, false); view(draft.view, false);
}
const stored = await chrome.storage.local.get(['draft','job','ocr','reset']);
draft = {...draft, imageCollapsed: ['running','done'].includes(stored.ocr?.status), ...stored.draft}; job = stored.job; ocr = stored.ocr;
delete draft.parallelism;
delete draft.delay;
resetState = stored.reset; resetting = resetState?.status === 'running'; appliedResetId = resetState?.status === 'done' ? resetState.id : undefined;
$('codes').value = draft.text; $('character').value = draft.character; $('server').value = draft.server;
$('columns').value = String(draft.columns); mode(draft.mode, false);
view(job && ['running','paused'].includes(job.status) && draft.view !== 'account' ? 'queue' : draft.view, false);
await applyOCR(); render();
void checkOCR();
async function checkReset() {
  if (!resetting) return;
  const result = await chrome.runtime.sendMessage({type: 'RESET_STATUS'});
  if (result?.ok) { resetState = result.reset; resetting = resetState?.status === 'running'; render(); }
}
void checkReset().catch(() => {});
setInterval(() => { void checkOCR(); void checkReset().catch(() => {}); }, 4000);
setInterval(renderQueueStatus, 250);
