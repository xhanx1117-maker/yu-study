import test from 'node:test';
import assert from 'node:assert/strict';
import {sessionNumbering as numbering,sessionSubjects,formatsFor,selectedFormat,nextRound,validNumbering,checkSessionOrder,sheetPosition,keyRows} from '../src/session-format.js';
import {markWorksheet,mergeWorksheets,checkWorksheets} from '../src/worksheet-model.js';
import {initial,validate} from '../src/model.js';
import {languageType} from '../src/session-language.js';
import {chooseSection} from '../src/mock-session.js';
import {sessionPassageLabels,regionKey,passageBlocks} from '../src/session-passages.js';
import {passagePrefix} from '../src/passage-range.js';

function archive(){
  const s=initial(),created='2026-12-11T13:01:01.000Z';
  s.documents=sessionSubjects.map((subject,i)=>({id:'doc'+i,subject,title:subject,exam:'국가직 9급',hash:String(i+1).repeat(64),count:25,created}));
  const refs=s.documents.flatMap(d=>Array.from({length:25},(_,i)=>({doc:d.id,number:25-i})));
  s.worksheets=[{refs,numbering,created,id:'a'.repeat(64),hash:'b'.repeat(64),title:'네 과목 실전',attempts:[]}];
  return s;
}
test('subject numbering is explicit, stable for every label, and never inferred on old sheets',()=>{
  const s=archive(),sheet=s.worksheets[0],legacy={...sheet};
  delete legacy.numbering;
  const labels=sessionSubjects.flatMap(subject=>Array.from({length:25},(_,i)=>subject+' '+(i+1)+'번'));
  assert.deepEqual(sheet.refs.map((_,i)=>sheetPosition(sheet,i+1).label),labels);
  assert.equal(sheetPosition(legacy,26),null);
  assert.throws(()=>sheetPosition(sheet,0));assert.throws(()=>sheetPosition(sheet,101));
  const names=s.documents.flatMap(d=>Array(25).fill(d.subject));
  checkSessionOrder(numbering,names);
  assert.throws(()=>checkSessionOrder(numbering,names.slice(1)));
  [names[0],names[25]]=[names[25],names[0]];
  assert.throws(()=>checkSessionOrder(numbering,names));
  const docs=new Map(s.documents.map(d=>[d.id,d]));
  checkWorksheets([legacy],docs);checkWorksheets([sheet],docs);
  assert.throws(()=>checkWorksheets([{...sheet,numbering:'mystery'}],docs));
  assert.throws(()=>mergeWorksheets([legacy],[sheet],new Map()));
  const copy=mergeWorksheets([],[sheet],new Map([['doc1','new-id']]))[0];
  assert.equal(copy.refs[25].doc,'new-id');assert.equal(sheetPosition(copy,26).label,'영어 1번');
  assert.equal(sheet.refs[25].doc,'doc1');
});
test('all fifteen subject combinations keep immutable print order and respect smaller projects',()=>{
  const all=formatsFor(sessionSubjects);
  assert.equal(all.length,15);
  assert.equal(new Set(all.map(v=>v.numbering)).size,15);
  assert.deepEqual(all.slice(0,4).map(v=>v.numbering),['admin-law-v1','public-admin-v1','admin-pair-v1','four-subject-v1']);
  assert.equal(selectedFormat([]),undefined);
  assert.equal(selectedFormat(['기타','영어']),undefined);
  for(let mask=1;mask<16;mask++){
    const selected=sessionSubjects.filter((_,i)=>mask&(1<<i));
    assert.deepEqual(selectedFormat([...selected].reverse()).subjects,selected);
    assert.equal(formatsFor(selected).length,2**selected.length-1);
  }
  assert.deepEqual(formatsFor(['행정법']),[all[0]]);
  assert.deepEqual(formatsFor(['행정학']),[all[1]]);
  assert.deepEqual(formatsFor(['행정학','행정법']),all.slice(0,3));
  assert.equal(formatsFor(['국어','영어']).length,3);
  assert.deepEqual(formatsFor(['제2외국어']),[]);
  for(const [i,f] of all.entries())for(const per of [10,20,25]){
    const s=archive(),[sheet]=s.worksheets;
    sheet.numbering=f.numbering;
    sheet.refs=sheet.refs.filter(r=>f.subjects.includes(s.documents.find(d=>d.id===r.doc).subject)&&r.number<=per);
    const names=f.subjects.flatMap(sub=>Array(per).fill(sub));
    assert.equal(validNumbering(f.numbering,sheet.refs.length),true);
    assert.equal(validNumbering(f.numbering,sheet.refs.length-1),false);
    checkSessionOrder(f.numbering,names);
    assert.throws(()=>checkSessionOrder(f.numbering,['기타',...names.slice(1)]));
    const key=keyRows(sheet,names.map(()=>({digit:'1'})));
    assert.deepEqual(key.map(v=>v.label),names.map((subject,n)=>subject+' '+(n%per+1)+'번'));
    assert.deepEqual(key.map(v=>v.subject),names);
    if(i===2){
      markWorksheet(s,sheet.id,'a','',[per+1],true,[1]);
      assert.deepEqual(s.events.map(e=>e.q),['doc3#'+per]);
      assert.equal(sheetPosition(sheet,1).label,'행정법 1번');
      assert.equal(sheetPosition(sheet,per+1).label,'행정학 1번');
    }
    validate(s);
  }
});
test('Korean 1 and English 1 can swap mark states and retain the same serial and source history',()=>{
  const s=archive(),[sheet]=s.worksheets,refs=structuredClone(sheet.refs);
  const a=markWorksheet(s,sheet.id,'attempt','',[1],true,[26,100]);
  assert.deepEqual(s.events.map(e=>e.q),['doc0#25']);
  assert.deepEqual(a.uncertain,[26,100]);
  const b=markWorksheet(s,sheet.id,'attempt',a.revision,[26],true,[1]);
  assert.deepEqual(b.wrong,[26]);assert.deepEqual(b.uncertain,[1]);
  assert.deepEqual(s.events.map(e=>e.q),['doc1#25']);
  assert.equal(sheet.attempts.length,1);assert.deepEqual(sheet.refs,refs);validate(s);
  markWorksheet(s,sheet.id,'second','',[51,76],true,[]);
  assert.equal(sheet.attempts.length,2);
  assert.deepEqual(s.events.map(e=>e.q),['doc1#25','doc2#25','doc3#25']);validate(s);
});
test('the one-page key never guesses an ambiguous value or drops an unresolved source',()=>{
  const sheet=archive().worksheets[0];
  const entries=sheet.refs.map((_,i)=>({digit:['①','4','2,3',null,'6','1 · 2'][i%6]}));
  const keys=keyRows(sheet,entries);
  assert.deepEqual(keys.slice(0,6).map(v=>v.answer),['1','4','*','*','*','*']);
  assert.equal(keys[25].label,'영어 1번');assert.equal(keys[25].entry,entries[25]);
  assert.throws(()=>keyRows(sheet,entries.slice(1)));
});

const pick=(rows,opts={})=>chooseSection(rows,null,{subject:'국어',per:25,year:2026,expanded:true,unseen:true,unprinted:true,...opts},()=>.5);
function row(docId,number=1,exam='국가직 9급',year='2025',extra={}){
  return {id:docId+'#'+number,number,subject:'국어',years:{examYear:year},mockEligible:true,
    doc:{id:docId,year,exam},detail:{answer:'1',parts:['','보기의 내용과 일치하는 것은?','']},
    ready:'ready',answer:'공개 정답',themeIds:[],...extra};
}
test('even an expanded session cannot use legacy, conflicting or unrelated language sources',()=>{
  const rows=[row('yes'),row('local',1,'지방직 9급','2026'),row('old',1,undefined,'2024'),row('future',1,undefined,'2027'),
    ...['국가직 7급','국가직','서울시 9급','소방','국회직 9급','군무원 9급','지방직 9급 경채','국가직 9급 PSAT'].map(exam=>row(exam,1,exam)),
    row('mismatch',1,undefined,'2026',{paper:{id:'bad',exam:'국가직 7급'}}),
    row('file',1,undefined,'2026',{doc:{id:'file',exam:'국가직 9급',filename:'2024년 국가직 9급 국어.pdf'}}),
    row('date',1,undefined,'2026',{years:{examYear:'2026',conflict:true}})];
  for(const subject of ['국어','영어'])for(const expanded of [true,false]){
    const result=pick(rows.map(r=>({...r,subject})),{subject,expanded});
    assert.equal(result.deficit,23);assert.deepEqual(result.items.map(r=>r.docId).sort(),['local','yes']);
  }
  assert.equal(pick([row('old',1,undefined,'2024',{subject:'행정학'})],{subject:'행정학'}).available,1);
});
test('language type signals use the prompt and passage only and do not become an eligibility gate',()=>{
  const type=(subject,stem,passage='')=>languageType({subject,detail:{parts:[passage,stem,'','빈칸 추론 이메일']}});
  assert.equal(type('국어','논증을 가장 약화하는 것은?'),'비판·논증');
  assert.equal(type('국어','추론한 내용으로 옳은 것은?'),'추론·논리');
  assert.equal(type('영어','내용과 일치하는 것은?','Dear applicant, ...'),'실용문');
  assert.equal(type('영어','다음을 읽으시오.'),'유형 미확인');
  const rows=Array.from({length:70},(_,i)=>row('set'+i,1,undefined,undefined,{detail:{answer:'2',parts:['',i<35?'글의 주제':'추론한 것은?','']}}));
  const section=pick(rows);
  assert.equal(section.deficit,0);
  assert.ok(Math.abs(section.types.get('내용 이해')-section.types.get('추론·논리'))<=1);
});
const block=(id,n)=>Array.from({length:n},(_,i)=>row(id,i+1,undefined,undefined,{detail:{answer:'2',parts:['공통 지문 '+id,'발문','']}}));
test('block sampling fills only reachable lengths and never splits a passage, even across alternate booklets',()=>{
  const rows=[...block('two',2),...block('three',3),...block('other',3)];
  const original=structuredClone(rows);
  const six=pick(rows,{per:6});assert.equal(six.deficit,0);assert.equal(six.passages,2);
  assert.deepEqual(six.items.map(r=>r.number),[1,2,3,1,2,3]);
  assert.ok(!six.items.some(i=>i.docId==='two'));assert.deepEqual(rows,original);
  const impossible=pick([...block('two',2),...block('second',2)],{per:3});
  assert.equal(impossible.deficit,1);assert.equal(impossible.possible&(1<<3),0);
  const group=block('pair',2);
  group[0].signature='alternate';group[1].done=true;
  assert.equal(pick([...group,row('alias',1,undefined,undefined,{signature:'alternate'})]).available,0);
  const missing=block('missing',2);missing[1].answer='검토 필요';
  assert.equal(pick(missing).deficit,25);
});
test('detected and manually linked shared areas stay adjacent, with post-repair validation before printing',()=>{
  const area={page:1,x:.2,y:.1,w:.3,h:.08,shared:true},body=y=>({...area,y,shared:false});
  const a=row('a',3),b=row('a',4);a.doc.hash='same';b.doc=a.doc;
  a.examRegions=[area,body(.3)];b.examRegions=[area,body(.5)];
  assert.deepEqual(passageBlocks([b,a])[0].rows,[a,b]);
  const printed=[a,b].map(r=>({doc:r.doc,question:{number:r.number,regions:r.examRegions}}));
  printed[0].passageLength=2;
  const keys=new Set([regionKey('same',area)]),pos=number=>({number,subject:'국어'});
  assert.equal(sessionPassageLabels(printed,pos,keys).get(0),'국어 1~2번 공통 지문');
  assert.throws(()=>sessionPassageLabels(printed.slice(1),pos,keys));
  assert.throws(()=>sessionPassageLabels(printed,pos,new Set()));
  assert.throws(()=>sessionPassageLabels(printed.toReversed(),pos,keys));
  a.doc.detected={5:{regions:[area]}};
  assert.throws(()=>sessionPassageLabels(printed,pos,keys));
  for(const text of ['[문 3. ~ 문 4.]','[3～4]','【3–4】'])assert.deepEqual(passagePrefix.exec(text).slice(1),['3','4']);
});

test('incomplete shared ranges stay out even when the first or middle question is missing',()=>{
  const m=n=>row('incomplete',n,undefined,undefined,{detail:{answer:'1',parts:['[문 3.~문 5.] 공통 지문','문제','']}});
  for(const ns of [[3],[5],[4,5],[3,5],[3,4]]){
    const result=pick(ns.map(m));
    assert.equal(result.available,0);
  }
  assert.equal(pick([m(3),m(4),m(5)]).available,3);
});
test('history filters only count otherwise usable original blocks',()=>{
  const old=row('old',1,undefined,'2024',{done:true,signature:'older'});
  const missing=row('missing',1,undefined,'2025',{printed:true,ready:'missing'});
  assert.equal(pick([old,missing]).solved,0);
  assert.equal(pick([old,missing]).recent,0);
  const alias=row('newer',1,undefined,'2025',{signature:'older'});
  assert.equal(pick([old,alias]).solved,1);
  assert.equal(pick([old,alias]).available,0);
  assert.equal(pick([old,alias],{unseen:false}).available,1);
});

test('round names increment only for an equal subject set and paper size',()=>{
  const [law,admin,both]=formatsFor(sessionSubjects);
  const sample=[
    {numbering:law.numbering,refs:Array(25),title:'행정법 실전 25문항 · 제3회'},
    {numbering:admin.numbering,refs:Array(25),title:'행정학 실전 25문항 · 제1회'},
    {numbering:law.numbering,refs:Array(20),title:'행정법 연습 20문항'},
    {refs:Array(25),title:'기존 모의고사 제9회'}
  ];
  assert.equal(nextRound(sample,law.numbering,25),4);
  assert.equal(nextRound(sample,law.numbering,20),2);
  assert.equal(nextRound(sample,admin.numbering,25),2);
  assert.equal(nextRound(sample,both.numbering,50),1);
});
test('a replacement moves one complete group without touching any other slots or reusing filtered papers',()=>{
  const pool=[...block('first',2),...block('second',2),row('single'),row('old',1,'국가직 9급','2024'),row('used',1,undefined,undefined,{printed:true})];
  const section=pick(pool,{per:3,editable:true}),before=structuredClone(section.items);
  const i=section.editor.list().findIndex(g=>g.end!==g.start);
  assert.ok(i>=0);assert.equal(section.editor.list()[1-i].canReplace,false);
  assert.equal(section.editor.change(i),true);assert.equal(section.items.length,3);
  assert.notDeepEqual(before,section.items);assert.equal(section.editor.change(i),false);
  const group=section.items.filter(r=>r.docId!=='single');
  assert.equal(group.length,2);assert.equal(group[0].docId,group[1].docId);
  assert.deepEqual(group.map(r=>r.number),[1,2]);assert.equal(group[0].passageLength,2);
  assert.equal(section.editor.change(i,true),true);assert.deepEqual(section.items,before);
});
