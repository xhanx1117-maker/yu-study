import test from 'node:test';
import assert from 'node:assert/strict';
import {b5Catalog} from '../src/b5-types.js';
import {guideBooks,guidePage,editionSubjects,combinedHash,pageLabel,topicResolver,reviewTopics} from '../src/guide-catalog.js';
import {oxSources,oxOptions,collectOx,statementKey} from '../src/ox-model.js';
import {paperStudyHashes,oxKey,changeBookmark,storeOx,validatePaperStudy,mergePaperStudy,markOx} from '../src/paper-study-model.js';
import {exposureRates} from '../src/performance.js';
import {recentOutputs} from '../src/output-log.js';
import {oxLayout,fitOxLayout} from '../src/ox-layout.js';

const h='a'.repeat(64),pHash='b'.repeat(64),keyHash='c'.repeat(64),date='2026-10-12';
const makeTheme=(subject,n)=>({id:(subject==='행정법'?'AL-':'PA-')+String(n).padStart(subject==='행정법'?2:3,'0'),subject,number:String(n),title:'테마 '+n});
const law=makeTheme('행정법',68),other=makeTheme('행정법',31),pa=makeTheme('행정학',123);
const ref={doc:'one',number:2,option:3,hash:h};
const doc={id:'one',subject:'행정법',hash:h,title:'사례 연습',count:20};
const parts=['','회의 기록에 대한 설명으로 옳은 것은?','','회의는 오전에 시작되었다.','참석자가 일곱 명이었다.','공개 회의로 진행되었다.','회의가 정오에 끝났다.'];
const note={kind:'explanation',subjects:['행정법'],personalExplanation:true,checkedAt:date,sources:['회의록'],answer:'1',
  law:{status:'검토 완료',atExam:'회의록 내용과 일치한다.',current:'회의록 내용과 일치한다.',checkedAt:date},
  options:['O','X','X','X'].map((ox,i)=>({number:i+1,ox,reason:'근거 '+(i+1)}))};
function input(){return structuredClone({doc,number:2,topics:[law,other],parts,answer:{answer:'1',status:'공개 정답'},notes:[note]})}
function paper(){return {id:'practice',subject:'행정법',created:date,problem:pHash,solution:keyHash,revision:'v1',refs:[{...ref,fingerprint:'f'.repeat(64)}]}}

test('reading guides cover all 340 positions inside their own editions',()=>{
  const all=[...b5Catalog,...Array.from({length:81},(_,n)=>makeTheme('행정법',n+1)),...Array.from({length:171},(_,n)=>makeTheme('행정학',n+1))];
  assert.equal(all.length,340);
  assert.equal(reviewTopics([all,all]).length,340);
  for(const topic of all){
    const {start,end,subject}=guidePage(topic);
    assert.equal(subject,topic.subject);
    assert.ok(start>0&&end>=start&&end<=guideBooks[subject].size);
    if(topic.guide)assert.equal(start,topic.page);
  }
  assert.equal(pageLabel(guidePage(law)),'57~58쪽');
  assert.equal(pageLabel(guidePage(pa)),'41쪽');
  assert.equal(pageLabel(guidePage(other)),'24쪽');
  assert.equal(guidePage(makeTheme('행정학',171)).start,61);
  assert.deepEqual(reviewTopics([[pa,law,other],[law]]).map(t=>t.id),['AL-31','AL-68','PA-123']);
  for(const t of [undefined,{...pa,subject:'행정법'},{...law,enabled:false},{...law,id:'custom'},makeTheme('행정법',82),
    {...b5Catalog[0],code:'test'}])assert.equal(guidePage(t),undefined);
  assert.deepEqual(editionSubjects(combinedHash),['국어','영어']);
  assert.deepEqual(editionSubjects(h),[]);
});
test('local tags take priority, cleared/unconfirmed tags and another subject never leak through',()=>{
  const state={bankTags:[{id:'x-Q1',theme:other.id},{id:'x-Q2',theme:other.id},{id:'x-Q3',theme:other.id}],questions:[
    {id:'one#1',theme:law.id,secondary:[other.id,pa.id,law.id]},
    {id:'one#2',theme:null,editVersions:{theme:{}}},{id:'one#4',classificationNeedsReview:true,theme:law.id},
    {id:'ko#1',theme:'b5-L06',secondary:['b5-E02']}]};
  const topic=topicResolver(state,{paperFor:()=>({id:'x'})},[law,pa,other]);
  assert.deepEqual(topic(doc,1),[law,other]);assert.deepEqual(topic(doc,2),[]);
  assert.deepEqual(topic(doc,3),[other]);assert.deepEqual(topic(doc,4),[]);
  assert.deepEqual(topic({...doc,deleted:true},3),[]);
  assert.deepEqual(topic({subject:'국어',id:'ko'},1).map(t=>t.id),['b5-L06']);
});
test('OX carries the same concise exam label as the reader without losing the form or changing the source',()=>{
  const row=input();
  Object.assign(row.doc,{type:'기출문제지',year:'2025',exam:'지방직 9급',title:'2025 지방직 9급 행정법총론',form:'B'});
  const [item]=oxOptions(row).items;
  assert.equal(item.source,'2025 지방직 9급 행정법');
  assert.equal(item.form,'B');
  assert.equal(row.doc.title,'2025 지방직 9급 행정법총론');
});

test('OX requires explicit independent verdicts and respects a negative stem',()=>{
  const x=input();x.notes[0].options.reverse();
  const first=oxOptions(x).items.find(v=>v.ref.option===1);
  assert.equal(first.verdict,'O');assert.equal(first.statement,parts[3]);assert.equal(first.topic.start,57);
  x.parts[1]='회의 기록에 대한 설명으로 옳지 않은 것은?';
  assert.equal(oxOptions(x).items.length,0);
  for(const opt of x.notes[0].options)opt.ox=opt.ox==='X'?'O':'X';
  assert.equal(oxOptions(x).items.find(it=>it.ref.option===1).verdict,'X');
  x.notes[0].options.splice(0,1);
  assert.equal(oxOptions(x).items.length,0);
});
test('source mismatch, context gaps, law changes, combination and conflicting answers are blocked',()=>{
  for(const edit of [
    v=>{v.doc.subject='영어'},v=>{v.doc.deleted=true},v=>{v.number=0},v=>{v.doc.practicePaper={}},
    v=>{v.question={lawReview:'검토 필요'}},v=>{v.notes[0].law=null},
    v=>{v.notes[0].law.current='개정 후에는 정답이 달라진다.'},
    v=>{v.notes[0].law.status='확인 전'},v=>{v.notes[0].editedByUser=true},
    v=>{v.notes[0].sourceFileHash=pHash},v=>{v.notes[0].answerComparison={sourceFileHash:pHash}},
    v=>{v.notes[0].checkedAt='2025-02-31'},v=>{v.notes[0].sources=[]},v=>{v.notes[0].options[0].reason=''},
    v=>{v.notes[0].sourceParts=parts;v.parts[3]='다른 문장으로 교체되었다.'},
    v=>{v.parts[1]='다음 지문에 대한 설명으로 옳은 것은?'},v=>{v.parts[1]='옳은 것을 모두 고른 것은?'},
    v=>{v.parts[4]='ㄱ. 자료가 있다.'},v=>{v.parts[4]=v.parts[5]},v=>{v.parts[4]=''},
    v=>{v.answer.answer='1, 4'},v=>{v.answer.answer='2'},v=>{v.answer.status='잠정 정답'},
    v=>{v.answer.warnings=['책형 확인']},v=>{v.warning='자료 대조 실패'},
    v=>{v.notes.push({...structuredClone(note),options:[{number:1,ox:'X'}]})}
  ]){
    const v=input();edit(v);
    assert.equal(oxOptions(v).items.length,0,String(edit));
  }
});
test('keep the common case and a meaningful heading, including explanatory particles',()=>{
  const v=input();
  v.parts[1]='회의는 오전에 시작되었다. 이에 대한 설명으로 옳은 것은?';
  assert.equal(oxOptions(v).items[0].context,'회의는 오전에 시작되었다.');
  v.parts[1]='신제도주의에 대한 설명 중 옳은 것은?';
  assert.equal(oxOptions(v).items[0].heading,'신제도주의');
  v.parts[1]='다음 사례에 대한 설명으로 옳은 것은?';v.parts[2]='다섯 명이 오전에 모였다.';
  assert.equal(oxOptions(v).items[0].context,v.parts[2]);
  v.doc.subject='행정학';v.notes[0].subjects=['행정학'];delete v.notes[0].law;
  v.notes[0].body='시험 당시 규정을 적용했다.';
  assert.match(oxOptions(v).reason,/기준/);
});

test('paper mistakes use confirmed choices only and remap worksheet serials to source numbers',()=>{
  const grading={confirmed:true,wrong:[2,4],uncertain:[5],details:{2:{choice:3},5:{choice:4}}};
  const aux={...doc,id:'two',subject:'행정학'};
  const s={documents:[doc,aux],sessions:[{doc:doc.id,date,grading},{doc:doc.id,date,grading:{...grading,confirmed:false}},
    {kind:'worksheet',doc:doc.id,date,grading}],worksheets:[{refs:[{doc:aux.id,number:7},{doc:doc.id,number:2}],
      attempts:[{created:date,confirmed:true,wrong:[1,2],details:{1:{choice:1},2:{choice:3}}}]}]};
  const source=oxSources(s,'행정법');
  assert.equal(source.length,1);assert.deepEqual(source[0].ref,ref);assert.equal(source[0].count,2);
  assert.equal(oxSources(s,'행정학')[0].ref.number,7);
  const auto=collectOx(source,[input()]).items;
  assert.equal(auto.length,1);assert.equal(auto[0].verdict,'X');assert.equal(auto[0].count,2);
  assert.equal(collectOx([{...source[0],ref:{...ref,option:1}}],[input()]).items.length,0);
  const marked=changeBookmark(s,{...ref,option:1},true);
  assert.equal(collectOx(oxSources(s,'행정법'),[input()]).items.length,2);
  changeBookmark(s,marked,false,marked.revision);
  assert.equal(oxSources(s,'행정법').length,1);
});
test('bank-only sources, deleted papers, stale references and removed bookmarks',()=>{
  const s={documents:[],officialPapers:[{...doc,hash:undefined,pdfHash:h}]};
  const mark=changeBookmark(s,ref,true);
  assert.equal(oxKey(oxSources(s,doc.subject)[0].ref),oxKey(ref));
  assert.throws(()=>changeBookmark(s,ref,false,'stale'));
  assert.throws(()=>changeBookmark(s,{...ref,hash:pHash},true));
  s.libraryCards=[{id:doc.id,deleted:true}];
  assert.deepEqual(oxSources(s,doc.subject),[]);
  assert.throws(()=>changeBookmark(s,mark,false,mark.revision));
  s.libraryCards=[];changeBookmark(s,mark,false,mark.revision);
  assert.deepEqual(oxSources(s,doc.subject),[]);
});
test('same text is folded once, while conflicting OX sources are both removed',()=>{
  const x=input(),y=input();y.number=4;
  const src=[2,4].map(number=>({ref:{...ref,number},date,auto:true,count:1}));
  assert.equal(collectOx(src,[x,y]).items[0].count,2);
  y.parts[1]='회의 기록에 대한 설명으로 옳지 않은 것은?';
  for(const o of y.notes[0].options)o.ox=o.ox==='O'?'X':'O';
  const result=collectOx(src,[x,y]);
  assert.equal(result.items.length,0);assert.equal(result.excluded.get('동일 문장 판정 불일치'),2);
  const a={subject:'행정학',statement:'이 제도는 공청회를 거친다.',heading:'제도 1'};
  assert.notEqual(statementKey(a),statementKey({...a,heading:'제도 2'}));
  assert.notEqual(statementKey(a),statementKey({...a,context:'예외'}));
});
test('OX grading stays separate, supports correction and follows the most recent saved result',()=>{
  const s={documents:[doc],sessions:[],events:[]};storeOx(s,paper());
  assert.throws(()=>markOx(s,paper(),[0]));
  assert.throws(()=>markOx(s,paper(),[1,1]));
  const graded=markOx(s,paper(),[1]);
  assert.equal(oxSources(s,'행정법')[0].repeat,true);
  assert.throws(()=>markOx(s,paper(),[]));
  markOx(s,graded,[]);
  assert.deepEqual(oxSources(s,'행정법'),[]);assert.deepEqual(s.sessions,[]);assert.deepEqual(s.events,[]);
  assert.deepEqual(paperStudyHashes(s),[pHash,keyHash]);
  for(const data of [{wrong:[2],graded:date},{graded:date},{wrong:[]},{solution:pHash},{refs:[]}])
    assert.throws(()=>validatePaperStudy({oxPapers:[{...paper(),...data}]}));
});
test('archive merges retain tombstones, remote grades, shared B5 and remapped source links',()=>{
  const old={documents:[doc],studyGuides:{국어:combinedHash},oxPapers:[paper()]};
  const mark=changeBookmark(old,ref,true),local=structuredClone(old),remote=structuredClone(old);
  remote.studyGuides={행정법:guideBooks.행정법.hash};
  changeBookmark(remote,mark,false,mark.revision);markOx(remote,paper(),[1]);
  mergePaperStudy(local,remote,new Map());
  assert.equal(local.oxMarks[0].keep,false);assert.deepEqual(local.oxPapers[0].wrong,[1]);
  assert.equal(paperStudyHashes(local).length,4);validatePaperStudy(local);
  const empty={};
  mergePaperStudy(empty,local,new Map([['one','kept']]));
  assert.equal(empty.oxPapers[0].refs[0].doc,'kept');assert.equal(empty.oxMarks[0].doc,'kept');
  assert.throws(()=>validatePaperStudy({studyGuides:{행정학:combinedHash}}));
  const branch=structuredClone(old);markOx(branch,paper(),[]);
  assert.throws(()=>mergePaperStudy(branch,remote,new Map()),/두 기기/);
});
test('new vs repeat counts use global exposure and the strongest outcome from a single sitting',()=>{
  const rows=[{subject:'국어',day:date,entries:[{key:'a',first:true,wrong:false},{key:'a',first:false,wrong:true},
    {key:'b',first:false,flag:true}]},{subject:'영어',day:date,entries:[{key:'c',first:true,wrong:false}]},
    {subject:'국어',day:'2026-10-13',entries:[{key:'a',first:false,wrong:false}]}];
  assert.deepEqual(exposureRates(rows,{subject:'국어',to:date}),[{subject:'국어',first:{correct:0,total:1},repeat:{correct:1,total:1}}]);
  assert.equal(exposureRates(rows,{from:'2026-10-13'})[0].repeat.correct,1);
  assert.deepEqual(exposureRates(rows,{subject:'행정학'}),[]);
});
test('recent print links fold exact reprints only and never mutate historical exports',()=>{
  const log=['A','A','B','B','A',null,null].map((sheet,i)=>({id:String(i),title:'동일 제목',at:'2026-10-1'+i,
    type:i===2?'정답표':'문제지',sheetIds:sheet?[sheet]:undefined,count:10}));
  const copy=structuredClone(log);
  assert.deepEqual(recentOutputs(log).map(e=>e.id),['6','5','4','3','2']);
  assert.deepEqual(recentOutputs(log,'2026-10-14').map(e=>e.id),['6','5']);
  assert.deepEqual(log,copy);
});

test('questions and keys align on the same page and column when page counts permit',()=>{
  const [left,right]=oxLayout([30,28,33,30,21],[25,24,20,28,31],100);
  assert.deepEqual(left,right);
  assert.deepEqual(left.flat(2).map(x=>x.height),[30,28,33,30,31]);
  assert.equal(left.length,1);
  for(const col of left.flat())assert.ok(col.reduce((n,x)=>n+x.height,0)<=100);
});

test('paired printing never spends more sheets or drops an item to force alignment',()=>{
  for(const [q,a,expected] of [
    [[60,30,60],[30,60,30],[1,1]],
    [[60,60,60,60,60],[20,20,20,20,20],[3,1]],
    [[40],[27],[1,1]]
  ]){
    const pages=oxLayout(q,a,100);
    assert.deepEqual(pages.map(x=>x.length),expected);
    for(const side of pages)assert.deepEqual(side.flat(2).map(x=>x.i),q.map((_,i)=>i));
  }
  assert.throws(()=>oxLayout([10,101],[15,25],100),/2번/);
});

test('compact OX keys save a page without squeezing questions or shrinking ties',()=>{
  const q=Array(12).fill(41),sizes=[45,42,41].map(n=>Array(12).fill(n));
  const ordinary=fitOxLayout(q,sizes.slice(0,2),249);
  assert.equal(ordinary.spacing,0);
  assert.equal(ordinary.pages[1].length,2);
  const compact=fitOxLayout(q,sizes,249);
  assert.equal(compact.spacing,2);
  assert.deepEqual(compact.pages.map(side=>side.length),[1,1]);
  assert.deepEqual(compact.pages[0].flat(2).map(b=>b.height),q);
  assert.deepEqual(compact.pages[1].flat(2).map(b=>b.i),q.map((_,i)=>i));
  const longer=fitOxLayout(Array(12).fill(43),[sizes[0],sizes[2],Array(12).fill(39)],249);
  assert.equal(longer.spacing,1);
  assert.deepEqual(longer.pages.map(side=>side.length),[2,1]);
  assert.ok(longer.pages[0].flat(2).every(b=>b.height>=43));
  assert.throws(()=>fitOxLayout([20],[[260],[250]],249),/1번/);
});

test('a full fractional second column keeps its split, including at the bottom of the A4 page',()=>{
  for(const heights of [[112.1,128.3,177.2,71.8],[153.6,160.6,88.4],
    [68.1,29.099999999999998,33.8,68.94999999999999,61.1,61.7,57.849999999999994,68.35]]){
    for(const pages of oxLayout(heights,heights,249)){
      assert.equal(pages.length,1);
      assert.deepEqual(pages.flat(2).map(x=>x.height),heights);
      for(const col of pages[0])assert.ok(col.length&&col.reduce((s,b)=>s+b.height,0)<=249);
    }
  }
});
