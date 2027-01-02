import assert from 'node:assert/strict';
import test from 'node:test';
import {reflectionId,reflect,validateReflections,mergeReflections} from '../src/answer-reflection.js';
import {longAnswers,reviewOrder} from '../src/review-coach.js';
import {daySummary} from '../src/practice-history.js';
const items=Array.from({length:9},(_,i)=>({id:String(i),serial:i+1,subject:'영어',wrong:false,doubt:false,
  timing:{quality:'focus',choice:1,seconds:i<7?50:i===7?80:79}}));
test('timing needs eight measured decisions of the same subject and both thresholds',()=>{
  assert.deepEqual([...longAnswers(items)],[['7',{base:50,seconds:80}]]);
  for(const timing of [undefined,{quality:'estimate',seconds:33},{quality:'focus',seconds:60,assisted:true}]){
    assert.equal(longAnswers([{...items[0],timing},...items.slice(1,8),{...items[8],subject:'국어'}]).size,0);
  }
  assert.deepEqual([...longAnswers(items.map((x,i)=>({...x,timing:{...x.timing,seconds:i===8?39:20}})))],[]);
  assert.deepEqual(reviewOrder(items,{},'영어').map(x=>x.id),['7']);
  assert.equal(longAnswers(items.map(r=>({...r,subject:'행정법'}))).size,0);
});
test('a guess and a close pair are explicit, reversible and never edit the score',()=>{
  const item={...items[0],id:reflectionId('r','v','0'.repeat(64),{hash:'a'.repeat(64),subject:'영어'},1,1,1)};
  const s={sessions:[{score:100}]};
  const first=reflect(s,item.id,undefined,'guess');
  assert.deepEqual(reviewOrder([item],s,'영어'),[item]);
  const pair=reflect(s,item.id,first.revision,'pair');
  assert.throws(()=>reflect(s,item.id,first.revision,''));
  assert.throws(()=>validateReflections([{...pair,sure:true}]));
  assert.throws(()=>validateReflections([{...pair,reason:'x'}]));
  assert.deepEqual(mergeReflections([first],[pair]),[pair]);
  const yes=reflect(s,item.id,pair.revision);
  assert.equal(yes.reason,undefined);
  assert.equal(yes.sure,true);
  reflect(s,item.id,yes.revision,'');
  assert.deepEqual(reviewOrder([item],s,'영어'),[]);
  assert.deepEqual(s.sessions,[{score:100}]);
});
test('later doubt does not clear an uncertain correct answer or become a repeat error',()=>{
  const row={source:'a',id:'a',correct:true,doubt:true,attempt:'1',time:'2026-12-19T00:00:00Z'};
  const other={...row,doubt:false,attempt:'2',time:'2026-12-20T01:00:00Z'};
  assert.equal(daySummary([row],[other]).get('a'),'recovered');
  assert.equal(daySummary([row],[other,{...other,doubt:true,attempt:'3'}]).size,0);
  assert.equal(daySummary([row],[{...other,time:row.time}]).size,0);
});
