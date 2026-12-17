import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,validate} from '../src/model.js';
import {canRemoveTraining,reconcileTrainingRemovals} from '../src/training-removal.js';

const witness={id:'a'.repeat(64),hash:'b'.repeat(64),created:'2026-06-01T04:10:00.000Z'};
const removed={removedTraining:[witness]};
const training=()=>({...witness,training:'영어',title:'영어 · 취약 유형 집중',refs:[{doc:'en',number:1}],attempts:[]});
function archive(){
  const s=initial();
  s.documents.push({id:'en',subject:'영어',hash:'d'.repeat(64),count:2});
  s.worksheets=[training()];
  return s;
}
test('removal only applies to the ungraded training sheet and its own print jobs',()=>{
  const s=archive(),id=witness.id;
  s.outputLog=[{id:'its',sheetIds:[id]},{id:'other',sheetIds:['other']},{id:'bundle',sheetIds:[id,'other']},{id:'original',originalSession:'first',sheetIds:[id]}];
  assert.equal(canRemoveTraining(s,s.worksheets[0]),true);
  assert.deepEqual(reconcileTrainingRemovals(s,removed),[witness.hash]);
  assert.equal(s.worksheets.length,0);
  assert.deepEqual(s.outputLog.map(e=>e.id),['other','bundle','original']);
  assert.deepEqual(reconcileTrainingRemovals(s,removed),[]);
  assert.deepEqual(s.removedTraining,[witness]);
});
test('unrelated originals, other worksheets and the official bank can share PDF bytes',()=>{
  for(const hold of [
    s=>{s.documents[0].hash=witness.hash},
    s=>{s.worksheets.push({...training(),id:'e'.repeat(64)})},
    s=>{s.officialPapers=[{pdfHash:witness.hash}]}
  ]){
    const s=archive();hold(s);
    assert.deepEqual(reconcileTrainingRemovals(s,removed),[]);
    assert.ok(!s.worksheets.some(w=>w.id===witness.id));
  }
});
test('protect grades, partial marks, sessions and non-training sheets even on backup merge',()=>{
  for(const guard of [
    s=>s.worksheets[0].attempts.push({confirmed:false}),
    s=>s.worksheets[0].attempts.push({confirmed:true}),
    s=>s.sessions.push({worksheetId:witness.id}),
    s=>{delete s.worksheets[0].training}
  ]){
    const s=archive();guard(s);
    assert.equal(canRemoveTraining(s,s.worksheets[0]),false);
    assert.deepEqual(reconcileTrainingRemovals(s,removed),[]);
    assert.equal(s.worksheets.length,1);
  }
});
test('a new same-day copy survives the old removal stamp in either direction',()=>{
  const later={...training(),created:'2026-06-01T05:00:00.000Z'};
  const s=archive();
  assert.deepEqual(reconcileTrainingRemovals(s,{...removed,worksheets:[later]}),[]);
  assert.deepEqual(reconcileTrainingRemovals(s,archive()),[]);
  assert.deepEqual(s.worksheets,[later]);
  validate(s);
  for(const entries of [[witness,witness],['bad'],[null],[{...witness,hash:''}],[{...witness,created:'bad'}]])
    assert.throws(()=>validate({...s,removedTraining:entries}),/삭제한 약점/);
});
