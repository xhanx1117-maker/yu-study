import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {performanceIndex,serializeAttempt} from '../src/performance.js';
import {trainingSignals} from '../src/training-signal.js';
import {recommendationData,reviewTargets} from '../src/recommendation-focus.js';
import {markAnswers} from '../src/ink-grade.js';

const subject='행정학',theme='unit',at=n=>'2026-11-0'+n+'T03:00:00Z';
const resources={paperFor:()=>null};
const pace=(n,extra={assisted:true})=>({v:1,seconds:9,items:{[n]:{seconds:9,quality:'focus',choice:1,doubt:false,...extra}}});
function sample(){
  const s=initial();
  s.books=[{id:'book',subject,title:'test',themes:[{id:theme,title:'unit',number:1}]}];
  for(const [i,id] of ['start','more'].entries()){
    const count=i?3:2;
    s.documents.push({id,subject,count,hash:String(i).repeat(64),year:String(2025-i),exam:'국가직',grade:'9급'});
    for(let n=1;n<=count;n++)s.questions.push({id:id+'#'+n,number:n,doc:id,theme,secondary:[],status:'미복습'});
  }
  s.sessions=[{id:'s',doc:'start',date:at(1),solvedAt:at(1),grading:{confirmed:true,total:2,wrong:[1,2],updated:at(1)}}];
  s.events=[1,2].map(number=>({id:'s#'+number,session:'s',q:'start#'+number,number,date:at(1)}));
  return s;
}
const ref=(number,doc='more')=>({doc,number});
function sheet(s,refs=[ref(3),ref(1),ref(2)]){
  const a={id:'a',confirmed:true,confirmedAt:at(2),updated:at(4),wrong:[],uncertain:[]};
  s.worksheets=[{id:'w',refs,attempts:[a]}];return a;
}
function paper(s){
  const grading={confirmed:true,total:3,wrong:[],updated:at(4)};
  s.sessions.push({id:'p',doc:'more',date:at(2),solvedAt:at(2),grading});return grading;
}
function signal(s,scope={subject}){
  const before=structuredClone(s),index=performanceIndex(s,resources);
  const [row]=trainingSignals(index,[{theme}],scope);
  assert.deepEqual(s,before);
  return row;
}
for(const make of [paper,sheet])test(make.name+' keeps assisted grades but requires independent evidence for recovery',()=>{
  const s=sample(),a=make(s);
  const serialized=()=>performanceIndex(s,resources).attempts.map(serializeAttempt);
  const original=serialized();
  const target=()=>reviewTargets(recommendationData(s,resources)(subject,new Date(at(3))),subject).get(theme);
  assert.equal(signal(s).improved,true);
  assert.equal(target().urgent,false);
  for(const n of [1,2,3]){
    a.pace=pace(n);
    assert.deepEqual(serialized(),original);
    const row=signal(s);
    assert.deepEqual([row.improved,row.wrong,row.flags,row.resolved],[false,2,0,0]);
    assert.equal(target().urgent,true);
  }
  a.pace=pace(1,{doubt:true});
  assert.equal(signal(s).improved,false);
  a.pace=pace(1,{assisted:false});
  assert.equal(signal(s).improved,true);
  assert.equal(signal(s,{subject,to:at(1).slice(0,10)}).fresh,0);
  assert.equal(signal(s,{subject,from:at(2).slice(0,10)}).improved,false);
  assert.equal(signal(s,{subject,to:at(2).slice(0,10)}).improved,true);
});

test('a helped copy cannot settle a miss or certify another copy in the same sitting',()=>{
  for(const position of [1,4]){
    const s=sample(),a=sheet(s,[ref(1),ref(2),ref(3),{...ref(1),occurrence:'copy'}]);
    a.pace=pace(position);
    assert.equal(signal(s).improved,false);
    a.wrong=[position===1?4:1];
    assert.equal(signal(s).wrong,3);
    a.wrong=[];a.uncertain=[position===1?4:1];
    assert.equal(signal(s).flags,1);
  }
  const s=sample(),a=sheet(s,[ref(1,'start')]);
  a.pace=pace(1);
  assert.equal(signal(s).resolved,0);
  delete a.pace;
  assert.equal(signal(s).resolved,1);
});

test('an assisted first try stays seen after a window change or an excluded round',()=>{
  const s=sample(),a=sheet(s,[ref(1)]);
  a.pace=pace(1);
  paper(s);
  s.sessions[1].solvedAt=at(3);
  assert.equal(signal(s).fresh,2);
  assert.equal(signal(s,{subject,from:at(3).slice(0,10)}).fresh,2);
  s.studyModes=[{id:'sheet:a',mode:'off'}];
  assert.equal(signal(s).fresh,2);
  assert.equal(signal(s).improved,false);
});

test('partial subject grades use global serials and never borrow help across subjects or attempts',()=>{
  const s=sample();
  for(const [id,sub] of [['k','국어'],['e','영어']]){
    s.documents.push({id,subject:sub,count:10,hash:(id==='k'?'b':'e').repeat(64)});
    for(let number=1;number<=10;number++)s.questions.push({id:id+'#'+number,doc:id,number,
      theme:id==='e'?'b5-E17':'b5-L06',secondary:[]});
  }
  const a=sheet(s,['k','e'].flatMap(id=>Array.from({length:10},(_,i)=>ref(i+1,id))));
  const w=s.worksheets[0];w.numbering='subjects-3-v1';
  a.gradedSubject='영어';a.pace=pace(11);
  w.attempts.push({...a,id:'other',gradedSubject:'국어',pace:pace(11)});
  const fresh=(subject,theme)=>trainingSignals(performanceIndex(s),[{theme}],{subject})[0].fresh;
  assert.equal(fresh('영어','b5-E17'),0);
  assert.equal(fresh('국어','b5-L06'),10);
  a.pace=pace(1);
  assert.equal(fresh('영어','b5-E17'),10);
});

test('only explicit blanks stay out of training evidence, without changing scores or first exposure',()=>{
  const s=sample(),g=s.sessions[0].grading;
  const submitted=markAnswers(2,{1:4,2:4},{2:{choice:1}},{1:[1],2:[1]},{scoreBlanks:true});
  g.wrong=submitted.wrong;g.details=submitted.edits;s.events=[];
  const a=sheet(s,[ref(1,'start'),ref(2)]);
  a.wrong=[1];a.boardPicks={1:{choice:0,omitted:true}};
  assert.equal(signal(s).wrong,0);
  const attempts=performanceIndex(s).attempts;
  assert.deepEqual(attempts.map(r=>r.score),[50,50]);
  assert.equal(attempts[1].entries[0].first,false);
  delete a.boardPicks;
  s.worksheets[0].topicPicks={attempt:'earlier',rows:[{choice:0,omitted:true}]};
  assert.equal(signal(s).wrong,1);
  g.details={1:g.details[1]};
  assert.equal(signal(s).wrong,2);
});
