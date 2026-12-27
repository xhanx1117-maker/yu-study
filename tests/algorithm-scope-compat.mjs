import test from 'node:test';
import assert from 'node:assert/strict';
import * as lib from 'ts-fsrs';
import {initial} from '../src/model.js';
import {classifyExam} from '../src/exam-catalog.js';
import {examSittings} from '../src/exam-sittings.js';
import {resourceIndex} from '../src/study-resources.js';
import {saveGrade} from '../src/paper-grading.js';
import {recommendationData} from '../src/recommendation-focus.js';
import {nextPapers} from '../src/next-paper.js';
import {revisitPool} from '../src/next-revisit.js';
import {recommendedOrder,revisitCard} from '../src/next-revisit-ui.js';

const name='2023_지방직9급_행정법총론_B형_문제.pdf';
const now=new Date('2026-11-15T03:00:00Z');
function sample(fields={}){
  const s=initial();
  s.documents.push({id:'source',hash:'sample',...classifyExam(name),...fields});
  return s;
}
function grade(s,count=5,days=13){
  const d=s.documents[0],date=new Date(+now-days*86400000).toISOString();
  const a={id:'graded',doc:d.id,date,solvedAt:date};
  const wrong=Array.from({length:count},(_,i)=>i+1);
  s.sessions.push(a);
  saveGrade(s,d,a.id,wrong,{finish:true,edits:Object.fromEntries(wrong.map(n=>[n,{state:'오답',choice:3,reason:'',note:''}]))});
  a.solvedAt=a.grading.updated=date;
  for(const e of s.events)e.date=date;
  return a;
}
function view(s,expanded=false,subject=s.documents[0].subject){
  const papers=s.documents,index=resourceIndex(s),files=new Set(papers.map(d=>d.hash));
  const plan=recommendationData(s,index)(subject,now),args={now,expanded,plan};
  const rows=nextPapers(s,{subject},papers,files,index,{...args,mode:'auto'});
  const pool=revisitPool({archive:s,papers,files,index,subject,lib,...args});
  const [pick]=recommendedOrder(pool,rows,new Set());
  const card=pick?.type?revisitCard(pick,subject,index,plan.pace):'';
  return {rows,pool,pick,card,counts:[rows.length,pool.due.length,pool.retakes.length]};
}

test('only a complete restored all-omitted round loses its review evidence, preserving the grade',()=>{
  for(const [kind,expected] of [['blank',[0,0,0]],['mixed',[0,1,1]],['wrong',[0,20,1]],['paper',[0,20,1]],['unclear',[0,20,1]]]){
    const s=sample(),g=grade(s,20).grading;
    if(kind==='paper')g.details={};
    else if(kind!=='wrong')for(const n of g.wrong){
      if(kind==='mixed'&&n===1)continue;
      g.details[n]={state:'오답',choice:0,note:'미응답',reason:''};
    }
    if(kind==='unclear')delete g.details[1];
    const saved=structuredClone(s);
    for(const expanded of [false,true])assert.deepEqual(view(s,expanded).counts,expected,kind);
    assert.deepEqual(s,saved);assert.equal(g.wrong.length,20);
  }
});

test('only a verified original filename prefix bounds earlier grade evidence, including the exact day',()=>{
  for(const [prefix,days,held,label='행정법'] of [['261102',14,true],['20261102',14,true],['261102',13,false],
    ['20261102',12,false],['사본_261102',14,false],['261132',14,false],['261102',14,false,'영어']]){
    const s=sample({filename:prefix+'_지방직9급_'+label+'.pdf',year:'2026',title:'지방직 9급 행정법'});
    grade(s,20,days);
    const before=structuredClone(s);
    for(const expanded of [false,true])assert.deepEqual(view(s,expanded).counts,held?[0,0,0]:[0,20,1],prefix);
    assert.deepEqual(s,before);
  }
});

test('a normal classified year preserves graded review and retake without qualifying a new original',()=>{
  for(const expanded of [false,true]){
    const s=sample(),d=s.documents[0];
    assert.equal(d.year,'2023');assert.equal(d.heldYear,undefined);assert.ok(!d.date&&!d.examDate);
    assert.deepEqual(view(s,expanded).counts,[0,0,0]);
    grade(s);
    const before=structuredClone(s),{counts,pool}=view(s,expanded);
    assert.equal(pool.history.length,20);
    assert.deepEqual(counts,[0,20,1]);
    assert.equal(pool.retakes[0].previous,75);
    assert.deepEqual(s,before);
  }
});
test('year-only English positive controls return the original seven-item memory card in the allowed scope',()=>{
  for(const [exam,expanded,allowed] of [['국가직 9급',false,true],['군무원 9급',true,true],
    ['군무원 9급',false,false],['경찰 9급',false,false],['경찰 9급',true,false],['변호사시험',true,false]]){
    const s=initial();
    s.documents.push({id:'source',hash:'test',subject:'영어',year:'2025',exam,form:'가',type:'문제지',
      title:'2025 '+exam+' 영어',filename:exam+' 영어.pdf',count:7});
    grade(s,7,10);
    const {counts,pool,card,pick}=view(s,expanded);
    assert.equal(pool.history.length,7);
    assert.deepEqual(counts,[0,allowed?7:0,0],exam);
    if(!allowed){assert.equal(pick,undefined);continue}
    assert.equal(pick.type,'review');assert.equal(pick.misses,7);
    assert.deepEqual(pick.refs.map(r=>r.number).sort(),[1,2,3,4,5,6,7]);
    assert.match(card,/7문항 풀기 · 약 10분/);
  }
});
test('unconfirmed, excluded, ungraded and future attempts cannot unlock a listed year',()=>{
  for(const mode of ['partial','off','manual','future','before','skipped','subject']){
    const s=sample(),d=s.documents[0],a=grade(s);
    if(mode==='partial')a.grading.confirmed=false;
    if(mode==='off')s.studyModes=[{id:'paper:graded',mode:'off'}];
    if(mode==='manual')delete a.grading;
    if(mode==='future')a.solvedAt=a.grading.updated='2026-12-01T03:00:00Z';
    if(mode==='before')a.solvedAt=a.grading.updated='2022-11-02T03:00:00Z';
    if(mode==='skipped'){
      const {sitting}=examSittings(s,d.subject,[d],()=>null);
      s.nextPaperPreferences=[{subject:d.subject,keys:sitting(d).keys,mode:'skip'}];
    }
    assert.deepEqual(view(s,true,mode==='subject'?'영어':d.subject).counts,[0,0,0],mode);
  }
});
test('a lone display year is insufficient when missing, ambiguous, outside bounds or contradicted',()=>{
  for(const fields of [{year:''},{year:undefined},{year:'2023/2024'},{heldYearConflict:true},
    {year:'2014',title:'2014 국가직',filename:''},{year:'2027',title:'2027 국가직',filename:''},
    {recruitmentYear:'2023'},{title:'2023년도 채용'},{title:'개정 2024 지방직 9급'},
    {reviewReasons:['시행연도 확인 필요']},{examDate:'2023-02-30'},{originalYear:'2022'},
    {date:'2026-12-01'},{heldYear:'2024'},{grade:'7급',exam:'지방직 7급',title:'2023 지방직 7급',filename:''}]){
    const s=sample(fields);grade(s);
    for(const expanded of [false,true])assert.deepEqual(view(s,expanded).counts,[0,0,0],JSON.stringify(fields));
  }
});
test('an ungraded year-only source cannot enter as a fresh paper or a borrowed transfer problem',()=>{
  const s=sample({year:2023}),d=s.documents[0];
  s.books=[{id:'bk',subject:d.subject,title:'가상',themes:[{id:'t',number:1,title:'행정규칙'}]}];
  const other={...d,...classifyExam('2022_국가직9급_행정법총론_A형_문제.pdf'),id:'other',hash:'another'};
  s.documents.push(other);
  grade(s);
  Object.assign(s.questions.find(q=>q.doc===d.id&&q.number===1),{theme:'t',concept:'재량준칙'});
  s.questions.push({id:'other#6',doc:'other',number:6,theme:'t',concept:'재량준칙',secondary:[],status:'미복습'});
  const {counts,pick}=view(s);
  assert.deepEqual(counts,[0,20,1]);
  assert.equal(pick.type,'review');
  assert.equal(pick.transfer,0);assert.ok(pick.refs.every(r=>r.doc===d.id));
  assert.deepEqual(view(s,true,'영어').counts,[0,0,0]);
});
test('only the eligible graded attempt survives, without treating a later visit as a new retake',()=>{
  const s=sample(),a=grade(s);
  const date='2026-11-03T03:00:00Z';
  s.sessions.push({id:'manual',doc:'source',date,solvedAt:date});
  assert.deepEqual(view(s).counts,[0,20,0]);
  s.studyModes=[{id:'paper:manual',mode:'off'}];
  assert.deepEqual(view(s).counts,[0,20,1]);
  s.studyModes=[{id:'paper:'+a.id,mode:'off'}];
  assert.deepEqual(view(s).counts,[0,0,0]);
});
test('conflicting evidence from a hidden copy of the same PDF stays blocked in either order',()=>{
  for(const extra of [{year:'2022'},{heldYearConflict:true},{date:'2027-01-01'},{heldYear:'2022'}]){
    const s=sample();grade(s);
    s.documents.push({...s.documents[0],id:'copy',libraryHidden:true,...extra});
    for(let i=0;i<2;i++){
      assert.deepEqual(view(s,true).counts,[0,0,0]);
      s.documents.reverse();
    }
  }
});
