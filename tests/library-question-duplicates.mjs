import assert from 'node:assert/strict';
import test from 'node:test';
import {searchLibraryQuestions} from '../src/library-question-search.js';
import {representativeQuestions,selectionByQuestion} from '../src/library-question-duplicates.js';

const stem='주민참여 제도에 대한 설명으로 옳은 것은?';
const choices=['예산 편성','주민투표','주민소환','정보 공개'];
const question=(overrides={})=>({number:1,parts:['',stem,'',...choices,''],...overrides});
const local=(prefix='',tail='')=>prefix+stem+' ① 예산 편성 ② 주민투표 ③ 주민소환 ④ 정보 공개'+tail;
const crop={regions:[{page:1,x:.1,y:.1,w:.5,h:.2}],reviewed:true};
const doc=(id,questions,overrides={})=>({id,hash:id+'-file',count:30,questions,...overrides});
const ref=h=>({key:h.key,owner:h.owner,number:h.number});
const keys=model=>[...model.hits.values()].flat().map(h=>h.key);
async function lookup(docs,options={}){
  const resources={paperFor:d=>d.questions?d:null,originalsFor:d=>[d]};
  const model=await searchLibraryQuestions(docs,{questions:[]},resources,'주민참여',{
    files:new Set(docs.map(d=>d.hash)),active:()=>true,loadBook:async d=>d.questions,...options});
  const show=(scope=docs,selected=[])=>representativeQuestions(model,scope.map(d=>({d})),selected);
  return {model,show};
}

test('only fully matching stems, passages and options in order collapse, including later pages',async()=>{
  const rows=[
    question(),question({parts:['',stem.normalize('NFD'),'','예산\n  편성',...choices.slice(1),'']}),
    ...[
      ['다른 공통 지문',stem,'',...choices,''],['',stem,'다른 보기',...choices,''],
      ['',stem.replace('옳은','옳지 않은'),'',...choices,''],['',stem,'',...choices.toReversed(),''],
      ['',stem,'',...choices,'다섯째'],['',stem,'',...choices,'다섯째'],
      ['',stem,'',...choices,'다섯째!'],['',stem,'',...choices,'A'],['',stem,'',...choices,'a'],
      ['',stem,'','예산편성',...choices.slice(1),''],['',stem,'',...choices.slice(0,3),'정보 공고','']
    ].map(parts=>question({parts})),question()
  ].map((q,i)=>({...q,number:i+1}));
  const original=structuredClone(rows);
  const {model,show}=await lookup([doc('A',rows),doc('B',[question()])]);
  const view=show();
  assert.deepEqual(keys(view),[1,3,4,5,6,7,9,10,11,12,13].map(n=>'A-Q'+n));
  assert.equal(view.duplicates,4);
  assert.equal(view.hits.has('B'),false);
  assert.equal(model.byId.size,15);
  assert.deepEqual(rows,original);
});

test('printable sources take precedence, a chosen original stays selected through filter changes',async()=>{
  const a=doc('A',[question()]),b=doc('B',[question({number:6})],{detected:{6:crop}});
  const c=doc('C',[question({number:7})],{detected:{7:crop}});
  const {model,show}=await lookup([a,b,c]);
  const picked=ref(model.byId.get('C-Q7'));
  assert.deepEqual(keys(show()),['B-Q6']);
  assert.deepEqual(keys(show([a,b,c],[picked])),['C-Q7']);
  assert.deepEqual(keys(show([a])),['A-Q1']);
  assert.deepEqual(keys(show([c,b])),['C-Q7']);
  const filtered=await lookup([a,b,c],{scope:new Set(['B']),selected:[picked]});
  assert.deepEqual(keys(filtered.show([b],[picked])),['B-Q6']);
  const missing={key:'missing#1'};
  const kept=selectionByQuestion(filtered.model,[picked,ref(filtered.model.byId.get('B-Q6')),missing]);
  assert.deepEqual([...kept.values()],[picked,missing]);
});

test('local PDFs match numbered or unnumbered copies and a complete structured question',async()=>{
  const pdf=doc('PDF',null,{detected:{
    1:{text:local('문 1. ')},2:{text:local('2) ')},3:{text:local('문제 3 ')},4:{text:local()},
    5:{text:local('5.2 ')},6:{text:local('9. ')},7:{text:local('7. ',' ⑤ 기록')},8:{text:local('8. ',' ⑤ 기록')}
  }});
  const {show}=await lookup([pdf,doc('Bank',[question()])]);
  assert.deepEqual(keys(show()),['PDF#5','PDF#6','PDF#7','Bank-Q1']);
  assert.deepEqual(keys(show([pdf])),['PDF#1','PDF#5','PDF#6','PDF#7']);
  const numbered=choices.map((t,i)=>'①②③④'[i]+' '+t);
  const bank=doc('numbered',[question({parts:['',stem,'',...numbered,'']})]);
  assert.deepEqual(keys((await lookup([pdf,bank])).show()),['PDF#5','PDF#6','PDF#7','numbered-Q1']);
});

test('incomplete, ambiguous and image-dependent questions remain individually accessible',async()=>{
  const rows=[question(),question({visual:true}),question({warnings:['선지 누락']}),question({warnings:['NO_EMPHASIS']}),
    ...Array.from({length:2},()=>question({parts:['',stem,'',choices[0],'',choices[2],choices[3],'']}))];
  const docs=[doc('A',rows.map((q,i)=>({...q,number:i+1}))),
    doc('scan',null,{scanned:true,detected:{1:{text:local()}}}),
    doc('local',null,{detected:{1:{text:local(),regions:[{...crop.regions[0],shared:true}]},
      2:{text:local('',' ① 참조')},3:{text:local('',' ① 참조')},4:{text:stem},5:{text:stem}}})];
  const {show}=await lookup(docs);
  assert.equal(keys(show()).length,12);
});

test('a shared passage attached to the preceding option is included in the comparison',async()=>{
  const booklet=(id,passage)=>doc(id,[
    question({parts:['','앞의 문항','','첫째','둘째','셋째','넷째 ※ 다음 글을 읽고 물음에 답하시오. [문 2. ~ 문 3.] '+passage,'']}),
    question({number:2}),question({number:3,parts:['','다른 발문','',...choices,'']})]);
  const {show}=await lookup([booklet('A','문맥 가'),booklet('B','문맥 나'),booklet('C','문맥 가')]);
  assert.deepEqual(keys(show()),['A-Q2','B-Q2']);
});
