import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {analysisArchive} from '../src/analysis-policy.js';
import {diagnosisIndex} from '../src/diagnosis-model.js';
import {resourceIndex} from '../src/study-resources.js';
import {notebookIndex} from '../src/notebook-model.js';
import {recoveryEvidence} from '../src/related-study.js';

const subject='행정법',at=n=>new Date(Date.UTC(2026,10,n,3)).toISOString();
function setup(){
  const s=initial();
  s.books=[{id:'book',title:'가상',subject,themes:[{id:'t',title:'행정규칙',number:1},{id:'t2',title:'기타',number:2}]}];
  for(const [i,id] of ['a','b','c'].entries()){
    s.documents.push({id,year:2026-i,exam:'국가직',grade:'9급',subject,count:1,hash:'f'+i});
    s.questions.push({id:id+'#1',doc:id,number:1,theme:'t',concept:'재량준칙',secondary:[],status:'미복습'});
  }
  grade(s,'a',2,false);
  return s;
}
function grade(s,doc,n,ok=true,extra={}){
  const id='s'+s.sessions.length,date=at(n);
  s.sessions.push({id,date,doc,solvedAt:date,grading:{confirmed:true,total:1,updated:date,wrong:ok?[]:[1],...extra}});
  if(!ok)s.events.push({id:id+'#1',session:id,q:doc+'#1',number:1,date});
  return id;
}
function counts(s,from='2026-11-01',to='2026-11-30'){
  const raw=structuredClone(s),archive=analysisArchive(s),resources=resourceIndex(archive);
  const result=diagnosisIndex(archive,notebookIndex(archive,{resources}),resources).select(subject,from,to);
  const rows=result.evidence.filter(r=>r.id==='a#1');
  const {same,transfer,total}=recoveryEvidence(archive,rows,resources,result);
  assert.deepEqual(s,raw);
  return [same,transfer,total];
}
test('count each original at most once per kind, independent application and recall can coexist',()=>{
  const s=setup();grade(s,'a',3);
  assert.deepEqual(counts(s),[1,0,1]);
  grade(s,'b',4);grade(s,'c',5);
  assert.deepEqual(counts(s),[1,1,1]);
  assert.deepEqual(counts(s,'2026-11-03'),[0,0,0]);
});
test('a shared theme, missing concept, another chapter or an unverified tag is insufficient',()=>{
  for(const edit of [{concept:'법령보충규칙'},{concept:''},{theme:'t2'},{classificationNeedsReview:true}]){
    const s=setup();Object.assign(s.questions[1],edit);grade(s,'b',3);
    assert.deepEqual(counts(s),[0,0,1]);
  }
  const s=setup();s.questions.forEach(q=>delete q.concept);grade(s,'b',3);
  assert.deepEqual(counts(s),[0,0,1]);
});
test('hints, marked uncertainty and a doubtful timed sample never prove success',()=>{
  for(const doc of ['a','b'])for(const extra of [
    {pace:{items:{1:{assisted:true,seconds:0,quality:'low'}}}},
    {details:{1:{state:'정답',uncertain:true}}},
    {pace:{items:{1:{doubt:true}}}}
  ]){
    const s=setup();grade(s,doc,3,true,extra);assert.deepEqual(counts(s),[0,0,1]);
  }
});
test('a prior attempt, even before the window, is not a new independent answer',()=>{
  const s=setup();grade(s,'b',1);grade(s,'b',3);
  assert.deepEqual(counts(s,'2026-11-02'),[0,0,1]);
  s.studyModes=[{id:'paper:s1',mode:'off'}];assert.deepEqual(counts(s),[0,0,1]);
});
test('exclude identical or uncertain sittings, duplicate files and known question groups',()=>{
  for(const edit of [{year:2026},{exam:'',year:''},{hash:'f0'}]){
    const s=setup();Object.assign(s.documents[1],edit);grade(s,'b',3);
    assert.equal(counts(s)[1],0);
  }
  const s=setup();
  s.officialPapers=s.documents.map((d,i)=>({...d,id:'bank'+i,examId:'exam'+i}));
  s.documents.forEach((d,i)=>d.officialPaperId='bank'+i);
  s.bankTags=s.documents.map((d,i)=>({id:'bank'+i+'-Q1',paperId:'bank'+i,subject,theme:'t',concept:'재량준칙',group:'dup'}));
  grade(s,'b',3);assert.deepEqual(counts(s),[1,0,1]);
});
test('the actual confirmation date controls ordering and range, contradictory ties do not pass',()=>{
  const s=setup();grade(s,'b',1,true,{updated:at(4)});
  assert.deepEqual(counts(s),[0,0,1]);
  s.sessions[1].solvedAt=at(2);assert.deepEqual(counts(s),[0,0,1]);
  s.sessions[1].solvedAt=at(3);
  assert.deepEqual(counts(s,'2026-11-01','2026-11-03'),[0,1,1]);
  grade(s,'b',3,false);s.sessions.reverse();assert.deepEqual(counts(s),[0,0,1]);
});
test('new misses on either original or peer displace earlier evidence',()=>{
  for(const doc of ['a','b']){
    const s=setup();grade(s,'b',3);assert.deepEqual(counts(s),[0,1,1]);
    grade(s,doc,4,false);assert.deepEqual(counts(s),[0,0,1]);
  }
  const s=setup();grade(s,'a',3);grade(s,'a',4,false);assert.deepEqual(counts(s),[0,0,1]);
});
test('use the covered serial and never promote an assisted or doubtful worksheet mirror',()=>{
  const s=setup(),a={id:'test',confirmed:true,confirmedAt:at(3),updated:at(4),wrong:[],uncertain:[]};
  s.worksheets=[{id:'w',refs:[{doc:'c',number:1},{doc:'b',number:1}],attempts:[a]}];
  s.questions[2].theme='t2';
  s.reviews=[{q:'b#1',worksheetAttempt:a.id,outcome:'정답',date:at(3)}];
  assert.deepEqual(counts(s),[0,1,1]);
  a.uncertain=[2];assert.deepEqual(counts(s),[0,0,1]);
  a.uncertain=[];a.pace={items:{2:{assisted:true}}};assert.deepEqual(counts(s),[0,0,1]);
  delete a.pace;s.studyModes=[{id:'sheet:test',mode:'off'}];assert.deepEqual(counts(s),[0,0,1]);
});
test('a manual notebook review supports same-item recall only, later doubts supersede it',()=>{
  const s=setup();s.reviews=['a','b'].map(id=>({q:id+'#1',outcome:'정답',date:at(3)}));
  assert.deepEqual(counts(s),[1,0,1]);
  s.reviews.push({q:'a#1',outcome:'△',date:at(4)});
  assert.deepEqual(counts(s),[0,0,1]);
});
