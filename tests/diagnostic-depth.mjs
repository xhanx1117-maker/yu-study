import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {notebookIndex} from '../src/notebook-model.js';
import {diagnosisIndex} from '../src/diagnosis-model.js';
import {priorityReason,studyBrief,subjectChanges,trendBuckets} from '../src/study-insights.js';

function grade(s,doc,subject,date,total,wrongCount,confirmed=true){
  if(!s.documents.some(d=>d.id===doc))s.documents.push({id:doc,subject,title:subject+' 기출',type:'기출문제지',count:total});
  const wrong=Array.from({length:wrongCount},(_,i)=>i+1);
  s.sessions.push({id:'s'+s.sessions.length,doc,date,grading:{total,wrong,updated:date,confirmed,details:{}}});
}
const index=s=>diagnosisIndex(s,notebookIndex(s));
test('comparison uses adjacent equal-length calendar windows and Korean midnight',()=>{
  const s=initial();
  grade(s,'old','행정학','2024-02-27T14:59:59Z',20,1);
  grade(s,'prev','행정학','2024-02-27T15:00:00Z',20,8);
  grade(s,'now','행정학','2024-02-29T15:00:00Z',20,3);
  grade(s,'part','행정학','2024-02-29',20,10,false);
  grade(s,'eng','영어','2024-03-01',20,2);
  grade(s,'outside','행정학','2024-03-02T15:00:00Z',20,19);
  const original=JSON.stringify(s),data=index(s),r=data.select('행정학','2024-03-01','2024-03-02');
  assert.equal(r.prior,r.prior);
  assert.deepEqual([r.prior.from,r.prior.to],['2024-02-28','2024-02-29']);
  const changes=subjectChanges(r);
  assert.deepEqual(changes.map(v=>[v.subject,v.before.correct,v.current.correct,v.delta]),[['행정학',12,17,25]]);
  assert.match(studyBrief(r,changes),/25%p 올랐어요/);
  assert.equal(data.select('행정학','','2024-03-02').prior,null);
  assert.equal(JSON.stringify(s),original);
});

test('repeated grading of one source cannot unlock a subject comparison or a strong topic claim',()=>{
  const s=initial();
  for(let i=0;i<20;i++)grade(s,'old','행정법','2026-03-01',1,0);
  grade(s,'now','행정법','2026-03-02',20,3);
  const r=index(s).select('행정법','2026-03-02','2026-03-02');
  const changes=subjectChanges(r);
  assert.equal(changes[0].before.tested,20);
  assert.equal(changes[0].before.marked.size,1);
  assert.equal(changes[0].delta,null);
  assert.doesNotMatch(studyBrief(r,changes),/%p/);
  const t={subject:'행정법',group:{...changes[0].before,correct:0},repeated:1};
  assert.match(priorityReason(t,r.total),/근거가 1문항/);
  assert.doesNotMatch(priorityReason(t,r.total),/평균보다/);
});

test('overall study brief uses fully graded misses by subject, never partial grades',()=>{
  const s=initial();
  for(const [subject,n] of [['행정법',6],['영어',1],['행정학',8],['국어',0]])grade(s,subject,subject,'2026-03-02',20,n);
  grade(s,'p','영어','2026-03-02',20,20,false);
  const r=index(s).select('','2026-03-02','2026-03-02');
  assert.match(studyBrief(r,subjectChanges(r)),/15건 중 14건이 행정학·행정법/);
  const empty=index(s).select('','2026-03-01','2026-03-01');
  assert.equal(studyBrief(empty,subjectChanges(empty)),'');
});

test('30-day chart labels cover each included date once, preserve missing grades and weighted totals',()=>{
  const days=new Map([['2026-02-28',{tested:8,correct:0,wrong:8}],['2026-03-01',{tested:20,correct:19,wrong:1}],
    ['2026-03-02',{tested:1,correct:0,wrong:1}],['2026-03-12',{tested:0,correct:0,wrong:4}],['2026-03-30',{tested:4,correct:3,wrong:1}]]);
  const bins=trendBuckets(days,'2026-03-01','2026-03-30');
  assert.equal(bins.length,7);
  assert.deepEqual(bins[0],{from:'2026-03-01',to:'2026-03-05',tested:21,correct:19,wrong:2});
  assert.equal(bins.at(-1).to,'2026-03-30');
  assert.equal(bins.reduce((s,b)=>s+b.tested,0),25);
  assert.ok(bins.some(b=>b.wrong===4&&!b.tested));
  for(let i=1;i<bins.length;i++)assert.equal(Date.parse(bins[i].from)-Date.parse(bins[i-1].to),86400000);
  assert.deepEqual(trendBuckets(new Map(),'','2026-03-30'),[]);
});
