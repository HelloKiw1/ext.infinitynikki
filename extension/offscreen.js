import {prepareImage} from './ocr-image.js';
import {selectReading, parseOCRCodes, filterProseCodes, looksLikeProse} from './ocr-result.js';
import {verifyReading} from './ocr-verify.js';
let busy = false;
let activeId = null;
// Offscreen documents expose chrome.runtime only. The service worker persists progress.
async function storeOCR(ocr) {
  let timer;
  const result = await Promise.race([
    chrome.runtime.sendMessage({target: 'background', type: 'OCR_UPDATE', ocr}),
    new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('O leitor perdeu a conexão com a extensão. Reinicie a leitura.')), 5000); })
  ]).finally(() => clearTimeout(timer));
  if (!result?.ok) throw new Error('Não foi possível salvar o progresso da leitura.');
}
async function recognize(message) {
  const startedAt = Date.now();
  let worker, lastProgress = 0, finished = false, updates = Promise.resolve(), completedImages = 0, rejectFailure, verifying = false, verificationReadings = 0, readingPage = true;
  const failure = new Promise((resolve, reject) => { rejectFailure = reject; });
  const deadline = setTimeout(() => rejectFailure(new Error('A leitura demorou demais. Recorte a imagem e tente novamente.')), 120000);
  const bounded = promise => Promise.race([promise, failure]);
  const update = (data) => {
    if (finished) return;
    updates = updates.then(() => storeOCR({id: message.id, startedAt, status: 'running', ...data}));
  };
  try {
    await storeOCR({id: message.id, startedAt, status: 'running', phase: 'preparing', progress: 0, message: 'Preparando a imagem…'});
    const {segments: images, page} = await bounded(prepareImage(message.image, message.columns));
    let totalReadings = images.reduce((sum, image) => sum + image.variants.length, 0) + 2;
    await storeOCR({id: message.id, startedAt, status: 'running', phase: 'loading', progress: 1, message: 'Iniciando o reconhecimento…'});
    const initializing = Tesseract.createWorker('eng', 1, {
      workerPath: chrome.runtime.getURL('vendor/tesseract/worker.min.js'),
      corePath: chrome.runtime.getURL('vendor/tesseract/'),
      langPath: chrome.runtime.getURL('vendor/lang/'),
      workerBlobURL: false, cacheMethod: 'none', errorHandler: error => rejectFailure(new Error(String(error))),
      logger: info => {
        if (Date.now() - lastProgress < 300) return; lastProgress = Date.now();
        void update({phase: info.status === 'recognizing text' ? 'reading' : 'loading', progress: info.status === 'recognizing text' ? Math.round(10 + (completedImages + (info.progress || 0)) / totalReadings * 89) : Math.round((info.progress || 0) * 9), message: info.status === 'recognizing text' ? readingPage ? 'Lendo os textos da imagem…' : verifying ? 'Conferindo caracteres com dúvida…' : 'Comparando leituras dos códigos…' : 'Preparando o reconhecimento local…'});
      }
    }, {load_system_dawg: '0', load_freq_dawg: '0', load_punc_dawg: '0', load_number_dawg: '0', load_bigram_dawg: '0'});
    initializing.then(value => { if (finished) void value.terminate(); }).catch(() => {});
    worker = await bounded(initializing);
    await bounded(worker.setParameters({preserve_interword_spaces: '1', user_defined_dpi: '300'}));
    const pageReadings = [];
    for (const mode of ['3', '11']) {
      const {data} = await bounded(worker.recognize(page, {tessedit_pageseg_mode: mode}));
      if (data.text.trim()) pageReadings.push(data);
      completedImages++;
    }
    const bestPage = pageReadings.sort((a, b) => b.confidence - a.confidence || b.text.length - a.text.length)[0];
    const rawText = bestPage?.text.trim() || '';
    const pageCodes = filterProseCodes(parseOCRCodes(rawText, NikkiCore.parseCodes), rawText);
    const textOnly = looksLikeProse(rawText) && !pageCodes.length;
    if (textOnly) totalReadings = 2;
    readingPage = false;
    await bounded(worker.setParameters({tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._&!-'}));
    const results = [];
    for (const image of textOnly ? [] : images) {
      const readings = [];
      for (const variant of image.variants) {
        const {data} = await bounded(worker.recognize(variant.source, {tessedit_pageseg_mode: variant.mode}, {text: true, blocks: true}));
        readings.push({...data, verificationSource: variant === image.variants[1] ? image.source : variant.source});
        completedImages++;
      }
      const selected = selectReading(readings, NikkiCore.parseCodes);
      verifying = true;
      const result = selected.needsReview ? await bounded(verifyReading(selected, readings, async (source, mode, output) => {
        const {data} = await bounded(worker.recognize(source, {tessedit_pageseg_mode: mode}, output));
        verificationReadings++;
        return data;
      })) : selected;
      verifying = false;
      results.push({...result, line: results.length + 1, preview: result.needsReview ? image.source : undefined});
    }
    const text = results.map(result => result.text).join('\n');
    const codes = filterProseCodes(NikkiCore.parseCodes(text), rawText);
    if (!codes.length) codes.push(...pageCodes);
    finished = true; await updates;
    await storeOCR({id: message.id, startedAt, status: 'done', progress: 100, text, rawText,
      codes, confidence: results.length ? Math.round(results.reduce((sum, result) => sum + result.confidence, 0) / results.length) : Math.round(bestPage?.confidence || 0),
      review: results.filter(result => result.needsReview),
      diagnostics: {primaryReadings: completedImages - 2, pageReadings: 2, verificationReadings, correctedCharacters: results.reduce((sum, result) => sum + (result.corrections?.length || 0), 0)},
      message: 'Leitura concluída. Revise letras e números antes de resgatar.'});
  } catch (error) {
    finished = true; await updates.catch(() => {});
    await storeOCR({id: message.id, startedAt, status: 'error', message: error.message || 'Não foi possível ler a imagem.'});
  } finally {
    clearTimeout(deadline);
    await worker?.terminate(); busy = false; activeId = null;
  }
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message.target !== 'ocr') return;
  if (message.type === 'OCR_PING') { respond({ready: true, busy, activeId, protocol: 1}); return; }
  if (message.type !== 'RECOGNIZE') return;
  if (busy) { respond({accepted: false}); return; }
  busy = true; activeId = message.id; respond({accepted: true}); void recognize(message).catch(() => {});
});
