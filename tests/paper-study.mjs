import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {studyStats} from '../src/exam-catalog.js';
import {saveGrade,gradeSummary,completedPaperRounds,sessionWrongNumbers} from '../src/paper-grading.js';
import {reviewQueue,weakThemes} from '../src/review-plan.js';
import {archiveHashes,checkCatalog,checkQuestions,mergeCatalog} from '../src/official-model.js';
import {parseResponse,buildRequest} from '../src/study-exchange.js';
import {markWorksheet,keepWorksheet,mergeWorksheets} from '../src/worksheet-model.js';
import {selectMock} from '../src/mock-model.js';

function setup(){
  const s=initial(),doc={id:'d',count:25,subject:'행정학'};
  s.documents.push(doc);s.sessions.push({id:'d1',doc:'d'});return {s,doc,a:s.sessions[0]};
}
test('wrong-only saves never mark the remaining questions correct or complete the session',()=>{
  const {s,doc,a}=setup();
  saveGrade(s,doc,a.id,[3,17]);saveGrade(s,doc,a.id,[3,17]);
  assert.equal(s.events.length,2);assert.equal(studyStats(s).get('d').solved.size,0);
  assert.equal(gradeSummary(a),null);assert.equal(a.solvedAt,undefined);
  saveGrade(s,doc,a.id,[3,17],{finish:true});
  assert.deepEqual(gradeSummary(a),{total:25,correct:23,wrong:2,score:92});
  assert.equal(studyStats(s).get('d').solved.size,1);
  assert.throws(()=>saveGrade(s,doc,a.id,[],{expected:'stale'}),/다른 창/);
  s.sessions.push({id:'d2',doc:'d'});saveGrade(s,doc,'d2',[17]);
  assert.equal(s.events.length,3);assert.equal(gradeSummary(a).correct,23);
});
test('explicit blanks and ungraded items block final scores and manual details survive repeated grading',()=>{
  const {s,doc,a}=setup();
  const mark={state:'미풀이',reason:'시간 부족',choice:0,note:'다시 확인'};
  saveGrade(s,doc,a.id,[],{edits:{7:mark}});
  assert.throws(()=>saveGrade(s,doc,a.id,[],{finish:true}),/먼저 채점/);
  saveGrade(s,doc,a.id,[],{edits:{7:{...mark,state:'정답',choice:2}},finish:true});
  assert.equal(gradeSummary(a).score,100);assert.equal(a.grading.details[7].note,'다시 확인');
  assert.throws(()=>saveGrade(s,doc,a.id,[26]),/범위/);
});
test('paper stars count confirmed unique rounds including perfect scores, beyond the three displayed',()=>{
  const {s,doc,a}=setup();
  s.sessions.push({id:'manual',doc:doc.id,solvedAt:new Date().toISOString()});
  s.sessions.push({id:'opened',doc:doc.id}, {id:'partial',doc:doc.id});
  saveGrade(s,doc,'partial',[2]);
  for(const id of [a.id,'round2','round3','round4']){
    if(id!==a.id)s.sessions.push({id,doc:doc.id});
    const first=saveGrade(s,doc,id,[],{finish:true});
    assert.equal(saveGrade(s,doc,id,[],{finish:true}).revision,first.revision);
  }
  assert.equal(gradeSummary(a).score,100);
  assert.equal(completedPaperRounds([...s.sessions,a,{...a,id:'sheet',kind:'worksheet'}]).get(doc.id),4);
});
test('saving a completed round preserves its historical marks and independent notebook removals',()=>{
  const {s,doc,a}=setup();
  const details={state:'오답',reason:'',choice:1,note:'교정할 선지'};
  saveGrade(s,doc,a.id,[2,7],{edits:{7:details},finish:true});
  s.events=s.events.filter(e=>e.number!==2);
  const original=structuredClone(a.grading);
  const selected=sessionWrongNumbers(a,s.events);
  assert.deepEqual([...selected],[2,7]);
  saveGrade(s,doc,a.id,selected,{expected:original.revision,finish:true});
  assert.deepEqual(a.grading,original);
  assert.deepEqual(s.events.map(e=>e.number),[7]);
  saveGrade(s,doc,a.id,[2],{finish:true});
  assert.deepEqual(a.grading.details[7],{...details,state:'정답'});
  assert.deepEqual(a.grading.wrong,[2]);assert.deepEqual(s.events,[]);
  assert.equal(completedPaperRounds(s.sessions).get(doc.id),1);
});
test('review intervals follow dated paper results; weak evidence remains subject-specific',()=>{
  const row={id:'d#3',doc:{subject:'행정법'},question:{status:'미복습'},events:[{date:'2026-11-26T15:00:00Z'}],count:1,latest:'2026-11-26T15:00:00Z',linked:[]};
  assert.equal(reviewQueue([row],[],'2026-11-29')[0].due,'2026-11-28');
  assert.equal(reviewQueue([row],[{q:row.id,date:'2026-11-29T03:00:00Z',outcome:'정답'}],'2026-11-29')[0].due,'2026-12-02');
  assert.equal(weakThemes([row,{...row,id:'e#3',doc:{subject:'행정학'}}],'2026-11-29').length,2);
});
test('official IDs are scoped to the exact form and backups retain shared assets once',()=>{
  const id='PRB-0000000000000001',h='b'.repeat(64),paper={id,examId:'EXM-2026-01',year:'2026',subject:'영어',
    subjectCode:'0',subjectName:'영어',title:'가상',exam:'시험',sourceExam:'시험',form:'가',count:1,available:1,contentHash:'a'.repeat(64),pdfHash:h,answerHash:''};
  const q={id:id+'-Q1',number:1,parts:Array(8).fill(''),group:'',answer:'2',source:'사이트',status:'공개 정답',warnings:[]};
  assert.equal(checkCatalog([paper]).length,1);assert.equal(checkQuestions(paper,[q]).length,1);
  assert.throws(()=>checkQuestions(paper,[{...q,id:'other-Q1'}]));
  assert.throws(()=>mergeCatalog([paper],[{...paper,form:'나'}]));
  assert.deepEqual(archiveHashes({documents:[{hash:h}],officialPapers:[paper]}),[h,paper.contentHash]);
});

test('response preview rejects unknown IDs, omitted choices, impossible dates and conflicting official answers',()=>{
  const q={id:'p#9',answer:'2',answerStatus:'공개 정답',choiceNumbers:[1,2]},src=[q];
  const item={kind:'explanation',questionIds:[q.id],title:'가상',body:'설명',answer:'2',options:[{number:1,ox:'X',reason:'가상 1'},{number:2,ox:'O',reason:'가상 2'}]};
  const parse=(items)=>parseResponse(JSON.stringify({format:'yu-study-response',version:1,items}),src);
  assert.match(buildRequest(src,'diagnosis'),/p#9/);assert.equal(parse([item])[0].options.length,2);
  for(const change of [{answer:'1'},{asOf:'2026-02-30'},{questionIds:['unknown']},{options:[item.options[0]]}])assert.throws(()=>parse([{...item,...change}]));
  assert.throws(()=>parse([item,item]));
});

test('printed serials map to the selected source, repeated saves are idempotent, later rounds are independent',()=>{
  const {s,doc}=setup();const b={...doc,id:'b',count:20};s.documents.push(b);
  const id='a'.repeat(64),w={id,hash:'b'.repeat(64),title:'가상',created:new Date().toISOString(),refs:[{doc:'b',number:8},{doc:'d',number:17}],attempts:[]};
  keepWorksheet(s,w);keepWorksheet(s,w);assert.equal(s.worksheets.length,1);
  const first=markWorksheet(s,id,'w1','',[2],false);assert.equal(first.confirmed,false);assert.equal(s.events[0].q,'d#17');
  const backup=structuredClone(s.worksheets);
  const final=markWorksheet(s,id,'w1',first.revision,[2],true);assert.equal(final.confirmed,true);
  assert.equal(s.events.length,1);assert.equal(s.sessions.filter(a=>a.solvedAt).length,0);
  assert.equal(s.reviews.length,1);assert.equal(mergeWorksheets(backup,s.worksheets,new Map())[0].attempts[0].revision,final.revision);
  markWorksheet(s,id,'w2','',[1],true);assert.deepEqual(s.events.map(e=>e.q),['d#17','b#8']);assert.equal(w.attempts.length,2);
  assert.throws(()=>markWorksheet(s,id,'w2','stale',[],false));assert.throws(()=>markWorksheet(s,id,'w3','',[3],false));
});

test('reconstructed mock papers deduplicate different forms and exclude answers under review and already solved groups',async()=>{
  const p={id:'p',pdfHash:'pdf1',exam:'국가직 9급',subject:'행정학',year:'2025'},other={...p,id:'p2',pdfHash:'pdf2'};
  const rows=(id,group,n,status='공개 정답')=>({id:id+'-Q'+n,number:n,parts:['','가상'+group,''],group,status});
  const data={p:[rows('p','g',1),rows('p','h',2),rows('p','f',3,'검토 필요')],p2:[rows('p2','g',2),rows('p2','j',1)]};
  const s=initial();s.officialPapers=[p,other];s.documents=[{id:'my',hash:p.pdfHash,officialPaperId:'p'}];s.events=[{q:'my#1',number:1}];
  const selected=await selectMock(s,{subjects:['행정학'],per:25,from:'2020',to:'2026',unseen:true,excludePrinted:true},p=>data[p.id]);
  assert.deepEqual(selected.selected.map(i=>i.key).sort(),['행정학|group:h','행정학|group:j']);
});
