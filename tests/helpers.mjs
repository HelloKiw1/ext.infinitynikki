import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '@playwright/test';
export const root = path.resolve(import.meta.dirname,'..');
export const REDEEM = 'https://infinitynikki.infoldgames.com/proj/redeem_code.html';
export async function browserPath() {
  if (process.env.CHROMIUM_EXECUTABLE) return process.env.CHROMIUM_EXECUTABLE;
  try { await fs.access(chromium.executablePath()); return chromium.executablePath(); } catch {}
  if (process.platform === 'win32') {
    const cache = path.join(process.env.LOCALAPPDATA,'ms-playwright');
    const versions = (await fs.readdir(cache)).filter(x => /^chromium-\d+$/.test(x)).sort((a,b) => Number(b.split('-')[1])-Number(a.split('-')[1]));
    for (const version of versions) for (const sub of ['chrome-win64','chrome-win']) {
      const candidate = path.join(cache,version,sub,'chrome.exe');
      try { await fs.access(candidate); return candidate; } catch {}
    }
  }
  throw new Error('Instale o Chromium de teste com: npx playwright install chromium');
}
export async function launchExtension(options={}) {
  await fs.mkdir(path.join(root,'artifacts'),{recursive:true});
  const profile = await fs.mkdtemp(path.join(root,'artifacts','profile-'));
  const extension = options.extensionPath || path.join(root,'dist','infinity-nikki');
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: await browserPath(), headless:true,
    args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`],
    viewport:{width:980,height:850}
  });
  const sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker',{timeout:20000});
  const id = new URL(sw.url()).host;
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.waitForFunction(() => !!document.querySelector('#server')?.value);
  return {context,popup,id,profile,sw};
}
export async function getJob(popup) { return popup.evaluate(async () => (await chrome.storage.local.get('job')).job); }
export async function waitJob(popup, predicate, timeout = 30000) {
  const deadline = Date.now()+timeout;
  while (Date.now()<deadline) { const job = await getJob(popup); if (job && predicate(job)) return job; await new Promise(r=>setTimeout(r,100)); }
  throw new Error(`Estado esperado não alcançado: ${JSON.stringify(await getJob(popup))}`);
}
export function fixture(config={}) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>body{font:16px Arial}.redeem-page{padding:40px}.service-select{width:250px;padding:10px;background:#ddd;margin:10px}.option-item,.sure-redeem-btn,.sure-btn{cursor:pointer;padding:12px;background:#bbb}.options-container{background:#eee}.msg-toast,.redeem-success-modal{padding:20px;background:#fff;border:1px solid #555}</style></head><body>
  <div class="redeem-page"><div class="service-select"><div class="select-trigger"><span class="selected-text"></span></div></div><div class="service-select"><div class="select-trigger"><span class="selected-text"></span></div></div><input class="redeem-input"><div class="sure-redeem-btn">Resgatar</div></div>
  <script>const config=${JSON.stringify(config).replace(/</g,'\\u003c')};window.submissions=[];
  window.pendingResponses=[];const respondLater=(reply,delay)=>{if(config.holdResponses)window.pendingResponses.push(reply);else setTimeout(reply,delay);};window.releaseResponses=()=>{for(const reply of window.pendingResponses.splice(0))setTimeout(reply,0);};
  const selects=[...document.querySelectorAll('.service-select')];
  for(let i=0;i<2;i++){const select=selects[i],selected=select.querySelector('.selected-text'); selected.textContent=i?config.character||'Loivissa':config.server||'America'; select.querySelector('.select-trigger').onclick=()=>{const old=select.querySelector('.options-container');if(old){old.remove();return;}const options=document.createElement('div');options.className='options-container';for(const text of i?['Loivissa','AnotherCharacter']:['America','Europe']){if(config.missingCharacter&&i&&text==='Loivissa')continue;const item=document.createElement('div');item.className='option-item';item.textContent=text;item.onclick=()=>{selected.textContent=text;options.remove();};options.append(item);}select.append(options);};}
  const input=document.querySelector('input'),button=document.querySelector('.sure-redeem-btn');input.addEventListener('input',()=>button.classList.toggle('active',!!input.value));
  button.onclick=()=>{if(!input.value)return; const code=input.value,submission={code,server:selects[0].innerText,character:selects[1].innerText,submittedAt:Date.now()};window.submissions.push(submission);const attempt=window.submissions.filter(item=>item.code===code).length-1;respondLater(()=>{submission.respondedAt=Date.now();const configured=config.responses?.[code]||'success',response=Array.isArray(configured)?configured[Math.min(attempt,configured.length-1)]:configured; input.value='';button.classList.remove('active');if(response==='none')return;if(response==='success'){const modal=document.createElement('div');modal.className='redeem-success-modal';modal.innerHTML='<div class="success-tip">Resgate bem-sucedido.</div><div class="sure-btn">Confirmar</div>';modal.querySelector('.sure-btn').onclick=()=>modal.remove();document.body.append(modal);}else{const toast=document.createElement('div');toast.className='msg-toast show';const span=document.createElement('span');span.className='msg-text';span.textContent=response;toast.append(span);document.body.append(toast);setTimeout(()=>toast.remove(),config.toastDuration||500);}},config.responseDelays?.[code]??config.responseDelay??50);};
  if(config.login){const login=document.createElement('div');login.className='login-modal';login.textContent='Entrar na conta';document.body.append(login);}
  </script></body></html>`;
}
export async function setupFixture(context,config={}) {
  await context.route('https://**/*',route=>route.request().url().startsWith(REDEEM)?route.fulfill({contentType:'text/html',body:fixture(config)}):route.abort());
  const page = await context.newPage(); await page.goto(REDEEM); return page;
}
