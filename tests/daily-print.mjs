import assert from 'node:assert/strict';
import test from 'node:test';
import {initial,record,validate} from '../src/model.js';
import {dailyPrintHits,openDailyPrint} from '../src/daily-print.js';
import {checkWorksheets,keepWorksheet,markWorksheet,mergeWorksheets} from '../src/worksheet-model.js';
import {diagnosisIndex} from '../src/diagnosis-model.js';
import {coverageSummary} from '../src/study-insights.js';
import {notebookIndex,removeEvents} from '../src/notebook-model.js';
import {dailyPlan} from '../src/daily-plan.js';

function setup(){
  const s=initial();
  const law={id:'law',subject:'행정법',count:20,title:'법',hash:'1'.repeat(64)};
  const admin={id:'admin',subject:'행정학',count:20,title:'학',hash:'2'.repeat(64)};
  s.documents.push(law,admin);
  s.sessions.push({id:'original',doc:'law',date:'2025-01-01T00:00:00Z'});
  record(s,law,'original',[4]);
  s.events[0].date='2025-01-01T00:00:00Z';
  const items=[
    {doc:admin,number:19,kind:'uncertain',question:null},
    {doc:law,number:4,kind:'wrong',question:s.questions[0]},
    {doc:admin,number:4,kind:'uncertain',question:null}
  ];
  const sheet={id:'a'.repeat(64),title:'오늘의 복습',daily:true,created:'2025-12-01T00:00:00Z',hash:'b'.repeat(64),
    refs:items.map(({doc,number})=>({doc:doc.id,number})),attempts:[]};
  keepWorksheet(s,sheet);
  return {s,items,sheet};
}
const report=s=>diagnosisIndex(s,notebookIndex(s)).select('','','2099-12-31');

test('daily print selection keeps the precise original order without manufacturing notebook rows',async()=>{
  const {s,items}=setup(),before=structuredClone(s);
  assert.deepEqual(dailyPrintHits([...items,items[0]]).map(r=>r.key),['admin#19','law#4','admin#4']);
  await openDailyPrint(items,{signal:AbortSignal.abort()});
  assert.deepEqual(s,before);
  const doc=items[0].doc;
  for(const change of [{number:0},{number:21},{number:2.1},{doc:{...doc,deleted:true}},
    {doc:{...doc,type:'정답지'}},{question:items[1].question}])
    assert.throws(()=>dailyPrintHits([{...items[0],...change}]));
  assert.throws(()=>dailyPrintHits([]));
});

test('worksheet doubts stay correct for scoring, preserve earlier errors, and can be corrected on re-open',()=>{
  const {s,sheet}=setup(),original=structuredClone(s.sessions[0]);
  const partial=markWorksheet(s,sheet.id,'w1','',[3],false,[2,1]);
  assert.equal(partial.confirmed,false);
  assert.deepEqual(partial.uncertain,[1,2]);
  const final=markWorksheet(s,sheet.id,'w1',partial.revision,[3],true,[1,2]);
  assert.equal(final.confirmed,true);
  assert.deepEqual(s.sessions[0],original);
  assert.deepEqual(s.events.map(e=>e.q),['law#4','admin#4']);
  assert.deepEqual(s.reviews.map(r=>r.q),['admin#4']);
  assert.ok(!s.questions.some(q=>q.id==='admin#19'));
  const r=report(s);
  assert.equal(r.total.correct,2);assert.equal(r.total.tested,3);
  assert.equal(r.accuracy,67);assert.equal(r.plan.recovered,0);
  assert.equal(r.plan.active.has('law#4'),true);
  validate(s);
  const saved=structuredClone(s.worksheets);
  assert.throws(()=>markWorksheet(s,sheet.id,'w1','stale',[],true,[]));
  markWorksheet(s,sheet.id,'w1',final.revision,[],true,[]);
  assert.deepEqual(sheet.attempts[0].uncertain,[]);
  assert.equal(s.events.length,1);
  assert.equal(report(s).plan.recovered,1);
  assert.deepEqual(mergeWorksheets(saved,s.worksheets,new Map())[0].attempts[0].uncertain,[]);
  validate(s);
});

test('invalid doubt numbers, collisions and duplicate serials fail before modifying the archive',()=>{
  const {s,sheet}=setup(),before=structuredClone(s),docs=new Map(s.documents.map(d=>[d.id,d]));
  for(const list of [[1],[0],[4],[2,2],['2'],[1.5]]){
    assert.throws(()=>markWorksheet(s,sheet.id,'w1','',[1],true,list));
    assert.throws(()=>checkWorksheets([{...sheet,attempts:[{id:'a',confirmed:true,wrong:[1],revision:'r',uncertain:list}]}],docs));
  }
  assert.deepEqual(s,before);
});

test('editing an unrelated worksheet mark preserves trash and the original score',()=>{
  const {s,sheet}=setup();
  const a=markWorksheet(s,sheet.id,'w1','',[2],true,[1]);
  removeEvents(s,[s.events.at(-1)]);
  const before=structuredClone(s.removedMistakes);
  markWorksheet(s,sheet.id,'w1',a.revision,[2],true,[]);
  assert.equal(s.events.length,1);assert.equal(s.events[0].session,'original');
  assert.deepEqual(s.removedMistakes,before);assert.deepEqual(sheet.attempts[0].wrong,[2]);
  validate(s);
});

test('reopening and correcting an earlier worksheet cannot replace a later △',()=>{
  const {s,sheet}=setup();
  const first=markWorksheet(s,sheet.id,'w1','',[],true,[]);
  const second=markWorksheet(s,sheet.id,'w2','',[],true,[1]);
  first.updated='2025-12-02T02:00:00Z';delete first.confirmedAt; // legacy archive
  second.updated=second.confirmedAt='2025-12-03T02:00:00Z';
  const unchanged=structuredClone(s);
  markWorksheet(s,sheet.id,'w1',first.revision,[],true,[]);
  assert.deepEqual(s,unchanged);
  markWorksheet(s,sheet.id,'w1',first.revision,[1],true,[]);
  assert.equal(first.confirmedAt,'2025-12-02T02:00:00Z');
  assert.equal(s.events.at(-1).date,first.confirmedAt);
  assert.deepEqual(dailyPlan(s,s.documents,'2025-12-04').flags.map(r=>r.id),['admin#19']);
  validate(s);
});

test('one doubtful appearance on a repeated sheet prevents a false confident success',()=>{
  const {s,sheet}=setup();
  sheet.refs=[{doc:'law',number:4,occurrence:'a'},{doc:'law',number:4,occurrence:'b'}];
  const result=markWorksheet(s,sheet.id,'w','',[],true,[2]);
  assert.equal(s.reviews.length,0);assert.equal(report(s).plan.recovered,0);
  assert.equal(report(s).accuracy,100);
  markWorksheet(s,sheet.id,'w',result.revision,[1],true,[2]);
  assert.equal(s.reviews.length,1);assert.equal(s.reviews[0].outcome,'오답');
  validate(s);
});

test('original paper doubts keep a topic open even with a perfect score, until a clear re-test',()=>{
  const {s}=setup();
  s.books=[{id:'book',subject:'행정법',title:'교재',themes:[{id:'t',title:'판례'}]}];
  s.questions[0].theme='t';
  for(const n of [1,2,3])s.questions.push({...s.questions[0],number:n,id:'law#'+n});
  const g={total:4,confirmed:true,wrong:[],details:{4:{state:'정답',uncertain:true}},updated:'2025-01-02T00:00:00Z'};
  s.sessions.push({id:'try',doc:'law',grading:g});
  assert.equal(report(s).accuracy,100);assert.equal(report(s).plan.recovered,0);
  const topic=()=>coverageSummary(diagnosisIndex(s,notebookIndex(s)).select('행정법','2025-01-02','2025-01-05')).rows[0];
  assert.equal(topic().level,'review');
  s.sessions.push({id:'retry',doc:'law',grading:{...g,details:{},updated:'2025-01-03T00:00:00Z'}});
  assert.equal(report(s).plan.recovered,1);assert.equal(topic().level,'stable');
});
test('subject time corrections never change the attempt date, mistake records or grading denominator',()=>{
  const {s,sheet}=setup();
  delete sheet.daily;sheet.numbering='admin-law-v1';
  sheet.refs=Array.from({length:10},(_,i)=>({doc:'law',number:i+1}));
  const attempt=markWorksheet(s,sheet.id,'new','',[4],true,[2],{행정법:12}),revision=attempt.revision;
  const before=structuredClone({...s,worksheets:undefined}),at=attempt.confirmedAt;
  markWorksheet(s,sheet.id,'new',revision,[4],true,[2],{행정법:15});
  assert.notEqual(attempt.revision,revision);assert.equal(attempt.minutes.행정법,15);assert.equal(attempt.confirmedAt,at);
  assert.deepEqual({...s,worksheets:undefined},before);validate(s);
  for(const invalid of [{영어:15},{행정법:3.4},{행정법:-1},{행정법:0},{행정법:1000},null]){
    assert.throws(()=>markWorksheet(s,sheet.id,'new',attempt.revision,[4],true,[2],invalid));
  }
});
