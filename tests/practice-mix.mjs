import test from 'node:test';
import assert from 'node:assert/strict';
import {mixSides,mixOrder} from '../src/practice-mix.js';
import {practiceEntry,practiceDraft,restorePractice} from '../src/topic-practice.js';

const subject='행정법',ids=['재량','기속'];
const doc={id:'paper',hash:'f'.repeat(64),subject};
function row(number,id,shared='',extra={}){
  const parts=[shared,'사례 '+number+'의 판단으로 옳은 것은?','','처분','판결','부작위','행정지도'];
  return practiceEntry({number,parts,topics:[{id,subject}],answer:{answer:'2',status:'공개 정답'},...extra},
    {doc,subject,year:2026,sourceId:doc.id});
}
const pair=(items,limit=0)=>mixSides(items,subject,ids,limit);
test('manual pair keeps original order when selecting, balances, shuffles and restores exactly',()=>{
  const data=Array.from({length:9},(_,i)=>row(i+1,i<6?ids[0]:ids[1]));
  const sides=pair(data,5);
  assert.deepEqual(sides.map(s=>s.map(r=>r.number)),[[1,2],[7,8]]);
  const items=mixOrder(sides,()=>0);
  assert.deepEqual(items.map(r=>r.number),[2,7,8,1]);
  assert.deepEqual(pair(data).map(s=>s.length),[3,3]);
  const draft=practiceDraft(subject,items);
  assert.deepEqual(restorePractice(draft,{byKey:new Map(data.map(r=>[r.key,r]))},subject),items);
  assert.deepEqual(data.map(r=>r.number),[1,2,3,4,5,6,7,8,9]);
});
test('ambiguous themes, answer conflicts, shared passages, duplicates and other subjects do not fill a pair',()=>{
  const a=row(1,ids[0]),b=row(2,ids[1]);
  for(const blocked of [{...a,ids},{...a,conflict:true},{...a,subject:'행정학'},
    {...a,textOnly:true},{...a,distinct:''},{...a,answers:[]},{...a,stable:b.stable},
    {...a,distinct:b.distinct},row(1,ids[0],'',{question:{classificationNeedsReview:true}})]){
    assert.deepEqual(pair([blocked,b]),[[],[]]);
  }
  assert.deepEqual(pair([row(1,ids[0],'공통 자료'),row(2,ids[1],'공통 자료')]),[[],[]]);
  assert.deepEqual(pair([a,a,b,row(3,ids[1])]),[[a],[b]]);
  assert.deepEqual(mixSides([a,b],subject,['재량','-'],10),[[],[]]);
  assert.deepEqual(mixSides([a,b],'국어',ids,10),[[],[]]);
});
