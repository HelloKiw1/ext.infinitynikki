(() => {
  const {normalize, classifyResult, REDEEM_DELAY, RATE_LIMIT_DELAY} = NikkiCore;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const visible = el => !!el && !!(el.getClientRects().length) && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
  const firstVisible = (selector, root = document) => [...root.querySelectorAll(selector)].find(visible);
  let running = false, pauseRequested = false;
  let runTask = Promise.resolve(), activeJobId;

  class PauseError extends Error {}
  function page() { return firstVisible('.redeem-page, .m-redeem-page'); }
  function checkPause() { if (pauseRequested) throw new PauseError('Fila pausada por você.'); }
  function loggedOut() { return !!firstVisible('.login-modal'); }
  async function until(fn, timeout = 10000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) { checkPause(); const result = fn(); if (result) return result; await wait(150); }
    return null;
  }
  function profileMatches(root, server, character) {
    const selects = [...root.querySelectorAll('.service-select')].filter(visible);
    return selects.length >= 2 && normalize(selects[0].querySelector('.selected-text')?.textContent) === normalize(server)
      && normalize(selects[1].querySelector('.selected-text')?.textContent) === normalize(character);
  }
  async function selectValue(root, index, desired, label) {
    checkPause();
    const select = [...root.querySelectorAll('.service-select')].filter(visible)[index];
    if (!select) throw new PauseError(`Não encontrei o campo ${label}. Abra o site e confira o formulário.`);
    if (normalize(select.querySelector('.selected-text')?.textContent) === normalize(desired)) return;
    select.querySelector('.select-trigger')?.click();
    const option = await until(() => [...select.querySelectorAll('.option-item')].find(el => visible(el) && normalize(el.textContent) === normalize(desired)), 5000);
    if (!option) {
      select.querySelector('.select-trigger')?.click();
      throw new PauseError(`${label} “${desired}” não encontrado nesta conta. Confira o login e o personagem no site.`);
    }
    option.click();
    if (!await until(() => normalize(select.querySelector('.selected-text')?.textContent) === normalize(desired), 3000)) throw new PauseError(`O site não confirmou ${label}.`);
    await wait(300);
  }
  async function prepare(job) {
    checkPause();
    const root = await until(() => loggedOut() ? 'login' : page(), 15000);
    if (root === 'login' || loggedOut()) throw new PauseError('Entre na sua conta no site oficial e clique em Continuar aqui.');
    if (!root) throw new PauseError('O formulário ainda não está disponível. Abra o site, entre na conta e continue.');
    if (!await until(() => firstVisible('.service-select .selected-text', root), 10000)) throw new PauseError('Nenhum personagem carregou. Entre na conta correta no site e continue.');
    await selectValue(root, 0, job.server, 'Servidor');
    await selectValue(root, 1, job.character, 'Personagem');
    if (!profileMatches(root, job.server, job.character)) throw new PauseError('Servidor ou personagem não conferem. A fila foi pausada.');
    return root;
  }
  function resultNow() {
    const success = firstVisible('.redeem-success-modal, .m-redeem-success-modal');
    if (success) return classifyResult(success.querySelector('.success-tip')?.textContent?.trim(), true);
    const toast = firstVisible('.msg-toast.show .msg-text');
    if (toast?.textContent?.trim()) return classifyResult(toast.textContent.trim());
    if (loggedOut()) return {status: 'login', reason: 'login', response: '', message: 'A sessão terminou. Entre novamente no site.'};
    const dialog = firstVisible('.me-modal-content, .ant-modal-body, [role="dialog"]');
    if (dialog?.textContent?.trim()) return classifyResult(dialog.textContent.trim().slice(0,600));
    return null;
  }
  async function dismissOldResult() {
    const modal = firstVisible('.redeem-success-modal, .m-redeem-success-modal');
    if (modal) (modal.querySelector('.sure-btn') || modal.querySelector('.close-btn'))?.click();
    if (!await until(() => !firstVisible('.redeem-success-modal, .m-redeem-success-modal, .msg-toast.show'), 6000)) throw new PauseError('Feche a mensagem anterior no site e clique em Continuar.');
  }
  function setInput(input, value) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', {bubbles: true}));
    input.dispatchEvent(new Event('change', {bubbles: true}));
  }
  function receiveResult(click) {
    return new Promise((resolve, reject) => {
      let finished = false, timeout, poll;
      const stop = () => { observer.disconnect(); clearTimeout(timeout); clearInterval(poll); };
      const capture = () => {
        if (finished) return;
        const result = resultNow();
        if (result) { finished = true; stop(); resolve(result); }
      };
      // Observe before clicking: short-lived toasts can disappear between polls.
      const observer = new MutationObserver(capture);
      observer.observe(document.body, {subtree: true, childList: true, attributes: true, characterData: true});
      timeout = setTimeout(() => {
        finished = true; stop();
        resolve({status: 'uncertain', response: '', message: 'Sem confirmação do site em 25 segundos. Confira a página antes de repetir.'});
      }, 25000);
      poll = setInterval(capture, 250);
      try { click(); capture(); } catch (error) { finished = true; stop(); reject(error); }
    });
  }
  async function submit(job, item) {
    const root = await prepare(job);
    await dismissOldResult();
    checkPause();
    const input = firstVisible('input.redeem-input', root);
    if (!input) throw new PauseError('O campo de código mudou. Confira o site antes de continuar.');
    setInput(input, item.code);
    const button = await until(() => firstVisible('.sure-redeem-btn.active', root), 3000);
    if (!button || input.value !== item.code) throw new PauseError('O site não habilitou o resgate. Confira o formulário.');
    checkPause();
    // Verify the recipient immediately before every submission.
    if (!profileMatches(root, job.server, job.character)) throw new PauseError('O destinatário mudou. Confira o servidor e personagem.');
    item.status = 'processing'; item.message = 'Enviando ao site…'; item.attemptedAt = Date.now();
    delete item.reason; delete item.response;
    job.message = `Resgatando ${item.code}…`;
    await chrome.storage.local.set({job});
    checkPause();
    // Pause never interrupts an in-flight result: record it before stopping.
    return receiveResult(() => button.click());
  }
  async function waitForRetry(job) {
    checkPause();
    job.retryAt = Date.now() + RATE_LIMIT_DELAY * 1000;
    job.message = `Excesso de tentativas. A fila continua automaticamente após ${RATE_LIMIT_DELAY} segundos.`;
    await chrome.storage.local.set({job});
    while (Date.now() < job.retryAt) { checkPause(); await wait(150); }
    checkPause();
    delete job.retryAt;
    job.message = 'Retomando o resgate…';
    await chrome.storage.local.set({job});
  }
  async function run(jobId) {
    if (running) return;
    running = true; pauseRequested = false;
    activeJobId = jobId;
    let job, current;
    try {
      ({job} = await chrome.storage.local.get('job'));
      if (!job || job.id !== jobId) return;
      delete job.retryAt;
      job.delay = REDEEM_DELAY;
      job.status = 'running'; job.message = 'Conferindo servidor e personagem…';
      await chrome.storage.local.set({job});
      for (const item of job.items) {
        if (item.status !== 'pending') continue;
        current = item;
        checkPause();
        let result;
        while (true) {
          result = await submit(job, item);
          if (result.status !== 'rate_limit') break;
          Object.assign(item, result, {status: 'pending'});
          await waitForRetry(job);
        }
        if (result.status === 'login') {
          Object.assign(item, result, {status: 'pending'});
          throw new PauseError('Entre novamente no site e clique em Continuar.');
        }
        Object.assign(item, result, {finishedAt: Date.now()});
        await chrome.storage.local.set({job});
        if (result.status === 'uncertain') throw new PauseError('Resultado não confirmado. Confira o site antes de continuar.');
        if (pauseRequested) throw new PauseError('Fila pausada após registrar o último resultado.');
        if (job.items.some(i => i.status === 'pending')) {
          job.message = `Aguardando ${job.delay} segundos para o próximo código…`;
          await chrome.storage.local.set({job});
          const deadline = Date.now() + job.delay * 1000;
          while (Date.now() < deadline) { checkPause(); await wait(150); }
        }
      }
      await dismissOldResult();
      job.status = 'completed'; job.message = 'Fila concluída. As recompensas confirmadas chegam pelo correio do jogo.';
    } catch (error) {
      if (!job) return;
      if (current?.status === 'processing') Object.assign(current, {status: 'uncertain', message: 'O envio foi interrompido. Confira o resultado no site antes de repetir.'});
      job.status = 'paused';
      job.message = error instanceof PauseError ? error.message : 'A automação foi interrompida. Confira a página e clique em Continuar.';
    } finally {
      if (job) { delete job.retryAt; await chrome.storage.local.set({job}).catch(() => {}); }
      running = false; activeJobId = null;
    }
  }
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.type === 'NIKKI_PING') { respond({ready: true, protocol: 'single-v3', running, jobId: activeJobId}); return; }
    if (message.type === 'NIKKI_RUN') {
      if (running) { respond({accepted: false}); return; }
      runTask = run(message.jobId); respond({accepted: true});
    }
    if (message.type === 'NIKKI_PAUSE') { pauseRequested = true; respond({pausing: true}); }
    if (message.type === 'NIKKI_STOP') {
      pauseRequested = true;
      runTask.then(() => respond({stopped: true}), () => respond({stopped: false}));
      return true;
    }
  });
})();
