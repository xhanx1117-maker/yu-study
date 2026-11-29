import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resourceIndex} from '../src/study-resources.js';
import {questionEntry,relatedEntries} from '../src/related-study.js';
import {checkWorksheets} from '../src/worksheet-model.js';

const forms=1200,perForm=25,topics=['성과평가','예산편성','조직구조','정책집행','비용분석','권한배분','책임행정'];
const hex=(number,width)=>number.toString(16).padStart(width,'0'),now='2026-01-01T10:00:00Z';
const documents=[],officialPapers=[],questions=[],studyNotes=[],worksheets=[];
const sourceRows=[];
for(let i=1;i<=forms;i++){
  const id='PRB-'+hex(i,16).toUpperCase(),hash=hex(i,64);
  const p={id,examId:'EXM-'+i,subject:i%2?'행정학':'행정법',exam:'시험 '+i,year:String(2026-(i%10)),form:'가',grade:'9급',count:perForm,pdfHash:hash};
  officialPapers.push(p);
  const doc={...p,id:'paper-'+i,hash,officialPaperId:id,type:'시험지'};documents.push(doc);
  for(let n=1;n<=perForm;n++){
    const key=id+'-Q'+n,term=topics[(i+n)%topics.length];
    questions.push({id:doc.id+'#'+n,doc:doc.id,number:n});
    sourceRows.push({paper:p,q:{id:key,number:n,group:key,parts:['',term+' 관련 연습 '+n,'개념 '+term,'계측 조건 유지','측정 시점 대조','','','']}});
    if(n%5===0)studyNotes.push({id:'note-'+key,kind:'explanation',officialIds:[key],questionIds:[key]});
  }
}
for(let i=0;i<3000;i++){
  const doc=documents[i%forms],id=hex(i+1,64);
  worksheets.push({id,hash:id,title:'합성 문제지 '+i,created:now,attempts:[],refs:Array.from({length:perForm},(_,j)=>({doc:doc.id,number:j+1}))});
}
const time=(fn)=>{const start=performance.now(),value=fn();return [value,Math.round((performance.now()-start)*10)/10]};
const [index,linkMs]=time(()=>resourceIndex({documents,officialPapers,questions,studyNotes}));
assert.equal(index.local.size,forms);
assert.equal(documents.reduce((total,d)=>total+index.notesFor(d).size,0),6000);
const [rows,indexMs]=time(()=>sourceRows.map(({paper,q})=>({paper,row:questionEntry(q)})));
const [matches,searchMs]=time(()=>rows.filter(x=>x.row.text.includes('예산편성')));
assert.ok(matches.length>1000);
const first={...rows[0].row,...{subject:rows[0].paper.subject,examId:rows[0].paper.examId}};
const [recommendations,relatedMs]=time(()=>relatedEntries(first,rows,new Map(),5));
assert.equal(recommendations.length,5);
const docs=new Map(documents.map(d=>[d.id,d]));
const [,worksheetMs]=time(()=>checkWorksheets(worksheets,docs));
console.log(JSON.stringify({forms,questions:rows.length,notes:studyNotes.length,worksheets:worksheets.length,printReferences:worksheets.length*perForm,linkMs,indexMs,searchMs,hits:matches.length,relatedMs,worksheetMs}));
