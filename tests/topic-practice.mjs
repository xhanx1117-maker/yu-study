import test from 'node:test';
import assert from 'node:assert/strict';
import {
  practiceGrade,practiceDraft,restorePractice,practiceIndex,practiceHistory,topicMatches,
  newPracticeFilters,filterPractice,practiceAnswer,
} from '../src/topic-practice.js';
const subject='행정법';
const item=(key,options={})=>({key,stable:key,content:'v1',size:4,doc:{id:key},number:1,
  answers:[3],subject,ids:['a','b'],year:'2025',day:'',agency:'지방직',grade:'9급',title:key,
  form:'A',search:key,quality:32,verdict:'third',...options});
test('grade answered rows only and remap marks to the saved worksheet',()=>{
  const items=[item('a'),item('b',{answers:[]}),item('c',{answers:[3,4]}),item('d'),item('e',{conflict:true})];
  const g=practiceGrade(items,{1:{choice:1},2:{choice:4,doubt:true},3:{choice:1},4:{choice:2}});
  assert.deepEqual(g.positions,[2,3]);
  assert.deepEqual(g.wrong,[2]);
  assert.deepEqual(g.uncertain,[1]);
  assert.deepEqual(g.pending,[1,4]);
  assert.deepEqual(g.skipped,[0]);
  assert.equal(g.details[2].choice,1);
  assert.deepEqual(practiceAnswer({answer:{status:'검토 필요',answer:'1'}}),[]);
  assert.deepEqual(practiceAnswer({notes:[{answer:'2',provisionalKey:true}]}),[]);
});
test('draft binds the subject, exact original and answer version',()=>{
  const list=[item('paper')],draft=practiceDraft(subject,list),history=practiceHistory({});
  const idx=practiceIndex(list,history);
  assert.deepEqual(restorePractice(draft,idx,subject),list);
  assert.equal(restorePractice(draft,idx,'행정학'),undefined);
  for(const change of [{answers:[1]},{size:5},{content:'v2'}]){
    assert.equal(restorePractice(draft,practiceIndex([item('paper',change)],history),subject),undefined);
  }
});
test('booklet copies share review status without transferring answer positions',()=>{
  const list=[item('a',{distinct:'copy'}),item('b',{distinct:'copy',agency:'국가직',answers:[4]}),item('c',{year:'2026',ids:['c']})];
  const idx=practiceIndex(list,practiceHistory({events:[{q:'a',date:'2026-10-10'}]}));
  assert.deepEqual(idx.rows.map(r=>r.key),['c','b']);
  const f={...newPracticeFilters(subject),topics:['b'],status:'오답'};
  assert.equal(filterPractice(idx,[],f).rows.length,0);
  const find=agency=>filterPractice(idx,[],{...f,related:true,agency}).rows.map(r=>r.answers);
  assert.deepEqual(find(''),[[4]]);
  assert.deepEqual(find('지방직'),[[3]]);
  assert.ok(topicMatches({subject,number:'71'},'국가 배상법'));
});
test('optional bulk history filter leaves the source session intact',()=>{
  const grading={total:25,wrong:Array.from({length:25},(_,i)=>i+1),details:{},uncertain:[]};
  const state={sessions:[{doc:'p',id:'a',grading}],events:[{q:'p#1',session:'a'}]};
  assert.equal(practiceHistory(state).blankRuns,1);
  assert.equal(practiceHistory(state).results.size,0);
  assert.equal(practiceHistory(state,{includeBlankRuns:true}).results.size,25);
  grading.details[1]={choice:2};
  assert.equal(practiceHistory(state).results.get('p#1').state,'오답');
  assert.equal(grading.wrong.length,25);
});
test('identical physical page with another catalog remains one practice item, conflicting positions require review',()=>{
  const entry=(id,options)=>item(id,{doc:{id,hash:'same'},paper:{contentHash:id},...options});
  const a=entry('a'),b=entry('b',{agency:'국가직'}),c=entry('c',{number:2});
  const rows=practiceIndex([a,b,c],practiceHistory({})).rows;
  assert.equal(rows.length,2);
  assert.equal(rows.find(x=>x.number===1).copies.length,2);
  assert.ok(rows.every(x=>!x.conflict));
  const copy=entry('d',{answers:[2],verdict:''});
  const bad=practiceIndex([entry('new'),copy],practiceHistory({})).rows;
  assert.equal(bad.length,1);assert.equal(bad[0].conflict,true);assert.deepEqual(bad[0].answers,[]);
});