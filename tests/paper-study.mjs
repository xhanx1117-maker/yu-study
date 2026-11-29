import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {studyStats} from '../src/exam-catalog.js';
import {saveGrade,gradeSummary} from '../src/paper-grading.js';
import {reviewQueue,weakThemes} from '../src/review-plan.js';
import {archiveHashes,checkCatalog,checkQuestions,mergeCatalog} from '../src/official-model.js';

function setup(){
  const s=initial(),doc={id:'d',count:25,subject:'행정학'};
  s.documents.push(doc);s.sessions.push({id:'d1',doc:'d'});return {s,doc,a:s.sessions[0]};
}
test('wrong-only saves never mark the remaining questions correct or complete the session',()=>{
  const {s,doc,a}=setup();
  saveGrade(s,doc,a.id,[3,17]);saveGrade(s,doc,a.id,[3,17]);
  assert.equal(s.events.length,2);assert.equal(studyStats(s).get('d').solved.size,0);
  assert.equal(gradeSummary(a),null);assert.equal(a.solvedAt,undefined);
  saveGrade(s,doc,a.id,[3,17],{finish:true});
  assert.deepEqual(gradeSummary(a),{total:25,correct:23,wrong:2,score:92});
  assert.equal(studyStats(s).get('d').solved.size,1);
  assert.throws(()=>saveGrade(s,doc,a.id,[],{expected:'stale'}),/다른 창/);
  s.sessions.push({id:'d2',doc:'d'});saveGrade(s,doc,'d2',[17]);
  assert.equal(s.events.length,3);assert.equal(gradeSummary(a).correct,23);
});
test('explicit blanks and ungraded items block final scores and manual details survive repeated grading',()=>{
  const {s,doc,a}=setup();
  const mark={state:'미풀이',reason:'시간 부족',choice:0,note:'다시 확인'};
  saveGrade(s,doc,a.id,[],{edits:{7:mark}});
  assert.throws(()=>saveGrade(s,doc,a.id,[],{finish:true}),/먼저 채점/);
  saveGrade(s,doc,a.id,[],{edits:{7:{...mark,state:'정답',choice:2}},finish:true});
  assert.equal(gradeSummary(a).score,100);assert.equal(a.grading.details[7].note,'다시 확인');
  assert.throws(()=>saveGrade(s,doc,a.id,[26]),/범위/);
});
test('review intervals follow dated paper results; weak evidence remains subject-specific',()=>{
  const row={id:'d#3',doc:{subject:'행정법'},question:{status:'미복습'},events:[{date:'2026-11-26T15:00:00Z'}],count:1,latest:'2026-11-26T15:00:00Z',linked:[]};
  assert.equal(reviewQueue([row],[],'2026-11-29')[0].due,'2026-11-28');
  assert.equal(reviewQueue([row],[{q:row.id,date:'2026-11-29T03:00:00Z',outcome:'정답'}],'2026-11-29')[0].due,'2026-12-02');
  assert.equal(weakThemes([row,{...row,id:'e#3',doc:{subject:'행정학'}}],'2026-11-29').length,2);
});
test('official IDs are scoped to the exact form and backups retain shared assets once',()=>{
  const id='PRB-0000000000000001',h='b'.repeat(64),paper={id,examId:'EXM-2026-01',year:'2026',subject:'영어',
    subjectCode:'0',subjectName:'영어',title:'가상',exam:'시험',sourceExam:'시험',form:'가',count:1,available:1,contentHash:'a'.repeat(64),pdfHash:h,answerHash:''};
  const q={id:id+'-Q1',number:1,parts:Array(8).fill(''),group:'',answer:'2',source:'사이트',status:'공개 정답',warnings:[]};
  assert.equal(checkCatalog([paper]).length,1);assert.equal(checkQuestions(paper,[q]).length,1);
  assert.throws(()=>checkQuestions(paper,[{...q,id:'other-Q1'}]));
  assert.throws(()=>mergeCatalog([paper],[{...paper,form:'나'}]));
  assert.deepEqual(archiveHashes({documents:[{hash:h}],officialPapers:[paper]}),[h,paper.contentHash]);
});
