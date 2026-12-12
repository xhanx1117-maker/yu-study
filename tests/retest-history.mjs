import test from 'node:test';
import assert from 'node:assert/strict';
import {retestHistory,timeHistory} from '../src/retest-history.js';

const docs=new Map(['a','b'].map((id,i)=>[id,{id,subject:['행정법','행정학'][i],count:25}]));
const attempt=(id,wrong,day)=>({id,doc:'a',solvedAt:day,grading:{confirmed:true,wrong,total:25}});
test('retests use correct dates and one source outcome, with a previous result before the period',()=>{
  const first=attempt('a1',[1,2,3],'2026-01-03');
  first.grading.details={4:{state:'정답',uncertain:true}};
  const s={questions:[{id:'a#3',doc:'a',number:3}],sessions:[first],events:[{session:'a1',q:'a#3',number:3,date:'2026-01-03'}],
    reviews:[{q:'a#3',date:'2026-01-06',outcome:'정답',worksheetAttempt:'x'}],
    worksheets:[{refs:[1,2,3,4,3].map(number=>({doc:'a',number})),attempts:[
      {id:'x',wrong:[2,5],confirmed:true,updated:'2026-01-26',confirmedAt:'2026-01-05T15:00:00Z'},
      {id:'y',wrong:[1],confirmed:false,updated:'2026-01-06'}]}]};
  const range=['2026-01-06','2026-01-06'],get=()=>retestHistory(s,docs)('',range);
  assert.deepEqual(get().correct.map(x=>x.number),[1]);assert.deepEqual(get().again.map(x=>x.number),[2,3]);
  assert.deepEqual(get().clear.map(x=>x.number),[4]);
  assert.equal(retestHistory(s,docs)('행정학',range).correct.length,0);
  s.worksheets[0].attempts[0].wrong=[5];
  assert.deepEqual(get().correct.map(x=>x.number),[1,2]);assert.deepEqual(get().again.map(x=>x.number),[3]);
  s.sessions.push(attempt('a2',[1],'2026-01-06T14:59:00Z'));
  // The latest original also answered the previously repeated third item correctly.
  assert.deepEqual(get().correct.map(x=>x.number),[2,3]);assert.deepEqual(get().again,[]);
});
test('manual minutes compare only complete 25-question attempts, newest first',()=>{
  const list=[{timed:true,minutes:{영어:25,국어:21}},{timed:false,minutes:{영어:12}},{timed:true,minutes:{영어:32}}];
  assert.deepEqual(timeHistory(list,'영어'),[{name:'영어',count:2,latest:25,previous:32,mean:28.5}]);
});
