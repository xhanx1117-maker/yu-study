import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {changeStudyModes,analysisArchive,studyRounds} from '../src/analysis-policy.js';
import {markAnswers} from '../src/ink-grade.js';
import {gradeSummary,saveGrade} from '../src/paper-grading.js';
import {markWorksheet} from '../src/worksheet-model.js';
import {performanceIndex} from '../src/performance.js';
import {dailyPlan} from '../src/daily-plan.js';
import {oxSources} from '../src/ox-model.js';
import {signals} from '../src/recall-source.js';
import {practiceWeakness} from '../src/practice-learning.js';
import {coverage} from '../src/topic-model.js';
import {retestHistory} from '../src/retest-history.js';
import {gradeStamp} from '../src/next-memory.js';

const date='2026-09-01T11:00:00Z';
function paper(){
  const s=initial(),d={id:'d',subject:'행정학',hash:'hash',count:20,year:2025,exam:'국가직',grade:'9급',type:'기출문제지'};
  s.documents.push(d);
  s.questions.push({id:'d#1',doc:'d',number:1,status:'이해 완료',secondary:[]});
  const a={id:'demo',doc:d.id,date,solvedAt:date};
  s.sessions.push(a);
  const all=value=>Object.fromEntries(Array.from({length:d.count},(_,i)=>[i+1,value]));
  const {wrong,edits}=markAnswers(20,all(4),{...all({choice:0}),1:{choice:2}},all([1]),{scoreBlanks:true});
  saveGrade(s,d,a.id,wrong,{finish:true,edits});
  a.grading.priorStatus=[['d#1','이해 완료']];
  return s;
}
function mode(s,id,mode='off'){
  changeStudyModes(s,[{id,mode,revision:s.studyModes?.find(m=>m.id===id)?.revision}]);
}
test('one answer + 19 omissions stays a real zero until explicitly excluded, reversible without editing evidence',()=>{
  const s=paper(),a=s.sessions[0];
  assert.equal(gradeSummary(a).score,0);
  assert.equal(gradeSummary(a).wrong,20);
  assert.deepEqual(s.events.map(e=>e.q),['d#1']);
  assert.equal(performanceIndex(s).attempts.length,1);
  assert.equal(dailyPlan(s,s.documents).all.length,1);
  const stamp=gradeStamp(s),snapshot=structuredClone(s);
  mode(s,'paper:demo');
  assert.equal(studyRounds(s)[0].score,'0 / 20');
  assert.equal(performanceIndex(s).attempts.length,0);
  assert.equal(dailyPlan(s,s.documents).all.length,0);
  assert.notEqual(gradeStamp(s),stamp);
  assert.deepEqual(analysisArchive(s).events,[]);
  mode(s,'paper:demo','normal');
  assert.equal(gradeStamp(s),stamp);
  assert.deepEqual({...s,studyModes:snapshot.studyModes},{...snapshot,studyModes:snapshot.studyModes});
  assert.equal(dailyPlan(s,s.documents).all.length,1);
});
test('excluded automatic downgrade has no effect on the learning view, later explicit reviews prevail',()=>{
  const s=paper();
  mode(s,'paper:demo');
  assert.equal(analysisArchive(s).questions[0].status,'이해 완료');
  assert.equal(s.questions[0].status,'복습 필요');
  s.reviews.push({q:'d#1',outcome:'오답',date:'2099-01-01T01:01:00Z'});
  assert.equal(analysisArchive(s).questions[0].status,'복습 필요');
});
test('automatic OX and recall signals drop excluded mistakes but keep bookmarks and manual cards',()=>{
  const s=paper(),ref={doc:'d',hash:'hash',number:1,option:2},item={ref,answer:1};
  s.oxMarks=[{...ref,keep:true,updated:date}];
  assert.equal(oxSources(s,'행정학')[0].count,1);
  assert.equal(signals(s,'행정학')(item).priority,3);
  mode(s,'paper:demo');
  const [entry]=oxSources(s,'행정학');
  assert.equal(entry.count,0);assert.equal(entry.manual,true);
  assert.deepEqual(signals(s,'행정학')(item).labels,['책갈피']);
  mode(s,'paper:demo','normal');
  assert.equal(signals(s,'행정학')(item).priority,3);
});
test('excluded worksheet drops only its own source, automatic flags and reviews without reviving a finished daily sheet',()=>{
  const s=paper(),w={id:'w',refs:[{doc:'d',number:1},{doc:'d',number:2}],daily:true,created:date,attempts:[]};
  s.worksheets=[w];
  const a=markWorksheet(s,'w','demo','',[1],true,[2]);
  a.details={1:{choice:2}};
  const item={ref:{doc:'d',number:2,option:2,hash:'hash'},answer:1};
  assert.equal(signals(s,'행정학')(item).priority,1);
  assert.equal(oxSources(s,'행정학')[0].count,2);
  mode(s,'sheet:demo');
  assert.equal(analysisArchive(s).events.length,1);
  assert.equal(analysisArchive(s).sessions[0].id,'demo');
  assert.equal(analysisArchive(s).reviews.length,0);
  assert.equal(dailyPlan(s,s.documents).pending,undefined);
  assert.equal(dailyPlan(s,s.documents).held.size,0);
  assert.equal(signals(s,'행정학')(item).priority,0);
  assert.equal(oxSources(s,'행정학')[0].count,1);
});
test('raw coverage and repeated-error queries respect individual exclusions, no accidental same-document block',()=>{
  const s=paper(),docs=new Map(s.documents.map(d=>[d.id,d]));
  s.sessions.push({doc:'d',id:'r',solvedAt:'2026-09-04T01:00:00Z',grading:{confirmed:true,wrong:[1],total:20}});
  const check=()=>retestHistory(s,docs)('행정학',['2026-09-01','2026-09-05']);
  const counts=()=>coverage(s,{docs,catalog:[],themeMap:new Map()})[0];
  assert.equal(check().again.length,1);
  mode(s,'paper:demo');
  assert.equal(counts().tested,20);assert.equal(counts().wrong,0);
  assert.equal(check().again.length,0);
});
test('split language exercise generation keeps the opposite subject and maps original serials',()=>{
  const s=initial();
  for(const subject of ['국어','영어']){
    const practicePaper={series:'가상',round:1,subject,questions:Array.from({length:25},(_,i)=>({number:i+1,kind:'독해'}))};
    s.documents.push({id:subject,subject,count:25,practicePaper});
  }
  const refs=s.documents.flatMap(d=>d.practicePaper.questions.map(q=>({doc:d.id,number:q.number})));
  s.worksheets=[{id:'w',refs,numbering:'subjects-3-v1',attempts:[]}];
  markWorksheet(s,'w','k','',[1],true,[],undefined,undefined,'국어');
  markWorksheet(s,'w','e','',[26],true,[],undefined,undefined,'영어');
  const items=()=>practiceWeakness(s).flatMap(g=>g.items).map(r=>r.docId+'#'+r.number);
  assert.deepEqual(items(),['국어#1','영어#1']);
  mode(s,'sheet:k');
  assert.deepEqual(items(),['영어#1']);
  mode(s,'sheet:k','normal');
  assert.deepEqual(items(),['국어#1','영어#1']);
});
