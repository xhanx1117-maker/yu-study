import assert from 'node:assert/strict';
import {test} from 'node:test';
import {bookletScope,questionEdition,verifiedPermutation,findAutomaticBooklets} from '../src/automatic-booklets.js';

const base={id:'a',form:'가',year:'2019',exam:'국가직 7급',examId:'EXM-2019-01',subject:'행정법',
  sourceExam:'국가직 7급',subjectCode:'49',count:2,available:2,pdfHash:'1'.repeat(64),
  contentHash:'2'.repeat(64),answerHash:'3'.repeat(64)};
const b={...base,id:'b',form:'다',pdfHash:'4'.repeat(64),contentHash:'5'.repeat(64)};
const c={...base,id:'c',form:'나',pdfHash:'6'.repeat(64),contentHash:'7'.repeat(64)};
const row=(number,stem,options,answer)=>({number,parts:['공통 지문',stem,'검토할 보기',...options,'','',''],answer,status:'공개 정답',warnings:[]});
const ga=[row(1,'문제 A',['가설 A1','가설 A2'],'2'),row(2,'문제 B',['가설 B1','가설 B2'],'1')];
const da=[row(1,'문제 B',['가설 B2','가설 B1'],'2'),row(2,'문제 A',['가설 A2','가설 A1'],'1')];
test('matches a bijection of full stems, passages, choices and official correct option content',()=>{
  assert.equal(bookletScope(base),bookletScope(b));
  assert.deepEqual(verifiedPermutation(questionEdition(ga,2),questionEdition(da,2)),[
    {from:1,to:2,choices:[2,1]},{from:2,to:1,choices:[2,1]}
  ]);
  for(const alter of [q=>q.parts[2]='다른 보기',q=>q.parts[0]='다른 공통 지문',
    q=>q.parts[3]='새 선지',q=>q.answer='1',q=>q.visual=true,q=>q.status='가답안',
    q=>q.warnings=['NO_ANSWER'],q=>q.crosscheck='정답 충돌',q=>q.number=2]){
    const copy=structuredClone(da);alter(copy[0]);assert.equal(verifiedPermutation(questionEdition(ga,2),questionEdition(copy,2)),null);
  }
  assert.equal(questionEdition([ga[0],{...ga[0],number:2}],2),null);
  assert.equal(questionEdition(ga.slice(0,1),2),null);
});
test('clusters more than two verified forms; excludes distinct sittings, unavailable keys and ambiguous print forms',async()=>{
  const extra={...b,id:'extra',schedule:'하반기'};
  const sameSignature=()=>questionEdition(ga,2).canonical;
  assert.deepEqual(await findAutomaticBooklets([c,b,base,extra],sameSignature),[[base,b,c]]);
  assert.deepEqual(await findAutomaticBooklets([c,b,base,extra],p=>p.id==='b'?null:sameSignature()),[[base,c]]);
  assert.deepEqual(await findAutomaticBooklets([base,b,{...c,form:'다'}],sameSignature),[]);
  assert.deepEqual(await findAutomaticBooklets([base,{...b,answerHash:'f'.repeat(64)}],sameSignature),[]);
  assert.deepEqual(await findAutomaticBooklets([base,b],sameSignature,()=>false),[]);
});
