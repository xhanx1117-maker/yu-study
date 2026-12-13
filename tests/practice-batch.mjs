import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixtureBundle,correctionFixture} from '../scripts/practice-fixture.mjs';
import {practiceEditions,practiceDocuments,practiceStatus,validatePractice} from '../src/practice-paper.js';
import {selectedFormat} from '../src/session-format.js';
import {checkPracticeVersions,importPlan,practiceId,versionOf,latestPractice} from '../src/practice-versions.js';
import {nextPractice,groupedPractice,matchPracticeSheet,selectedMarks,practiceWeakness,weakItems,practiceArea} from '../src/practice-learning.js';
import {resourceIndex} from '../src/study-resources.js';

const bundle=await fixtureBundle(3);
const docFor=({paper,pdfHash,paperHash})=>{
  const id=practiceId(paper,pdfHash,paperHash);
  return {id,session:'session-'+id,subject:paper.subject,hash:pdfHash,count:25,type:'모의고사',
    practicePaper:structuredClone(paper),practiceHash:paperHash};
};
const archive=()=>({documents:bundle.papers.map(docFor),sessions:[],worksheets:[]});
const refs=(...docs)=>docs.flatMap(d=>d.practicePaper.questions.map(q=>({doc:d.id,number:q.number})));
const time=n=>new Date(1777777700000+n*1000).toISOString();
const makeSheet=(...docs)=>({id:docs.map(d=>d.id).join('/'),numbering:selectedFormat(docs.map(d=>d.subject)).numbering,
  refs:refs(...docs),attempts:[],created:time(1)});
const grade=(wrong=[],uncertain=[],n=2)=>({wrong,uncertain,confirmed:true,confirmedAt:time(n),updated:time(n)});
const picks=s=>nextPractice(practiceEditions(s)).map(({doc})=>doc.id);

test('subject progress is independent of other papers, filters, reprints and partial reviews',()=>{
  const s=archive(),[k,e,k2,e2,k3,e3]=s.documents;
  assert.deepEqual(picks(s),[k.id,e.id]);
  const first=makeSheet(k);s.worksheets.push(first);
  assert.deepEqual(picks(s),[k2.id,e.id]);
  first.attempts.push({...grade([1]),confirmed:false});
  assert.match(practiceStatus(practiceEditions(s)[0]),/국어 · 채점 중/);
  s.worksheets.push({refs:refs(e).slice(1),attempts:[grade([])]});
  assert.deepEqual(picks(s),[k2.id,e.id]);
  s.outputLog=[{at:time(3),type:'문제지',count:25,questions:refs(e).map(r=>r.doc+'#'+r.number)}];
  assert.deepEqual(picks(s),[k2.id,e2.id]);
  s.sessions.push({doc:k2.id,solvedAt:time(2),grading:{...grade(),total:25}});
  assert.deepEqual(picks(s),[k3.id,e2.id]);
  const both=makeSheet(k3,e3);s.worksheets.push(both);
  assert.deepEqual(picks(s),[e2.id]);
  assert.equal(matchPracticeSheet(s.worksheets,[k3,e3]),both);
  assert.equal(matchPracticeSheet(s.worksheets,[e3]),undefined);
  assert.equal(matchPracticeSheet(s.worksheets,[e3,k3]),undefined);
  assert.deepEqual(groupedPractice(practiceEditions(s),new Set([e3.id,e.id,k3.id])).map(g=>g.papers),[[e],[k3,e3]]);
});

test('two subjects with a visible 1, all filters keep the printed number and immutable source',()=>{
  const [k,e]=archive().documents,sheet=makeSheet(k,e);
  const a=grade([1,50],[25,26]);
  assert.deepEqual(selectedMarks(sheet,a).map(r=>[r.label,r.ref.doc,r.mark]),[
    ['국어 1번',k.id,'wrong'],['국어 25번',k.id,'flag'],['영어 1번',e.id,'flag'],['영어 25번',e.id,'wrong']]);
  assert.deepEqual(selectedMarks(sheet,a,'wrong').map(r=>r.serial),[1,50]);
  assert.deepEqual(selectedMarks(sheet,a,'flag').map(r=>r.serial),[25,26]);
  assert.deepEqual(selectedMarks({refs:sheet.refs},a,'flag').map(r=>r.label),['25번','26번']);
});

test('revision chain is explicit, old document and fixed key survive a PDF-free erratum',()=>{
  const s=archive(),k=s.documents[0],v2=docFor(correctionFixture(bundle.papers[0]));
  assert.equal(versionOf(k.practicePaper),1);assert.equal(k.id,'practice-'+k.hash);
  assert.equal(k.hash,v2.hash);assert.notEqual(k.id,v2.id);
  const sheet=makeSheet(k);sheet.attempts.push(grade([1]));s.worksheets.push(sheet);
  const before=structuredClone(s);
  assert.deepEqual(importPlan(s,[{doc:v2},{doc:k}]),{added:[v2],existing:[k],revised:[v2]});
  assert.deepEqual(s,before);
  s.documents.push(v2);checkPracticeVersions(s.documents);
  assert.equal(practiceDocuments(s.documents).length,6);
  assert.match(practiceStatus(practiceEditions(s)[0]),/이전 판 응시/);
  assert.equal(picks(s)[0],s.documents[2].id);
  assert.deepEqual(practiceWeakness(s),[]);
  assert.deepEqual(sheet,before.worksheets[0]);
  const resources=resourceIndex(s);
  assert.equal([...resources.notesFor(v2).get(1).values()][0].answer,'2');
  assert.equal([...resources.notesFor(k).get(1).values()][0].answer,'1');
  assert.equal([...resources.notesFor(v2).get(1).values()][0].body,'수정된 예시 해설 2-1');
  const revisedSheet=makeSheet(v2);revisedSheet.attempts.push(grade([3]));s.worksheets.push(revisedSheet);
  assert.deepEqual(practiceWeakness(s)[0].items.map(i=>i.number),[3]);
  assert.deepEqual(importPlan(s,[{doc:v2}]).added,[]);
});

test('reject ambiguous revisions, missing correction slots, changed text on an unchanged PDF, and stale links',()=>{
  const s=archive(),prior=bundle.papers[0],v2=docFor(correctionFixture(prior));
  for(const change of [
    p=>{p.replaces='a'.repeat(64)},
    p=>{p.revision=3},
    p=>{p.questions[4].optionReasons[2]='changed'},
    p=>{p.questions[0].prompt+=' changed'},
    p=>{p.questions[0].regions[1].x=.07},
    p=>{p.corrections[0].number=2},
    p=>{p.corrections.push({...p.corrections[0]})},
    p=>{p.corrections[0].note=''},
    p=>{p.corrections[0].number=26},
    p=>{p.revision=1},
    p=>{p.revision='2'}
  ]){
    const doc=structuredClone(v2);change(doc.practicePaper);
    assert.throws(()=>importPlan(s,[{doc}]));
  }
  assert.throws(()=>importPlan(s,[{doc:{...v2,hash:bundle.papers[1].pdfHash}}]));
  assert.throws(()=>checkPracticeVersions([...s.documents,v2,v2]));
  assert.throws(()=>validatePractice({...prior.paper,corrections:[]}));
  assert.throws(()=>validatePractice({...prior.paper,questions:prior.paper.questions.map(q=>({...q,area:'  '}))}));
  const newer=structuredClone(v2);
  newer.hash='c'.repeat(64);newer.practicePaper.questions[0].prompt+=' new text';
  assert.equal(importPlan(s,[{doc:newer}]).revised.length,1);
  assert.deepEqual(importPlan({documents:[],sessions:[]},[{doc:v2}]).revised,[]);
  assert.throws(()=>importPlan({documents:[v2],sessions:[]},[{doc:s.documents[0]}]));
  assert.equal(latestPractice([v2,s.documents[0]]).size,1);
  assert.equal(practiceDocuments([s.documents[0],{...v2,deleted:true}]).length,0);
});

test('weakness uses question-level chronology, latest confirmed attempt, drafts and separate subject areas',()=>{
  const s=archive(),[k,e]=s.documents;
  for(const [n,q] of k.practicePaper.questions.entries()){
    q.kind=n<2?'조건 추론':'독해 적용';
    if(n===2)q.area='정보 일치';
  }
  for(const q of e.practicePaper.questions)q.kind='어법';
  const sheet=makeSheet(k,e);
  sheet.attempts.push({...grade([1,2,3,26],[4,27]),updated:time(9)});
  sheet.attempts.push({...grade([],[],12),confirmed:false});
  s.worksheets.push(sheet,{refs:[sheet.refs[0],sheet.refs[25]],attempts:[grade([],[2],3)]});
  const groups=practiceWeakness(s);
  assert.deepEqual(groups.map(g=>[g.subject,g.area,g.total,g.wrong,g.flags]).sort(),[
    ['국어','형식 논리',2,1,0],['국어','정보 일치',1,1,0],['국어','독해·적용',22,0,1],['영어','어법',25,0,2]].sort());
  const keys=new Set(groups.map(g=>g.key));
  assert.deepEqual(weakItems(groups,keys,'both',2).map(i=>i.number),[2,3]);
  assert.deepEqual(weakItems(groups,keys,'flag').map(i=>[i.docId,i.number]),[[k.id,4],[e.id,1],[e.id,2]]);
  assert.deepEqual(weakItems(groups,new Set([groups.find(g=>g.area==='어법').key]),'wrong'),[]);
  assert.deepEqual(weakItems(groups,keys,'both',100).map(i=>i.number),[2,3,4,1,2]);
  assert.equal(practiceArea('영어',{kind:'문맥 어휘'}),'어휘');
  assert.equal(practiceArea('영어',{kind:'문맥 어휘',area:'실용문'}),'실용문');
  assert.equal(practiceArea('영어',{kind:'문장 삽입'}),'글의 구성');
  assert.equal(practiceArea('영어',{kind:'빈칸 추론'}),'빈칸 추론');
  assert.equal(practiceArea('국어',{kind:'가설 강화'}),'논증·비판');
});

test('standalone reading grades join worksheet progress without counting worksheet sessions twice',()=>{
  const s=archive(),[k]=s.documents;
  const grading={total:25,confirmed:true,wrong:[1],details:{'2':{uncertain:true,state:'정답'}}};
  s.sessions.push({doc:k.id,solvedAt:time(4),grading},{doc:k.id,kind:'worksheet',solvedAt:time(5),grading:{...grading,wrong:[]}});
  const [result]=practiceWeakness(s);
  assert.deepEqual([result.total,result.wrong,result.flags],[25,1,1]);
  assert.deepEqual(result.items.map(i=>i.mark),['wrong','flag']);
  assert.match(practiceStatus(practiceEditions(s)[0]),/국어 · 96점/);
  s.worksheets.push({refs:refs(k).slice(0,1),attempts:[grade([],[],6)]});
  assert.deepEqual(practiceWeakness(s)[0].items.map(i=>i.number),[2]);
});

test('180 pairs stay in numeric order with one progress index and 9,000 source slots',()=>{
  const s=archive();s.documents.length=0;
  for(let n=180;n>=1;n--){
    const docs=bundle.papers.slice(0,2).map((entry,subject)=>{
      const d=docFor(entry);d.practicePaper.round=n;d.id='practice-'+n+'-'+subject;
      return d;
    });
    s.documents.push(...docs);
    if(n<180)s.worksheets.push({...makeSheet(...docs),attempts:[grade([1],[26])]});
  }
  const editions=practiceEditions(s);
  assert.equal(editions.length,180);assert.equal(editions[9].title,'예시 세트 제10회');
  assert.equal(editions[0].status,editions[179].status);
  assert.deepEqual(nextPractice(editions).map(r=>r.doc.id),['practice-180-0','practice-180-1']);
  const groups=practiceWeakness(s);
  assert.equal(groups.reduce((n,g)=>n+g.total,0),8950);
  assert.equal(weakItems(groups,new Set(groups.map(g=>g.key)),'both',25).length,25);
  assert.equal(groupedPractice(editions,new Set(s.documents.map(d=>d.id))).length,180);
});
