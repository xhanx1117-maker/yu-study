import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,validate} from '../src/model.js';
import {examList,packExams} from '../src/exam-list.js';
import {nextGoalDay} from '../src/next-memory.js';

const exams=Array.from({length:10},(_,i)=>({name:'가상 시험 '+(i+1),day:'2027-03-'+(28-i)}));
test('the two original goal fields are preserved and new goals travel in display order',()=>{
  const [a,b]=exams;
  assert.deepEqual(packExams([a,b]),{...a,secondary:b});
  assert.deepEqual(examList(null),[]);
  assert.equal(packExams([{},{}]),null);
  const targetExam=packExams(exams,3),archive=JSON.parse(JSON.stringify({...initial(),targetExam}));
  validate(archive);
  assert.deepEqual(examList(archive.targetExam).map(({name})=>name),
    [exams[3],...exams.slice(0,3),...exams.slice(4)].map(({name})=>name));
  assert.equal(nextGoalDay(archive,'2027-03-01'),exams[9].day);
  assert.equal(nextGoalDay(archive,'2027-03-21'),'2027-03-21');
  assert.equal(nextGoalDay(archive,'2027-03-29'),'');
  assert.equal(packExams(examList(archive.targetExam).slice(0,2)).additional,undefined);
});
test('goal limits and calendar dates are checked both on edit and restore',()=>{
  assert.throws(()=>packExams([...exams,exams[0]]),/10개/);
  assert.throws(()=>packExams([{name:'시험',day:'2027-02-29'}]),/날짜/);
  assert.throws(()=>packExams([{day:'2028-02-29'}]),/이름/);
  const targetExam=packExams(exams);
  targetExam.additional.push(exams[0]);
  assert.throws(()=>validate({...initial(),targetExam}),/10개/);
  targetExam.additional.pop();
  targetExam.additional[7].day='2027-13-01';
  assert.throws(()=>validate({...initial(),targetExam}),/날짜/);
});
