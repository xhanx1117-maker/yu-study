import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,validate} from '../src/model.js';
import {saveGrade,gradeSummary,uncertainNumbers} from '../src/paper-grading.js';
import {takeChanges} from '../src/study-events.js';

function fixture(){
  const s=initial(),doc={id:'paper',hash:'a'.repeat(64),count:20},a={doc:doc.id,id:'first'};
  s.documents.push(doc);s.sessions.push(a,{doc:doc.id,id:'next'});
  return {s,doc,a};
}
test('uncertain correct answers earn credit and create neither false questions nor wrong events',()=>{
  const {s,doc,a}=fixture();
  const flags=new Set([3,4,5]);
  saveGrade(s,doc,a.id,[7],{uncertain:flags});
  assert.equal(gradeSummary(a),null);
  assert.deepEqual(uncertainNumbers(a),flags);
  const marks=saveGrade(s,doc,a.id,[7],{finish:true,uncertain:flags});
  assert.deepEqual(gradeSummary(a),{total:20,correct:19,wrong:1,score:95});
  assert.deepEqual(s.events.map(e=>e.number),[7]);
  assert.deepEqual(s.questions.map(q=>q.number),[7]);
  assert.equal(takeChanges(s).length,2);
  assert.equal(saveGrade(s,doc,a.id,[7],{finish:true,uncertain:flags}).revision,marks.revision);
  assert.deepEqual(takeChanges(s),[]);
  assert.deepEqual(uncertainNumbers(validate(JSON.parse(JSON.stringify(s))).sessions[0]),flags);
  saveGrade(s,doc,'next',[],{finish:true});
  assert.deepEqual([...uncertainNumbers(s.sessions[1])],[]);
  assert.deepEqual(uncertainNumbers(a),flags);
});
test('grid corrections and single-answer edits preserve choices and notes without double counting',()=>{
  const {s,doc,a}=fixture();
  const mark={state:'오답',reason:'시간 부족',choice:3,note:'주체 확인'};
  saveGrade(s,doc,a.id,[],{edits:{2:mark},finish:true});
  saveGrade(s,doc,a.id,[],{uncertain:[2],finish:true});
  assert.equal(s.events.length,0);
  assert.equal(gradeSummary(a).score,100);
  assert.deepEqual(a.grading.details[2],{...mark,state:'정답',uncertain:true});
  saveGrade(s,doc,a.id,[],{uncertain:[]});
  assert.deepEqual(a.grading.details[2],{...mark,state:'정답'});
  assert.equal(gradeSummary(a).score,100);
  saveGrade(s,doc,a.id,[2],{edits:{2:{...mark,state:'정답',uncertain:true}},finish:true});
  assert.deepEqual([...uncertainNumbers(a)],[2]);
  saveGrade(s,doc,a.id,[2],{finish:true});
  assert.deepEqual(a.grading.details[2],mark);
  assert.deepEqual([...uncertainNumbers(a)],[]);
  assert.equal(s.events.length,1);
  saveGrade(s,doc,a.id,[2],{uncertain:[2],finish:true});
  assert.deepEqual([...uncertainNumbers(a)],[]);
  assert.equal(gradeSummary(a).score,95);
});
test('stale or invalid △ changes cannot alter an already-graded session',()=>{
  const {s,doc,a}=fixture();
  saveGrade(s,doc,a.id,[],{uncertain:[1],finish:true});
  const before=structuredClone(s);
  for(const n of [0,21,1.5,'1'])assert.throws(()=>saveGrade(s,doc,a.id,[2],{uncertain:[n]}),/번호/);
  assert.throws(()=>saveGrade(s,doc,a.id,[],{uncertain:[],expected:'old'}),/다른 창/);
  assert.deepEqual(s,before);
  assert.deepEqual([...uncertainNumbers({grading:{wrong:[3],total:20}})],[]);
});

test('clearing one wrong while saving a different reason does not add a hidden ungraded mark',()=>{
  const {s,doc,a}=fixture(),mark={reason:'시간 부족',note:'',choice:0,state:'오답'};
  saveGrade(s,doc,a.id,[1],{finish:true,edits:{1:mark}});
  saveGrade(s,doc,a.id,[2],{edits:{2:mark}});
  saveGrade(s,doc,a.id,[2],{finish:true});
  assert.equal(a.grading.details[1].state,'정답');
  assert.equal(gradeSummary(a).score,95);
  assert.throws(()=>saveGrade(s,doc,a.id,[2],{finish:true,edits:{3:{...mark,state:'미풀이'}}}),/3번/);
});
