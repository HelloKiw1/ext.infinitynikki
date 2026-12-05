import test from 'node:test';
import assert from 'node:assert/strict';
import '../extension/core.js';
const {parseCodes,classifyResult,resultLabel,resultCounts,buildReport} = globalThis.NikkiCore;
test('parsing preserves case and symbols and removes exact duplicates',()=>{
  assert.deepEqual(parseCodes('1. AbC123xyz\n2. infinitynikki3.0LIGHT&DARK, AbC123xyz; test_CODE-2026'),['AbC123xyz','infinitynikki3.0LIGHT&DARK','test_CODE-2026']);
  assert.deepEqual(parseCodes('codigo https://example.com/ABCDEF 300\n“nAtWcbBRQqtH”'),['nAtWcbBRQqtH']);
  assert.deepEqual(parseCodes('CodeABC codeabc'),['CodeABC','codeabc']);
});
test('unknown text never becomes a successful redemption',()=>{
  assert.equal(classifyResult('Resgate de recompensas').status,'uncertain');
  assert.equal(classifyResult('Something happened').status,'uncertain');
  assert.equal(classifyResult('',true).status,'success');
});
test('official messages distinguish refusals and situations needing a pause',()=>{
  for(const message of ['Já resgatado.','Recompensa já reivindicada.','Já foi utilizado.','Already redeemed','This code has already been used.']) assert.equal(classifyResult(message).status,'already');
  for(const message of ['Código expirado.','Código inválido.','Limite de resgates atingido.','Ainda não disponível.','Requisitos não atingidos.']) assert.equal(classifyResult(message).status,'rejected',message);
  assert.equal(classifyResult('Muitas tentativas. Tente mais tarde.').status,'rate_limit');
  assert.equal(classifyResult('A sessão expirou.').status,'login');
});

test('refusal reasons retain the exact response and never confuse an expired session with an expired code',()=>{
  for(const [message,reason,label] of [
    ['Código expirou.','expired','Expirado'],['Redeem code has expired.','expired','Expirado'],
    ['Código inválido.','invalid','Inválido'],['Ainda não disponível.','unavailable','Indisponível'],
    ['Requisitos não atingidos.','requirements','Requisito não atendido'],['Limite de resgates atingido.','limit','Limite atingido']
  ]) {
    const result=classifyResult(message);assert.equal(result.status,'rejected');assert.equal(result.reason,reason);
    assert.equal(result.response,message);assert.equal(resultLabel(result),label);
  }
  assert.equal(classifyResult('A sessão expirou.').reason,'login');
  assert.equal(classifyResult('Too many attempts.').reason,'rate_limit');
  assert.equal(classifyResult('Resposta desconhecida.').status,'uncertain');
});

test('reports and summaries recover precise reasons from old saved results without rewriting them',()=>{
  const items=[{code:'1121LIVESTREAM',status:'rejected',message:'Código expirado.'},{code:'BADCODE',status:'rejected',message:'Código inválido.'},{code:'OTHER',status:'rejected',message:'Pedido recusado.'},{code:'USED',status:'already',message:'Já resgatado.'}];
  const before=structuredClone(items);
  assert.deepEqual(resultCounts(items).map(value=>value.kind),['expired','invalid','rejected','already']);
  const report=buildReport({server:'America',character:'Loivissa',status:'completed',items,message:'Fila concluída.'});
  assert.match(report,/1121LIVESTREAM\tExpirado\tCódigo expirado\./);assert.match(report,/BADCODE\tInválido/);
  assert.match(report,/OTHER\tRecusado/);assert.deepEqual(items,before);
});

test('reports distinguish an official response from a local interruption and retain rate-limit replies',()=>{
  const items=[{code:'FIRST',status:'pending',response:'Muitas tentativas. Tente mais tarde.',message:'Muitas tentativas. Tente mais tarde.',reason:'rate_limit'},
    {code:'SECOND',status:'uncertain',response:'',message:'Sem confirmação do site em 25 segundos.'},
    {code:'OLDCODE',status:'uncertain',attemptedAt:1,message:'O envio foi interrompido.'}];
  const report=buildReport({server:'America',character:'Loivissa',status:'paused',items,message:'Aguarde.'});
  assert.match(report,/FIRST\tAguardando\tMuitas tentativas\. Tente mais tarde\./);
  assert.match(report,/SECOND\tConferir no site\t\tSem confirmação/);
  assert.match(report,/OLDCODE\tConferir no site\t\tO envio foi interrompido\./);
});
