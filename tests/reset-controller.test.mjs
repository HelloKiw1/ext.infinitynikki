import test from 'node:test';
import assert from 'node:assert/strict';
import {createResetController} from '../extension/reset-controller.js';

function fixture(state, stop = async()=>({stopped:true})) {
  let stopped=false, readerClosed=false;
  const api={storage:{local:{
    async get(keys){const names=Array.isArray(keys)?keys:[keys];return structuredClone(Object.fromEntries(names.map(key=>[key,state[key]])));},
    async set(values){Object.assign(state,structuredClone(values));},
    async remove(keys){for(const key of keys)delete state[key];}
  }},tabs:{async sendMessage(){stopped=true;return stop();},async get(){return {id:7};}}};
  const reader={async reset(){readerClosed=true;}};
  return {api,controller:createResetController(api,reader),stopped:()=>stopped,readerClosed:()=>readerClosed};
}
test('full reset clears OCR, queue and preferences and returns to choosing an image',async()=>{
  const state={job:{id:'done',tabId:7,status:'completed'},ocr:{status:'done',codes:['OLDCODE']},draft:{text:'OLDCODE',server:'Europe',character:'Other',columns:3}};
  const f=fixture(state);await f.controller.reset();
  assert.equal(state.job,undefined);assert.equal(state.ocr,undefined);assert.equal(state.reset.status,'done');
  assert.deepEqual(state.draft,{...globalThis.NikkiCore.DEFAULT_DRAFT,mode:'image'});
  assert.equal(f.readerClosed(),true);
});
test('full reset waits for the current submission before clearing and concurrent clicks share one task',async()=>{
  let finish;
  const response=new Promise(resolve=>{finish=resolve;});
  const state={job:{id:'running',tabId:7,status:'running'},draft:{text:'KEEPCODE'}};
  const f=fixture(state,()=>response);const task=f.controller.reset();
  assert.equal(f.controller.reset(),task);
  while(!f.stopped())await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(state.job.status,'running');assert.equal(state.draft.text,'KEEPCODE');assert.equal(f.readerClosed(),false);
  finish({stopped:true});await task;assert.equal(state.job,undefined);assert.equal(state.reset.status,'done');
});
test('a disconnected open page cannot cause the active queue to be silently erased',async()=>{
  const state={job:{id:'running',tabId:7,status:'running'},draft:{text:'KEEPCODE'}};
  const f=fixture(state,async()=>undefined);await assert.rejects(f.controller.reset(),/Recarregue/);
  assert.equal(state.job.id,'running');assert.equal(state.draft.text,'KEEPCODE');assert.equal(state.reset.status,'error');
});
test('a closed page has no writer left and can be reset',async()=>{
  const state={job:{id:'running',tabId:7,status:'running'}};
  const f=fixture(state,async()=>{throw new Error('Tab closed');});f.api.tabs.get=async()=>{throw new Error('Not found');};
  await f.controller.reset();assert.equal(state.job,undefined);assert.equal(state.reset.status,'done');
});
test('an interrupted reset releases the UI and permits another reset',async()=>{
  const state={reset:{id:'old',status:'running'},draft:{text:'KEEPCODE'}};
  const f=fixture(state);assert.equal((await f.controller.inspect()).status,'error');assert.equal(state.draft.text,'KEEPCODE');
  await f.controller.reset();assert.equal(state.reset.status,'done');
});
