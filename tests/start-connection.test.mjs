import test from 'node:test';
import assert from 'node:assert/strict';
import {launchExtension, setupFixture, waitJob} from './helpers.mjs';

test('start shows the pending connection, rejects repeat clicks and processes the seven reported codes exactly', {timeout: 65000}, async () => {
  const {context, popup, sw} = await launchExtension();
  try {
    const codes = ['BELLSRINGFORNIKKISBDAY', 'BIRTHDAYCAKEFORNIKKI', 'ABIRTHDAYSONGFORNIKKI', 'nAuT8yesfJ3f', 'nAuTskdY8muD', 'nAuTkCAaKk8a', 'nAuT2aYm5q5K'];
    const site = await setupFixture(context);
    await sw.evaluate(() => {
      const send = chrome.tabs.sendMessage.bind(chrome.tabs);
      chrome.tabs.sendMessage = (id, message, ...rest) => message.type === 'NIKKI_PING'
        ? new Promise((resolve, reject) => {globalThis.releasePing = () => send(id, message, ...rest).then(resolve, reject);})
        : send(id, message, ...rest);
    });
    await popup.locator('#codes').fill(codes.join('\n'));
    await popup.locator('#start').click();
    assert.equal(await popup.locator('#start').isDisabled(), true);
    assert.match(await popup.locator('#start').textContent(), /Conectando ao site/);
    await popup.evaluate(() => {document.querySelector('#start').click();});
    await sw.evaluate(async () => {
      const deadline = Date.now() + 1000;
      while (!globalThis.releasePing && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
      if (!globalThis.releasePing) throw new Error('Ping não enviado');
      globalThis.releasePing();
    });
    const job = await waitJob(popup, job => job.status === 'completed', 50000);
    assert.deepEqual(job.items.map(item => item.code), codes);
    assert.ok(job.items.every(item => item.status === 'success'));
    assert.deepEqual(await site.evaluate(() => window.submissions.map(item => item.code)), codes);
    assert.equal(await popup.locator('#notice').isVisible(), false);
  } finally {await context.close();}
});
