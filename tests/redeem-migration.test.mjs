import test from 'node:test';
import assert from 'node:assert/strict';
import {migrateSequentialState} from '../extension/redeem-migration.js';

function storage(state) {
  let writes=0;
  return {api:{storage:{local:{
    async get(){return structuredClone(state);},
    async set(values){writes++;Object.assign(state,structuredClone(values));}
  }}},writes:()=>writes};
}
test('rollback preserves confirmed results and separates interrupted submissions from unsubmitted reservations',async()=>{
  const state={draft:{text:'KEEPMYCODE',parallelism:5,mode:'image'},job:{id:'queue',status:'pausing',tabId:10,tabIds:[10,11,12],workers:[],runId:'old',parallelism:5,
    items:[{code:'DONECODE',status:'success',message:'Resgate confirmado.'},
      {code:'SENTCODE',status:'processing',attemptId:'a',attempts:[{id:'a',status:'processing'}]},
      {code:'WAITCODE',status:'reserved',attemptId:'b',attempts:[{id:'b',status:'reserved'}]},
      {code:'NEXTCODE',status:'pending'}]}};
  const f=storage(state);await migrateSequentialState(f.api);
  assert.equal(state.job.status,'paused');assert.equal(state.job.tabId,10);
  assert.deepEqual(state.job.items.map(item=>item.status),['success','uncertain','pending','pending']);
  assert.equal(state.job.items[0].message,'Resgate confirmado.');
  assert.equal(state.job.items[1].attempts[0].status,'uncertain');
  assert.equal(state.job.items[2].attempts[0].status,'pending');
  assert.equal(state.draft.text,'KEEPMYCODE');
  for(const field of ['workers','tabIds','parallelism','runId'])assert.equal(field in state.job,false);
  assert.equal('parallelism' in state.draft,false);
  await migrateSequentialState(f.api);assert.equal(f.writes(),1);
});
test('rollback preserves a completed report from the parallel version',async()=>{
  const state={job:{status:'completed',message:'Fila concluída.',tabIds:[20,21],parallelism:2,items:[{code:'OLDRESULT',status:'already',message:'Já resgatado.'}]}};
  const f=storage(state);await migrateSequentialState(f.api);
  assert.equal(state.job.status,'completed');assert.equal(state.job.message,'Fila concluída.');
  assert.equal(state.job.tabId,20);assert.equal(state.job.items[0].message,'Já resgatado.');
});
test('ordinary single-tab queues and drafts are not rewritten',async()=>{
  const state={job:{status:'paused',tabId:7,items:[{code:'SAVEDCODE',status:'pending'}]},draft:{text:'SAVEDCODE',mode:'text'}};
  const original=structuredClone(state);const f=storage(state);await migrateSequentialState(f.api);
  assert.deepEqual(state,original);assert.equal(f.writes(),0);
});
