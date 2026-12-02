import test from 'node:test';
import assert from 'node:assert/strict';
import {themeFixture} from '../scripts/theme-fixture.mjs';
import {themes,validate} from '../src/model.js';
import {classifyExam} from '../src/exam-catalog.js';
import {resourceIndex} from '../src/study-resources.js';
import {collectionIndex,collectionFilters,filterCollection,yearInfo,sortCollection,sampleCollection,sourceRef,volumeRanges} from '../src/collection-model.js';
import {keepPreset,mergeCollections,validateCollections} from '../src/collection-archive.js';
import {targetCountdown,targetBanner} from '../src/exam-target.js';

const {s,assets,bank}=await themeFixture(),catalog=themes({books:s.books,schemaVersion:1}),resources=resourceIndex(s);
const index=await collectionIndex(s,'행정법',{resources,files:new Set(assets.map(a=>a.key)),readBank:p=>bank.get(p.id),readRegions:()=>null});
const f={...collectionFilters(),book:'law-book',themeIds:['law-1','law-2','law-3'],from:'2023',to:'2026'};
const find=(override={})=>filterCollection(index,{...f,...override},catalog);
test('source aliases, inclusive years, multiple themes and completed papers',()=>{
  validate(s);const {matches,unclassified}=find();
  assert.equal(matches.length,75);assert.equal(new Set(matches.map(r=>r.id)).size,75);
  assert.equal(unclassified.length,1);assert.equal(matches.filter(r=>r.done).length,25);
  assert.equal(matches.filter(r=>r.printed).length,1);
  assert.equal(find({unseen:true}).matches.length,50);assert.equal(find({unprinted:true}).matches.length,74);
  assert.equal(find({source:'bank'}).matches.length,25);
  assert.equal(find({source:'library'}).matches.length,75);
  assert.equal(find({exams:['지방직 9급','국가직 9급']}).matches.length,75);
  assert.equal(find({exams:['지방직 9급']}).matches.length,25);
  assert.equal(matches.filter(r=>r.answer==='정답 미등록').length,74);
  assert.equal(find({themeIds:['law-3'],query:'검토할 셋째'}).matches.some(r=>r.number===1),true);
  assert.equal(find({book:'',themeIds:[]}).matches.filter(r=>r.ready==='missing').length,1);
  assert.equal(find({from:'2015',to:'2016'}).matches.length,0);
});
test('the same local PDF with incomplete metadata shares a source, distinct dated sittings survive',async()=>{
  const copy=structuredClone(s),original=copy.documents.find(d=>d.id==='fixture-2025');
  copy.documents.push({...original,id:'local-copy',form:'',exam:'',countKnown:false});
  const build=()=>collectionIndex(copy,'행정법',{resources:resourceIndex(copy),files:new Set(assets.map(a=>a.key)),readBank:p=>bank.get(p.id),readRegions:()=>null});
  assert.equal((await build()).rows.length,index.rows.length);
  copy.documents.push({...original,id:'new-sitting',year:'2018',title:'다른 연도 가상 기출'});
  assert.equal((await build()).rows.length,index.rows.length+25);
  copy.questions.find(q=>q.doc===original.id&&q.number===2).theme='admin-1';
  const cross=(await build()).rows.find(r=>r.doc?.id===original.id&&r.number===2);
  assert.deepEqual(cross.themeIds,[]);assert.equal(cross.review,true);
});
test('cross-sitting repetition is opt-in to merge; shared prompts retain distinct choices',()=>{
  const collapsed=find({collapse:true});
  const available=find().matches[0],absent={...available,id:'missing-copy',ready:'missing'};
  const combined=filterCollection({rows:[absent,available]},{...f,collapse:true},catalog);
  assert.equal(combined.matches[0].id,available.id);assert.equal(combined.collapsed,1);
  assert.equal(collapsed.collapsed,4);assert.equal(collapsed.matches.length,71);
  assert.equal(collapsed.matches.filter(r=>r.number===1).length,1);
  assert.equal(collapsed.matches.filter(r=>r.number===2).length,1);
  assert.equal(find().matches.length,75);
});
test('only the questionable crop is held for review and unconfirmed themes cannot leak into a selected book',async()=>{
  const copy=structuredClone(s),doc=copy.documents.find(d=>d.id==='fixture-2025');
  doc.detected[5].reviewed=false;delete doc.detected[6];
  doc.detected[7].regions[0].shared=true;
  copy.questions.find(q=>q.id===doc.id+'#8').classificationNeedsReview=true;
  const rows=await collectionIndex(copy,'행정법',{resources:resourceIndex(copy),files:new Set(assets.map(a=>a.key)),readBank:p=>bank.get(p.id),readRegions:()=>null});
  const selected=filterCollection(rows,{...f,from:'2025',to:'2025'},catalog);
  assert.equal(selected.matches.length,24);
  assert.deepEqual(selected.pending.map(r=>[r.number,r.cropMessage]),[[5,'다음 문항과의 경계 확인 필요'],[6,'본문 영역 미지정'],[7,'공통 지문만 지정됨']]);
  assert.deepEqual(selected.unclassified.map(r=>r.number),[8]);
  assert.ok(selected.matches.find(r=>r.number===9).ready==='ready');
});
test('date evidence and unclassified reasons stay separate from study dates',()=>{
  assert.equal(find({yearBasis:'held'}).unknownYear,78);
  assert.deepEqual(yearInfo(null,{year:'2027',date:'2026-11-07',recruitmentYear:'2027'}),{held:'2026',examYear:'2026',listed:'2027',recruitment:'2027'});
  const declared=classifyExam('행정법_선발연도2027.pdf',{heading:'국가직 9급 시행연도: 2026 문제지'});
  assert.equal(yearInfo(null,declared).held,'2026');assert.equal(yearInfo(null,declared).recruitment,'2027');
  assert.equal(yearInfo(null,{year:'2027',filename:'행정법_시행연도2026.pdf'}).held,'2026');
  assert.equal(yearInfo(null,{year:'2027',heldYear:'2026',date:'2025-11-03'}).held,'');
  assert.equal(yearInfo(null,{year:'2027'}).held,'');assert.equal(yearInfo(null,{year:'2027'}).examYear,'2027');
  assert.deepEqual(catalog.filter(t=>t.subject==='행정학').map(t=>[t.id,t.partId,t.chapterId]),[
    ['admin-1','part-1','ch-1'],['admin-2','part-1','ch-1'],['admin-3','part-1','ch-2']]);
});
test('drawing never expands bounds and a plan retains every source, including across backup merge',()=>{
  const found=find().matches,ordered=sortCollection(found,f,catalog);
  const left=sampleCollection(found,80,'random',f.themeIds);assert.equal(left.length,75);assert.equal(new Set(left.map(r=>r.id)).size,75);
  const fair=sampleCollection(found.filter(r=>r.themeIds.length===1),9,'balanced',f.themeIds);
  for(const id of f.themeIds)assert.equal(fair.filter(r=>r.themeIds.includes(id)).length,3);
  const plan={id:'collection',mode:'all',title:'가상 권별 모음',created:new Date().toISOString(),volume:40,refs:ordered.map(sourceRef)};
  const archive={collectionPlans:[plan]};keepPreset(archive,'검증 조건',f);validateCollections(archive);
  const moved={};mergeCollections(moved,archive,new Map([['fixture-2026','new-2026']]),{});validateCollections(moved);
  assert.deepEqual(volumeRanges(plan.refs.length,plan.volume),[{start:0,end:40},{start:40,end:75}]);
  assert.equal(moved.collectionPlans[0].refs.length,75);assert.equal(moved.collectionPlans[0].refs.filter(r=>r.doc==='new-2026').length,25);
  assert.deepEqual(moved.collectionPresets[0].filters,f);assert.equal(archive.collectionPlans[0].refs.filter(r=>r.doc==='fixture-2026').length,25);
});
test('Korean midnight, exam day, past exams and undated targets',()=>{
  const target={name:'가상 일정',day:'2027-04-03'};
  assert.equal(targetCountdown(target,'2027-04-02T14:59:59Z').days,1);
  assert.equal(targetCountdown(target,'2027-04-02T15:00:00Z').label,'D-day');
  assert.equal(targetCountdown(target,'2027-04-03T15:00:01Z').state,'시험 경과');
  const banner=targetBanner({...target,secondary:{name:'두 번째 일정',day:'2027-04-05'}},'2027-04-02T15:00:00Z');
  assert.doesNotMatch(banner,/두 번째 일정/);assert.match(banner,/D-day/);assert.match(banner,/2027\.04\.03/);
  assert.match(targetBanner({name:'목표'}),/목표시험 날짜 설정/);
});
test('30000 cached candidates can be searched without reading additional PDFs',()=>{
  const sample=find().matches,rows=Array.from({length:30000},(_,i)=>({...sample[i%sample.length],id:'bench-'+i}));
  const start=performance.now();const filtered=filterCollection({rows},{...f,query:'선지'},catalog);
  const sorted=sortCollection(filtered.matches,f,catalog);
  assert.equal(sorted.length,28800);console.log('30000 cached candidates: search + textbook sort '+Math.round(performance.now()-start)+' ms');
});
