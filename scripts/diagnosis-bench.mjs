import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {initial} from '../src/model.js';
import {notebookIndex} from '../src/notebook-model.js';
import {diagnosisIndex,historyCounts,rangeFor} from '../src/diagnosis-model.js';

const s=initial(),subjects=['국어','영어','행정법','행정학'],today='2026-11-30';
const date=(days)=>new Date(Date.parse(today+'T03:00:00Z')-days*86400000).toISOString();
for(const sub of subjects)s.books.push({id:sub,subject:sub,title:'가상 목차',themes:Array.from({length:64},(_,i)=>({id:sub+i,title:'가상 개념 '+i,number:i+1}))});
for(let i=0;i<400;i++){
  const doc='d'+i,sub=subjects[i%4];s.documents.push({id:doc,subject:sub,count:25,title:'가상 시험 '+i});
  for(let n=1;n<=25;n++)s.questions.push({id:doc+'#'+n,doc,number:n,theme:sub+((n+i)%64),secondary:[],status:'미복습'});
  for(let j=0;j<12;j++){
    const when=date((i*7+j*13)%540),sid=doc+'-'+j,wrong=[1+j%3,5+j%4,10+j%6,18+j%7];
    s.sessions.push({id:sid,doc,grading:{updated:when,confirmed:true,total:25,wrong}});
    for(const n of wrong)s.events.push({id:sid+'#'+n,q:doc+'#'+n,number:n,date:when,session:sid});
  }
}
const now=performance.now();const model=diagnosisIndex(s,notebookIndex(s));const indexed=performance.now()-now;
const cases=[['','전체'],['행정법','7일'],['행정학','30일'],['','3개월'],['국어','6개월'],['영어','오늘']];
function measure(rounds){
  const samples=[];
  for(let i=0;i<rounds;i++)for(const [sub,p] of cases){
    const range=rangeFor(p,today),t=performance.now(),r=model.select(sub,...range);samples.push(performance.now()-t);
    if(!sub&&p==='전체'){assert.equal(r.total.tested,120000);assert.equal(r.total.wrong,19200)}
  }
  return samples.sort((a,b)=>a-b);
}
const cold=measure(1),previousMs=indexed+cold.reduce((sum,v)=>sum+v,0),hot=measure(20),p95=a=>Number(a[Math.ceil(a.length*.95)-1].toFixed(3));
console.log(JSON.stringify({engine:process.version,papers:400,questions:10000,confirmedMarks:120000,wrongEvents:19200,buildMs:+indexed.toFixed(1),coldP95Ms:p95(cold),cachedP95Ms:p95(hot)}));

// Compare the previous and current history paths on the same stored answers.
const docs=new Map(s.documents.map(d=>[d.id,d]));
const startHistory=performance.now(),history=historyCounts(s,docs);
const results=cases.map(([subject,period])=>history(subject,...rangeFor(period,today)));
const historyMs=performance.now()-startHistory;
for(const [i,[subject,period]] of cases.entries()){
  const range=rangeFor(period,today),a=results[i],b=model.select(subject,...range);
  assert.deepEqual([a.total.wrong,a.total.tested,a.total.correct,a.accuracy],[b.total.wrong,b.total.tested,b.total.correct,b.accuracy]);
}
console.log(JSON.stringify({historyBuildAndSixQueriesMs:+historyMs.toFixed(1),previousBuildAndSixQueriesMs:+previousMs.toFixed(1)}));
