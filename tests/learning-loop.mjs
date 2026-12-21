import {pendingSubject,pairStatus} from '../src/subject-grading.js';
import {worksheetHistory} from '../src/home-recent.js';
import {gradingQueue} from '../src/grading-queue.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,record,validate} from '../src/model.js';
import {b5Types,b5Catalog,b5ByCode,validateB5,effectiveQuestion,topicLabel} from '../src/b5-types.js';
import {officialPins,editionPins} from '../src/b5-data.js';
import {saveGrade} from '../src/paper-grading.js';
import {gradeDrafts,worksheetDraft} from '../src/grade-drafts.js';
import {validAnnotations,paperEdits,visibleAnnotations,sourceAnnotations} from '../src/mark-details.js';
import {notebookIndex,assignTheme,attemptKey,removeEvents} from '../src/notebook-model.js';
import {keepWorksheet,markWorksheet,checkWorksheets,releaseBlankSubject} from '../src/worksheet-model.js';
import {reviewQueue,reviewEvidence} from '../src/review-plan.js';
import {performanceIndex,examKind,paceSummary,performanceGroups,mastery,scopedMastery,serializeAttempt,targetMap} from '../src/performance.js';
import {compareLog,learningReport,allocation} from '../src/learning-report.js';
import {occurrenceId,studyDay} from '../src/study-events.js';
import {candidateBank,selectTraining} from '../src/weak-training.js';
import {upcoming,finalSelection,finalItems,finalLevels} from '../src/final-review.js';
import {recallByCode} from '../src/b5-recall.js';
import {recallCue} from '../src/final-review.js';
import {linesFor,formats} from '../src/final-review-pdf.js';

const at=d=>'2026-04-'+String(d).padStart(2,'0')+'T03:00:00.000Z';
const stamp=d=>studyDay(at(d));
const doc=(id='k',subject='국어',count=20)=>({id,title:subject+' 자료 '+id,type:'문제지',count,countKnown:true,
  hash:id.charCodeAt(0).toString(16).padStart(2,'0').repeat(32),subject,year:'2026',exam:'국가직 9급',form:'가'});
const archive=(...docs)=>({...initial(),documents:docs,worksheets:[]});
const grade=(s,d,id,day,wrong=[],opts={})=>{
  const a={id,doc:d.id,date:at(day),solvedAt:at(day)};s.sessions.push(a);
  saveGrade(s,d,id,wrong,{finish:true,...opts});return a;
};
const sheet=(refs,props={})=>({id:'e'.repeat(64),hash:'d'.repeat(64),title:'연습 문제지',attempts:[],created:at(1),refs,...props});
const refs=(d,n=d.count)=>Array.from({length:n},(_,i)=>({doc:d.id,number:i+1}));
const pin=[...officialPins.keys()][0];
test('88 B5 entries, subject-local page numbers, every original and every edition are complete',()=>{
  assert.equal(b5Catalog.length,88);assert.equal(new Set(b5Catalog.map(t=>t.id)).size,88);
  for(const subject of ['국어','영어']){
    const ts=b5Catalog.filter(t=>t.subject===subject);assert.equal(ts.length,44);
    for(let i=3;i<=24;i++)assert.equal(ts.filter(t=>t.page===i).length,2);
  }
  assert.equal(officialPins.size,8);assert.equal(editionPins.size,12);
  for(const [key,raw] of [...officialPins,...editionPins]){
    const groups=raw.split(' ').map(x=>x.split('/')),subject=b5ByCode.get(groups[0][0]).subject;
    const d={subject,...(officialPins.has(key)?{officialPaperId:key}:{practicePaper:{},practiceHash:key})};
    assert.equal(groups.length,officialPins.has(key)?20:25);
    groups.forEach((ids,i)=>{
      assert.equal(ids.length,new Set(ids).size);
      assert.deepEqual(b5Types(d,i+1).map(t=>t.code),ids);
      assert.deepEqual(b5Types({...d,subject:subject==='국어'?'영어':'국어'},i+1),[]);
    });
    assert.deepEqual(b5Types(d,groups.length+1),[]);
  }
});
test('future packets require every code in the correct subject, legacy editions require exact proof',()=>{
  const p={b5Version:1,subject:'국어',questions:[{b5:['L06','A04']},{b5:['R12']}]};
  validateB5(p);assert.match(topicLabel(b5Types({practicePaper:p,subject:p.subject},1)[0]),/논리 06 전제 보충 · 풀이법 17쪽/);
  for(const ids of [[],['L06','L06'],['G01'],['L00'],undefined,'A01',null])assert.throws(()=>validateB5({...p,questions:[p.questions[0],{b5:ids}]}));
  assert.throws(()=>validateB5({...p,b5Version:undefined}));
  assert.deepEqual(b5Types({subject:'국어',practicePaper:{series:'같은 이름',round:1},practiceHash:'different'},1),[]);
  assert.deepEqual(b5Types(doc(),1),[]);
});
test('a saved official link, a proven local copy and direct changes share one notebook classification',()=>{
  const d=doc(),s=archive(d),resources={paperFor:()=>({id:pin})};
  grade(s,d,'a',1,[1]);const q=s.questions[0];assert.equal(q.theme,null);
  const view=notebookIndex(s,{resources,searchable:true}).rows[0];
  assert.equal(view.question.theme,'b5-W01');assert.equal(q.theme,null);
  assert.match(view.searchText,/쓰기/);assert.equal(performanceIndex(s,resources).attempts[0].entries[0].theme,'b5-W01');
  assert.equal(effectiveQuestion(d,1,q,pin,{theme:'hand'}),q);
  assignTheme(s,[q.id],'b5-L06');
  assert.equal(notebookIndex(s,{resources}).rows[0].linked[0].code,'L06');
  assert.throws(()=>assignTheme(s,[q.id],'b5-G06'));
  assignTheme(s,[q.id],null);assert.equal(performanceIndex(s,resources).attempts[0].entries[0].theme,'');
  assert.deepEqual(notebookIndex(s,{resources}).rows[0].linked,[]);
  validate(s);
});

import {completeDrills} from '../src/weak-training.js';
test('a single numbered training pack preserves the supplied key order and never renumbers a partial import',async()=>{
  const notes=await readDrillPack(privateFile([one,{...one,body:'두 번째 조건과 근거',answer:4}]));
  const rows=notes.map((note,i)=>({id:note.id,note,theme:'b5-L06',rank:4,year:0,keys:[note.id,'distinct '+i]})).reverse();
  const [all]=completeDrills(rows);
  assert.deepEqual(all.hits.map(h=>h.note.answer),['2','4']);
  const chosen=selectTraining(rows,[{theme:'b5-L06',priority:1}],2,{random:()=>0});
  assert.deepEqual(chosen.hits.map(h=>h.note.drill.number),[1,2]);
  assert.deepEqual(completeDrills(rows.slice(1)),[]);
  assert.deepEqual(completeDrills(rows.map(r=>({...r,keys:['same text']}))),[]);
  assert.deepEqual(completeDrills([rows[0],rows[0]]),[]);
});

import {drillLines} from '../src/workbook-layout.js';
test('drill printing preserves English words, paragraph breaks and all long unspaced text',()=>{
  const width=t=>Array.from(t).length;
  assert.deepEqual(drillLines('1) Fill the missing word.\nNext line.',12,width,10),['1) Fill the','missing','word.','Next line.']);
  const long='____abcdef가나다라___';
  const split=drillLines(long,7,width,10);
  assert.ok(split.every(line=>width(line)<=7));assert.equal(split.join(''),long);
});

import {dailyPlan} from '../src/daily-plan.js';
test('dashboard and queue give no streak credit for an uncertain retest between two successes',()=>{
  const d=doc(),s=archive(d);
  grade(s,d,'a',1,[1]);grade(s,d,'b',2);grade(s,d,'c',5,[],{uncertain:[1]});
  const plan=day=>dailyPlan(s,[d],stamp(day)).all[0];
  assert.equal(plan(5).kind,'uncertain');assert.equal(plan(5).due,stamp(6));
  grade(s,d,'d',6);const rows=notebookIndex(s).rows;
  const [queue]=reviewQueue(rows,reviewEvidence(s,rows),stamp(6));
  assert.equal(queue.due,stamp(9));assert.equal(plan(6).due,queue.due);assert.equal(plan(6).streak,1);
});


import {createHash} from 'node:crypto';
import {checkBundle} from '../scripts/check-b5.mjs';
import {practiceFixture,withLessons} from '../scripts/practice-fixture.mjs';
test('publication check distinguishes repeated directions from shared English reading material',async()=>{
  const data=await practiceFixture(),item=data.papers[1];
  data.papers=[item];
  const p=item.paper;
  p.b5Version=1;
  for(const q of p.questions)q.b5=['G01'];
  const check=line=>{
    for(const q of p.questions.slice(0,2))q.passage=line;
    item.paperHash=createHash('sha256').update(JSON.stringify(p)).digest('hex');
    return checkBundle(data);
  };
  for(const line of ['밑줄 친 부분에 들어갈 말로 가장 적절한 것은?', '밑줄 친 부분 중 어법상 옳지 않은 것은？']){
    assert.equal((await check(line))[0].count,25);
    await assert.rejects(check(line+'\nOffice open.'),/공통 지문 유형 E17/);
  }
  await assert.rejects(check('No entry.'),/공통 지문 유형 E17/);
  p.questions[0].b5.push('E17');
  await assert.rejects(check('No entry.'),/2번 · 공통 지문 유형 E17/);
  p.questions[1].b5.push('E17');
  assert.equal((await check('No entry.'))[0].count,25);
});
test('publication check binds type codes to the right subject, PDF, shared prompts and lessons',async()=>{
  const data=await practiceFixture();
  await assert.rejects(checkBundle(data),/풀이법/);
  for(const item of data.papers){
    const p=item.paper,ko=p.subject==='국어';
    p.b5Version=1;
    for(const q of p.questions)q.b5=[ko?'L06':'E01',...(q.passage?[ko?'R12':'E17']:[])];
    item.paperHash=createHash('sha256').update(JSON.stringify(p)).digest('hex');
  }
  const full=withLessons(data);
  assert.deepEqual((await checkBundle(full)).map(v=>v.count),[25,25]);
  full.papers[0].lessons.cards[0].title='다른 제목';
  await assert.rejects(checkBundle(full),/해설/);
  data.papers[0].paper.questions[4].b5=['K01'];
  await assert.rejects(checkBundle(data),/확인 번호/);
  data.papers[0].paper.questions[0].b5.pop();
  await assert.rejects(checkBundle(data),/공통 지문/);
  assert.equal((await checkBundle(JSON.parse(privateFile())))[0].kind,'훈련');
});

import {markSummary,reviewComparison} from '../src/performance.js';
test('matched retests compare only the same source across sittings and keep manual evidence separate',()=>{
  const d=doc(),s=archive(d);
  grade(s,d,'a',1,[1,2,3,4]);grade(s,d,'b',2,[2,5],{uncertain:[3]});
  const rows=performanceIndex(s).attempts;
  rows[1].entries.push({...rows[1].entries[2],wrong:false,flag:false});
  assert.deepEqual(reviewComparison(rows),[{subject:'국어',count:20,beforeCorrect:16,afterCorrect:18,
    improved:2,regressed:1,stillWrong:1,uncertain:1,before:80,after:90}]);
  assert.deepEqual(reviewComparison(rows,{from:stamp(2)}),[]);
  const marks=markSummary(rows);assert.equal(marks[0].withoutReason,7);
  s.reviews.push({q:'k#1',date:at(21),outcome:'정답'});
  const report=learningReport(s,null,'국어',[stamp(19),stamp(22)]);
  assert.equal(report.reviews.length,0);
  assert.equal(report.overdueAtEnd.total,4);
  assert.deepEqual(report.manualReview,[{id:'k#1',day:stamp(21),status:null,outcome:'정답'}]);
  assert.equal(report.attempts.length,0);
});


import {checkDrill,drillBatches,drillRequest,drillTopics,mergeDrills,readDrillPack,toggleDrill} from '../src/drill-pack.js';
import {selectGenerated} from '../src/generated-model.js';
const one={b5:['L06','L01'],body:'모의 조건을 확인하세요.',choices:['선택 가','선택 나','선택 다','선택 라'],answer:2,solution:'둘째에 연결이 있습니다.',
  optionReasons:['조건이 거꾸로입니다.','조건으로부터 이어집니다.','결론을 반복합니다.','관련이 없습니다.']};
const privateFile=(q=[one],patch={})=>JSON.stringify({format:'yu-study-drill',version:1,title:'연습 묶음',subject:'국어',questions:q,...patch});

test('a private pack enforces subject, primary type, one key, unique choices and four explanations',async()=>{
  await assert.rejects(readDrillPack('[]'));
  await assert.rejects(readDrillPack(privateFile([one,one])),/같은 문제/);
  for(const patch of [{b5:['V01']},{b5:['L01','L01']},{answer:5},{choices:['A','B','b ','c']},
    {choices:['A','B']},{optionReasons:['','','','']},{answer:[2]},{b5:undefined},{solution:' '}])
    await assert.rejects(readDrillPack(privateFile([{...one,...patch}])));
  const [n]=await readDrillPack(privateFile());
  assert.equal(n.answer,'2');assert.deepEqual(n.b5,['L06','L01']);assert.throws(()=>checkDrill({...n,answer:0}));
  assert.throws(()=>validate({...archive(),studyNotes:[{...n,b5:['G01']}]}));
});

test('a private pack can be imported once, disabled and re-enabled, and never feeds full mocks',async()=>{
  const notes=await readDrillPack(privateFile()),s=archive();
  assert.equal(mergeDrills(s,notes),1);validate(s);
  assert.equal(mergeDrills(s,await readDrillPack(privateFile([{...one,body:'모의  조건을 확인하세요. '}],{title:'사본'}))),0);
  const changed=await readDrillPack(privateFile([{...one,answer:3}]));
  assert.throws(()=>mergeDrills(s,changed),/정답/);
  assert.equal(selectGenerated(s,{subjects:['국어'],per:5}).selected.length,0);
  const pool=()=>candidateBank(s,{virtual:[],paperFor:()=>null},performanceIndex(s),'국어',{rows:[]},new Set());
  assert.equal(pool().length,1);
  assert.equal(drillTopics([],s.studyNotes,'국어')[0].theme,'b5-L06');
  assert.equal(drillTopics([],s.studyNotes,'영어').length,0);
  const b=drillBatches(s)[0];toggleDrill(s,b.id,false);
  assert.equal(pool().length,0);assert.equal(drillBatches(s)[0].active,0);
  toggleDrill(s,b.id,true);validate(s);assert.equal(pool().length,1);
  const data=notes[0];
  const d={...doc('p','국어',1),type:'모의고사',generatedItem:{...data,drill:true,noteId:data.id,prompt:data.body}};
  s.documents.push(d);validate(s);grade(s,d,'a',1,[1]);validate(s);
  assert.equal(s.questions[0].theme,'b5-L06');assert.equal(performanceIndex(s).attempts[0].kind,'drill');
  assert.equal(pool().length,0);
});

test('a new material request exports only selected public types and allocated counts',()=>{
  const source=[{theme:'b5-L06',priority:3,title:'personal title',key:'private identification',wrong:66},
    {theme:'b5-A06',priority:1,title:'secret',reason:'concept'}];
  const raw=drillRequest('국어',source,15);
  assert.ok(!/personal|private|66|secret|concept|priority/u.test(raw));
  const plan=JSON.parse(raw.split('\n\n')[4]);
  assert.deepEqual(plan.map(t=>t.code),['L06','A06']);assert.equal(plan.reduce((a,b)=>a+b.count,0),15);
  assert.throws(()=>drillRequest('영어',source,15));assert.throws(()=>drillRequest('국어',source,26));
});

test('every B5 type has a distinct short fallback for a ruled line, with priority for a saved reason',()=>{
  assert.deepEqual(Object.keys(recallByCode).sort(),b5Catalog.map(t=>t.code).sort());
  assert.equal(new Set(Object.values(recallByCode)).size,b5Catalog.length);
  for(const t of b5Catalog){
    const cue=recallCue(t);
    assert.ok(cue.length<=30,cue);
    assert.equal(cue,recallByCode[t.code]);
    assert.notEqual(cue,recallCue({...t,reason:'시간 부족'}));
  }
});


test('weak training discards the same passage, alternate item, missing answers, reserved sheets and unreviewed holds',()=>{
  const d=doc(),s=archive(d),resources={paperFor:()=>undefined};
  const pending=grade(s,d,'entry',1,[1],{finish:false});
  delete pending.solvedAt;
  const other=doc('o');s.documents.push(other);
  s.worksheets=[sheet([{doc:d.id,number:3}])];
  const index=performanceIndex(s);
  const rows=Array.from({length:11},(_,i)=>({id:d.id+'#'+(i+1),doc:d,number:i+1,
    subject:d.subject,signature:String(i),sourceIds:[],themeIds:['b5-L06'],years:{examYear:'2026'},ready:'ready',answer:'공개 정답',
    detail:{parts:['지문의고유한내용이반복되는상황입니다'.repeat(4)+(i===1?0:i),'가상 질문 '+i]}}));
  rows[0].done=true;rows[3].sourceReview={blocked:true};rows[4].ready='missing';rows[5].review=true;
  rows[6].answer='미확보';rows[7].signature=rows[0].signature;rows[8].printed=true;rows[9].mockEligible=false;
  const candidates=candidateBank(s,resources,index,'국어',{rows},new Set([d.hash]));
  assert.deepEqual(candidates.map(x=>x.number),[11]);
});
test('weak training protects unopened creative tests by default and reports shortages instead of repeating passages',()=>{
  const pool=['a','a','b','c','c','b'].map((theme,i)=>({id:String(i),number:i+1,theme,keys:[i<2?'passage shared':String(i)],rank:1,year:2026,practice:i===5}));
  const topics=[{theme:'a',priority:2},{theme:'b',priority:1}];
  const a=selectTraining(pool,topics,5,{random:()=>0});assert.deepEqual(a.hits.map(x=>x.number),[1,3]);assert.equal(a.remaining,3);
  const b=selectTraining(pool,topics,5,{random:()=>0,practice:true});assert.equal(b.hits.length,3);assert.equal(b.remaining,2);
  assert.deepEqual(b.plan.map(x=>x.selected),[1,2]);assert.throws(()=>selectTraining([],topics,26));
});
test('final review respects the active notebook and the latest unresolved △, keeps hard items first and conceals notes by default',()=>{
  const d={...doc(),officialPaperId:pin},s=archive(d);
  grade(s,d,'a',1,[1,2,4,6],{uncertain:[5]});grade(s,d,'b',2,[1,3,6],{uncertain:[2,7],edits:{1:{state:'오답',choice:2,reason:'단순 실수',note:'숨길 메모'}}});
  removeEvents(s,s.events.filter(e=>e.number===6));
  const list=finalItems(s,performanceIndex(s),'국어',stamp(4));
  assert.deepEqual(list.map(x=>[x.number,x.level]),[[1,'최우선'],[3,'중요'],[2,'주의'],[7,'주의'],[4,'유지']]);
  assert.equal(list[0].choice,2);assert.equal(list[0].count,2);assert.match(list[0].topic,/풀이법/);
  assert.ok(!linesFor(list[0],false).join(' ').includes('숨길 메모'));
  assert.equal(linesFor(list[0],true).at(-1),'숨길 메모');
  assert.deepEqual(finalSelection(list,7,['유지']).map(x=>x.number),[4]);
  s.reviews.push({q:d.id+'#7',date:at(3),outcome:'정답'});
  assert.equal(finalItems(s,performanceIndex(s),'국어',stamp(4)).length,4);
  d.deleted=true;assert.deepEqual(finalItems(s,performanceIndex(s),'',stamp(4)),[]);
});
test('exam day presets, page sizes and balanced final packs',()=>{
  assert.equal(upcoming({day:stamp(20),secondary:{day:stamp(8)}},stamp(1)).window,7);
  assert.equal(upcoming({day:stamp(2)},stamp(1)).window,1);
  assert.equal(upcoming({day:stamp(2)},stamp(2)).window,1);
  assert.equal(upcoming({day:stamp(3)},stamp(4)).days,null);
  assert.equal(upcoming({day:stamp(17)},stamp(5)).window,14);
  assert.deepEqual([formats.b5.width,formats.b5.height,formats.ruled.height,formats.a4.width],[182,257,257,210]);
  const rows=Array.from({length:80},(_,i)=>({level:finalLevels[0],subject:i<75?'국어':'행정학'}));
  assert.equal(finalSelection(rows,1)[1].subject,'행정학');
  assert.deepEqual([1,7,14,30].map(n=>finalSelection(rows,n).length),[10,20,36,60]);
});



test('time uses the actual number of timed questions, while scores include untimed rounds and △ answers',()=>{
  const a=doc('a'),b=doc('b','국어',25),c=doc('c','국어',25),s=archive(a,b,c);
  grade(s,a,'a',1,[1,2],{minutes:40});grade(s,b,'b',2,[1,2,3],{minutes:45});
  grade(s,c,'c',3,[1,2],{uncertain:[3]});
  const {attempts}=performanceIndex(s);assert.equal(attempts[0].minutes25,50);
  assert.equal(attempts[1].seconds,108);assert.equal(attempts[2].seconds,null);
  assert.deepEqual(paceSummary(attempts,37),{count:3,total:70,correct:63,accuracy:90,timed:2,timedAccuracy:88.9,
    seconds:113.3,minutes25:47.2,target:37,delta:10.2});
  assert.equal(targetMap({국어:42,영어:0}).국어,42);assert.equal(targetMap({영어:0}).영어,30);
  assert.equal(paceSummary([attempts[2]],30).delta,null);
});
test('types of official papers stay separate and revisiting a complete test cannot inflate the first-score graph',()=>{
  const d=doc();assert.equal(examKind(d),'national');
  assert.equal(examKind({...d,exam:'지방직 9급'}),'local');
  assert.equal(examKind({...d,exam:'국가직 7급'}),'seven');
  assert.equal(examKind({...d,exam:'법원직 9급'}),'other');
  assert.equal(examKind({...d,practicePaper:{}}),'creative');
  const s=archive(d);grade(s,d,'twice',4,[]);grade(s,d,'first',1,[3]);
  const groups=performanceGroups(performanceIndex(s).attempts);
  assert.equal(groups.length,2);assert.equal(groups[0].exposure,'repeat');
  assert.equal(groups[1].recent.accuracy,95);
  assert.equal(performanceGroups(performanceIndex(s).attempts,{from:stamp(3),exposure:'first'}).length,0);
});
test('the same creative edition and a revision in a subject bundle are counted once per sitting with mixed exposure',()=>{
  const p={series:'S',round:3,subject:'국어'},a={...doc('a','국어',25),practicePaper:p},b={...doc('b','국어',25),practicePaper:{...p,version:2}};
  const s=archive(a,b);s.worksheets=[sheet(refs(a,2),{training:'국어',attempts:[{id:'d',confirmed:true,confirmedAt:at(1),wrong:[1]}]}),
    sheet(refs(b),{numbering:'subjects-1-v1',attempts:[{id:'f',confirmed:true,confirmedAt:at(2),wrong:[1,2]}]})];
  const tries=performanceIndex(s).attempts;
  assert.equal(tries.length,2);assert.equal(tries[1].firstCount,23);assert.equal(tries[1].kind,'creative');
  assert.equal(tries[1].exposure,'mixed');assert.equal(tries[1].entries[0].repeatedWrong,true);
  s.worksheets[1].attempts[0].confirmed=false;assert.equal(performanceIndex(s).attempts.length,1);
  a.deleted=true;assert.equal(performanceIndex(s).attempts.length,0);
});
test('5 and 10 windows compare adjacent groups only, sparse data cannot produce a full trend',()=>{
  const rows=Array.from({length:17},(_,i)=>({day:stamp(i+1),kind:'national',subject:'영어',exposure:'first',total:20,correct:i+1,minutes:35-i}));
  const a=performanceGroups(rows,{},5)[0],b=performanceGroups(rows,{},10)[0];
  assert.equal(a.recent.count,5);assert.equal(a.previous.count,5);assert.equal(a.accuracyChange,25);assert.equal(a.secondsChange,-15);
  assert.equal(b.previous.count,7);assert.equal(b.recent.count,10);
  assert.equal(performanceGroups(rows.slice(-4),{},5)[0].accuracyChange,null);
});
test('only primary themes get credit, sparse first tries and uncertain successes do not establish mastery',()=>{
  const d={...doc(),officialPaperId:pin},s=archive(d);
  grade(s,d,'a',1,[1]);grade(s,d,'b',2,[1]);grade(s,d,'c',3,[],{uncertain:[1]});grade(s,d,'d',4,[]);
  const index=performanceIndex(s),topics=scopedMastery(index,s);
  assert.equal(topics.reduce((n,t)=>n+t.total,0),80);
  const t=topics.find(t=>t.code==='W01');
  assert.equal(t.wrong,2);assert.equal(t.repeatedWrong,1);assert.equal(t.status,'판단 보류');assert.equal(t.flags,1);
  assert.equal(t.lastReview,stamp(4));assert.equal(t.first,1);
  assert.equal(t.recovered,0);assert.equal(t.accuracy,50);
  const marks=Array.from({length:10},(_,i)=>({theme:'b5-L06',subject:'국어',first:true,wrong:i<3,flag:i>=5}));
  const score=mastery([{day:stamp(1),entries:marks}],index.catalog)[0];
  assert.equal(score.accuracy,70);assert.equal(score.confidentFreshAccuracy,20);assert.equal(score.freshChange,60);
  assert.equal(score.status,'집중');assert.equal(allocation([score])[0].planned,15);
});
test('understanding is not a successful retest and a day can only advance the review cycle once',()=>{
  const d=doc(),s=archive(d);grade(s,d,'A',1,[1]);const row=notebookIndex(s).rows[0],q=row.id;
  const day=(n,reviews=[])=>reviewQueue([row],reviews,stamp(n))[0];
  assert.equal(day(1).intake,true);assert.equal(day(1).due,stamp(2));
  const checks=[{q,date:at(1),status:'이해 완료'}];assert.equal(day(1,checks).stage,'이해 완료');
  assert.equal(day(1,checks).intake,false);assert.equal(day(2,checks).streak,0);
  for(const [n,interval] of [[2,3],[5,7],[12,14],[26,30]]){
    checks.push({q,date:at(n),outcome:'정답'},{q,date:at(n),outcome:'정답'});
    assert.equal(day(n,checks).interval,interval);assert.equal(day(n,checks).stage,'재풀이 성공');
  }
  checks.push({q,date:'2026-05-26T14:00:00Z',outcome:'정답'});
  assert.equal(reviewQueue([row],checks,'2026-05-26')[0].stage,'장기 숙지');
  checks.push({q,date:'2026-05-27T14:00:00Z',outcome:'△'});
  assert.equal(reviewQueue([row],checks,'2026-05-27')[0].streak,0);
  assert.equal(reviewQueue([row],checks,'2026-05-27')[0].due,'2026-05-28');
});
test('a raw retest advances a review, a later failure restarts it, and a paused item stays paused',()=>{
  const d=doc(),s=archive(d);grade(s,d,'a',1,[1]);grade(s,d,'b',2,[]);
  const next=(day,opts)=>{const rows=notebookIndex(s).rows;return reviewQueue(rows,reviewEvidence(s,rows),stamp(day),opts)};
  assert.equal(next(2)[0].due,stamp(5));grade(s,d,'c',4,[1]);assert.equal(next(4)[0].due,stamp(5));
  assert.equal(next(4)[0].streak,0);grade(s,d,'d',6,[]);assert.equal(next(6)[0].due,stamp(8));
  s.questions[0].status='숙지 완료';assert.equal(next(6).length,0);assert.equal(next(6,{includePaused:true})[0].paused,true);
});
test('an audit distinguishes historical and active questions, same-size replacements and repeat counts',()=>{
  const d=doc('a','행정학',20),s=archive(d);grade(s,d,'a',1,Array.from({length:20},(_,i)=>i+1));
  grade(s,d,'r',2,[10]);
  const log=s.events.map(e=>({id:occurrenceId(e),kind:'wrong',q:e.q,day:studyDay(e.date),number:e.number,doc:d.id,title:d.title,subject:d.subject}));
  const audit=()=>compareLog(s,log,notebookIndex(s).rows);
  assert.equal(audit().matched,true);assert.equal(audit().logOccurrences,21);
  const removed=s.events.slice(0,4);removeEvents(s,removed);
  assert.equal(audit().historical,20);assert.equal(audit().active,16);assert.equal(audit().reasons['오답 휴지통'],4);
  s.removedMistakes=[];s.purgedAttempts=[attemptKey(removed[0])];
  const delta=audit();assert.equal(delta.reasons['오답 삭제 이력 확인'],1);
  assert.equal(delta.reasons['현재 오답 이력과 연결 확인 필요'],3);
  const replacement={...log[9],id:'different'};
  const same=compareLog(s,[...log.slice(4,9),replacement,...log.slice(10)],notebookIndex(s).rows);
  assert.equal(same.historical,same.active);assert.equal(same.matched,false);
  assert.equal(same.logOnly.length,1);assert.equal(same.notebookOnly.length,1);
});
test('an export uses the chosen subject, period, confirmed scores, prior exposure and active overdue rows only',()=>{
  const d={...doc(),officialPaperId:pin},e=doc('e','영어'),s=archive(d,e);
  grade(s,d,'a',1,[2]);grade(s,e,'b',2,[1]);grade(s,d,'c',2,[1,2],{minutes:41});
  grade(s,d,'partial',4,[4],{finish:false});const report=learningReport(s,undefined,'국어',[stamp(2),stamp(20)]);
  assert.equal(report.attempts.length,1);assert.equal(report.attempts[0].exposure,'repeat');
  assert.equal(report.attempts[0].minutes,41);assert.equal(report.attempts[0].entries[0].theme,'b5-W01');
  assert.ok(report.topics.every(t=>t.subject==='국어'));
  assert.equal(report.reviews.length,3);assert.equal(report.overdue14.length,3);
  assert.equal(report.suggestedPractice.reduce((n,t)=>n+t.planned,0),15);
  assert.equal(report.previousPeriod.to,stamp(1));
});
test('mark changes keep notes, clear incompatible guesses and never award an unreported choice',()=>{
  const d=doc(),s=archive(d),wrong=new Set([1]),doubt=new Set([2]);
  const marks={1:{choice:3,reason:'논리 추론 실패'},2:{choice:0,reason:'추측 정답'}};
  const edits=paperEdits(marks,{1:{note:'keep'}},wrong,doubt);
  assert.equal(edits[1].note,'keep');assert.equal(edits[2].uncertain,true);
  assert.equal(visibleAnnotations(marks,new Set([2]),new Set())[2],undefined);
  const a=grade(s,d,'g',1,[1],{minutes:40,edits,uncertain:[2]});
  const row=serializeAttempt(performanceIndex(s).attempts[0]);
  assert.equal(row.score,95);assert.equal(row.entries[1].choice,null);
  assert.deepEqual(row.entries.slice(0,3).map(r=>r.confidence),['incorrect','uncertain','unmarked']);
  assert.throws(()=>saveGrade(s,d,a.id,[1],{minutes:0}));
  saveGrade(s,d,a.id,[2],{finish:true,minutes:null,uncertain:[]});
  assert.equal(a.solvedAt,at(1));assert.equal(a.grading.details[2].reason,'');assert.equal(a.grading.minutes,undefined);
  assert.equal(a.grading.details[1].note,'keep');assert.equal(serializeAttempt(performanceIndex(s).attempts[0]).entries[0].reason,'');
  validate(s);
});
test('a blank legacy result stays valid until explicitly released and can be graded later',()=>{
  const k=doc('k','국어',25),e=doc('e','영어',25),s=archive(k,e);
  const w=keepWorksheet(s,sheet([...refs(k),...refs(e)],{numbering:'subjects-3-v1'}));
  const prior=markWorksheet(s,w.id,'early','',[26],true,[],{}, {},'영어');
  const old=markWorksheet(s,w.id,'joint','',[3],true,[2],{국어:30});
  assert.ok(s.reviews.some(r=>r.worksheetAttempt==='joint'&&r.q==='e#1'));
  assert.equal(pairStatus(w),'국어 96점 · 영어 100점');
  assert.throws(()=>releaseBlankSubject(s,w.id,old.id,old.revision,'국어'));
  const rev=old.revision;
  releaseBlankSubject(s,w.id,old.id,rev,'영어');
  assert.ok(old.parents.includes(rev));
  assert.ok(!s.reviews.some(r=>r.worksheetAttempt==='joint'&&r.q==='e#1'));
  assert.equal(pairStatus(w),'국어 96점 · 영어 96점');
  assert.deepEqual(prior.wrong,[26]);
  assert.throws(()=>releaseBlankSubject(s,w.id,old.id,rev,'영어'));
  assert.deepEqual(old.uncertain,[2]);assert.equal(old.minutes.국어,30);
  assert.equal(performanceIndex(s).attempts.length,2);
  validate(s);
});
test('separate language grading only records the selected subject, in either order',()=>{
  for(const first of ['국어','영어']){
    const k=doc('k','국어',25),e=doc('e','영어',25),s=archive(k,e);
    const w=keepWorksheet(s,sheet([...refs(k),...refs(e)],{numbering:'subjects-3-v1'}));
    const other=first==='국어'?'영어':'국어',start=first==='국어'?0:25,second=26-start;
    const wrong=[1,6,11,16,25].map(n=>start+n);
    const a=markWorksheet(s,w.id,'one','',wrong,true,[start+2],{[first]:29},{},first);
    assert.equal(pendingSubject(w),other);
    assert.ok(pairStatus(w).includes(first+' 80점')&&pairStatus(w).includes(other+' 미채점'));
    assert.deepEqual(performanceIndex(s).attempts.map(a=>a.subject),[first]);
    assert.equal(s.sessions.length,1);
    assert.equal(gradingQueue(s,s.documents)[0].count,25);
    const one=structuredClone(a);
    assert.throws(()=>markWorksheet(s,w.id,'bad','',[second],true,[],{}, {},first));
    assert.throws(()=>markWorksheet(s,w.id,'bad','',[],true,[],{[other]:9},{},first));
    const b=markWorksheet(s,w.id,'two','',[second],false,[],{}, {},other);
    assert.equal(performanceIndex(s).attempts.length,1);
    markWorksheet(s,w.id,'two',b.revision,[],true);
    assert.equal(gradingQueue(s,s.documents).length,0);
    assert.ok(pairStatus(w).includes(other+' 100점'));
    const history=worksheetHistory(w,new Map(s.documents.map(d=>[d.id,d])));
    assert.deepEqual(history.map(r=>[r.number,r.subjects,r.score]),[[1,[first],'20 / 25'],[1,[other],'25 / 25']]);
    assert.deepEqual(a,one);
    assert.equal(s.events.length,5);
    assert.equal(performanceIndex(s).attempts.length,2);
    validate(s);
  }
});
test('worksheet marks use the printed serial, persist through a draft and an edit without recreating a trashed error',()=>{
  const k=doc('k','국어',10),e=doc('e','영어',10),s=archive(k,e);
  const w=keepWorksheet(s,sheet([...refs(k),...refs(e)],{numbering:'subjects-3-v1'}));
  const cache=gradeDrafts(undefined,'only-test');
  const draft=worksheetDraft(w,null,cache);
  draft.wrong.add(1);draft.wrong.add(12);draft.uncertain.add(11);
  draft.details[1]={choice:2,reason:'시간 부족'};draft.details[12]={choice:3,reason:'어휘 부족'};
  draft.details[11]={choice:1,reason:'추측 정답'};draft.minutes.국어=18;draft.minutes.영어=14;draft.remember();
  const ready=worksheetDraft(w,null,cache);assert.deepEqual(ready.details,draft.details);assert.equal(ready.dirty(),true);
  const a=markWorksheet(s,w.id,'a','',[...ready.wrong],true,[...ready.uncertain],ready.minutes,ready.details);
  const date=a.confirmedAt;
  assert.equal(sourceAnnotations(s).get('a/source-10#2').choice,3);
  assert.equal(s.events.length,2);const [ko,en]=performanceIndex(s).attempts;
  assert.equal(ko.subject,'국어');assert.equal(ko.minutes,18);assert.equal(en.minutes,14);
  assert.equal(en.entries[0].flag,true);assert.equal(en.entries[1].number,2);assert.equal(en.entries[1].reason,'어휘 부족');
  removeEvents(s,[s.events[0]]);const rev=a.revision;
  markWorksheet(s,w.id,'a',rev,[1,12],true,[11],{영어:13},{1:{choice:4,reason:'시간 부족'}});
  assert.equal(a.confirmedAt,date);assert.equal(s.events.length,1);assert.notEqual(a.revision,rev);
  assert.equal(a.minutes.국어,undefined);assert.equal(a.details[1].choice,4);
  assert.throws(()=>markWorksheet(s,w.id,'a',rev,[],true));
  validate(s);
});
test('training validates subject and duration, has its own group, and rejects corrupt annotations',()=>{
  const d=doc(),s=archive(d),w=keepWorksheet(s,sheet(refs(d,3),{training:'국어'}));
  assert.throws(()=>markWorksheet(s,w.id,'trial','',[1],true,[],{영어:3}));
  for(const obj of [{0:{reason:'',choice:0}},{4:{reason:'',choice:2}},{a:{}},{1:{choice:23,reason:''}},{1:{choice:2,reason:'임의'}}]){
    assert.equal(validAnnotations(obj,3),false);assert.throws(()=>markWorksheet(s,w.id,'trial','',[1],true,[],{},obj));
  }
  markWorksheet(s,w.id,'trial','',[1],true,[],{국어:5},{1:{choice:4,reason:'단순 실수'}});
  assert.equal(performanceIndex(s).attempts[0].kind,'drill');
  assert.throws(()=>checkWorksheets([{...w,training:'영어'}],new Map([[d.id,d]])));
  assert.throws(()=>checkWorksheets([{...w,daily:true}],new Map([[d.id,d]])));
  validate(s);
});
