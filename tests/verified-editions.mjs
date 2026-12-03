import test from 'node:test';
import assert from 'node:assert/strict';
import {resourceIndex} from '../src/study-resources.js';
import {printedEdition} from '../src/verified-editions.js';

const hashes=['81b4362177de6effb78646a280c3c9da13b3fd3eca4f7a8d1dee6548b967c581',
  '01e019a5b2971c4de23d7f6c059a36134d4d6e9f7e36048e008b315d81dc3ec2'];

for(const hash of hashes){
  const edition=printedEdition(hash);
  const paper={...edition,exam:edition.exam+' 9급',year:'2026',subject:'행정법',count:20,available:20};
  const local={id:'local',type:'문제지',year:paper.year,subject:paper.subject,exam:edition.exam,count:20,hash};
  const original={...local,id:'bank-copy',hash:paper.pdfHash,officialPaperId:paper.id};
  const questions=[{id:'local#1',doc:local.id,number:1,solution:{text:'내 메모'}}];
  const studyNotes=Array.from({length:20},(_,i)=>({id:'note'+i,kind:'explanation',personalExplanation:true,
    questionIds:[paper.id+'-Q'+(i+1)],body:'검증된 해설 '+(i+1)}));
  const state=(documents,officialPapers=[paper])=>({documents,officialPapers,questions,studyNotes});
  test(edition.exam+' alternate PDF reuses all numbered notes without changing either original',()=>{
    const s=state([local,original]),before=structuredClone(s),r=resourceIndex(s);
    assert.equal(r.paperFor(local),paper);assert.equal(r.originalFor(paper),original);
    assert.equal(r.aliases.get(local.id),original.id);assert.equal(r.notesFor(local).size,20);
    assert.equal(r.notesFor(local).get(1).get('local#1').body,'내 메모');
    assert.deepEqual(s,before);
    for(const docs of [[local,{...original,deleted:true}],[{...original,deleted:true},local]]){
      const trash=resourceIndex(state(docs));assert.ok(trash.trashedPapers.has(paper.id));assert.equal(trash.paperFor(local),undefined);
    }
  });
  test(edition.exam+' alternate PDF rejects conflicting labels, changed keys and other catalog editions',()=>{
    for(const override of [{hash:'0'.repeat(64)},{year:'2025'},{grade:'7급'},{subject:'행정학'},
      {round:'제2회'},{schedule:'추가'},{form:'B'},{agency:'경찰청'},{officialPaperId:'other'},{count:25,countLocked:true}]){
      const doc={...local,...override};assert.equal(resourceIndex(state([doc])).paperFor(doc),undefined);
    }
    for(const field of ['pdfHash','answerHash','contentHash','examId','form','exam','id','year']){
      assert.equal(resourceIndex(state([local],[{...paper,[field]:'different'}])).paperFor(local),undefined);
    }
    const peer={...paper,id:'PRB-1234567890ABCDEF',exam:'교육청 9급'};
    assert.equal(resourceIndex(state([local],[peer,paper])).paperFor(local),paper);
    assert.equal(resourceIndex(state([local],[peer])).paperFor(local),undefined);
  });
}
