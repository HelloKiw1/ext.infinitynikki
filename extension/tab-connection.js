export function withDeadline(promise, milliseconds, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error(message)), milliseconds); })
  ]).finally(() => clearTimeout(timer));
}

const reconnectMessage = 'Não consegui conectar à página de resgate. Recarregue a aba do site oficial (F5) e tente novamente. Se atualizou os arquivos, recarregue também a extensão em chrome://extensions.';

export async function connectRedeemTab(api, tabId, checkCancelled, {timeout = 25000, pingTimeout = 1500, retryDelay = 350} = {}) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    checkCancelled();
    let reply;
    try {
      reply = await withDeadline(api.tabs.sendMessage(tabId, {type: 'NIKKI_PING'}), Math.min(pingTimeout, Math.max(1, deadline - Date.now())), reconnectMessage);
    } catch { /* Loading pages and disconnected scripts may not answer. */ }
    checkCancelled();
    if (reply?.protocol === 'single-v3') return reply;
    if (reply?.ready || reply?.protocol) throw new Error('A aba do site está usando uma versão antiga da extensão. Recarregue a página de resgate (F5) e tente novamente.');
    await new Promise(resolve => setTimeout(resolve, Math.min(retryDelay, Math.max(0, deadline - Date.now()))));
  }
  throw new Error(reconnectMessage);
}

export async function dispatchRedeemRun(api, tabId, jobId) {
  const reply = await withDeadline(api.tabs.sendMessage(tabId, {type: 'NIKKI_RUN', jobId}), 5000,
    'A página não confirmou o início. Confira a Fila antes de tentar novamente. Se não houver progresso, recarregue o site (F5) e continue a fila.');
  if (!reply?.accepted) throw new Error('A página não aceitou o início da fila. Recarregue o site (F5) e clique em Continuar fila.');
  return reply;
}
