import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,record} from '../src/model.js';
import {saveGrade} from '../src/paper-grading.js';
import {markWorksheet} from '../src/worksheet-model.js';
import {changeStudyModes} from '../src/analysis-policy.js';
import {notebookIndex} from '../src/notebook-model.js';
import {diagnosisIndex} from '../src/diagnosis-model.js';
import {exercisePool} from '../src/study-pool.js';
import {achievement} from '../src/study-coverage.js';

const at=day=>Date.UTC(2026,8,1+day,2);
const date=day=>new Date(at(day)).toISOString().slice(0,10);
const resources={paperFor:()=>null,virtual:[]};
function fixture(t,subject='영어'){
  t.mock.timers.enable({apis:['Date'],now:at(0)});
  const s={...initial(),worksheets:[],books:[{id:'book',subject,title:'단원',themes:[{id:'topic',number:1,title:'연습'}]}]};
  const add=(id,year,hash)=>{
    s.documents.push({id,year,heldYear:year,hash:hash.repeat(64),subject,exam:'국가직',grade:'9급',
      type:'기출문제지',count:20,title:year+' 국가직 9급 '+subject});
    for(let number=1;number<=10;number++){
      const q={doc:id,id:id+'#'+number,number,theme:'topic',concept:'연습 유형',secondary:[],status:'미복습'};
      if(number<=3&&subject==='국어')q.regions=[{page:1,x:.1,y:.1,w:.7,h:.3,shared:true}];
      else if(number===1)q.text='[1~3] 다음 글을 읽고 물음에 답하시오.';
      s.questions.push(q);
    }
  };
  add('a',2022,'a');add('copy',2022,'a');add('b',2023,'b');
  function answer(day,doc,numbers,wrong=[],uncertain=[]){
    t.mock.timers.setTime(at(day));
    const id='paper'+s.worksheets.length;
    s.worksheets.push({id,refs:numbers.map(number=>({doc,number})),attempts:[]});
    return markWorksheet(s,id,'attempt'+id,'',wrong,true,uncertain);
  }
  function report(start=0,end=65){
    const original=structuredClone(s);
    const data=diagnosisIndex(s,notebookIndex(s,{resources}),resources);
    const history=exercisePool(s,resources,new Set(s.documents.map(d=>d.hash)),new Date(at(end))).history;
    const result=data.select(subject,date(start),date(end));
    const row=achievement(result,data.observations(subject,result.to),history)[0];
    assert.deepEqual(s,original);
    return {row,scores:history.attempts.map(a=>a.score),total:result.total};
  }
  return {s,add,answer,report};
}

function notebookMiss(s,source){
  const doc=s.documents[0],id='review',date=new Date().toISOString();
  s.sessions.push({id,doc:doc.id,date});
  if(source==='partial')saveGrade(s,doc,id,[3],{finish:false});
  else record(s,doc,id,[3],date);
}

test('report queries share only a non-enumerable reading key across ranges',t=>{
  const {s,answer}=fixture(t);
  notebookMiss(s,'partial');
  answer(2,'copy',[1]);
  answer(4,'b',[1]);
  const data=diagnosisIndex(s,notebookIndex(s,{resources}),resources);
  const all=data.select('영어','',date(4)).timeline;
  const [miss,sibling,other]=data.observations('영어',date(4));
  assert.equal(typeof miss.readingKey,'string');
  assert.equal(miss.readingKey,all.find(e=>e.id==='copy#1').readingKey);
  assert.equal(sibling.readingKey,data.passage('a',3));
  assert.notEqual(miss.readingKey,other.readingKey);
  assert.equal(Object.hasOwn({...miss},'readingKey'),false);
  assert.equal(Object.hasOwn(structuredClone(all)[0],'readingKey'),false);
  assert.equal(Object.getOwnPropertyDescriptor(miss,'readingKey').writable,false);
});

for(const source of ['partial','individual']){
  for(const copies of [1,2,4])test(source+' with '+copies+' original IDs in either load order',t=>{
    const {s,add,answer,report}=fixture(t,'국어');
    const doc=copies===1?'a':copies===2?'copy':'copy4';
    if(copies===1){
      s.documents=s.documents.filter(d=>d.id!=='copy');
      s.questions=s.questions.filter(q=>q.doc!=='copy');
    }
    if(copies===4){add('copy3',2022,'a');add('copy4',2022,'a')}
    notebookMiss(s,source);
    answer(2,'b',[2,1],[2]);
    answer(4,doc,[1]);
    const forward=report();
    assert.deepEqual(forward.row.transfer,{n:1,correct:1});
    assert.deepEqual(forward.scores,[50,100]);
    for(const key of ['documents','questions','sessions','worksheets','events'])s[key].reverse();
    assert.deepEqual(report().row,forward.row);
    assert.deepEqual(report().scores,forward.scores);
  });
  test(source+' keeps printed order for a new passage graded in one batch',t=>{
    const {s,answer,report}=fixture(t);
    notebookMiss(s,source);
    answer(2,'b',[1,2],[2]);
    // The wrong-note event for position 2 is emitted before both grades.
    const {row,scores}=report();
    assert.deepEqual(row.transfer,{n:1,correct:1});
    assert.deepEqual(row.first,{n:2,correct:1});
    assert.deepEqual(scores,[50]);
  });
  test(source+' exposure survives a different intervening error',t=>{
    const {s,answer,report}=fixture(t);
    notebookMiss(s,source);
    answer(2,'b',[4],[1]);
    answer(4,'copy',[1]);
    assert.deepEqual(report().row.transfer,{n:1,correct:0});
    assert.deepEqual(report(4).row.transfer,{n:0,correct:0});
    assert.deepEqual(report().scores,[0,100]);
  });
  for(const subject of ['국어','영어'])for(const doc of ['a','copy']){
    test([source,subject,doc,'before first scored sibling'].join(' '),t=>{
      const {s,answer,report}=fixture(t,subject);
      notebookMiss(s,source);
      answer(2,doc,[1]);
      answer(4,'b',[2],[1]);
      const early=report(2,2),full=report(),late=report(4);
      assert.deepEqual(early.row.transfer,{n:0,correct:0});
      assert.deepEqual(full.row.transfer,{n:1,correct:0});
      assert.deepEqual(late.row.transfer,full.row.transfer);
      assert.deepEqual(full.scores,[100,0]);
      assert.deepEqual(full.row.first,{n:2,correct:1});
      assert.deepEqual(full.row.retry,{n:0,correct:0});
      assert.equal(full.total.wrong,2);
    });
  }
  for(const [name,doc,n,expected] of [
    ['other exam','b',1,1],['outside passage','a',4,1],['off','b',1,0],['practice','b',1,0]
  ]){
    test(source+' control '+name,t=>{
      const {s,answer,report}=fixture(t);
      notebookMiss(s,source);
      if(name==='off'||name==='practice')changeStudyModes(s,[{id:'paper:review',mode:name}]);
      answer(2,doc,[n]);
      const {row,scores}=report();
      assert.deepEqual(row.transfer,{n:expected,correct:expected});
      assert.deepEqual(row.first,{n:1,correct:1});
      assert.deepEqual(scores,[100]);
    });
  }
}

for(const subject of ['영어','국어'])for(const doc of ['a','copy']){
  test(subject+' '+doc+' siblings preserve the first independent check across date windows',t=>{
    const {answer,report}=fixture(t,subject);
    answer(0,'a',[1],[1]);
    answer(1,doc,[2,3]);
    const prior=report();
    assert.deepEqual(prior.row.transfer,{n:0,correct:0});
    assert.deepEqual(prior.row.first,{n:3,correct:2});
    assert.deepEqual(prior.row.retry,{n:0,correct:0});
    assert.deepEqual(prior.scores,[0,100]);
    answer(3,'b',[3],[1]);
    assert.deepEqual(report().row.transfer,{n:1,correct:0});
    assert.deepEqual(report(3).row.transfer,{n:1,correct:0});
    assert.deepEqual(report(3).row.first,{n:1,correct:0});
    assert.deepEqual(report(0,1).row.transfer,{n:0,correct:0});
    assert.deepEqual(report().scores,[0,100,0]);
    assert.equal(report().total.wrong,2);
  });
}

for(const [kind,day,n,correct] of [
  ['same day',0,0,0],['different reading',1,1,1],['same item',1,0,0],
  ['day 60',60,1,1],['day 61',61,0,0],['△',2,1,0],['reader',2,0,0],
  ['off',2,0,0],['practice',2,0,0],['after sibling',4,1,1]
]){
  test('transfer boundary '+kind,t=>{
    const {s,answer,report}=fixture(t);
    answer(0,'a',[1],[1]);
    if(kind==='after sibling')answer(1,'copy',[2]);
    const x=answer(day,kind==='same item'?'a':'b',[1],[],kind==='△'?[1]:[]);
    if(kind==='reader')x.answerExposure={1:'reader'};
    if(['off','practice'].includes(kind))changeStudyModes(s,[{id:'sheet:'+x.id,mode:kind}]);
    const {row}=report();
    assert.deepEqual(row.transfer,{n,correct});
    assert.equal(row.retry.n,Number(kind==='same item'));
  });
}

test('measured slow answers remain independent attempts without secure credit',t=>{
  const {answer,report}=fixture(t);
  const a=answer(0,'a',[1,4,5,6,7,8,9,10],[1]);
  const b=answer(2,'b',[1]);
  for(const x of [a,b]){
    const count=x===a?8:1,seconds=x===a?30:210;
    x.pace={v:1,seconds:seconds*count,items:Object.fromEntries(
      Array.from({length:count},(_,i)=>[i+1,{seconds,quality:'focus',choice:1}]))};
  }
  const {row,scores}=report();
  assert.deepEqual(row.transfer,{n:1,correct:0});
  assert.deepEqual(row.first,{n:9,correct:8});
  assert.deepEqual(row.timed,{n:9,correct:8});
  assert.deepEqual(scores,[87.5,100]);
});
