import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {launchExtension,setupFixture,waitJob,root} from './helpers.mjs';

test('extension: sequential results, recipient selection, popup persistence and visual preview', {timeout:60000}, async () => {
  const {context,popup,id}=await launchExtension();
  try {
    const errors=[]; popup.on('pageerror',e=>errors.push(e.message));
    const site=await setupFixture(context,{server:'Europe',character:'AnotherCharacter',responses:{USEDCODE:'Já resgatado.',EXPIREDCODE:'Código expirado.'}});
    const extraSite=await context.newPage();await extraSite.goto(site.url());
    assert.equal(await popup.locator('#parallelism').count(),0);
    await fs.mkdir(path.join(root,'docs'),{recursive:true});
    await popup.setViewportSize({width:440,height:650});
    await popup.screenshot({path:path.join(root,'docs','popup.png'),fullPage:true});
    await popup.locator('#codes').fill('GOODCODE\nUSEDCODE\nEXPIREDCODE\nGOODCODE');
    assert.equal(await popup.locator('#code-count').textContent(),'3 códigos');
    await popup.locator('#start').click();
    await waitJob(popup,j=>j.items[0].status==='success');
    await popup.close();
    const reopened=await context.newPage(); await reopened.goto(`chrome-extension://${id}/popup.html`);
    const job=await waitJob(reopened,j=>j.status==='completed');
    assert.deepEqual(job.items.map(i=>i.status),['success','already','rejected']);
    const submissions=await site.evaluate(()=>window.submissions);
    assert.deepEqual(submissions.map(s=>s.code),['GOODCODE','USEDCODE','EXPIREDCODE']);
    assert.equal((await extraSite.evaluate(()=>window.submissions)).length,0);
    assert.equal(context.pages().filter(page=>page.url()===site.url()).length,2);
    for(let i=1;i<submissions.length;i++)assert.ok(submissions[i].submittedAt-job.items[i-1].finishedAt>=4900);
    assert.ok(submissions.every(s=>s.server==='America'&&s.character==='Loivissa'));
    assert.equal(await reopened.locator('#codes').inputValue(),'GOODCODE\nUSEDCODE\nEXPIREDCODE\nGOODCODE');
    assert.equal(await reopened.locator('#results').isVisible(),true);
    assert.equal(await reopened.locator('#results .expired .result-status').textContent(),'Expirado');
    await reopened.screenshot({path:path.join(root,'artifacts','queue.png'),fullPage:true});
    await reopened.locator('#tab-redeem').click();
    await reopened.locator('#tab-image').click();
    assert.equal(await reopened.locator('#code-editor').isVisible(),false);
    assert.equal(await reopened.locator('#start').isVisible(),false);
    assert.equal(await reopened.locator('#queue').isVisible(),false);
    await reopened.reload();
    assert.equal(await reopened.locator('#queue').isVisible(),false);
    assert.equal(await reopened.locator('#code-editor').isVisible(),false);
    await reopened.setViewportSize({width:440,height:600});
    await reopened.screenshot({path:path.join(root,'artifacts','image-after-previous-queue.png'),fullPage:true});
    await reopened.locator('#tab-text').click();
    assert.equal(await reopened.locator('#queue').isVisible(),false);
    assert.equal(await reopened.locator('#codes').inputValue(),'GOODCODE\nUSEDCODE\nEXPIREDCODE\nGOODCODE');
    await reopened.locator('#tab-queue').click();
    assert.equal(await reopened.locator('#queue').isVisible(),true);
    assert.deepEqual(errors,[]);
  } finally { await context.close(); }
});

test('extension: login and unknown responses pause; rate limiting waits and can be paused by the user', {timeout:60000}, async()=>{
  const {context,popup}=await launchExtension();
  try {
    const site=await setupFixture(context,{login:true,responses:{LIMITCODE:'Muitas tentativas. Tente mais tarde.',UNKNOWNCODE:'Servidor ocupado. Tente novamente mais tarde.'}});
    await popup.locator('#codes').fill('LOGINCODE'); await popup.locator('#start').click();
    let job=await waitJob(popup,j=>j.status==='paused'&&j.message.includes('Entre na sua conta'));
    assert.equal(job.items[0].status,'pending'); assert.equal((await site.evaluate(()=>submissions)).length,0);
    await site.locator('.login-modal').evaluate(el=>el.remove());
    await popup.locator('#tab-redeem').click();
    await popup.locator('#codes').fill('LIMITCODE\nNEXTCODE'); await popup.locator('#start').click();
    job=await waitJob(popup,j=>j.status==='running'&&j.retryAt);
    assert.deepEqual(job.items.map(i=>i.status),['pending','pending']);
    assert.equal((await site.evaluate(()=>submissions)).length,1);
    await popup.locator('#pause').click();await waitJob(popup,j=>j.status==='paused'&&!j.retryAt);
    await popup.locator('#tab-redeem').click();
    await popup.locator('#codes').fill('UNKNOWNCODE\nNEXTCODE'); await popup.locator('#start').click();
    job=await waitJob(popup,j=>j.status==='paused'&&j.items[0].status==='uncertain');
    assert.equal(job.items[1].status,'pending'); assert.equal((await site.evaluate(()=>submissions)).length,2);
  } finally {await context.close();}
});

test('extension: pausing records the current result and reload never resubmits', {timeout:40000}, async()=>{
  const {context,popup}=await launchExtension();
  try {
    const site=await setupFixture(context,{responseDelay:1200});
    await popup.locator('#codes').fill('FIRSTCODE\nSECONDCODE'); await popup.locator('#start').click();
    await waitJob(popup,j=>j.items[0].status==='processing');
    assert.equal(await popup.locator('#code-editor').isVisible(),false);
    assert.equal(await popup.locator('#queue').isVisible(),true);
    assert.equal(await popup.locator('#pause').isVisible(),true);
    await popup.locator('#pause').click();
    let job=await waitJob(popup,j=>j.status==='paused');
    assert.deepEqual(job.items.map(i=>i.status),['success','pending']);
    await popup.locator('#resume').click(); await waitJob(popup,j=>j.items[1].status==='processing');
    await site.reload(); job=await waitJob(popup,j=>j.status==='paused'&&j.items[1].status==='uncertain');
    assert.equal((await site.evaluate(()=>submissions)).length,0);
    assert.equal(job.items[0].status,'success');
  } finally {await context.close();}
});

test('extension: a missing recipient never receives a code', {timeout:30000}, async()=>{
  const {context,popup}=await launchExtension();
  try {
    const site=await setupFixture(context,{character:'AnotherCharacter',missingCharacter:true});
    await popup.locator('#codes').fill('RECIPIENTCODE'); await popup.locator('#start').click();
    const job=await waitJob(popup,j=>j.status==='paused'&&j.message.includes('não encontrado'));
    assert.equal(job.items[0].status,'pending'); assert.equal((await site.evaluate(()=>submissions)).length,0);
  } finally {await context.close();}
});
