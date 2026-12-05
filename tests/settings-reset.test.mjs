import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {launchExtension,setupFixture,waitJob,root} from './helpers.mjs';

async function waitReset(popup) {
  const deadline=Date.now()+35000;
  let reset;
  while(Date.now()<deadline){
    ({reset}=await popup.evaluate(()=>chrome.storage.local.get('reset')));
    if(['done','error'].includes(reset?.status))break;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.equal(reset?.status,'done',reset?.message);
  await popup.waitForFunction(()=>!document.querySelector('#reset-all').disabled);
}

test('account is a separate persistent tab and old interval preferences cannot change the five-second queue', {timeout:45000},async()=>{
  const {context,popup}=await launchExtension();
  try {
    const site=await setupFixture(context);
    await popup.setViewportSize({width:440,height:600});
    assert.equal(await popup.locator('#profile').isVisible(),false);
    assert.equal(await popup.locator('#delay').count(),0);
    await popup.locator('#codes').fill('ACCOUNTGIFT1\nACCOUNTGIFT2');
    await popup.locator('#tab-account').click();
    assert.equal(await popup.locator('#profile').isVisible(),true);
    assert.equal(await popup.locator('#code-editor').isVisible(),false);
    await popup.locator('#server').selectOption('Europe');await popup.locator('#character').fill('AnotherCharacter');
    await popup.waitForFunction(async()=> (await chrome.storage.local.get('draft')).draft?.character==='AnotherCharacter');
    await popup.evaluate(async()=>{const {draft}=await chrome.storage.local.get('draft');await chrome.storage.local.set({draft:{...draft,delay:30}});});
    await popup.reload();assert.equal(await popup.locator('#profile').isVisible(),true);
    assert.equal(await popup.locator('#character').inputValue(),'AnotherCharacter');
    await popup.screenshot({path:path.join(root,'artifacts','account-tab.png'),fullPage:true});
    await popup.locator('#tab-redeem').click();assert.equal(await popup.locator('#codes').inputValue(),'ACCOUNTGIFT1\nACCOUNTGIFT2');
    await popup.screenshot({path:path.join(root,'artifacts','redeem-tab.png'),fullPage:true});
    await popup.locator('#start').click();const job=await waitJob(popup,job=>job.status==='completed');
    assert.equal(job.delay,5);const sent=await site.evaluate(()=>window.submissions);
    assert.ok(sent.every(item=>item.server==='Europe'&&item.character==='AnotherCharacter'));
    assert.ok(sent[1].submittedAt-job.items[0].finishedAt>=4900);
    await popup.locator('#tab-account').click();await popup.locator('#reset-all').click();await waitReset(popup);
    const clean=await popup.evaluate(()=>chrome.storage.local.get(['draft','job','ocr']));
    assert.equal(clean.job,undefined);assert.equal(clean.ocr,undefined);assert.equal(clean.draft.server,'America');assert.equal(clean.draft.character,'Loivissa');
    assert.equal(await popup.locator('#results li').count(),0);
    assert.equal(await popup.locator('#drop-zone').isVisible(),true);assert.equal(await popup.locator('#codes').inputValue(),'');
    await popup.locator('#tab-account').click();await popup.locator('#reset-all').click();await waitReset(popup);
    assert.equal(await popup.locator('#drop-zone').isVisible(),true);
    await popup.screenshot({path:path.join(root,'artifacts','reset-empty.png'),fullPage:true});
  }finally{await context.close();}
});

test('reset during a submission survives closing the popup, waits for the response and never sends the next code', {timeout:45000},async()=>{
  const {context,popup,id}=await launchExtension();
  try {
    const site=await setupFixture(context,{holdResponses:true});
    await popup.locator('#codes').fill('FIRSTRESETGIFT\nNEVERSENDGIFT');await popup.locator('#start').click();
    await waitJob(popup,job=>job.items[0].status==='processing');
    await site.waitForFunction(()=>window.pendingResponses.length===1);
    await popup.locator('#tab-account').click();await popup.locator('#reset-all').click();await popup.waitForFunction(()=>document.querySelector('#reset-all').disabled);
    await popup.close();const reopened=await context.newPage();await reopened.goto(`chrome-extension://${id}/popup.html`);
    assert.equal((await reopened.evaluate(()=>chrome.storage.local.get('reset'))).reset.status,'running');
    await site.evaluate(()=>window.releaseResponses());
    await waitReset(reopened);
    assert.deepEqual((await site.evaluate(()=>window.submissions)).map(item=>item.code),['FIRSTRESETGIFT']);
    assert.equal(await site.locator('.redeem-success-modal').isVisible(),true);
    await reopened.reload();const state=await reopened.evaluate(()=>chrome.storage.local.get(['job','ocr','draft']));
    assert.equal(state.job,undefined);assert.equal(state.ocr,undefined);assert.equal(state.draft.text,'');
    assert.equal(await reopened.locator('#queue').isVisible(),false);
  }finally{await context.close();}
});

test('full reset cancels the image reader, removes its preview and allows another image to finish', {timeout:45000},async()=>{
  const {context,popup}=await launchExtension();
  try {
    await context.route('https://**/*',route=>route.abort());
    await popup.locator('#tab-image').click();await popup.locator('#image-file').setInputFiles(path.join(root,'tests/fixtures/codes-reference.jpeg'));
    await popup.locator('#read-image').click();await popup.waitForFunction(()=>!document.querySelector('#ocr-status').hidden);
    await popup.locator('#tab-account').click();await popup.locator('#reset-all').click();await waitReset(popup);
    assert.equal(await popup.locator('#image-file').inputValue(),'');assert.equal(await popup.locator('#preview').getAttribute('src'),null);
    assert.equal(await popup.locator('#codes').inputValue(),'');assert.equal(await popup.locator('#drop-zone').isVisible(),true);
    assert.equal(await popup.locator('#recognized-text').inputValue(),'');assert.equal(await popup.locator('#ocr-review-list img').count(),0);
    assert.equal((await popup.evaluate(()=>chrome.storage.local.get('ocr'))).ocr,undefined);
    await popup.locator('#image-file').setInputFiles(path.join(root,'tests/fixtures/chat-dark.png'));await popup.locator('#read-image').click();
    await popup.waitForFunction(async()=> (await chrome.storage.local.get('ocr')).ocr?.status==='done',{},{timeout:30000});
    await popup.waitForFunction(()=>document.querySelector('#codes').value==='NIKKISEASTORYBOOK');
    assert.equal(await popup.locator('#notice').textContent().then(text=>text.includes('Falha')),false);
    await popup.locator('#tab-account').click();await popup.locator('#reset-all').click();await waitReset(popup);
    assert.equal(await popup.locator('#recognized-text').inputValue(),'');assert.equal(await popup.locator('#ocr-review-list img').count(),0);
  }finally{await context.close();}
});
