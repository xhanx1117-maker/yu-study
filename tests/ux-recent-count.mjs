import test from 'node:test';
import assert from 'node:assert/strict';
import {recentAnswerScope,recentAnswerCount} from '../src/recent-response.js';

const hash='a'.repeat(64),sizes=[4,5,4];
const sheet={hash,inkPaper:{hash,layout:{version:1,sizes}},refs:[1,2,3]};
const attempt={board:true,confirmed:false,id:'open',wrong:[]};
const scope=recentAnswerScope({sheet,attempt});
const record={attempt:attempt.id,hash,number:0,page:0,count:3,revision:'r',parents:[],updated:'2026-12-01T10:00:00Z'};
test('count selected choices only, including a choice with a flag',()=>{
  assert.deepEqual(scope,{id:'open',hash,sizes});
  const count=marks=>recentAnswerCount(scope,{...record,marks});
  assert.equal(count({1:{choice:1},2:{choice:5,doubt:true},3:{choice:0,doubt:true}}),2);
  assert.equal(count({1:{doubt:true},2:{choice:2}}),1);
  assert.equal(count({2:{choice:0,doubt:true}}),0);
  assert.equal(count({}),0);
});
test('no count for missing, stale, graded or malformed records',()=>{
  assert.equal(recentAnswerCount(scope),undefined);
  for(const change of [{attempt:'other'},{hash:'b'.repeat(64)},{page:1},{number:1},{count:2},{grade:'old'},
    {marks:null},{marks:{4:{choice:1}}},{marks:{1:{choice:5}}},{marks:{1:{choice:'1'}}},
    {marks:{1:{choice:2,omitted:true}}},{revision:''}])
    assert.equal(recentAnswerCount(scope,{...record,marks:{1:{choice:3}},...change}),undefined);
});
test('do not request split, legacy, paper, partially graded or mismatched scopes',()=>{
  for(const change of [{gradedSubject:'영어'},{board:false},{confirmed:true},{wrong:[2]},{uncertain:[1]},{boardPicks:{}}])
    assert.equal(recentAnswerScope({sheet,attempt:{...attempt,...change}}),undefined);
  for(const change of [{numbering:'subjects-3-v1'},{topicPractice:true},{inkPaper:null},
    {inkPaper:{hash,layout:{version:0,sizes}}},{hash:'b'.repeat(64)},{refs:[1]}])
    assert.equal(recentAnswerScope({sheet:{...sheet,...change},attempt}),undefined);
});
