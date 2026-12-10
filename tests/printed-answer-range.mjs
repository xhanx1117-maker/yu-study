import test from 'node:test';
import assert from 'node:assert/strict';
import {manifestEvidence,mergeEvidence,printedRangeFor,completePrintedKey} from '../src/link-evidence.js';
import {numberedAnswers} from '../src/answer-lines.js';

const paper={hash:'a'.repeat(64),year:'2018',exam:'행정사',subject:'행정법',form:'A',count:20};
const key={...paper,hash:'b'.repeat(64),authority:'공식',answerEdition:'최종'};
const target={question_ref:{sha256:paper.hash},booklet:'A',auto_link_allowed:true};
const row={sha256:key.hash,role:'공식 최종정답',exam:paper.exam,year:paper.year,subject:paper.subject,
  booklet:'A',auto_link_allowed:true};
const claims=range=>manifestEvidence({...row,linked_targets:[{...target,printed_range:range}]},key.hash);
const group=linkEvidence=>({answers:[{...key,linkEvidence}],status:{answers:{state:'연결 완료'}}});
const range={first:26,last:50};

test('verified excerpt numbering is independent of existing local positions, even with partially overlapping numbers',()=>{
  const evidence=mergeEvidence(claims(undefined),claims(range)),g=group(evidence);
  assert.deepEqual(printedRangeFor(paper,g),range);
  assert.deepEqual(mergeEvidence(evidence,claims(range)),evidence);
  assert.equal(printedRangeFor({...paper,hash:'c'.repeat(64)},g),undefined);
  assert.equal(printedRangeFor(paper,{...g,status:{answers:{needsReview:true}}}),undefined);
  assert.equal(printedRangeFor(paper,group(mergeEvidence(evidence,claims({first:21,last:45})))),undefined);
  assert.equal(printedRangeFor(paper,group(mergeEvidence(evidence,claims({first:26,last:2})))),undefined);
  assert.equal(printedRangeFor(paper,group(evidence.map(e=>({...e,allow:false})))),undefined);
  assert.deepEqual(printedRangeFor({...paper,count:30},g),range);
});

test('printed table requires the complete exact range and preserves multiple accepted alternatives',()=>{
  const lines=Array.from({length:25},(_,i)=>(i+26)+'번 '+(i===0?'1,2,3,4,5':'③'));
  const numbers=numberedAnswers(lines,999,{multiple:true});
  assert.equal(completePrintedKey(range,numbers),true);
  assert.equal(numbers.get(26),'1,2,3,4,5');
  assert.equal(numbers.get(50),'3');
  for(const changed of [lines.slice(1),[...lines,'51번 ②'],[...lines,'26번 4'],['26번 1,1',...lines.slice(1)]]){
    assert.equal(completePrintedKey(range,numberedAnswers(changed,999,{multiple:true})),false);
  }
  assert.equal(numberedAnswers(lines,20).size,0);
});
