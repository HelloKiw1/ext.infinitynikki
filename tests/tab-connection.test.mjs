import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {connectRedeemTab, dispatchRedeemRun, withDeadline} from '../extension/tab-connection.js';
import '../extension/core.js';

const fast = {timeout: 50, pingTimeout: 10, retryDelay: 1};
const noop = () => {};

test('a page that never answers a ping reaches a finite, actionable connection error', {timeout: 1000}, async () => {
  const api = {tabs: {sendMessage: () => new Promise(() => {})}};
  await assert.rejects(connectRedeemTab(api, 1, noop, fast), /Recarregue.*F5/);
});

test('loading pages may reconnect, but a legacy protocol requests a reload immediately', async () => {
  let calls = 0;
  const api = {tabs: {sendMessage: async () => {
    if (++calls === 1) throw new Error('Receiving end does not exist');
    return {ready: true, protocol: 'single-v3', running: false};
  }}};
  assert.equal((await connectRedeemTab(api, 1, noop, fast)).running, false);
  api.tabs.sendMessage = async () => ({ready: true, protocol: 'parallel-v2'});
  await assert.rejects(connectRedeemTab(api, 1, noop, fast), /versão antiga.*F5/);
});

test('reset cancellation wins over a late ping response', async () => {
  let cancelled = false;
  const api = {tabs: {sendMessage: async () => {cancelled = true; return {protocol: 'single-v3'};}}};
  await assert.rejects(connectRedeemTab(api, 1, () => {if (cancelled) throw new Error('cancelled');}, fast), /cancelled/);
});

test('a refused run is an error, rather than a false successful start', async () => {
  const calls = [];
  const api = {tabs: {sendMessage: async (...args) => {calls.push(args); return {accepted: false};}}};
  await assert.rejects(dispatchRedeemRun(api, 3, 'queue'), /não aceitou.*Continuar fila/);
  assert.deepEqual(calls, [[3, {type: 'NIKKI_RUN', jobId: 'queue'}]]);
  api.tabs.sendMessage = async () => ({accepted: true});
  assert.equal((await dispatchRedeemRun(api, 3, 'queue')).accepted, true);
});

test('an unacknowledged run expires without dispatching it again', {timeout: 6500}, async () => {
  let calls = 0;
  const api = {tabs: {sendMessage: () => {calls++; return new Promise(() => {});}}};
  await assert.rejects(dispatchRedeemRun(api, 3, 'queue'), /Confira a Fila antes/);
  assert.equal(calls, 1);
});

test('a late result cannot resolve an expired request', async () => {
  let resolve;
  const pending = new Promise(done => {resolve = done;});
  await assert.rejects(withDeadline(pending, 5, 'expired'), /expired/);
  resolve({accepted: true});
});

async function background() {
  const state = {}, events = {}, sent = [];
  let answerPing = false;
  const api = {
    storage: {local: {get: async () => structuredClone(state), set: async value => Object.assign(state, structuredClone(value))}},
    runtime: {id: 'test', getURL: file => `chrome-extension://test/${file}`,
      onMessage: {addListener: listener => {events.message = listener;}}, onStartup: {addListener: noop}, onInstalled: {addListener: noop}},
    tabs: {query: async () => [{id: 1}], update: async id => ({id}),
      sendMessage: async (id, message) => {
        sent.push(message);
        if (message.type === 'NIKKI_PING') return answerPing ? {protocol: 'single-v3'} : new Promise(() => {});
        return {accepted: true};
      }, onRemoved: {addListener: noop}, onUpdated: {addListener: noop}}
  };
  const source = (await fs.readFile(new URL('../extension/background.js', import.meta.url), 'utf8')).replace(/^import .*;\r?\n/gm, '');
  vm.runInNewContext(source, {chrome: api, NikkiCore, crypto, setTimeout, clearTimeout,
    createOCRController: () => ({}), createResetController: () => ({busy: false}), migrateSequentialState: async () => {},
    connectRedeemTab: (api, id, check) => connectRedeemTab(api, id, check, fast), dispatchRedeemRun});
  return {state, sent, connect: () => {answerPing = true;},
    command: message => new Promise(resolve => events.message(message, {id: 'test', url: api.runtime.getURL('popup.html')}, resolve))};
}

test('a stalled START releases the background lock, keeps the draft and permits a new START', {timeout: 1000}, async () => {
  const app = await background();
  app.state.draft = {text: 'nAuT8yesfJ3f', character: 'Loivissa'};
  const first = app.command({type: 'START', codes: ['nAuT8yesfJ3f']});
  const duplicate = await app.command({type: 'START', codes: ['nAuT8yesfJ3f']});
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.error, /Conectando/);
  assert.equal((await app.command({type: 'OPEN_SITE'})).ok, true);
  const failed = await first;
  assert.equal(failed.ok, false);
  assert.match(failed.error, /Recarregue/);
  assert.equal(app.state.job, undefined);
  assert.equal(app.state.draft.text, 'nAuT8yesfJ3f');
  app.connect();
  assert.equal((await app.command({type: 'START', codes: ['nAuT8yesfJ3f']})).ok, true);
  assert.equal(app.state.job.items[0].code, 'nAuT8yesfJ3f');
  assert.equal(app.sent.filter(message => message.type === 'NIKKI_RUN').length, 1);
});
