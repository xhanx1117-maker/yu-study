import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {markAnswers,resultMarks} from '../src/ink-grade.js';
import {saveGrade,gradeSummary} from '../src/paper-grading.js';
import {markWorksheet} from '../src/worksheet-model.js';
import {subjectStatus} from '../src/subject-grading.js';
import {historyCounts,diagnosisIndex} from '../src/diagnosis-model.js';
import {resourceIndex} from '../src/study-resources.js';
import {notebookIndex} from '../src/notebook-model.js';
import {recommendationData} from '../src/recommendation-focus.js';
import {revisitPool,chooseRevisit} from '../src/next-revisit.js';

const day=n=>new Date(Date.UTC(2026,10,n,3)),time=n=>day(n).toISOString();
const ref=(number,doc='e')=>({doc,number});
function sample(){
  const s=initial();s.worksheets=[];
  s.documents=['영어','국어'].map((subject,i)=>({id:i?'k':'e',hash:'fake'+i,count:20,subject,
    type:'기출문제지',year:'2025',heldYear:2025,exam:'국가직',grade:'9급',title:'2025 국가직 9급 '+subject}));
  return s;
}
function paper(s,blanks=[2]){
  const d=s.documents[0],id='round',a={doc:d.id,id,date:time(1),solvedAt:time(1)};
  s.sessions.push(a);
  const sizes={},marks={},keys={};
  for(let n=1;n<=d.count;n++){
    keys[n]=[1];sizes[n]=4;
    if(!blanks.includes(n))marks[n]={choice:n===1?2:1};
  }
  const {wrong,edits}=markAnswers(d.count,sizes,marks,keys,{scoreBlanks:true});
  saveGrade(s,d,id,wrong,{edits,finish:true});
  return a;
}
function sheet(s,refs,origin='next'){
  const w={id:'sheet'+s.worksheets.length,practiceOrigin:origin,refs,attempts:[]};
  s.worksheets.push(w);return w;
}
// A pre-fix archive includes an error event even for the blank. Keep
// testing old records now that saveGrade no longer emits that event.
function priorArchive(s){
  const a=paper(s);
  s.questions.push({id:'e#2',doc:'e',number:2,theme:null,secondary:[],status:'미복습'});
  s.events.push({id:a.id+'#2',q:'e#2',session:a.id,number:2,date:a.solvedAt});
  return a;
}
function submit(s,w,id,wrong,blank=[],subject){
  const a=markWorksheet(s,w.id,id,'',wrong,true,[],undefined,undefined,subject);
  a.confirmedAt=a.updated=time(1);
  a.board=true;a.boardPicks={};
  w.refs.forEach(({doc},i)=>{
    if(subject&&s.documents.find(d=>d.id===doc).subject!==subject)return;
    const n=i+1,b=blank.includes(n);
    a.boardPicks[n]={choice:b?0:wrong.includes(n)?2:1,doubt:false,keys:[1],...(b?{omitted:true}:{})};
  });
  for(const r of [...s.events,...s.reviews])if(r.session?.startsWith(id+'/source-')||r.worksheetAttempt===id)r.date=time(1);
  return a;
}
function inspect(s,subject='영어',n=2){
  const before=structuredClone(s),index=resourceIndex(s),now=day(n);
  const book=notebookIndex(s,{resources:index}),result=diagnosisIndex(s,book,index).select(subject,'','2026-12-31');
  const plan=recommendationData(s,index)(subject,now);
  const pool=revisitPool({archive:s,papers:s.documents,subject,plan,index,now,files:new Set(s.documents.map(d=>d.hash))});
  const due=pool.due.map(r=>r.latest.number).sort((a,b)=>a-b);
  const history=historyCounts(s,book.docs,index)(subject,'','2026-12-31');
  const selected=chooseRevisit(pool,[]).item;
  assert.deepEqual(s,before);
  return {result,pool,due,history,selected,plan};
}
test('explicit iPad blanks keep the score, history and retry mark, without concept misses',()=>{
  const s=sample(),a=priorArchive(s);
  const {result,pool,due,history,selected,plan}=inspect(s);
  assert.deepEqual(gradeSummary(a),{total:20,correct:18,wrong:2,score:90});
  assert.equal(resultMarks({},a.grading)[2].omitted,true);
  assert.deepEqual(history.total,{tested:20,correct:18,wrong:2});
  assert.deepEqual([result.total.tested,result.total.correct,result.total.wrong],[19,18,1]);
  assert.deepEqual([...plan.active.keys()],['e#1']);
  assert.deepEqual([pool.turns[0].count,pool.turns[0].misses],[19,1]);
  assert.deepEqual(due,[1]);assert.deepEqual(selected.refs,[ref(1)]);
  assert.equal(result.audit.counts.matched,1);
});
test('paper errors, zero choices, notes and incomplete old detail rows are not proof of omission',()=>{
  const s=sample(),a=priorArchive(s),g=a.grading;
  const original=structuredClone(g.details);
  for(const details of [{},{2:{state:'오답',choice:0,note:'미응답'}},
    {...original,2:{state:'오답',choice:0,note:''}},
    {...original,2:{state:'오답',choice:3,note:'미응답'}},
    {...original,2:{state:'오답',choice:0,note:'미응답',reason:'기타'}}]){
    g.details=details;
    assert.deepEqual(inspect(s).due,[1,2]);
  }
  g.confirmed=false;g.details=original;
  assert.equal(inspect(s).result.total.wrong,2);
});
test('retake intervals use observed difficulty, previous score still includes all blanks',()=>{
  const s=sample();paper(s,[2,3,4,5]);
  assert.equal(inspect(s,'영어',12).pool.retakes.length,0);
  const [retry]=inspect(s,'영어',23).pool.retakes;
  assert.equal(retry.previous,75);assert.equal(retry.gap,21);
});
for(const origin of ['next','theme'])test(origin+' uses printed serials, protects real errors and obeys regrading',()=>{
  const s=sample(),w=sheet(s,[ref(2),ref(1),ref(3)],origin);
  const a=submit(s,w,'w',[1,2],[2]);
  assert.deepEqual(inspect(s).due,[2]);
  assert.deepEqual(a.wrong,[1,2]);
  assert.equal(s.reviews.filter(r=>r.outcome==='오답').length,2);
  markWorksheet(s,w.id,a.id,a.revision,[1,2,3],true);
  assert.equal(a.boardPicks,undefined);
  assert.equal(inspect(s).result.total.wrong,3);
});
test('legacy topic picks apply only to their own attempt and never override a manual error',()=>{
  const s=sample(),w=sheet(s,[ref(2),ref(1)]);
  const a=submit(s,w,'legacy',[1,2],[1]);
  w.topicPicks={attempt:a.id,rows:Object.values(a.boardPicks)};delete a.boardPicks;delete a.board;
  assert.deepEqual(inspect(s).due,[1]);
  w.topicPicks.attempt='other';assert.deepEqual(inspect(s).due,[1,2]);
  w.topicPicks.attempt=a.id;w.topicPicks.rows[0].manual=true;assert.deepEqual(inspect(s).due,[1,2]);
});
test('repeated positions suppress only blank observations, never a real error on another copy',()=>{
  for(const blank of [[1],[2],[1,2]]){
    const s=sample(),w=sheet(s,[ref(3),{...ref(3),occurrence:'two'},ref(1)]);
    submit(s,w,'mixed',[1,2],blank);
    const {due,result}=inspect(s);
    assert.deepEqual(due,blank.length===2?[]:[3]);
    assert.equal(result.total.wrong,blank.length===2?0:1);
    assert.equal(result.total.tested,3-blank.length);
  }
});
test('paired English omissions use global serials and do not change the Korean grade',()=>{
  const s=sample(),w=sheet(s,['k','e'].flatMap(doc=>Array.from({length:10},(_,i)=>ref(i+1,doc))));
  w.numbering='subjects-3-v1';
  submit(s,w,'kor',[2],[],'국어');submit(s,w,'eng',[11,12],[12],'영어');
  assert.deepEqual([subjectStatus(w,'국어'),subjectStatus(w,'영어')],['90점','80점']);
  assert.deepEqual(inspect(s,'국어').due,[2]);assert.deepEqual(inspect(s).due,[1]);
  s.studyModes=[{id:'sheet:eng',mode:'off'}];
  assert.equal(inspect(s).result.total.tested,0);assert.deepEqual(inspect(s,'국어').due,[2]);
});
test('a separate omissions run adds only the real outcome even on the same day',()=>{
  for(const missed of [false,true]){
    const s=sample(),parent=paper(s),child=sheet(s,[ref(2)],'omissions');
    submit(s,child,'retry',missed?[1]:[]);
    const {result,pool,due}=inspect(s);
    const item=pool.history.find(r=>r.latest.number===2);
    assert.deepEqual(due,missed?[1,2]:[1]);
    assert.equal(item.failures,Number(missed));assert.equal(item.latest.fresh,false);
    assert.equal(result.total.repeated.size,0);assert.equal(result.total.tested,20);
    assert.equal(gradeSummary(parent).score,90);assert.equal(resultMarks({},parent.grading)[2].omitted,true);
  }
});
