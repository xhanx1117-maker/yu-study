import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcilePaperCounts} from '../src/paper-counts.js';
import {resourceIndex,readableNoteNumbers} from '../src/study-resources.js';
import {gradeSummary} from '../src/paper-grading.js';
import {printedQuestionCount} from '../src/exam-regions.js';
import {classifyExam} from '../src/exam-catalog.js';

const hash='6007a5cc8e0ef419da92710cd43ef475ae561cc75c5dccc79891e130e0c4c25e';
const paper={id:'pdf',type:'기출문제지',subject:'행정학',exam:'국가직 7급',year:'2026',hash,count:20,countKnown:false};
const notesFor=(d,n)=>Array.from({length:n},(_,i)=>({id:'note'+i,kind:'explanation',localPaperHash:d.hash,
  questionIds:[d.id+'#'+(i+1)],body:'근거 '+(i+1),answer:'1'}));
test('restore all 25 answer slots without changing old grades, mistakes or notes',()=>{
  const d={...paper},s={documents:[d],studyNotes:notesFor(d,25),questions:[{id:'pdf#3',doc:'pdf',number:3}],
    sessions:[{doc:'pdf',grading:{confirmed:true,total:20,wrong:[3]}}],events:[{number:3}]};
  const before=structuredClone(s);
  const readable=()=>readableNoteNumbers(resourceIndex(s).notesFor(d),d.count);
  assert.equal(readable().size,20);
  assert.equal(reconcilePaperCounts(s),1);
  assert.deepEqual([...readable()],Array.from({length:25},(_,i)=>i+1));
  assert.equal(reconcilePaperCounts(s),0);
  assert.deepEqual(s,{...before,documents:[{...paper,count:25,countKnown:true}]});
  assert.deepEqual(gradeSummary(s.sessions[0]),{total:20,correct:19,wrong:1,score:95});
});
test('only unconfirmed original files with exact evidence are expanded',()=>{
  for(const change of [{countKnown:true},{countLocked:true},{deleted:true},{combined:true},{generatedItem:{}},
    {practicePaper:{}},{bankOnly:true},{officialPaperId:'other'},{count:15},{type:'정답지'},{type:'해설지'},
    {type:'문제·해설 혼합'},{hash:'f'.repeat(64)},{hash:hash.slice(0,32)}]){
    assert.equal(reconcilePaperCounts({documents:[{...paper,...change}]}),0);
  }
  const d={...paper};
  assert.equal(reconcilePaperCounts({documents:[d],questions:[{doc:d.id,number:26}]}),0);
  assert.equal(reconcilePaperCounts({documents:[d],officialPapers:[{pdfHash:hash,subject:d.subject,count:20}]}),0);
  assert.equal(reconcilePaperCounts({documents:[d]}),1);
  assert.equal(d.count,25);
});
test('a complete matching set of local explanations or an exact official original can restore a new PDF',()=>{
  const d={...paper,hash:'b'.repeat(64)},all=notesFor(d,25);
  for(const n of [{hiddenAt:'today'},{localPaperHash:hash},{questionIds:['other#25']},{answer:''},{body:''},{kind:'note'}]){
    const studyNotes=[...all.slice(0,24),{...all[24],...n}];
    assert.equal(reconcilePaperCounts({documents:[d],studyNotes}),0);
  }
  for(const studyNotes of [all.slice(1),[...all.slice(0,24),all[0]],notesFor(d,26),notesFor(d,20)]){
    assert.equal(reconcilePaperCounts({documents:[d],studyNotes}),0);
  }
  const second={...d,id:'second',hash:'d'.repeat(64),officialPaperId:'official'};
  const officialPapers=[{id:'official',pdfHash:second.hash,subject:d.subject,count:40}];
  assert.equal(reconcilePaperCounts({documents:[d,second],officialPapers,studyNotes:all}),2);
  assert.deepEqual([d.count,second.count],[25,40]);
});
test('fresh imports of verified scans and booklets with a blank last page retain the printed total',()=>{
  const examples=[
    ['058b7b6e212b90812bb54d46d73969f8c5b9bc99f23d32b13c01b7cec2999e10',25],
    ['08ce26f4a1d0831fce82f461ad6aee77d7c3d447b887c7405a0e642de0e32bce',40],
  ];
  for(const [hash,expected] of examples){
    const d={...classifyExam('기출문제지.pdf',{scanned:true}),id:'fresh',hash};
    assert.equal(reconcilePaperCounts({documents:[d]}),1);
    assert.equal(d.count,expected);
    assert.equal(d.countKnown,true);
  }
});
test('new imports require a single sequence of numbers and matching choice counts',()=>{
  const rows=n=>Array.from({length:n},(_,i)=>({str:(i+1)+'. 질문 ① 가 ② 나 ③ 다 ④ 라'}));
  const page=rows(25);
  assert.equal(printedQuestionCount([page.slice(0,13),page.slice(13)]),25);
  assert.equal(printedQuestionCount([rows(40)]),40);
  for(const pages of [[rows(20)],[rows(20),rows(20)],[page.slice(1)],[rows(24),[{str:'25. 예시'}]],
    [page,rows(1)],[page,[]],[[...rows(24),page[0]]]])assert.equal(printedQuestionCount(pages),0);
  const probe={numberedCount:25};
  assert.equal(classifyExam('기출문제지.pdf',probe).count,25);
  assert.equal(classifyExam('정답지.pdf',probe).countKnown,false);
  assert.equal(classifyExam('해설지.pdf',probe).countKnown,false);
  assert.equal(classifyExam('기출문제지.pdf',{...probe,explicitCount:20}).count,20);
});
