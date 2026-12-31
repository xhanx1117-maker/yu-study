import test from 'node:test';
import assert from 'node:assert/strict';
import {answerReview,loadAnswerReview,captureAnswers} from '../src/answer-review.js';
import {confidenceRows} from '../src/answer-review.js';
import {reflect,mergeReflections,validateReflections} from '../src/answer-reflection.js';
import {checkPencilBackup,packPencil,restorePencil,keyOf} from '../src/ink-records.js';

const hash='a'.repeat(64),updated='2026-01-01T00:00:00Z',empty={rows:[],gained:0,lost:0};
const doc={id:'original',subject:'행정학',hash,count:5};
const round={id:'B',doc:doc.id};
function recorder(opts,existing={}){
  let row={attempt:opts.attempt.id,hash,number:0,page:0,parents:[],...existing};
  const capture=captureAnswers({get:()=>row},opts);
  let rev=0;
  const write=(data,n)=>row={...capture(data,n),attempt:row.attempt,hash,number:0,page:0,
    revision:'page-'+(++rev),parents:[],updated};
  const count=opts.doc?.count||opts.sheet.refs.length/(opts.attempt.gradedSubject?2:1);
  const pick=(n,choice,doubt=false)=>{
    const marks={...row.marks};
    if(choice||doubt)marks[n]={choice,doubt};else delete marks[n];
    return write({marks,count},n);
  };
  const save=extras=>write({marks:row.marks||{},count,...extras});
  return {pick,save,expose:capture.expose};
}

function original(){
  const {save,pick}=recorder({doc,attempt:round});
  save({}); // An ink batch before any mark.
  for(const [n,first,last] of [[1,1,2],[2,2,3],[3,1,4],[4,2,1],[5,1,0]]){
    pick(n,first);pick(n,last);
  }
  const keys={1:[2],2:[2],3:[2],4:[1,2],5:[1]};
  const record=save({keys,grade:'done'});
  const wrong=[2,3,5],details={};
  for(let n=1;n<=doc.count;n++)details[n]={choice:record.marks[n]?.choice||0,state:wrong.includes(n)?'오답':'정답'};
  const attempt={...round,grading:{details,wrong,confirmed:true,revision:'done',total:doc.count}};
  const archive={documents:[doc],sessions:[{id:'A',doc:doc.id},attempt],worksheets:[]};
  return {doc,attempt,archive,record};
}

test('confidence belongs to the submitted mark, never to changes, omitted answers or revealed keys',()=>{
  const d=original(),{record,archive,attempt}=d;
  record.marks[2].doubt=true;
  record.marks[1].doubt=true;
  attempt.grading.details[1].uncertain=true;
  assert.deepEqual(confidenceRows(d).map(r=>[r.serial,r.wrong,r.doubt]),[
    [1,false,true],[2,true,true],[3,true,false],[4,false,false]]);
  record.answerExposure={1:'reader'};
  record.manual=[4];
  attempt.grading.answerExposure={2:'key'};
  const rows=confidenceRows(d);
  assert.deepEqual(rows.map(r=>r.serial),[3]);
  const originalGrade=structuredClone(attempt),id=rows[0].id;
  const yes=reflect(archive,id),before=structuredClone(archive.answerReflections);
  assert.equal(yes.sure,true);
  assert.throws(()=>reflect(archive,id),/회고/);
  const no=reflect(archive,id,yes.revision);
  assert.equal(no.sure,false);
  validateReflections(archive.answerReflections);
  assert.deepEqual(mergeReflections(archive.answerReflections,before),[no]);
  assert.throws(()=>validateReflections([{...no,id:'invalid'}]));
  assert.deepEqual(attempt,originalGrade);
  assert.deepEqual(confidenceRows(d),rows);
  record.grade='superseded';assert.deepEqual(confidenceRows(d),[]);
});

test('a paired result isolates English, mismatched picks and grades fail closed',()=>{
  const d=pair();
  for(const doc of d.archive.documents)doc.hash=(doc.subject==='영어'?'e':'b').repeat(64);
  const observed=()=>confidenceRows({...d,subject:'영어'}).map(r=>[r.serial,r.label,r.number]);
  assert.deepEqual(observed(),[[21,'영어 1번',15],[22,'영어 2번',16]]);
  assert.deepEqual(confidenceRows({...d,subject:'국어'}),[]);
  d.attempt.boardPicks[21].doubt=true;
  assert.deepEqual(observed(),[[22,'영어 2번',16]]);
  d.record.attempt='other';assert.deepEqual(observed(),[]);
});

test('immutable first positive pick across clear, doubt, duplicate delivery, clock write and reopen',()=>{
  const opts={doc,attempt:round};
  const {save,pick}=recorder(opts);
  pick(1,0,true);
  const first=pick(1,2);
  pick(1,2);pick(1,0);
  const cleared=save({});
  assert.deepEqual(cleared.marks,{});
  const again=recorder(opts,cleared);
  again.pick(1,4);again.pick(2,1);
  assert.deepEqual(again.save({}).firstPicks.first,{1:2,2:1});
  assert.deepEqual(first.firstPicks.first,{1:2});
  assert.deepEqual(recorder({doc,attempt:{...round,id:'C'}}).pick(1,4).firstPicks.first,{1:4});
});

test('never infer from legacy marks, unavailable history, a manual draft, a released grade or another round',()=>{
  const old={revision:'old',count:5,marks:{1:{choice:2}}};
  for(const existing of [old,{...old,marks:{}},{...old,firstPicks:{v:1,first:{1:1}}},
    {...old,firstPicks:{v:1,owner:doc.id,subject:doc.subject,first:{}}},
    {...old,attempt:'foreign'},{...old,grade:'released'}]){
    const {pick}=recorder({doc,attempt:round},existing);
    pick(1,0);assert.equal(pick(1,3).firstPicks,undefined);
  }
  assert.equal(recorder({doc,attempt:{...round,grading:{confirmed:false}}}).pick(1,2).firstPicks,undefined);
  const sheet={id:'w',inkPaper:{hash},refs:[{doc:'x',number:1}]};
  for(const a of [{board:false},{board:true,parents:['exposed']},{board:true,confirmed:true}])
    assert.equal(recorder({sheet,attempt:{id:'Z',...a}}).pick(1,3).firstPicks,undefined);
});

test('help before a pick or while editing cannot become a gain after reopening without a clock packet',()=>{
  const opts={doc,attempt:round},active=recorder(opts);
  active.expose(1);active.pick(1,1);active.pick(2,2);active.expose(2);
  const logged=active.save({});
  const again=recorder(opts,logged);
  again.pick(1,0);again.pick(1,2);again.pick(2,3);
  const data=original();
  data.record=again.save({keys:data.record.keys,grade:'done'});
  assert.deepEqual(answerReview(data),empty);
});

test('symmetric gains and losses, excluding two misses, equivalent valid keys and blanks',()=>{
  const data=original(),before=structuredClone(data);
  const {rows,gained,lost}=answerReview(data);
  assert.deepEqual([gained,lost],[1,1]);
  assert.deepEqual(rows.map(r=>[r.serial,r.local,r.subject,r.first,r.final,r.outcome]),
    [[1,1,'행정학',1,2,'gained'],[2,2,'행정학',2,3,'lost']]);
  assert.deepEqual(data,before);
  assert.deepEqual(answerReview({...data,subject:'행정법'}),empty);
});

test('unconfirmed, stale, hand-graded, malformed and detached records stay invisible',async()=>{
  for(const change of [
    d=>delete d.record.firstPicks,d=>d.record.firstPicks.first[1]='2',d=>d.record.firstPicks.first[2]=6,
    d=>d.record.firstPicks.owner='other',d=>d.record.attempt='A',d=>d.record.hash='d'.repeat(64),
    d=>d.record.grade='old',d=>d.record.count=6,d=>d.attempt.grading.confirmed=false,
    d=>d.attempt.kind='worksheet',d=>d.archive.sessions.pop(),d=>d.attempt.grading.details={},
    d=>delete d.record.keys,d=>d.record.firstPicks.v=2]){
    const data=original();change(data);
    assert.deepEqual(answerReview(data),empty);
  }
  assert.deepEqual(await loadAnswerReview({doc,attempt:round}),empty);
});

test('a conflict, manual key, help or doubt excludes that item alone',()=>{
  const helped={v:1,seconds:3,items:{1:{seconds:3,choice:2,quality:'low',doubt:false,assisted:true}}};
  for(const change of [
    d=>d.record.manual=[1],d=>d.record.pace=helped,d=>d.attempt.grading.pace=helped,
    d=>d.record.marks[1].doubt=true,d=>d.attempt.grading.details[1].uncertain=true,
    d=>d.attempt.grading.details[1].choice=3,d=>d.attempt.grading.wrong.push(1),
    d=>d.record.keys[1]=[1],d=>delete d.record.keys[1],d=>d.record.keys[1]=[2,2]]){
    const data=original();change(data);
    assert.deepEqual(answerReview(data).rows.map(r=>r.serial),[2]);
  }
});

function pair(){
  const refs=Array.from({length:40},(_,i)=>({doc:i<20?'kor':'eng',number:(i+14)%20+1}));
  const sheet={id:'w',numbering:'subjects-3-v1',refs,inkPaper:{hash,layout:{sizes:Array(40).fill(4)}}};
  const attempt={id:'en-B',board:true,gradedSubject:'영어',parents:[],wrong:[]};
  const {pick,save}=recorder({sheet,attempt});
  pick(1,1);pick(1,3);pick(2,4);pick(2,1);
  const keys=Object.fromEntries(Array.from({length:20},(_,i)=>[i+1,[1]]));
  const record=save({grade:'B',keys});
  const boardPicks={},details={};
  for(let n=1;n<=20;n++){
    const choice=record.marks[n]?.choice||0;
    boardPicks[n+20]={choice,keys:[1],doubt:false,omitted:!choice};
    if(choice!==1){attempt.wrong.push(n+20);details[n+20]={choice}}
  }
  Object.assign(attempt,{confirmed:true,revision:'B',boardPicks,details});
  sheet.attempts=[{id:'ko',gradedSubject:'국어'},attempt];
  const archive={documents:[{id:'kor',count:20,subject:'국어'},{id:'eng',count:20,subject:'영어'}],
    sessions:[],worksheets:[sheet]};
  return {sheet,archive,attempt,record};
}

test('split English local 1, global 21, source 15, printed 1 stay distinct from Korean and previous rounds',()=>{
  const data=pair();
  const {rows,gained,lost}=answerReview({...data,subject:'영어'});
  assert.deepEqual([gained,lost],[1,1]);
  assert.deepEqual(rows[0],{serial:21,local:1,subject:'영어',number:1,label:'영어 1번',
    doc:'eng',sourceNumber:15,first:1,final:3,outcome:'lost'});
  assert.deepEqual(answerReview({...data,subject:'국어'}),empty);
  for(const change of [d=>d.attempt.board=false,d=>d.attempt.gradedSubject='국어',d=>d.record.attempt='ko',
    d=>d.attempt.wrong.push(1),d=>d.sheet.attempts.pop(),d=>d.record.firstPicks.subject='국어']){
    const x=pair();change(x);assert.deepEqual(answerReview(x),empty);
  }
  for(const change of [d=>d.attempt.boardPicks[21].choice=2,d=>d.attempt.boardPicks[21].keys=[2],
    d=>d.attempt.boardPicks[21].omitted=true,d=>d.attempt.uncertain=[21],
    d=>d.attempt.pace={items:{21:{assisted:true}}},d=>d.record.manual=[1]]){
    const x=pair();change(x);assert.deepEqual(answerReview(x).rows.map(r=>r.serial),[22]);
  }
});

test('repeated source references remain separate by printed serial and batch label',()=>{
  const sheet={id:'batch',refs:['A','B'].map(occurrence=>({doc:doc.id,number:3,occurrence})),
    batchSize:1,inkPaper:{hash,layout:{sizes:[4,4]}}};
  const attempt={id:'C',board:true,parents:[],wrong:[]};
  const {pick,save}=recorder({sheet,attempt});
  pick(1,1);pick(1,2);pick(2,2);pick(2,4);
  const record=save({grade:'C1',keys:{1:[2],2:[2]}});
  Object.assign(attempt,{confirmed:true,revision:'C1',wrong:[2],details:{2:{choice:4}},
    boardPicks:{1:{choice:2,keys:[2]},2:{choice:4,keys:[2]}}});
  sheet.attempts=[attempt];
  const data={archive:{documents:[doc],worksheets:[sheet]},sheet,attempt,record};
  assert.deepEqual(answerReview(data).rows.map(r=>[r.serial,r.subject,r.label,r.outcome]),
    [[1,'행정학','제1회 1번','gained'],[2,'행정학','제2회 1번','lost']]);
});

test('pencil export, JSON import and revision merge keep whole rows, never combine histories',()=>{
  for(const data of [original(),pair()]){
    const {archive,record}=data;
    const pencil=JSON.parse(JSON.stringify(packPencil(archive,{rows:[record],drafts:[],resets:[]})));
    checkPencilBackup(pencil);
    const map=new Map(),meta={put:(v,k)=>map.set(k,v),get:k=>map.get(k)};
    const restore=()=>restorePencil(meta,(v,f)=>f(v),archive,pencil,true);
    restore();restore();
    const restored=map.get(keyOf(record));
    assert.deepEqual(restored,record);
    assert.deepEqual(answerReview({...data,record:restored}),answerReview(data));
    const newer={...record,revision:'new',parents:[record.revision],firstPicks:undefined};
    map.set(keyOf(record),newer);restore();
    assert.equal(map.get(keyOf(record)),newer);
    assert.deepEqual(answerReview({...data,record:newer}),empty);
  }
});
