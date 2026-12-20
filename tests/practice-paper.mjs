import test from 'node:test';
import assert from 'node:assert/strict';
import {practiceFixture} from '../scripts/practice-fixture.mjs';
import {practiceEditions,practiceSection,practiceStatus,validatePractice,practiceQuestion} from '../src/practice-paper.js';
import {reviewPassages,regionKey} from '../src/session-passages.js';
import {reviewSelection} from '../src/daily-plan.js';
import {initial,validate} from '../src/model.js';
import {sheetPosition,selectedFormat} from '../src/session-format.js';

const files=await practiceFixture();
function docs(){
  return files.papers.map(({paper,paperHash,pdfHash})=>({
    id:'practice-'+pdfHash,subject:paper.subject,type:'모의고사',hash:pdfHash,
    count:25,practicePaper:structuredClone(paper),practiceHash:paperHash
  }));
}
test('one imported pair remains two immutable sources, including equal display numbers',()=>{
  const s=initial();s.documents=docs();validate(s);
  const [k,e]=s.documents;
  assert.deepEqual(practiceEditions(s).map(practiceStatus),['국어 · 사용 전   /   영어 · 사용 전']);
  assert.equal(practiceQuestion(k,1).answer,'1');
  assert.equal(practiceQuestion(e,1).answer,'2');
  assert.deepEqual(practiceSection(k).items.map(x=>x.passageLength).filter(Boolean),[2]);
  for(const doc of s.documents)assert.deepEqual(practiceSection(doc).items.map(x=>x.number),Array.from({length:25},(_,i)=>i+1));
  const refs=s.documents.flatMap(d=>practiceSection(d).items.map(q=>({doc:d.id,number:q.number})));
  const sheet={id:'pair',refs,numbering:selectedFormat(['영어','국어']).numbering,created:'2026-11-12',attempts:[]};
  assert.deepEqual([1,26].map(n=>sheetPosition(sheet,n).label),['국어 1번','영어 1번']);
  s.worksheets=[sheet];
  assert.match(practiceStatus(practiceEditions(s)[0]),/국어 · 채점 전.*영어 · 채점 전/);
  assert.match(practiceStatus(practiceEditions(s,[{sheet:sheet.id}])[0]),/국어 · 출력함.*영어 · 출력함/);
  sheet.attempts=[{updated:'2026-11-15',confirmed:true,wrong:[26]}];
  assert.match(practiceStatus(practiceEditions(s)[0]),/국어 · 100점.*영어 · 96점/);
  s.sessions=[{doc:e.id,grading:{total:25,updated:'2026-11-14',confirmed:true,wrong:[]}}];
  assert.match(practiceStatus(practiceEditions(s)[0]),/영어 · 96점/);
  e.libraryHidden=true;
  assert.equal(practiceStatus(practiceEditions(s)[0]),'국어 · 100점');
  assert.throws(()=>practiceSection(e),/보관/);
});
test('reject malformed manuscripts, displaced answers, reused crops and broken passage groups',()=>{
  const original=docs()[0].practicePaper;
  assert.equal(validatePractice(original),original);
  for(const breakIt of [
    p=>p.subject='행정법',p=>p.series='../abc',p=>p.round=0,p=>p.pages=1,
    (p,q)=>q.pop(),(p,q)=>q[3].number=1,(p,q)=>q[2].answer='5',
    (p,q)=>q[0].choices[1]='A ',(p,q)=>q[0].optionReasons[0]='',
    (p,q)=>q[0].underlines=[[0,4],[3,9]],(p,q)=>q[0].underlines=[[1,500]],
    (p,q)=>q[0].underlines=[[-1,3]],(p,q)=>q[0].underlines=[[1,1]],(p,q)=>q[0].inline=true,
    (p,q)=>q[0].solution=' ',(p,q)=>q[1].passage='unrelated',
    (p,q)=>q[1].regions.pop(),(p,q)=>q[0].regions[0].shared=false,
    (p,q)=>q[1].regions[1].page=3.5,(p,q)=>q[2].regions[0].x=.9,
    (p,q)=>q[3].regions=q[2].regions,(p,q)=>q[3].prompt=q[2].prompt,
    (p,q)=>{q[1].regions.shift();delete q[1].passage},
    (p,q)=>{q[2].passage=q[0].passage;q[3].regions.unshift(q[0].regions[0]);q[3].passage=q[0].passage}
  ]){
    const next=structuredClone(original);breakIt(next,next.questions);assert.throws(()=>validatePractice(next),/문항|지문/);
  }
});
test('restore refuses a renamed, misclassified or duplicated edition',()=>{
  for(const change of [d=>d.type='기출문제지',d=>d.subject='영어',d=>d.count=20,d=>d.officialPaperId='alias',d=>d.practiceHash='?']){
    const s=initial();s.documents=docs();change(s.documents[0]);assert.throws(()=>validate(s));
  }
  const s=initial();s.documents=docs();
  const other='9'.repeat(64);s.documents.push({...s.documents[0],hash:other,id:'practice-'+other});
  assert.throws(()=>validate(s),/회차/);
});
test('reviews collate chosen items within a single round and repeat a separated passage',()=>{
  const [k,e]=docs();
  const row=(doc,n)=>({doc,number:n,question:doc.practicePaper.questions[n-1]});
  const sample=[row(k,2),row(e,1),row(k,1),row(k,10)];
  const subjectOrder=['국어','영어'];
  const {items}=reviewSelection(sample,{subjects:subjectOrder,limit:0});
  assert.deepEqual(items.map(r=>[r.doc.subject,r.number]),[['국어',1],['국어',2],['국어',10],['영어',1]]);
  const shared=new Set(docs().map(d=>regionKey(d.hash,d.practicePaper.questions[0].regions[0])));
  const ordered=reviewPassages(items,shared);
  assert.equal(ordered.labels.get(0),'문항 1~2 공통 지문');
  assert.equal(ordered.labels.get(1),'문항 1의 지문 참조');
  assert.equal(ordered.labels.has(3),false);
  assert.deepEqual([...reviewPassages(sample,shared).starts],[ [0,0],[1,1],[2,2] ]);
  const {rounds}=reviewSelection(sample,{subjects:subjectOrder,limit:2,batch:true});
  assert.ok(rounds.every(r=>reviewPassages(r,shared).labels.size===0));
});
