import assert from 'node:assert/strict';
import test from 'node:test';
import {reviewedOriginal,originalPageKey} from '../src/original-page-proof.js';
import {resourceIndex} from '../src/study-resources.js';

const id='PRB-13B176FD55676A13',ref=reviewedOriginal({id});
const paper={id,...ref,exam:'국가직 9급',count:20,available:20};
const doc={id:'local-copy',hash:'b'.repeat(64),date:ref.date,exam:paper.exam,year:paper.year,subject:paper.subject,
  form:paper.form,count:20,countKnown:true,type:'기출문제지',filename:'240323 국가 9급 행정학개론-가.pdf'};
const make=(d=doc,p=paper,proofs=[],questions=[])=>resourceIndex({documents:[d],officialPapers:[p],questions},new Set(proofs));

test('separate bank edition requires a current document-bound page proof',()=>{
  const key=originalPageKey(doc,paper);
  assert.ok(key);
  assert.equal(make(doc,paper,[doc.hash+'|'+paper.contentHash]).paperFor(doc),undefined);
  assert.equal(make(doc,paper,[key]).paperFor(doc),paper);
  for(const edit of [{id:'other'},{date:'2024-03-24'},{form:'나'},{autoLink:false},{answerIds:[]},{solutionIds:['manual']},{fileMissing:true}]){
    const d={...doc,...edit};
    assert.equal(make(d,paper,[key]).paperFor(d),undefined);
  }
  assert.equal(make(doc,{...paper,answerHash:'a'.repeat(64)},[key]).paperFor(doc),undefined);
  assert.equal(make(doc,paper,[key],[{doc:doc.id,number:1,solution:{answer:'①'}}]).paperFor(doc),undefined);
});

test('a reviewed 9급 entry leaves unrelated 7급 matches on their normal route',()=>{
  const other={...paper,id:'PRB-2222222222222222',exam:'국가직 7급',grade:'7급',agency:'',pdfHash:'a'.repeat(64)};
  const d={...doc,exam:other.exam,date:'',filename:'별도 시험지'};
  const index=resourceIndex({documents:[d],officialPapers:[paper,{...other,date:''}],questions:[]});
  assert.equal(index.paperFor(d)?.id,other.id);
});
