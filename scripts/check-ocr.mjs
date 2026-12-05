import fs from 'node:fs/promises';
import path from 'node:path';
import {launchExtension,root} from '../tests/helpers.mjs';
import {compareCodes} from './ocr-metrics.mjs';
const file=process.argv[2],columns=/^[0-4]$/.test(process.argv[3]||'')?Number(process.argv[3]):0;
if (!file) throw new Error('Uso: npm run test:ocr -- "caminho/da/imagem.jpg" [0-4] [--compare "codigos.txt"]');
const extensionFlag=process.argv.indexOf('--extension');
const extensionPath=extensionFlag>=0?path.resolve(process.argv[extensionFlag+1]):undefined;
const compareFlag=process.argv.indexOf('--compare');
const expected=compareFlag>=0?(await fs.readFile(path.resolve(process.argv[compareFlag+1]),'utf8')).trim().split(/\r?\n/).filter(Boolean):null;
const {context,popup,id}=await launchExtension({extensionPath});
try {
  context.on('console', message => { if(message.type()==='error') console.error('Navegador:',message.text()); });
  context.on('weberror', error => console.error('Erro na extensão:',error.error().message));
  const requests=[]; context.on('request',request=>{if(/^https?:/.test(request.url())) requests.push(request.url());});
  await context.route('https://**/*',route=>route.abort());
  await popup.locator('#tab-image').click();
  await popup.locator('#image-file').setInputFiles(path.resolve(file));
  await popup.locator('#columns').selectOption(String(columns));
  await popup.locator('#read-image').click();
  await popup.waitForFunction(()=> document.querySelector('#ocr-status')?.hidden === false);
  const keep=process.argv.includes('--keep');
  if(!keep) await popup.close();
  const inspect=keep?popup:await context.newPage(); if(!keep) await inspect.goto(`chrome-extension://${id}/popup.html`);
  let ocr;
  let previousStatus='';
  const deadline=Date.now()+180000;
  while(Date.now()<deadline){
    ({ocr}=await inspect.evaluate(()=>chrome.storage.local.get('ocr')));
    if(ocr?.message!==previousStatus){previousStatus=ocr?.message;console.log(previousStatus);}
    if(['done','error'].includes(ocr?.status)) break;
    await new Promise(resolve=>setTimeout(resolve,300));
  }
  if(!['done','error'].includes(ocr?.status)) throw new Error(`OCR sem conclusão: ${JSON.stringify(ocr)}`);
  const comparison=expected?compareCodes(expected,ocr.codes||[]):undefined;
  await fs.writeFile(path.join(root,'artifacts','ocr-result.json'),JSON.stringify({...ocr,externalRequests:requests,comparison},null,2));
  if(ocr.status==='error') throw new Error(ocr.message);
  await inspect.screenshot({path:path.join(root,'artifacts','ocr.png'),fullPage:true});
  if(ocr.review?.length){
    await inspect.locator('#ocr-review').evaluate(element=>element.open=true);
    await inspect.screenshot({path:path.join(root,'artifacts','ocr-review.png'),fullPage:true});
  }
  if(requests.length) throw new Error('OCR tentou acessar a rede: '+requests.join(', '));
  console.log(`OCR local: ${ocr.codes.length} códigos; confiança ${ocr.confidence}%; nenhuma requisição externa. Popup fechado e reaberto durante a leitura.`);
  if(comparison){
    await fs.writeFile(path.join(root,'artifacts','ocr-comparison.json'),JSON.stringify({image:path.basename(file),...comparison,
      diagnostics:ocr.diagnostics,corrections:(ocr.review||[]).filter(row=>row.corrections?.length).map(({line,text,corrections})=>({line,text,corrections}))},null,2));
    console.log(`Comparação exata, incluindo maiúsculas: ${comparison.correct}/${comparison.expected} códigos corretos (${comparison.codeAccuracy}%); ${comparison.characterErrors}/${comparison.characters} caracteres errados. Consulte artifacts/ocr-comparison.json.`);
    for(const row of comparison.differences)console.log(`Linha ${row.line??'extra'}: ${row.expected||'∅'} → ${row.actual||'∅'}`);
  }
} finally {await context.close();}
