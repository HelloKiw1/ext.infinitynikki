import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {launchExtension,setupFixture,waitJob,root} from './helpers.mjs';

test('queue screen focuses progress, captures brief expired messages and exports the actual response', {timeout:45000},async()=>{
  const {context,popup}=await launchExtension();
  try {
    const errors=[];popup.on('pageerror',error=>errors.push(error.message));
    const site=await setupFixture(context,{holdResponses:true,toastDuration:1,responses:{'1121LIVESTREAM':'Código expirou.'}});
    await popup.setViewportSize({width:440,height:600});
    assert.equal(await popup.locator('#tab-queue').isVisible(),false);
    await popup.locator('#codes').fill('1121LIVESTREAM\nNEXTGIFT');await popup.locator('#start').click();
    await waitJob(popup,job=>job.items[0].status==='processing');await site.waitForFunction(()=>window.pendingResponses.length===1);
    assert.equal(await popup.locator('#tab-queue').getAttribute('aria-selected'),'true');
    assert.equal(await popup.locator('#code-editor').isVisible(),false);assert.equal(await popup.locator('#image-input').isVisible(),false);
    assert.equal(await popup.locator('#profile').isVisible(),false);assert.equal(await popup.locator('#reset-all').isVisible(),false);
    assert.equal(await popup.locator('#export').isVisible(),false);assert.equal(await popup.locator('#results').isVisible(),true);
    assert.equal(await popup.locator('#queue-percent').textContent(),'0%');
    await popup.screenshot({path:path.join(root,'artifacts','queue-running.png'),fullPage:true});
    await popup.locator('#pause').click();await site.evaluate(()=>window.releaseResponses());
    const paused=await waitJob(popup,job=>job.status==='paused');
    assert.equal(paused.items[0].reason,'expired');assert.equal(paused.items[0].response,'Código expirou.');
    assert.equal(await popup.locator('#results .expired .result-status').textContent(),'Expirado');
    assert.equal(await popup.locator('#results .expired .result-message').textContent(),'Código expirou.');
    assert.equal(await popup.locator('#queue-percent').textContent(),'50%');
    assert.equal(await popup.locator('#resume').isVisible(),true);assert.equal(await popup.locator('#export').isVisible(),true);
    assert.equal(await popup.locator('#export').getAttribute('class'),await popup.locator('#resume').getAttribute('class'));
    await popup.screenshot({path:path.join(root,'artifacts','queue-paused.png'),fullPage:true});
    const downloadReady=popup.waitForEvent('download');await popup.locator('#export').click();
    const download=await downloadReady;const report=await fs.readFile(await download.path(),'utf8');
    assert.match(report,/1121LIVESTREAM\tExpirado\tCódigo expirou\./);
    await popup.reload();assert.equal(await popup.locator('#tab-queue').getAttribute('aria-selected'),'true');
    await popup.locator('#resume').click();await site.waitForFunction(()=>window.pendingResponses.length===1);await site.evaluate(()=>window.releaseResponses());
    await waitJob(popup,job=>job.status==='completed');
    assert.equal(await popup.locator('#queue-percent').textContent(),'100%');
    await popup.screenshot({path:path.join(root,'artifacts','queue-completed.png'),fullPage:true});
    await popup.locator('#new-list').click();assert.equal(await popup.locator('#codes').inputValue(),'');
    assert.equal(await popup.locator('#queue').isVisible(),false);
    await popup.locator('#tab-queue').click();assert.equal(await popup.locator('#results .expired .result-status').textContent(),'Expirado');
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('an old paused queue shows precise results and keeps the scroll position as updates arrive', {timeout:30000},async()=>{
  const {context,popup}=await launchExtension();
  try {
    await popup.setViewportSize({width:440,height:600});
    const items=Array.from({length:30},(_,index)=>({code:index===6?'1121LIVESTREAM':`EXAMPLECODE${index}`,status:index<6?'already':index<11?'rejected':'pending',message:index<6?'Já resgatado.':index<11?'Código expirado.':'Aguardando'}));
    await popup.evaluate(job=>chrome.storage.local.set({job}),{id:'legacy',server:'America',character:'Loivissa',status:'paused',message:'O site pediu uma pausa por excesso de tentativas. Aguarde e continue manualmente.',items});
    await popup.waitForFunction(()=>document.querySelector('#queue-percent').textContent==='37%');
    assert.equal(await popup.locator('#code-editor').isVisible(),false);
    assert.equal(await popup.locator('#queue-count').textContent(),'11 de 30 códigos');
    assert.equal(await popup.locator('#results .expired').count(),5);
    const dimensions=await popup.evaluate(()=>({height:document.documentElement.scrollHeight,viewport:innerHeight,list:getComputedStyle(document.querySelector('#results')).maxHeight,bottom:document.querySelector('.parchment').getBoundingClientRect().bottom}));
    assert.ok(dimensions.height<=600,JSON.stringify(dimensions));
    await popup.locator('#results').evaluate(element=>{element.scrollTop=120;});
    await popup.evaluate(async()=>{const {job}=await chrome.storage.local.get('job');job.items[10].message='O código expirou.';await chrome.storage.local.set({job});});
    await popup.waitForFunction(()=>document.querySelectorAll('.result-message')[10].textContent==='O código expirou.');
    assert.equal(await popup.locator('#results').evaluate(element=>element.scrollTop),120);
    await popup.screenshot({path:path.join(root,'artifacts','queue-30-paused.png'),fullPage:true});
    await popup.locator('#tab-account').click();assert.equal(await popup.locator('#queue').isVisible(),false);
    assert.equal(await popup.locator('#reset-all').isVisible(),true);
  }finally{await context.close();}
});
