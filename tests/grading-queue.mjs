import test from 'node:test';
import assert from 'node:assert/strict';
import {gradingQueue,linkOriginal,setQueueHidden,useOriginal} from '../src/grading-queue.js';
import {mergeOutputs,validateOutputs} from '../src/output-log.js';
import {mergeWorksheets} from '../src/worksheet-model.js';

const sample=()=>({
  documents:['a','b'].map(id=>({id,title:'공통 제목',hash:id,subject:'영어',count:2,type:'문제지',session:id+'1'})),
  sessions:['a','b'].map(doc=>({doc,id:doc+'1'})),
  outputLog:[],worksheets:[]
});
function save(s,id){
  const e={id:'print'+s.outputLog.length,type:'문제지',at:'2026-02-01T10:00:0'+s.outputLog.length+'Z',subjects:['영어'],count:2,
    questions:[id+'#1',id+'#2']};
  linkOriginal(s,e,id+'1');s.outputLog.push(e);
  return e;
}
test('home maps a printed original by session and full source numbers, never title or a historical output',()=>{
  const s=sample(),queue=()=>gradingQueue(s,s.documents);
  save(s,'b');save(s,'b');assert.equal(queue().length,1);assert.equal(queue()[0].attempt,'b1');
  const log=save(s,'a');delete log.originalSession;
  assert.equal(queue().length,1);
  s.documents[1].libraryHidden=true;assert.deepEqual(queue(),[]);
  s.documents[1].libraryHidden=false;s.documents[1].count=3;assert.deepEqual(queue(),[]);
  s.documents[1].count=2;log.originalSession='b1';
  assert.equal(queue().length,1);assert.equal(queue()[0].id,'print1');
  s.sessions[1].grading={confirmed:true,wrong:[1]};assert.deepEqual(queue(),[]);
  const reprint=save(s,'b'),second=save(s,'b');
  assert.ok(queue()[0].newRound);assert.equal(reprint.repeatSession,second.repeatSession);assert.equal(s.sessions.length,2);
  useOriginal(s,queue()[0]);useOriginal(s,queue()[0]);assert.equal(s.sessions.length,3);
  assert.equal(s.documents[1].session,second.repeatSession);
  assert.deepEqual(s.sessions[1].grading.wrong,[1]);
  s.sessions[2].grading={confirmed:true,wrong:[]};assert.deepEqual(queue(),[]);
  validateOutputs(s.outputLog);
});
test('hiding and restoring a round is versioned independently of marks and never resurrects older backups',()=>{
  const s=sample(),e=save(s,'a'),first=structuredClone(e);
  setQueueHidden(e,true);const hidden=structuredClone(e);
  assert.ok(mergeOutputs([e],[first])[0].queue.hidden);
  assert.ok(mergeOutputs([first],[hidden])[0].queue.hidden);
  setQueueHidden(e,false);
  assert.ok(!mergeOutputs([hidden],[e])[0].queue.hidden);
  const w={id:'x',title:'연습',attempts:[],refs:[{doc:'a',number:1}]},copy=structuredClone(w);
  setQueueHidden(copy,true);
  assert.ok(mergeWorksheets([w],[copy],new Map())[0].queue.hidden);
  assert.throws(()=>validateOutputs([{...e,queue:{hidden:1}}]));
});
