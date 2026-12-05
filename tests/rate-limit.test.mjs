import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {launchExtension,setupFixture,waitJob,root} from './helpers.mjs';

test('rate limits retry the same code automatically every ten seconds with the popup closed', {timeout:60000},async()=>{
  const {context,popup,id}=await launchExtension();
  try {
    const site=await setupFixture(context,{responses:{RETRYGIFT:['Muitas tentativas. Tente mais tarde.','Too many attempts.','success']}});
    await popup.setViewportSize({width:440,height:600});
    await popup.locator('#codes').fill('RETRYGIFT\nNEXTGIFT');await popup.locator('#start').click();
    const first=await waitJob(popup,job=>job.status==='running'&&job.retryAt);
    assert.deepEqual(first.items.map(item=>item.status),['pending','pending']);
    assert.equal(await popup.locator('#resume').isVisible(),false);
    assert.equal(await popup.locator('#queue-title').textContent(),'Pausa automática');
    const countdown=await popup.locator('#queue-message').textContent();assert.match(countdown,/Continuando em \d+ s/);
    await popup.waitForFunction(previous=>document.querySelector('#queue-message').textContent!==previous,countdown);
    await popup.screenshot({path:path.join(root,'artifacts','rate-limit-countdown.png'),fullPage:true});
    await popup.close();const reopened=await context.newPage();await reopened.goto(`chrome-extension://${id}/popup.html`);
    const second=await waitJob(reopened,job=>job.retryAt>first.retryAt);
    assert.equal(second.status,'running');assert.equal(second.items[0].response,'Too many attempts.');
    assert.deepEqual((await site.evaluate(()=>window.submissions)).map(item=>item.code),['RETRYGIFT','RETRYGIFT']);
    const completed=await waitJob(reopened,job=>job.status==='completed');
    assert.deepEqual(completed.items.map(item=>item.status),['success','success']);assert.equal(completed.retryAt,undefined);
    const sent=await site.evaluate(()=>window.submissions);
    assert.deepEqual(sent.map(item=>item.code),['RETRYGIFT','RETRYGIFT','RETRYGIFT','NEXTGIFT']);
    for(let i=1;i<3;i++)assert.ok(sent[i].submittedAt-sent[i-1].respondedAt>=9900);
    assert.ok(sent[3].submittedAt-sent[2].respondedAt>=4900);
  }finally{await context.close();}
});

test('manual pause and full reset cancel automatic retries instead of leaving a delayed submission', {timeout:60000},async()=>{
  const {context,popup}=await launchExtension();
  try {
    const site=await setupFixture(context,{responses:{LIMITGIFT:'Muitas tentativas. Tente mais tarde.'}});
    await popup.locator('#codes').fill('LIMITGIFT');await popup.locator('#start').click();
    await waitJob(popup,job=>job.retryAt);
    await popup.locator('#pause').click();await waitJob(popup,job=>job.status==='paused'&&!job.retryAt);
    await site.waitForTimeout(10500);assert.equal((await site.evaluate(()=>window.submissions)).length,1);
    await popup.locator('#resume').click();await waitJob(popup,job=>job.retryAt);
    await popup.locator('#tab-account').click();await popup.locator('#reset-all').click();
    await popup.waitForFunction(()=>document.querySelector('#reset-message').textContent==='Tudo reiniciado.');
    await site.waitForTimeout(10500);
    assert.equal((await site.evaluate(()=>window.submissions)).length,2);
    assert.equal((await popup.evaluate(()=>chrome.storage.local.get('job'))).job,undefined);
  }finally{await context.close();}
});
