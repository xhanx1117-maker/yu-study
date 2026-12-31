import test from 'node:test';
import assert from 'node:assert/strict';
import {blindKey,beginBlind,blindFront,editBlind,prepareBlindGrade} from '../src/blind-attempt.js';

const clock={at:Date.now(),elapsedMs:319000};
const make=()=>({kind:'sheet',owner:'w',attempt:'a',subject:'영어',hash:'a'.repeat(64),evidence:'proof1',
  gradeRevision:'',pageRevision:'r1',graded:false,settled:true,
  rows:[4,0,2,1,1].map((choice,i)=>({serial:i+21,doc:'eng',subject:'영어',sourceHash:'b'.repeat(64),
    form:'B',number:i+4,occurrence:1,doubt:i===0||i===1||i===3||i===4,exposed:i===3,assisted:false,
    choice,size:i===1?5:4,explanation:'not visible',answer:3,marks:[1,2]}))});
const keys={1:[3],2:[5],3:[2],4:[1],5:[1,3]};
test('blind answers stay separate from the timed original, even across resume and explicit clear',()=>{
  const d=make(),s=beginBlind(d,d,clock);
  assert.deepEqual(blindFront(s),[1,2,5].map(n=>({local:n,serial:n+20,subject:'영어',size:n===2?5:4,choice:0})));
  assert.equal(JSON.stringify(s).includes('not visible'),false);
  const a=editBlind(s,s.revision,1,3),b=editBlind(a,a.revision,2,5);
  assert.throws(()=>editBlind(b,s.revision,2,0));
  const copy=beginBlind(d,d,{at:clock.at+999,elapsedMs:1},JSON.parse(JSON.stringify(b)));
  assert.deepEqual(copy,b);
  const c=editBlind(copy,copy.revision,2,0);
  assert.equal(Object.hasOwn(c.answers,2),true);
  assert.equal(Object.hasOwn(c.answers,5),false);
  const out=prepareBlindGrade(c,c.revision,d,keys);
  assert.deepEqual(out.grade.wrong,[1,2]);
  // The fourth question was exposed. Keep its actual exam triangle even
  // though it cannot appear in the blind set or its comparisons.
  assert.deepEqual(out.grade.uncertain,[4,5]);
  assert.equal(out.grade.edits[1].choice,4);
  assert.equal(out.grade.edits[2].choice,0);
  assert.equal(out.elapsedMs,clock.elapsedMs);
  assert.deepEqual(out.comparisons,[{serial:21,original:4,retry:3,doubt:true,correct:false,retryCorrect:true}]);
  for(const options of [{skip:true},{manual:[1]}]){
    const direct=prepareBlindGrade(c,c.revision,d,keys,options);
    assert.deepEqual(direct.grade,out.grade);
    assert.deepEqual(direct.comparisons,[]);
  }
  const helped=editBlind(c,c.revision,1,'help');
  assert.deepEqual(prepareBlindGrade(helped,helped.revision,d,keys).comparisons,[]);
  assert.throws(()=>editBlind(helped,helped.revision,1,2));
});
test('blank-only, duplicate, exposed and unsaved scopes never generate misleading comparisons',()=>{
  const d=make(),s=beginBlind(d,d,clock);
  assert.notEqual(blindKey(d),blindKey({...d,subject:'국어'}));
  assert.throws(()=>editBlind(s,s.revision,1,5));
  assert.throws(()=>editBlind(s,s.revision,3,1));
  assert.equal(prepareBlindGrade(s,s.revision,d,{}).grade.ready,false);
  for(const patch of [{attempt:'new'},{pageRevision:'r2'},{evidence:'edited'},{graded:true},{settled:false}]){
    assert.throws(()=>prepareBlindGrade(s,s.revision,{...d,...patch},keys));
  }
  const old=structuredClone(d);d.rows[0].choice=2;
  assert.throws(()=>beginBlind(d,old,clock));
  d.rows[1].number=d.rows[0].number;
  assert.deepEqual(blindFront(beginBlind(d,d,clock)).map(r=>r.local),[5]);
  for(const r of d.rows)r.choice=0;
  assert.equal(beginBlind(d,d,clock),undefined);
});
