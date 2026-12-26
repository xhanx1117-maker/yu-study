import test from 'node:test';
import assert from 'node:assert/strict';
import * as lib from 'ts-fsrs';
import {initial,validate,stats} from '../src/model.js';
import {notebookIndex,removeEvents} from '../src/notebook-model.js';
import {diagnosisIndex} from '../src/diagnosis-model.js';
import {saveGrade} from '../src/paper-grading.js';
import {paperRounds,removePaperRound,reconcileRemovedRounds} from '../src/paper-rounds.js';
import {revisitPool} from '../src/next-revisit.js';
import {legacyRows} from '../src/study-events.js';
import {gradingQueue} from '../src/grading-queue.js';

function fixture(){
  const s=initial(),doc={id:'p',title:'연습',hash:'a'.repeat(64),count:20,subject:'행정법',
    year:'2025',exam:'국가직',grade:'9급',type:'기출문제지',session:'two',studyState:'풀이 완료'};
  s.documents.push(doc);
  const add=(id,day,wrong)=>{
    const date=day+'T01:00:00Z',a={id,doc:doc.id,date,solvedAt:date};
    s.sessions.push(a);saveGrade(s,doc,id,wrong,{finish:true});a.grading.updated=date;return a;
  };
  const first=add('one','2026-01-01',[1,2,3,4,5,6,7,8]);
  const second=add('two','2026-01-10',[1,9]);
  return {s,doc,first,second,add};
}
test('removing a retake returns the diagnosis and the next exam to the preceding real attempt',()=>{
  const {s,doc,first,second}=fixture();
  const pool=()=>{
    const index=diagnosisIndex(s,notebookIndex(s));
    const obs=index.observations('행정법','2026-01-11');
    return {obs,retakes:revisitPool({archive:s,papers:[doc],subject:'행정법',files:new Set([doc.hash]),
      index:{paperFor:()=>null},plan:{observations:()=>obs},now:new Date('2026-01-11T03:00:00Z'),lib}).retakes};
  };
  assert.equal(stats(s).get('p#1'),2);
  assert.equal(pool().retakes.length,0);
  assert.equal(removePaperRound(s,doc,second,'two'),first.id);
  const {obs,retakes}=pool();
  assert.equal(stats(s).get('p#1'),1);assert.ok(!stats(s).has('p#9'));
  assert.equal(obs.filter(e=>e.kind==='grade').length,20);
  assert.ok(obs.every(e=>e.session==='one'&&!e.repeat));
  assert.equal(retakes[0]?.previous,60);
  removePaperRound(s,doc,first,'one');
  assert.equal(paperRounds(s,'p').length,1);assert.equal(doc.studyState,undefined);
  assert.deepEqual(pool(),{obs:[],retakes:[]});
  validate(s);
});
test('middle round, mixed notebook trash, related study settings and worksheet isolation',()=>{
  const {s,doc,first,second,add}=fixture();
  s.sessions.push({id:'sheet/source-0',doc:doc.id,date:second.date,kind:'worksheet'});
  const third=add('three','2026-01-12',[1,10]);
  doc.session=third.id;
  s.reviews=[{id:'memo',q:'p#1',date:first.date,status:'부분 이해'},{id:'specific',q:'p#1',session:'two',date:second.date,outcome:'오답'}];
  s.studyModes=['paper:one','paper:two','sheet:two'].map(id=>({id,mode:'off',revision:'r',parents:[]}));
  removeEvents(s,s.events.filter(e=>[8,9].includes(e.number)));
  assert.equal(removePaperRound(s,doc,second,third.id),third.id);
  assert.deepEqual(s.sessions.map(a=>a.id),['one','sheet/source-0','three']);
  assert.deepEqual(s.removedMistakes.flatMap(b=>b.events.map(e=>e.number)),[8]);
  assert.deepEqual(s.reviews.map(r=>r.id),['memo']);
  assert.deepEqual(s.studyModes.map(m=>m.id),['paper:one','sheet:two']);
  assert.equal(legacyRows(s).find(r=>r.id==='solved:three').sessionNumber,2);
  assert.deepEqual(paperRounds(s,'p'),[first,third]);validate(s);
});
test('stale, cross-document and worksheet targets never remove an original',()=>{
  const {s,doc,second}=fixture();
  const sheet={id:'sheet/source-1',doc:'p',kind:'worksheet'};
  s.sessions.push(sheet);
  const before=structuredClone(s);
  for(const target of [sheet,{...second,doc:'another'},{...second,solvedAt:'later'},{...second,grading:{revision:'other'}}]){
    assert.throws(()=>removePaperRound(s,doc,target,'two'));
    assert.deepEqual(s,before);
  }
  assert.throws(()=>validate({...s,removedPaperRounds:[{id:second.id,hash:doc.hash}]}));
  assert.throws(()=>reconcileRemovedRounds(structuredClone(s),[{id:second.id,hash:'b'.repeat(64)}]));
});
test('a deleted printed retry never returns as a reserved round on the grading queue',()=>{
  const {s,doc,second}=fixture();
  s.outputLog=[{id:'print',at:second.date,count:20,type:'문제지',subjects:[doc.subject],
    questions:Array.from({length:20},(_,i)=>doc.id+'#'+(i+1)),originalSession:'one',repeatSession:'two'}];
  removePaperRound(s,doc,second,'two');
  assert.equal(s.outputLog.length,1);
  assert.equal(s.outputLog[0].repeatSession,undefined);
  assert.equal(gradingQueue(s,s.documents).length,0);validate(s);
});
