import assert from 'node:assert/strict';
import test from 'node:test';
import {isSearchWorksheet} from '../src/worksheet-model.js';
import {readingNavigation} from '../src/reading-navigation.js';

// Exercise the actual paper and note resolvers with a read-only stand-in for
// the two IndexedDB lookups (ordered-paper proofs and individual blobs).
const files=new Map();
function request(result,tx){
  const req={result};
  queueMicrotask(()=>{req.onsuccess();tx?.oncomplete?.()});
  return req;
}
globalThis.IDBKeyRange={bound:(from,to)=>[from,to]};
globalThis.indexedDB={open:()=>request({
  transaction(){
    return {objectStore(){return {getAll:()=>request([],this),get:key=>request(files.get(key))}}};
  }
})};
const {sheetLabel,sheetReadings}=await import('../src/sheet-readings.js');
const {markedRows}=await import('../src/choice-index.js');
const doc=(id,extras={})=>({id,title:id,hash:id,type:'시험지',subject:'행정학',year:'2026',exam:'국가직',grade:'9급',form:'가',count:3,...extras});
const ref=(doc,number)=>({doc,number});
const note=(id,q,body,extra={})=>({id,kind:'explanation',questionIds:[q],body,...extra});

test('a marked review reuses the source reading even for an external-only crop and repeated slots',async()=>{
  const source=doc('external',{externalRegions:true}),sheet={refs:[ref('external',2),ref('external',1),ref('external',2)]};
  const s={documents:[source],questions:[],studyNotes:[note('n','external#2','설명')]};
  const regions=[{page:2,x:0,y:0,w:.55,h:.2}];
  files.set('auto-regions:external:external',{2:{text:'둘째 문항',regions}});
  const expected=await sheetReadings(s,sheet);
  const rows=await markedRows(s,sheet,{wrong:[3,1,3,22],uncertain:[3,0]});
  assert.deepEqual(rows,[expected[0],expected[2]]);
  assert.deepEqual(rows[1].crop.question.regions,regions);
  assert.equal(rows[0].text,'둘째 문항');
  assert.deepEqual((await markedRows(s,sheet,{uncertain:[2]})).map(r=>r.serial),[2]);
  files.delete('auto-regions:external:external');
});

test('search reader recognizes stored 0.25.0 worksheets without changing unrelated exports',()=>{
  for(const title of ['문항 검색 · 주민참여','검색 선택 문항']){
    const legacy={title};
    assert.ok(isSearchWorksheet(legacy));
    assert.deepEqual(legacy,{title});
    assert.equal(isSearchWorksheet({...legacy,daily:true}),false);
    assert.equal(isSearchWorksheet({...legacy,planId:'book'}),false);
    assert.equal(isSearchWorksheet({...legacy,numbering:'four-subject-v1'}),false);
  }
  assert.ok(isSearchWorksheet({title:'학습용 모음',fromSearch:true}));
  assert.equal(isSearchWorksheet({title:'모의고사'}),false);
});

test('labels retain printed serials, batch numbering and per-subject numbering',()=>{
  const sheet={refs:Array(100)};
  assert.equal(sheetLabel(sheet,26),'26번');
  assert.equal(sheetLabel({...sheet,batchSize:25},51),'제3회 1번');
  const numbered={...sheet,numbering:'four-subject-v1'};
  assert.deepEqual([1,26,51,100].map(n=>sheetLabel(numbered,n)),['국어 1번','영어 1번','행정법 1번','행정학 25번']);
});

test('a combined review reuses printed numbers without mixing the marks, sources or partial last round',()=>{
  const sheet={batchSize:20,refs:Array.from({length:58},(_,i)=>ref(i%2?'a':'b',i+1))};
  const nav=readingNavigation(sheet,{wrong:[2,21,58],uncertain:[1,42]},41);
  assert.deepEqual(nav.subjects,['제1회','제2회','제3회']);
  assert.equal(nav.view().item.label,'제3회 1번');
  assert.equal(nav.view().items.length,18);
  nav.scope('오답');
  assert.equal(nav.view().item.number,18);
  assert.equal(nav.view().item.ref,sheet.refs[57]);
  nav.subject('제1회');nav.scope('△');
  assert.equal(nav.view().item.serial,1);
  nav.subject('제2회');nav.scope('오답');
  assert.equal(nav.view().item.serial,21);
  nav.subject('제3회');nav.select(1);
  assert.equal(nav.view().item.serial,58);
  assert.ok(nav.all.every(item=>item.label===sheetLabel(sheet,item.serial)));
});

test('interleaved documents and repeat occurrences keep printed order, private and manual explanations',async()=>{
  const s={documents:[doc('a'),doc('b')],questions:[
    {...ref('b',2),id:'b#2',solution:{answer:'1',text:'직접 쓴 해설'},text:'주민참여 예산제'}
  ],studyNotes:[note('previous','a#2','과거 해설'),note('private','a#2','개인 해설',{personalExplanation:true,answer:'3'}),
    note('hidden','a#3','숨김',{hiddenAt:'2026-12-13'}),note('mismatch','a#3','다른 판본',{localPaperHash:'other'})]};
  const sheet={refs:[{...ref('a',2),occurrence:'1'},ref('b',2),ref('a',3),{...ref('a',2),occurrence:'2'}]};
  const before=structuredClone(s),groups=[];
  const rows=await sheetReadings(s,sheet,{onRows:batch=>groups.push(batch.map(r=>r.serial))});
  assert.deepEqual(groups,[[1,3,4],[2]]);
  assert.deepEqual(rows.map(r=>[r.doc.id,r.number,r.answer.answer,r.notes.map(n=>n.body)]),[
    ['a',2,'3',['개인 해설']],['b',2,'1',['직접 쓴 해설']],['a',3,undefined,[]],['a',2,'3',['개인 해설']]]);
  assert.equal(rows[1].text,'주민참여 예산제');
  assert.equal(rows[1].notes[0].title,'원문 2번 해설');
  assert.deepEqual(s,before);
});

test('official answers, held keys and shared passages survive printing only part of a booklet',async()=>{
  const paper={id:'PRB-1234567890ABCDEF',subject:'행정학',year:'2026',exam:'국가직 9급',form:'가',
    count:3,available:3,contentHash:'bank',pdfHash:'local'};
  const questions=[1,2,3].map(number=>({
    number,id:paper.id+'-Q'+number,source:'정답표',group:'',warnings:[],status:number===3?'검토 필요':'공개 정답',
    answer:number===3?'':'2',parts:['','발문','','하나','둘','셋',number===1?'넷 ※ 다음 글을 읽고 물음에 답하시오. [문 2~문 3] 공통 지문':'넷','']
  }));
  files.set('bank',new Blob([JSON.stringify(questions)]));
  const s={documents:[doc('local',{officialPaperId:paper.id})],officialPapers:[paper],
    questions:[{...ref('local',2),id:'local#2',solution:{answer:'1'}}],
    studyNotes:[note('one',paper.id+'-Q2','문항별 해설'),note('two',paper.id+'-Q3','보류',{answer:'3'})]};
  const rows=await sheetReadings(s,{refs:[ref('local',3),ref('local',2)]});
  assert.deepEqual(rows.map(r=>r.parts?.[0]),['공통 지문','공통 지문']);
  assert.equal(rows[0].answer.status,'검토 필요');
  assert.ok(!rows[0].answer.answer);
  assert.equal(rows[1].answer.answer,'2');
  assert.equal(rows[1].notes[0].body,'문항별 해설');
  assert.deepEqual(rows.map(r=>r.warning),['','']);
  const bankOnly={...s,documents:[],questions:[]};
  const [virtual]=await sheetReadings(bankOnly,{refs:[ref(paper.id,2)]});
  assert.equal(virtual.doc.bankOnly,true);
  assert.equal(virtual.answer.answer,rows[1].answer.answer);
  assert.deepEqual(virtual.notes,rows[1].notes);
});

test('identical copies with conflicting manual keys stay ungraded and PDF-only text stays explicit',async()=>{
  const questions=['a','copy'].map((id,i)=>({id:id+'#1',...ref(id,1),solution:{answer:String(i+1),doc:'pdf'}}));
  const s={documents:[doc('a'),doc('copy',{hash:'a'}),doc('pdf',{type:'해설지'})],questions};
  const [row]=await sheetReadings(s,{refs:[ref('a',1)]});
  assert.equal(row.answer.status,'검토 필요');
  assert.equal(row.answer.answer,undefined);
  assert.match(row.emptyState,/해설 연결 확인/);
  assert.deepEqual(row.notes,[]);
  const [linked]=await sheetReadings({...s,documents:[doc('a',{solutionIds:['pdf']}),doc('pdf',{type:'해설지'})]},{refs:[ref('a',1)]});
  assert.match(linked.emptyState,/해설 PDF 보유/);
});

test('private practice notes and generated item explanations are each included once',async()=>{
  const q={number:1,kind:'주제',answer:'4',solution:'정답 근거',optionReasons:['가','나','다','라']};
  const s={documents:[doc('a',{practicePaper:{questions:[q]}}),doc('b',{generatedItem:{...q,noteId:'gen',variant:'변형'}})]};
  const rows=await sheetReadings(s,{refs:[ref('a',1),ref('b',1)]});
  for(const row of rows){
    assert.equal(row.answer.answer,'4');
    assert.equal(row.notes.length,1);
    assert.deepEqual(row.notes[0].options.map(o=>o.reason),q.optionReasons);
    assert.equal(row.notes[0].options[3].ox,'정답');
  }
});

test('unavailable paper blobs, deleted documents and missing references retain their own slots',async()=>{
  const paper={id:'PRB-FEDCBA0987654321',subject:'행정학',year:'2026',exam:'국가직 9급',form:'가',
    count:3,available:3,contentHash:'lost',pdfHash:'a'};
  const s={documents:[doc('a'),doc('trash',{deleted:true}),doc('b',{year:'2024'})],officialPapers:[paper],
    studyNotes:[note('memo','a#2','보관한 해설',{answer:'1'})]};
  const rows=await sheetReadings(s,{refs:[ref('a',2),ref('missing',1),ref('trash',2),ref('b',4),ref('b',3)]});
  assert.deepEqual(rows.map(r=>r.label),['1번','2번','3번','4번','5번']);
  assert.deepEqual(rows.map(r=>!!r.warning),[true,true,true,true,false]);
  assert.equal(rows[0].notes[0].body,'보관한 해설');
  assert.equal(rows[0].answer.answer,'1');
  assert.ok(rows.slice(1).every(r=>!r.answer.answer));
});

test('a stalled paper does not block another group and abort releases the pending read',async()=>{
  const paper={id:'PRB-0000000000000001',subject:'행정학',year:'2026',exam:'국가직 9급',form:'가',
    count:3,available:3,contentHash:'slow',pdfHash:'a'};
  files.set('slow',{text:()=>new Promise(()=>{})});
  const s={documents:[doc('a'),doc('b',{year:'2023'})],officialPapers:[paper]};
  const controller=new AbortController(),seen=[];
  const result=sheetReadings(s,{refs:[ref('a',1),ref('b',1)]},{signal:controller.signal,onRows:group=>{
    seen.push(...group.map(r=>r.serial));controller.abort();
  }});
  await assert.rejects(result,{name:'AbortError'});
  assert.deepEqual(seen,[2]);
});

test('a timed-out source keeps its private note and cannot replace a resolved row later',async t=>{
  // Shorten the reader deadline. All ordinary fixture reads complete in microtasks.
  const timer=globalThis.setTimeout;
  t.mock.method(globalThis,'setTimeout',fn=>timer(fn,0));
  let release;
  const paper={id:'PRB-0000000000000002',subject:'행정학',year:'2026',exam:'국가직 9급',form:'가',
    count:3,available:1,contentHash:'delayed',pdfHash:'a'};
  files.set('delayed',{text:()=>new Promise(resolve=>{release=resolve})});
  const s={documents:[doc('a'),doc('b',{year:'2023'})],officialPapers:[paper],
    studyNotes:[note('saved','a#2','보관 해설',{answer:'3'})]};
  const seen=[];
  const rows=await sheetReadings(s,{refs:[ref('a',2),ref('b',1)]},{onRows:group=>seen.push(group[0].serial)});
  assert.deepEqual(seen,[2,1]);
  assert.match(rows[0].warning,/문제은행/);
  assert.equal(rows[0].answer.answer,'3');
  release('[]');
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(seen,[2,1]);
  assert.equal(rows[0].notes[0].body,'보관 해설');
});

test('reader uses the same local B5 overrides as grading, including cleared topics',async()=>{
  const {officialPins}=await import('../src/b5-data.js');
  const local=doc('k',{subject:'국어',officialPaperId:[...officialPins.keys()][0]});
  const s={documents:[local],questions:[
    {...ref('k',2),id:'k#2',theme:'b5-L06',secondary:['b5-A03']},
    {...ref('k',3),id:'k#3',theme:null,secondary:[],guideOverride:true}
  ]};
  const rows=await sheetReadings(s,{refs:[1,2,3].map(n=>ref('k',n))});
  assert.equal(rows[0].topics[0].code,'W01');
  assert.deepEqual(rows[1].topics.map(t=>t.code),['L06','A03']);
  assert.deepEqual(rows[2].topics,[]);
});
