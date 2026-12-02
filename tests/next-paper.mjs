import test from 'node:test';
import assert from 'node:assert/strict';
import {nextPapers} from '../src/next-paper.js';
import {mergeNextPreferences,setNextPreference,validateNextPreferences} from '../src/next-paper-preferences.js';
import {extractCommentary} from '../src/explanation-pdf.js';
import {parseResponse} from '../src/study-exchange.js';

const doc=(id,year,extras={})=>({id,hash:id,title:year+' 국가직 9급',exam:'국가직',grade:'9급',type:'기출문제지',subject:'행정법',count:20,year,...extras});
test('same-subject recommendation respects actual files, sitting, completion and scope',()=>{
  const from=doc('from',2026),older=doc('older',2025),peer=doc('peer',2025,{form:'나'}),fresh=doc('fresh',2024);
  const docs=[from,older,peer,fresh,doc('other',2023,{subject:'영어'}),doc('higher',2022,{grade:'7급'}),doc('missing',2021),doc('trash',2020,{deleted:true})];
  const s={sessions:[{doc:'older',date:'2026-11-29',solvedAt:'2026-11-29',grading:{confirmed:true,wrong:[]}}],questions:[]};
  const index={paperFor:()=>null,notesFor:()=>new Map()},files=new Set(docs.filter(d=>d.id!=='missing').map(d=>d.hash));
  const result=nextPapers(s,from,docs,files,index,{now:new Date('2026-11-30')});
  assert.deepEqual(result.map(r=>r.d.id),['fresh']);
  assert.ok(nextPapers(s,from,docs,files,index,{expanded:true}).some(r=>r.d.id==='higher'));
});

test('official sitting IDs keep separate examinations in the same year and collapse their booklets',()=>{
  const from=doc('from',2026),first=doc('one',2025),otherForm=doc('two',2025),additional=doc('three',2025);
  const docs=[from,first,otherForm,additional];
  const index={paperFor:d=>({examId:d===additional?'additional':d===from?'current':'regular'}),notesFor:()=>new Map()};
  const result=nextPapers({},from,docs,new Set(docs.map(d=>d.hash)),index);
  assert.equal(result.length,2);assert.ok(result.some(r=>r.d===additional));
});
test('personal exclusions follow a sitting across forms and later official links, without grading',()=>{
  const source=doc('from',2026),a=doc('a',2025),b=doc('b',2025,{form:'나'}),c=doc('c',2024);
  const docs=[source,a,b,c],files=new Set(docs.map(d=>d.hash));
  const s={questions:[],sessions:[],events:[],reviews:[]},before=JSON.stringify(s);
  const index={paperFor:()=>null,notesFor:()=>new Map()};
  const rank=()=>nextPapers(s,source,docs,files,index);
  const recommendation=rank()[0],entry={...recommendation,subject:'행정법',title:'2025 국가직 9급 행정법'};
  setNextPreference(s,entry,'solved');
  validateNextPreferences(s.nextPaperPreferences);
  const excluded=structuredClone(s.nextPaperPreferences);
  index.paperFor=d=>({examId:d.year===2025?'regular-2025':'regular-'+d.year});
  assert.deepEqual(rank().map(i=>i.d.id),['c']);
  setNextPreference(s,s.nextPaperPreferences[0],'available');
  const restored=structuredClone(s.nextPaperPreferences);
  assert.equal(nextPapers({...s,nextPaperPreferences:mergeNextPreferences(restored,excluded)},source,docs,files,index).length,2);
  assert.deepEqual(mergeNextPreferences(excluded,restored),restored);
  assert.throws(()=>validateNextPreferences([{id:'x',mode:'skip'}]));
  const {nextPaperPreferences,...study}=s;
  assert.equal(JSON.stringify(study),before);
});
test('identical files share completion across classification changes and appear only once',()=>{
  const hash='a'.repeat(64),from=doc('from',2026),classified=doc('classified',2025,{hash});
  const unknown=doc('unknown','',{title:'자료',grade:'',exam:'',hash}),fresh=doc('fresh',2024);
  const docs=[from,unknown,classified,fresh],files=new Set(docs.map(d=>d.hash));
  const index={paperFor:()=>null,notesFor:()=>new Map()};
  const s={sessions:[{doc:unknown.id,solvedAt:'2026-11-29',date:'2026-11-29'}]};
  assert.deepEqual(nextPapers(s,from,docs,files,index).map(r=>[r.d.id,r.status]),[['fresh','완료 기록 없음']]);
  index.paperFor=d=>({examId:d.id});
  const rows=nextPapers(s,from,docs,files,index,{expanded:true});
  assert.equal(rows.filter(r=>r.d.hash===hash).length,1);
});
test('a cross-device alias asks for an explicit choice if both devices edited the same recommendation',()=>{
  const shared={subject:'행정법',title:'2025 시험',parents:[]};
  const a={...shared,id:'scope',keys:['scope','file'],mode:'skip',revision:'local'};
  const b={...shared,id:'official',keys:['official','scope','file'],mode:'available',revision:'remote'};
  let conflict;
  assert.throws(()=>mergeNextPreferences([a],[b]),e=>{conflict=e.conflict;return Boolean(conflict)});
  const merged=mergeNextPreferences([a],[b],new Map([[conflict.key,'incoming']]));
  assert.equal(merged.length,1);assert.equal(merged[0].mode,'available');
  assert.deepEqual(mergeNextPreferences(merged,[a]),merged);
});
test('ranking reads the wrong occurrence day, repeated items and current goal even before any complete grade',()=>{
  const tagged=doc('themes',2021),other=doc('other',2024),practice=doc('practice',2020,{deleted:true}),local=doc('local',2024,{exam:'지방직'});
  const docs=[tagged,other,practice,local],files=new Set(docs.map(d=>d.hash));
  const index={paperFor:()=>null,notesFor:()=>new Map()};
  const s={targetExam:{name:'2027 지방직 9급'},questions:[practice,tagged].map(d=>({id:d.id+'#1',doc:d.id,number:1,theme:'행정입법'})),
    sessions:[{id:'p1',doc:'practice',date:'2025-01-01'},{id:'p2',doc:'practice',date:'2025-01-02',kind:'worksheet'}],
    events:[{session:'p1',number:1,date:'2026-11-29T15:30:00Z'},{session:'p2',number:1,date:'2026-10-01'}]};
  const rows=nextPapers(s,{subject:'행정법'},docs,files,index,{now:new Date('2026-11-30')});
  assert.equal(rows.find(r=>r.d===tagged).repeated,1);
  assert.equal(rows.find(r=>r.d===tagged).matches,1);
  assert.equal(rows.find(r=>r.d===local).targetMatch,true);
  const neutral=nextPapers({},{subject:'행정법'},[other,local],files,index,{now:new Date('2026-11-30')});
  const offered=new Map([[neutral[0].id,'2026-11-30']]);
  assert.equal(nextPapers({},{subject:'행정법'},[other,local],files,index,{now:new Date('2026-11-30'),offered})[0].id,neutral[1].id);
});
test('extraction requires an explicit boundary and matching original choice order',()=>{
  const q={number:1,parts:['','충분한 길이의 가상 문항입니다','','첫째 선택지','둘째 선택지']};
  const block='1. 충분한 길이의 가상 문항입니다\n① 첫째 선택지\n② 둘째 선택지\n[해설] 이 문항에 대한 출판 자료의 설명입니다.';
  assert.equal(extractCommentary(block,[q]).length,1);
  assert.equal(extractCommentary(block,[{...q,parts:[...q.parts.slice(0,3),...q.parts.slice(3).reverse()]}]).length,0);
  assert.equal(extractCommentary(block+'\n'+block,[q]).length,0);
});
test('an extracted answer cannot overrule a changed question',()=>{
  const q={id:'a',answer:'1',answerStatus:'공개 정답',parts:['','질문','','A','B'],choiceNumbers:[1,2]};
  const item={kind:'explanation',title:'자료',body:'해설 본문',origin:'PDF 발췌',answer:'1',questionIds:['a'],sourceParts:q.parts,options:[],sources:['원문']};
  const parse=(items,source=q)=>parseResponse(JSON.stringify({format:'yu-study-response',version:1,items}),[source]);
  assert.equal(parse([item])[0].origin,'PDF 발췌');assert.throws(()=>parse([item,{...item,title:'변경'}]));
  assert.throws(()=>parse([item],{...q,parts:[...q.parts].reverse()}));
});
