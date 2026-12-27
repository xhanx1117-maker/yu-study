import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {gradeSummary,saveGrade} from '../src/paper-grading.js';
import {markAnswers,resultMarks} from '../src/ink-grade.js';
import {subjectStatus} from '../src/subject-grading.js';
import {markWorksheet} from '../src/worksheet-model.js';
import {notebookIndex} from '../src/notebook-model.js';
import {takeChanges} from '../src/study-events.js';
import {diagnosisIndex} from '../src/diagnosis-model.js';

const date='2026-11-02T02:00:00Z';
function sample(pair=false){
  const s=initial();
  for(const id of pair?['k','e']:['e']){
    const subject=id==='e'?'영어':'국어',count=pair?10:3;
    s.documents.push({id,count,subject,exam:'국가직',year:2025,grade:'9급',type:'기출문제지'});
    for(let n=1;n<=count;n++)s.questions.push({id:id+'#'+n,doc:id,number:n,secondary:[],status:'이해 완료'});
  }
  const refs=s.questions.map(({doc,number})=>({doc,number}));
  s.worksheets=[{id:'w',refs,attempts:[],...(pair?{numbering:'subjects-3-v1'}:{})}];
  return s;
}
function original(s,id='o',answers=[2,0,1]){
  const a={id,doc:'e',date,solvedAt:date};s.sessions.push(a);
  const marks=Object.fromEntries(answers.map((choice,i)=>[i+1,{choice}]));
  const {wrong,edits}=markAnswers(3,{1:4,2:4,3:4},marks,{1:[1],2:[1],3:[1]},{scoreBlanks:true});
  saveGrade(s,s.documents[0],id,wrong,{finish:true,edits});
  return a;
}
function board(s,id='b',answers=[2,0,1],subject){
  const offset=subject==='영어'?10:0;
  const picks=Object.fromEntries(answers.map((choice,i)=>[i+1+offset,
    {choice,keys:[1],doubt:false,...(choice===0?{omitted:true}:{})}]));
  const wrong=answers.flatMap((v,i)=>v===1?[]:[i+1+offset]);
  const a=markWorksheet(s,'w',id,'',wrong,true,[],undefined,undefined,subject,picks);
  a.board=true;a.boardPicks=picks;
  return a;
}
const history=s=>notebookIndex(s).rows.map(r=>[r.id,r.count]);
for(const submit of [original,board]){
  test(submit.name+' ②, blank, ① scores 1/3 and propagates only one genuine miss',()=>{
    const s=sample(),a=submit(s);
    const g=a.grading||a;
    assert.deepEqual(g.wrong,[1,2]);
    if(a.grading){
      assert.equal(gradeSummary(a).score,33.3);
      assert.equal(resultMarks({},g)[2].omitted,true);
    }else assert.equal(a.boardPicks[2].omitted,true);
    assert.deepEqual(s.events.map(e=>e.number),[1]);
    assert.deepEqual(takeChanges(s).flatMap(o=>o.event?[o.event.number]:[]),[1]);
    assert.deepEqual(history(s),[['e#1',1]]);
    assert.deepEqual(s.questions.map(q=>q.status),['복습 필요','이해 완료','이해 완료']);
    assert.ok(!s.reviews.some(r=>r.q==='e#2'));
    assert.equal(diagnosisIndex(s,notebookIndex(s)).select('영어','','2099-12-31').total.wrong,1);
  });
  test(submit.name+' keeps a prior genuine miss and protects a mastered question across rounds',()=>{
    const s=sample();original(s,'real',[1,2,1]);
    s.questions[1].status='숙지 완료';
    const prior=structuredClone(s.events);
    submit(s,'next',[1,0,1]);
    assert.deepEqual(s.events,prior);assert.equal(s.questions[1].status,'숙지 완료');
    assert.deepEqual(history(s),[['e#2',1]]);
    assert.ok(!s.reviews.some(r=>r.q==='e#2'));
    submit(s,'retry',[1,3,1]);
    assert.deepEqual(history(s),[['e#2',2]]);assert.equal(s.questions[1].status,'복습 필요');
  });
  test(submit.name+' hides only the legacy blank event, without migrating the archive',()=>{
    const s=sample(),a=submit(s,'old',[1,0,1]);
    const session=a.grading?a.id:a.id+'/source-0';
    s.events=[{id:session+'#2',session,q:'e#2',number:2,date}];
    const raw=structuredClone(s);
    assert.deepEqual(history(s),[]);assert.deepEqual(s,raw);
    original(s,'later',[1,2,1]);
    const copy=structuredClone(s);
    assert.deepEqual(history(s),[['e#2',1]]);assert.deepEqual(s,copy);
    assert.equal(s.events.length,2);
  });
}
test('manual paper and manual worksheet errors need no selection or clock',()=>{
  const s=sample();s.sessions.push({id:'m',doc:'e',date});
  saveGrade(s,s.documents[0],'m',[1,2],{finish:true,edits:{2:{state:'오답',choice:0,reason:'',note:''}}});
  markWorksheet(s,'w','print','',[1],true);
  assert.deepEqual(history(s),[['e#1',2],['e#2',1]]);
  assert.deepEqual(gradeSummary(s.sessions[0]),{total:3,correct:1,wrong:2,score:33.3});
});
test('a selection correcting a blank is a genuine miss, resaving it is idempotent',()=>{
  const s=sample(),a=original(s);
  for(let i=0;i<2;i++)saveGrade(s,s.documents[0],a.id,[1,2],{finish:true,edits:{2:{choice:2,reason:'',note:'',state:'오답'}}});
  assert.deepEqual(history(s),[['e#1',1],['e#2',1]]);
  assert.equal(s.questions[1].status,'복습 필요');
});
test('editing only the duration of an already graded paper cannot recreate a blank error',()=>{
  const s=sample(),a=original(s);
  saveGrade(s,s.documents[0],a.id,[1,2],{minutes:12,expected:a.grading.revision});
  assert.equal(gradeSummary(a).score,33.3);
  assert.deepEqual(s.events.map(r=>r.number),[1]);
  assert.equal(s.questions[1].status,'이해 완료');
  assert.equal(resultMarks({},a.grading)[2].omitted,true);
});
test('a repeated source with a blank plus a true error has one event in either order',()=>{
  for(const answers of [[0,2,1],[2,0,1],[0,0,1],[0,1,1]]){
    const s=sample();s.worksheets[0].refs[1]={doc:'e',number:1,occurrence:'copy'};
    board(s,'w1',answers);
    const wrong=answers.includes(2);
    assert.deepEqual(history(s),wrong?[['e#1',1]]:[]);
    assert.equal(s.reviews.filter(r=>r.q==='e#1'&&r.outcome==='오답').length,Number(wrong));
  }
});
test('global worksheet positions keep English blanks separate from Korean errors',()=>{
  const s=sample(true),w=s.worksheets[0];
  const k=board(s,'k1',[1,2,...Array(8).fill(1)],'국어'),saved=structuredClone(k);
  const e=board(s,'e1',[2,0,...Array(8).fill(1)],'영어');
  assert.deepEqual(k,saved);assert.deepEqual(e.wrong,[11,12]);
  assert.deepEqual(['국어','영어'].map(t=>subjectStatus(w,t)),['90점','80점']);
  assert.deepEqual(history(s),[['k#2',1],['e#1',1]]);
  assert.equal(s.questions.find(q=>q.id==='e#2').status,'이해 완료');
});
