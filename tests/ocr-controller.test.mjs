import test from 'node:test';
import assert from 'node:assert/strict';
import {createOCRController} from '../extension/ocr-controller.js';

const image='data:image/png;base64,aGVsbG8=';
function setup(options={}) {
  const state=structuredClone(options.state||{});
  const events={created:0,closed:0};
  let exists=!!options.exists;
  const api={
    storage:{local:{get:async key=>({[key]:structuredClone(state[key])}),set:async next=>{Object.assign(state,structuredClone(next));}}},
    runtime:{
      getURL:file=>`chrome-extension://test/${file}`,
      getContexts:async()=>exists?[{contextType:'OFFSCREEN_DOCUMENT'}]:[],
      sendMessage:async message=>{
        if(message.type==='OCR_PING') return exists&&(!options.deadExisting||events.created)?{ready:true,protocol:1,busy:false}:null;
        if(options.sendError) throw new Error(options.sendError);
        return {accepted:options.accepted!==false};
      }
    },
    offscreen:{
      createDocument:async()=>{if(options.createError) throw new Error(options.createError);events.created++;exists=true;},
      closeDocument:async()=>{events.closed++;exists=false;}
    }
  };
  return {reader:createOCRController(api),state,events};
}

test('failed dispatch releases the preparing state and permits another attempt',async()=>{
  const app=setup({sendError:'Receiving end does not exist'});
  await assert.rejects(app.reader.start({image}),/Receiving end/);
  assert.equal(app.state.ocr.status,'error');
  assert.equal(app.state.ocr.errorCode,'OCR_START_FAILED');
  assert.equal(app.events.closed,1);
});
test('offscreen creation failures become a visible error instead of running forever',async()=>{
  const app=setup({createError:'Creation failed'});
  await assert.rejects(app.reader.start({image}),/Creation failed/);
  assert.equal(app.state.ocr.status,'error');
});
test('a cached unresponsive document is recreated before receiving an image',async()=>{
  const app=setup({exists:true,deadExisting:true});
  await app.reader.start({image});
  assert.equal(app.events.closed,1);assert.equal(app.events.created,1);
  assert.equal(app.state.ocr.status,'running');
});
test('legacy stuck records are recovered without losing the draft or redemption queue',async()=>{
  const state={ocr:{id:'old',status:'running',startedAt:Date.now(),message:'Preparando a leitura…'},draft:{text:'SAVEDCODE'},job:{id:'my-queue',items:[]}};
  const app=setup({state});
  await app.reader.inspect();
  assert.equal(app.state.ocr.status,'error');assert.equal(app.state.ocr.errorCode,'OCR_INTERRUPTED');
  assert.deepEqual(app.state.draft,state.draft);assert.deepEqual(app.state.job,state.job);
  await app.reader.start({image});assert.equal(app.state.ocr.status,'running');
});
test('an accepted request without an actual start has a finite deadline',async()=>{
  const app=setup();await app.reader.start({image});
  app.state.ocr.startedAt=Date.now()-13000;
  await app.reader.inspect();
  assert.equal(app.state.ocr.status,'error');assert.equal(app.state.ocr.errorCode,'OCR_NOT_STARTED');
});
test('reset cancels the current image and ignores its late results',async()=>{
  const app=setup();await app.reader.start({image});
  const id=app.state.ocr.id;
  await app.reader.update({id,status:'running',phase:'reading',progress:20});
  await app.reader.reset();
  await app.reader.update({id,status:'done',codes:['STALECODE']});
  assert.equal(app.state.ocr.status,'error');assert.equal(app.state.ocr.errorCode,'OCR_RESET');
});
test('an interrupted reader and an overdue recognition release the controls',async()=>{
  for(const age of [0,130000]){
    const app=setup({state:{ocr:{id:'old',status:'running',phase:'reading',startedAt:Date.now()-age}}});
    await app.reader.inspect();assert.equal(app.state.ocr.status,'error');
    assert.equal(app.state.ocr.errorCode,age?'OCR_TIMEOUT':'OCR_READER_CLOSED');
  }
});
