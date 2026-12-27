import test from 'node:test';
import assert from 'node:assert/strict';
import {captureAnswers} from '../src/answer-review.js';
import {evidenceSample} from '../src/analysis-policy.js';
import {reviewEvidence} from '../src/review-plan.js';

const doc={id:'d',hash:'a'.repeat(64),subject:'행정법'},attempt={id:'a',doc:doc.id};
const old={attempt:attempt.id,hash:doc.hash,revision:'p',count:3,marks:{}};
const page={count:3,marks:{1:{choice:2}}};

test('no assist inferred from a partial first-pick map, null, ancestry, paper grades or absence of timing',()=>{
  const firstPicks={v:1,owner:doc.id,subject:doc.subject,first:{1:null}};
  for(const row of [old,{...old,firstPicks},{...old,answerExposure:{0:'reader',1:null,2:true,4:'key'}}]){
    const capture=captureAnswers({get:()=>row},{attempt,doc});
    assert.equal(capture(page,1).answerExposure,undefined);
  }
  for(const grade of [{parents:['prior'],firstPicks},{answerExposure:{1:null}},{details:{1:{state:'정답'}}}])
    assert.equal(evidenceSample({...grade,confirmed:true},1),undefined);
});

test('confirmed reader success survives a page write independently of pick capture or timing',()=>{
  const capture=captureAnswers({get:()=>old},{doc,attempt});
  capture.expose(2);
  const next=capture(page,1);
  assert.deepEqual(next.answerExposure,{2:'reader'});
  assert.equal(next.pace,undefined);
  assert.equal(next.firstPicks,undefined);
  const again=captureAnswers({get:()=>({...old,...next})},{doc,attempt});
  assert.deepEqual(again(page).answerExposure,{2:'reader'});
  const other=captureAnswers({get:()=>({...old,...next})},{doc,attempt:{...attempt,id:'B'}});
  assert.equal(other(page).answerExposure,undefined);
});

test('the learning view adds no elapsed seconds and does not rewrite wrong, doubtful or raw samples',()=>{
  const sample=Object.freeze({seconds:18,quality:'focus',doubt:false,choice:2});
  const grade={confirmed:true,wrong:[3],uncertain:[4],details:{5:{uncertain:true}},
    answerExposure:{1:'key',2:'reader',3:'key',4:'key',5:'key'},pace:{v:1,seconds:18,items:{1:sample}}};
  const before=structuredClone(grade);
  assert.deepEqual(evidenceSample(grade,1),{...sample,assisted:true});
  assert.deepEqual(evidenceSample(grade,2),{assisted:true});
  for(const n of [3,4,5,6])assert.equal(evidenceSample(grade,n),undefined);
  assert.equal(evidenceSample({...grade,confirmed:false},1),sample);
  assert.deepEqual(grade,before);
});

test('review credit uses the matching grade and sheet serial without editing the source ledger',()=>{
  const date='2026-01-02T00:00:00Z',row={doc,id:'d#1',latest:'2026-01-01T00:00:00Z',question:{number:1}};
  const grading={confirmed:true,total:1,wrong:[],answerExposure:{1:'key'}};
  const data={sessions:[{...attempt,grading,date}],reviews:['A','B'].map(worksheetAttempt=>
    ({worksheetAttempt,date,q:row.id,outcome:'정답'})),worksheets:[{refs:[{doc:'d',number:1}],
      attempts:[{...grading,id:'A'},{id:'B',confirmed:true,wrong:[]}]}]};
  const before=structuredClone(data);
  assert.deepEqual(reviewEvidence(data,[row]).map(r=>r.outcome),['△','정답','△']);
  assert.deepEqual(data,before);
});
