import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {launchExtension,root} from './helpers.mjs';

async function fixtureImage(popup,name='ocr-fixture') {
  const image=path.join(root,'artifacts',`${name}.png`);
  const source=await popup.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=600;canvas.height=120;
    const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,600,120);
    ctx.fillStyle='black';ctx.font='48px Arial';ctx.fillText('HELLOWORLD',25,77);return canvas.toDataURL('image/png').split(',')[1];
  });
  await fs.writeFile(image,Buffer.from(source,'base64'));return image;
}
async function waitOCR(popup,predicate,timeout=20000){
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline){
    const {ocr}=await popup.evaluate(()=>chrome.storage.local.get('ocr'));
    if(ocr&&predicate(ocr)) return ocr;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw new Error('O estado de leitura esperado não foi alcançado.');
}

test('extension: local OCR survives closing the popup and reports an editable code', {timeout:45000}, async()=>{
  const {context,popup,id}=await launchExtension();
  try {
    await context.route('https://**/*',route=>route.abort());
    const image=await fixtureImage(popup);
    await popup.locator('#tab-image').click();
    assert.equal(await popup.locator('#code-editor').isVisible(),false);
    assert.equal(await popup.locator('#redemption-actions').isVisible(),false);
    assert.equal(await popup.locator('#profile').isVisible(),false);
    assert.equal(await popup.locator('#image-settings').isVisible(),false);
    await popup.setViewportSize({width:440,height:600});
    await popup.screenshot({path:path.join(root,'artifacts','image-empty.png'),fullPage:true});
    await popup.locator('#image-file').setInputFiles(image);
    await popup.waitForFunction(()=>!document.querySelector('#image-settings').hidden);
    assert.equal(await popup.locator('#image-settings').isVisible(),true);
    assert.equal(await popup.locator('#code-editor').isVisible(),false);
    await popup.setViewportSize({width:440,height:600});
    await popup.screenshot({path:path.join(root,'artifacts','image-before-reading.png'),fullPage:true});
    await popup.locator('#read-image').click();
    await popup.waitForFunction(()=>document.querySelector('#ocr-status')?.hidden===false);
    assert.equal(await popup.locator('#drop-zone').isVisible(),false);
    assert.equal(await popup.locator('#source-tabs').isVisible(),false);
    assert.equal(await popup.locator('#ocr-status').isVisible(),true);
    assert.equal(await popup.locator('#code-editor').isVisible(),false);
    assert.equal(await popup.locator('#change-image').isEnabled(),false);
    await popup.close();
    const reopened=await context.newPage(); await reopened.goto(`chrome-extension://${id}/popup.html`);
    let ocr;
    const deadline=Date.now()+30000;
    while(Date.now()<deadline){
      ({ocr}=await reopened.evaluate(()=>chrome.storage.local.get('ocr')));
      if(['done','error'].includes(ocr?.status)) break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert.equal(ocr?.status,'done',ocr?.message);
    assert.deepEqual(ocr.codes,['HELLOWORLD']);
    await reopened.waitForFunction(()=>document.querySelector('#codes').value.includes('HELLOWORLD'));
    assert.equal(await reopened.locator('#codes').inputValue(),'HELLOWORLD');
    assert.equal(await reopened.locator('#code-editor').isVisible(),true);
    assert.equal(await reopened.locator('#redemption-actions').isVisible(),true);
    assert.equal(await reopened.locator('#profile').isVisible(),false);
    assert.equal(await reopened.locator('#drop-zone').isVisible(),false);
    assert.equal(await reopened.locator('#source-tabs').isVisible(),false);
    assert.equal(await reopened.locator('#change-image').isEnabled(),true);
    await reopened.setViewportSize({width:440,height:600});
    await reopened.screenshot({path:path.join(root,'artifacts','image-after-reading.png'),fullPage:true});
    await reopened.locator('#codes').fill('EDITEDCODE2026');
    assert.equal(await reopened.locator('#start').isEnabled(),true);
    assert.equal(await reopened.locator('#code-count').textContent(),'1 código');
    await reopened.locator('#change-image').click();
    assert.equal(await reopened.locator('#drop-zone').isVisible(),true);
    assert.equal(await reopened.locator('#source-tabs').isVisible(),true);
    assert.equal(await reopened.locator('#code-editor').isVisible(),false);
    assert.equal(await reopened.locator('#redemption-actions').isVisible(),false);
    assert.equal(await reopened.locator('#codes').inputValue(),'EDITEDCODE2026');
    await reopened.reload();
    assert.equal(await reopened.locator('#drop-zone').isVisible(),true);
    assert.equal(await reopened.locator('#codes').inputValue(),'EDITEDCODE2026');
    assert.equal(await reopened.locator('#code-editor').isVisible(),false);
    await reopened.locator('#tab-text').click();
    assert.equal(await reopened.locator('#code-editor').isVisible(),true);
    assert.equal(await reopened.locator('#codes').inputValue(),'EDITEDCODE2026');
  } finally {await context.close();}
});

test('extension: dense columns isolate full lines and flag ambiguous capitalization', {timeout:45000}, async()=>{
  const {context,popup}=await launchExtension();
  try {
    await context.route('https://**/*', route=>route.abort());
    const codes=['nAtWpmjrXX9B','MixedCase9y','Wish&Joy','Gift2026','nAtWHnmU8Qn5','AnotherCode8'];
    const source=await popup.evaluate(codes=>{
      const canvas=document.createElement('canvas'); canvas.width=680; canvas.height=100;
      const ctx=canvas.getContext('2d'); ctx.fillStyle='#eee'; ctx.fillRect(0,0,680,100);
      ctx.fillStyle='#000'; ctx.font='24px Arial';
      codes.forEach((code,i)=>ctx.fillText(code,10+Math.floor(i/2)*225,35+(i%2)*29));
      return canvas.toDataURL('image/png');
    },codes);
    const prepared=await popup.evaluate(async source=>{
      const {prepareImage}=await import('./ocr-image.js');
      const {segments:parts}=await prepareImage(source,3);
      return Promise.all(parts.map(async part=>{
        const image=new Image(); image.src=part.source; await image.decode();
        const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
        const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
        const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
        let bands=0,inside=false;
        for(let y=0;y<canvas.height;y++){
          let ink=0;for(let x=0;x<canvas.width;x++)if(pixels[(y*canvas.width+x)*4]<100)ink++;
          if(ink&&!inside)bands++;inside=!!ink;
        }
        return {variants:part.variants.length,bands};
      }));
    },source);
    assert.equal(prepared.length,6);
    assert.ok(prepared.every(part=>part.variants===3&&part.bands===1),JSON.stringify(prepared));
    const result=await popup.evaluate(async source=>chrome.runtime.sendMessage({type:'OCR_START',image:source,columns:3}),source);
    assert.equal(result.ok,true);
    const ocr=await waitOCR(popup,ocr=>['done','error'].includes(ocr.status),35000);
    assert.equal(ocr.status,'done',ocr.message);
    assert.equal(ocr.codes.length,codes.length);
    for (const index of [1,2,3,5]) assert.equal(ocr.codes[index],codes[index]);
    for (const index of [0,4]) {
      if (ocr.codes[index]!==codes[index]) assert.ok(ocr.review.some(row=>row.line===index+1&&row.preview),'An ambiguous code must retain a review crop.');
    }
  } finally {await context.close();}
});

test('extension: uncertain readings retain their image and alternatives after reopening', {timeout:20000}, async()=>{
  const {context,popup,id}=await launchExtension();
  try {
    const image=await fixtureImage(popup,'ocr-review-fixture');
    const preview='data:image/png;base64,'+(await fs.readFile(image)).toString('base64');
    await popup.evaluate(preview=>chrome.storage.local.set({ocr:{id:'review-fixture',status:'done',codes:['nAtWpmjrXX9B'],confidence:65,
      review:[{line:5,text:'nAtWpmjrXX9B',alternatives:['NAtWpmjrXX9oB'],preview}]}}),preview);
    await popup.close();
    const reopened=await context.newPage(); await reopened.goto(`chrome-extension://${id}/popup.html`);
    await reopened.waitForFunction(()=>document.querySelector('#codes').value==='nAtWpmjrXX9B');
    await reopened.locator('#ocr-review summary').click();
    assert.match(await reopened.locator('#ocr-review-list').textContent(),/Trecho 5.*nAtWpmjrXX9B.*NAtWpmjrXX9oB/);
    assert.equal(await reopened.locator('#ocr-review img').getAttribute('src'),preview);
    await reopened.locator('#codes').fill('CorrectedCode');
    assert.equal(await reopened.locator('#start').isEnabled(),true);
  } finally {await context.close();}
});

test('extension: user-confirmed reference matches all 30 codes with the popup closed', {timeout:90000}, async()=>{
  const {context,popup,id}=await launchExtension();
  try {
    const requests=[];context.on('request',request=>{if(/^https?:/.test(request.url()))requests.push(request.url());});
    await context.route('https://**/*',route=>route.abort());
    const expected=(await fs.readFile(path.join(root,'tests/fixtures/codes-reference.txt'),'utf8')).trim().split(/\r?\n/);
    await popup.locator('#tab-image').click();
    await popup.locator('#image-file').setInputFiles(path.join(root,'tests/fixtures/codes-reference.jpeg'));
    await popup.locator('#columns').selectOption('0');await popup.locator('#read-image').click();
    await popup.waitForFunction(()=>!document.querySelector('#ocr-status').hidden);await popup.close();
    const reopened=await context.newPage();await reopened.goto(`chrome-extension://${id}/popup.html`);
    const ocr=await waitOCR(reopened,ocr=>['done','error'].includes(ocr.status),70000);
    assert.equal(ocr.status,'done',ocr.message);assert.deepEqual(ocr.codes,expected);
    assert.deepEqual(requests,[]);
    const corrected=ocr.review.filter(row=>row.corrections?.length);
    assert.equal(corrected.flatMap(row=>row.corrections).length,6);
    assert.ok(corrected.every(row=>row.preview&&row.alternatives.length));
  }finally{await context.close();}
});

test('extension: a tiny dark chat message yields its code and full text without a column setting', {timeout:45000}, async()=>{
  const {context,popup,id}=await launchExtension();
  try {
    const requests=[];context.on('request',request=>{if(/^https?:/.test(request.url()))requests.push(request.url());});
    await context.route('https://**/*',route=>route.abort());
    await popup.locator('#tab-image').click();
    await popup.locator('#image-file').setInputFiles(path.join(root,'tests/fixtures/chat-dark.png'));
    await popup.locator('#read-image').click();await popup.waitForFunction(()=>!document.querySelector('#ocr-status').hidden);
    await popup.close();const reopened=await context.newPage();await reopened.goto(`chrome-extension://${id}/popup.html`);
    const ocr=await waitOCR(reopened,ocr=>['done','error'].includes(ocr.status),30000);
    assert.equal(ocr.status,'done',ocr.message);assert.deepEqual(ocr.codes,['NIKKISEASTORYBOOK']);
    assert.match(ocr.rawText,/NIKKISEASTORYBOOK/);assert.deepEqual(requests,[]);
    await reopened.waitForFunction(()=>document.querySelector('#codes').value==='NIKKISEASTORYBOOK');
    await reopened.locator('#ocr-text summary').click();
    assert.match(await reopened.locator('#recognized-text').inputValue(),/NIKKISEASTORYBOOK/);
    assert.equal(await reopened.locator('#start').isEnabled(),true);
  }finally{await context.close();}
});

test('extension: an ordinary paragraph is retained as text without becoming a list of codes', {timeout:45000}, async()=>{
  const {context,popup}=await launchExtension();
  try {
    const image=await popup.evaluate(()=>{
      const canvas=document.createElement('canvas');canvas.width=720;canvas.height=180;
      const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,720,180);
      ctx.fillStyle='black';ctx.font='24px Arial';
      ['Este texto esta em um bloco comum.','A leitura funciona sem usar colunas.','Uma mensagem pode ter linhas diferentes.'].forEach((line,i)=>ctx.fillText(line,24,40+i*42));
      return canvas.toDataURL('image/png');
    });
    await popup.locator('#tab-image').click();
    await popup.evaluate(image=>chrome.runtime.sendMessage({type:'OCR_START',image,columns:0}),image);
    const ocr=await waitOCR(popup,ocr=>['done','error'].includes(ocr.status),30000);
    assert.equal(ocr.status,'done',ocr.message);assert.deepEqual(ocr.codes,[]);
    assert.match(ocr.rawText,/A leitura funciona sem usar colunas/);
    assert.equal(ocr.diagnostics.primaryReadings,0);
    await popup.waitForFunction(()=>!document.querySelector('#ocr-text').hidden&&document.querySelector('#ocr-text').open);
    assert.match(await popup.locator('#notice').textContent(),/Texto reconhecido/);
    await popup.reload();assert.equal(await popup.locator('#recognized-text').inputValue(),ocr.rawText);
    assert.equal(await popup.locator('#start').isEnabled(),false);
    await popup.screenshot({path:path.join(root,'artifacts','ocr-paragraph.png'),fullPage:true});
  }finally{await context.close();}
});

test('extension: text and a code in scattered blocks are recognized without specifying columns', {timeout:45000}, async()=>{
  const {context,popup}=await launchExtension();
  try {
    const image=await popup.evaluate(()=>{
      const canvas=document.createElement('canvas');canvas.width=900;canvas.height=290;
      const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,900,290);
      ctx.fillStyle='black';ctx.font='26px Arial';ctx.fillText('Mensagem fora da lista',25,44);
      ctx.fillText('O codigo aparece abaixo',360,160);ctx.fillText('ANOTHERGIFT2026',360,205);
      return canvas.toDataURL('image/png');
    });
    await popup.evaluate(image=>chrome.runtime.sendMessage({type:'OCR_START',image,columns:0}),image);
    const ocr=await waitOCR(popup,ocr=>['done','error'].includes(ocr.status),30000);
    assert.equal(ocr.status,'done',ocr.message);assert.match(ocr.rawText,/Mensagem fora da lista/);
    assert.match(ocr.rawText,/ANOTHERGIFT2026/);assert.deepEqual(ocr.codes,['ANOTHERGIFT2026']);
  }finally{await context.close();}
});

test('extension: verification preserves real uppercase prefixes and varied code formats', {timeout:45000}, async()=>{
  const {context,popup}=await launchExtension();
  try {
    await context.route('https://**/*',route=>route.abort());
    const codes=['NAtWdfAKVK7A','nAtWdfAKVK7A','NORTHSTAR26','BOOSTGIFT8','CaseSensitive9','SmallcapsXYZ'];
    const image=await popup.evaluate(codes=>{
      const canvas=document.createElement('canvas');canvas.width=560;canvas.height=310;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#f6efd8';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle='#302c35';ctx.font='32px Verdana';codes.forEach((code,i)=>ctx.fillText(code,24,43+i*45));return canvas.toDataURL('image/png');
    },codes);
    await popup.evaluate(image=>chrome.runtime.sendMessage({type:'OCR_START',image,columns:1}),image);
    const ocr=await waitOCR(popup,ocr=>['done','error'].includes(ocr.status),35000);
    assert.equal(ocr.status,'done',ocr.message);
    assert.equal(ocr.codes[0],codes[0]);
    assert.deepEqual(ocr.codes.slice(2),codes.slice(2));
    assert.ok(ocr.codes[1].startsWith('nAtW'),'A lowercase prefix must stay lowercase.');
    if(ocr.codes[1]!==codes[1])assert.ok(ocr.review.some(row=>row.line===2&&row.preview),'Any remaining OCR error must be shown for review.');
  }finally{await context.close();}
});

test('extension: reopening recovers the old preparing state and a new image can finish', {timeout:45000}, async()=>{
  const {context,popup}=await launchExtension();
  try {
    await popup.evaluate(()=>chrome.storage.local.set({
      draft:{text:'SAVEDCODE',mode:'image',server:'America',character:'Loivissa',delay:5,columns:0},
      ocr:{id:'legacy-stuck',status:'running',progress:0,startedAt:Date.now(),message:'Preparando a leitura…'}
    }));
    await popup.reload();
    await waitOCR(popup,ocr=>ocr.status==='error'&&ocr.errorCode==='OCR_INTERRUPTED');
    await popup.waitForFunction(()=>document.querySelector('#ocr-status').hidden);
    assert.equal(await popup.locator('#codes').inputValue(),'SAVEDCODE');
    const image=await fixtureImage(popup,'ocr-recovery');
    await popup.locator('#image-file').setInputFiles(image);
    await popup.locator('#read-image').click();
    const ocr=await waitOCR(popup,ocr=>['done','error'].includes(ocr.status)&&ocr.id!=='legacy-stuck');
    assert.equal(ocr.status,'done',ocr.message);assert.deepEqual(ocr.codes,['HELLOWORLD']);
  } finally {await context.close();}
});

test('extension: a reader that fails to load reports an error and releases the read button', {timeout:25000}, async()=>{
  const broken=await fs.mkdtemp(path.join(root,'artifacts','broken-reader-'));
  await fs.cp(path.join(root,'dist','infinity-nikki'),broken,{recursive:true});
  await fs.writeFile(path.join(broken,'offscreen.js'),'// Simulated module startup failure: no message listener.\n');
  const {context,popup}=await launchExtension({extensionPath:broken});
  try {
    const image=await fixtureImage(popup,'ocr-no-reader');
    await popup.locator('#tab-image').click();await popup.locator('#image-file').setInputFiles(image);
    await popup.locator('#read-image').click();
    const ocr=await waitOCR(popup,ocr=>ocr.status==='error');
    assert.equal(ocr.errorCode,'OCR_START_FAILED');
    assert.match(ocr.message,/não iniciou/);
    await popup.waitForFunction(()=>!document.querySelector('#read-image').disabled);
    assert.equal(await popup.locator('#drop-zone').isVisible(),true);
    assert.equal(await popup.locator('#source-tabs').isVisible(),true);
    assert.equal(await popup.locator('#ocr-status').isVisible(),false);
    assert.equal(await popup.locator('#reset-ocr').isVisible(),true);
  } finally {await context.close();}
});

test('extension: restart cancels a preparing image without deleting typed codes', {timeout:20000}, async()=>{
  const {context,popup}=await launchExtension();
  try {
    await popup.locator('#codes').fill('KEEPMYCODE');
    const image=await fixtureImage(popup,'ocr-cancel');
    await popup.locator('#tab-image').click();await popup.locator('#image-file').setInputFiles(image);
    await popup.locator('#read-image').click();
    await popup.waitForFunction(()=>!document.querySelector('#ocr-actions').hidden);
    await popup.locator('#reset-ocr').click();
    const ocr=await waitOCR(popup,ocr=>ocr.status==='error'&&ocr.errorCode==='OCR_RESET');
    assert.equal(ocr.errorCode,'OCR_RESET');assert.equal(await popup.locator('#codes').inputValue(),'KEEPMYCODE');
    await popup.waitForFunction(()=>!document.querySelector('#read-image').disabled);
    assert.equal(await popup.locator('#ocr-status').isVisible(),false);
  } finally {await context.close();}
});
