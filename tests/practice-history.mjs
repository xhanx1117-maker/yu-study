import test from 'node:test';
import assert from 'node:assert/strict';
import {practiceHistory,observations} from '../src/practice-history.js';
import {stampPractice} from '../src/practice-trace.js';
import {confidenceRows} from '../src/answer-review.js';

function grade(id,time,choice,doubt=false){
  const doc={id:'test',subject:'행정법',hash:'a'.repeat(64),form:'가',count:1};
  const wrong=choice!==1;
  const attempt={id,doc:doc.id,solvedAt:time,grading:{confirmed:true,revision:id+'-g',wrong:wrong?[1]:[],total:1,
    details:{1:{state:wrong?'오답':'정답',choice,...(!wrong&&doubt?{uncertain:true}:{})}}}};
  const record={revision:id+'-p',attempt:id,grade:attempt.grading.revision,hash:doc.hash,page:0,number:0,count:1,
    marks:{1:{choice,doubt}},keys:{1:[1]},updated:time,parents:[],
    firstPicks:{v:1,owner:doc.id,subject:doc.subject,first:{1:choice},tracked:true}};
  stampPractice(record,[{doc,number:1}]);
  return {doc,attempt,record};
}
function setup(){
  const a=grade('a','2027-01-02T14:30:00Z',2),b=grade('b','2027-01-02T15:10:00Z',1);
  const archive={documents:[a.doc],sessions:[a.attempt,b.attempt],worksheets:[],questions:[],events:[],reviews:[]};
  a.archive=b.archive=archive;
  return {a,b,archive};
}
const compare=async(a,b)=>[...(await practiceHistory(a,async()=>b.record)).values()];
test('a correct guess recorded after the exam cannot confirm later recovery',async()=>{
  const {a,b,archive}=setup();
  const [{id}]=confidenceRows(b);
  archive.answerReflections=[{id,reason:'guess',sure:false}];
  assert.deepEqual(await compare(a,b),[]);
  assert.equal(b.record.marks[1].doubt,false);
  delete archive.answerReflections[0].reason;
  assert.deepEqual(await compare(a,b),['recovered']);
});
test('different Korean study days allow exact-source recovery but never imply independent mastery',async()=>{
  const {a,b}=setup();
  assert.deepEqual(await compare(a,b),['recovered']);
  b.attempt.solvedAt='2027-01-02T14:59:00Z';
  assert.deepEqual(await compare(a,b),[]);
  b.attempt.solvedAt='2027-01-02T15:00:00Z';
  b.attempt.grading.blindReview={v:1,grade:'b-g',rows:[{serial:1,retry:1,retryCorrect:true}]};
  b.attempt.grading.details[1]={state:'오답',choice:4};
  b.attempt.grading.wrong=[1];b.record.marks[1].choice=4;
  assert.deepEqual(await compare(a,b),['repeat']);
  assert.deepEqual(await compare(b,a),['repeat']);
});
test('missing trace, changed source, exposure, practice only, manual, corrected or uncertain are not clean',async()=>{
  for(const mutate of [
    b=>delete b.record.practiceTrace,
    b=>b.record.firstPicks.first[1]=null,
    b=>b.record.practiceTrace.sources[1][3]='나',
    b=>b.record.practiceTrace.sources[1][4]=2,
    b=>b.record.answerExposure={1:'reader'},
    b=>b.record.manual=[1],
    b=>b.record.keys[1]=[1,2],
    b=>b.attempt.grading.revision='other',
    b=>b.archive.studyModes=[{id:'paper:b',mode:'practice'}],
    b=>b.archive.studyModes=[{id:'paper:b',mode:'off'}],
    b=>{b.record.marks[1].doubt=true;b.attempt.grading.details[1].uncertain=true},
    b=>b.record.pace={v:1,seconds:1,items:{1:{seconds:1,quality:'focus',assisted:true,doubt:false}}}
  ]){
    const {a,b}=setup();mutate(b);
    assert.deepEqual(await compare(a,b),[],String(mutate));
  }
});
test('a later wrong answer cancels recovery and a changed retry cannot alter the original',async()=>{
  const {a,b,archive}=setup();
  const c=grade('c','2027-01-05T01:00:00Z',2,true);
  archive.sessions.push(c.attempt);
  const rows=await practiceHistory(a,async({attempt})=>attempt.id==='c'?c.record:b.record);
  assert.deepEqual([...rows.values()],['repeat']);
  c.attempt.grading.blindReview={grade:'c-g',v:1,rows:[{serial:1,doubt:true,correct:false,original:2,retry:1,retryCorrect:true}]};
  c.archive=archive;
  assert.equal(confidenceRows(c)[0].retryCorrect,true);
  c.attempt.grading.blindReview.rows[0].retry=4;
  assert.equal(confidenceRows(c)[0].retryCorrect,undefined);
  assert.equal(observations(c,new Map([['test',c.doc]]))[0].correct,false);
});
