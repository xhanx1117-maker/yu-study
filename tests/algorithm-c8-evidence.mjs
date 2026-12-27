import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {changeStudyModes} from '../src/analysis-policy.js';
import {chooseRevisit,revisitPool} from '../src/next-revisit.js';
import {nextPapers} from '../src/next-paper.js';
import {recommendationData,reviewTargets,withDecisionEvidence} from '../src/recommendation-focus.js';
import {memorySchedule} from '../src/next-memory.js';
import {trainingSignals} from '../src/training-signal.js';
import {performanceIndex,scopedMastery,serializeAttempt} from '../src/performance.js';
import {paceContext} from '../src/pace-model.js';
import {exercisePool} from '../src/study-pool.js';
import {planProgress} from '../src/study-actions.js';
import {markWorksheet} from '../src/worksheet-model.js';

const subject='행정학',theme='unit',now=new Date('2026-10-24T01:00:00Z');
const index={paperFor:()=>null,notesFor:()=>new Map()};
const time=i=>new Date(Date.UTC(2026,9,1+i,3)).toISOString();
const table=(n,value)=>Object.fromEntries(Array.from({length:n},(_,i)=>[i+1,value(i+1)]));
const analyze=(s,sub=subject)=>recommendationData(s,index)(sub,now);
const papers=(s,plan)=>nextPapers(s,{subject},s.documents,new Set(s.documents.map(d=>d.hash)),index,{now,plan,mode:'auto'});
function create(n=2,sub=subject){
  const s=initial(),pages=new Map(),read=id=>pages.get(id);
  s.books=[{id:'book',subject:sub,title:'가상',themes:[{id:theme,title:'정책평가',number:1}]}];
  for(let i=0;i<n+2;i++){
    const id='p'+i,year=2026-i,hash=(i+1).toString(16).padStart(64,'0');
    const doc={id,year,heldYear:year,hash,subject:sub,title:year+' 국가직 9급 '+sub,exam:'국가직',grade:'9급',count:20,type:'기출문제지'};
    s.documents.push(doc);
    for(let number=1;number<=20;number++)s.questions.push({id:id+'#'+number,doc:id,number,
      theme:i<n&&number<=5||i===n&&number===1?theme:'',secondary:i===n+1&&number===1?[theme]:[],status:'미복습'});
    if(i>=n)continue;
    const round='s'+i,date=time(i),revision='grade'+i;
    const marks=table(20,k=>({choice:k===1?2:1,doubt:false}));
    const first=table(20,()=>1);
    const grading={confirmed:true,wrong:[1],total:20,revision,updated:date,
      details:table(20,k=>({state:k===1?'오답':'정답',choice:marks[k].choice}))};
    s.sessions.push({id:round,doc:id,solvedAt:date,date,grading});
    s.events.push({id:round+'#1',q:id+'#1',session:round,number:1,date});
    pages.set(round,{attempt:round,hash,page:0,number:0,parents:[],revision:'page',updated:date,
      firstPicks:{v:1,owner:id,subject:sub,first},grade:revision,count:20,marks,keys:table(20,()=>[1])});
  }
  return {s,pages,read};
}
const adjust=(s,read,other={})=>withDecisionEvidence(s,analyze(s),subject,{read,...other});
const delta=plan=>plan.decisions?.get(plan.focus.key)??0;
test('verified answer changes are symmetric, small and confined to an existing primary recommendation',async()=>{
  const {s,pages,read}=create(),snapshot=structuredClone(s),plan=analyze(s);
  const ordinary=papers(s,plan),lost=await adjust(s,read),after=papers(s,lost);
  assert.equal(delta(lost),.02);
  assert.equal(ordinary[0].d.id,'p2');
  assert.deepEqual(after.map(r=>r.id),ordinary.map(r=>r.id));
  assert.ok(after[0].score>ordinary[0].score&&after[0].score-ordinary[0].score<1);
  assert.equal(after[1].score,ordinary[1].score);
  assert.equal(after[1].links[0].direct,false);
  assert.equal(after[1].links[0].urgent,false);
  for(const page of pages.values())page.firstPicks.first[2]=3;
  assert.equal(delta(await adjust(s,read)),0);
  for(const page of pages.values())page.firstPicks.first[1]=2;
  const gained=await adjust(s,read);
  assert.equal(delta(gained),-.02);
  assert.ok(papers(s,gained)[0].score<ordinary[0].score);
  assert.deepEqual(gained.ranked,plan.ranked);
  assert.deepEqual(s,snapshot);
});
test('excluded, stale, exposed, manual, uncertain and missing evidence cannot supply a second change',async()=>{
  for(const change of [
    (s,p)=>{p.grade='old'},
    (s,p)=>{p.manual=[1]},
    (s,p)=>{p.marks[1].doubt=true},
    (s,p)=>{p.firstPicks.first[1]=null},
    (s,p)=>{delete p.firstPicks},
    (s,p)=>{p.firstPicks.subject='영어'},
    (s,p)=>{p.firstPicks.owner='other'},
    s=>{s.sessions[1].grading.answerExposure={1:'reader'}},
    s=>{s.sessions[1].grading.pace={items:{1:{assisted:true}}}},
    s=>{s.sessions[1].solvedAt=time(0)},
    s=>{s.sessions[1].doc='p0'},
    s=>{s.documents[1].grade='7급'},
    s=>{s.questions.find(q=>q.id==='p1#1').classificationNeedsReview=true},
    s=>changeStudyModes(s,[{id:'paper:s1',mode:'practice'}]),
    s=>changeStudyModes(s,[{id:'paper:s1',mode:'off'}])
  ]){
    const {s,read,pages}=create();change(s,pages.get('s1'));
    assert.equal(delta(await adjust(s,read)),0,String(change));
  }
  const {s,read}=create();
  for(const q of s.questions)if(q.number>2)q.theme='';
  assert.equal(delta(await adjust(s,read)),0);
});
test('no new score is computed after tab departure, read failure, delay or missing pages',async()=>{
  const {s,read}=create(),plan=analyze(s);
  const fallback=async options=>assert.equal(await withDecisionEvidence(s,plan,subject,options),plan);
  let requests=0;
  await fallback({read:()=>{requests++;return null},active:()=>false});
  assert.equal(requests,0);
  await fallback({read:()=>{throw Error('storage')}});
  await fallback({read:()=>undefined});
  let active=true;
  await fallback({active:()=>active,read:async id=>{active=false;return read(id)}});
  let finish;
  await fallback({read:id=>id==='s0'?new Promise(resolve=>{finish=resolve}):read(id)});
  finish(read('s0'));
  assert.equal(plan.decisions,undefined);
  const legacy=structuredClone(s);
  for(const a of legacy.sessions)delete a.grading.details;
  await adjust(legacy,()=>{requests++});
  assert.equal(requests,0);
});
test('only eight recent included rounds can request a page, never a whole workbook',async()=>{
  const {s,read}=create(11),fetched=[];
  changeStudyModes(s,[{id:'paper:s9',mode:'off'}]);
  const plan=await adjust(s,(id,hash)=>{fetched.push(id);assert.equal(read(id).hash,hash);return read(id)});
  assert.equal(delta(plan),.02);
  assert.equal(new Set(fetched).size,8);assert.equal(fetched.length,8);
  assert.ok(!fetched.includes('s9')&&!fetched.includes('s0'));
});
test('repeated uncertainty and slow focus times can only nudge existing topics with independent evidence',()=>{
  const {s}=create(),baseline=analyze(s).focus.score;
  function measure(a,quality='focus'){
    a.grading.pace={v:1,seconds:900,items:table(20,n=>({seconds:n===1?100:40,quality,doubt:false,choice:n===1?2:1}))};
  }
  measure(s.sessions[0]);
  assert.equal(analyze(s).focus.score,baseline);
  measure(s.sessions[1],'estimate');
  s.sessions[1].grading.pace.items[1].seconds=300;
  assert.equal(analyze(s).focus.score,baseline);
  assert.equal(analyze(s).active.get('p1#1').pace.slow,false);
  measure(s.sessions[0],'estimate');
  assert.equal(analyze(s).pace.base.get(subject).measured,false);
  assert.equal(analyze(s).focus.score,baseline);
  for(const a of s.sessions){measure(a);a.grading.details[2].uncertain=true}
  const revised=analyze(s);
  assert.ok(revised.focus.score>baseline&&revised.focus.score<=baseline*1.041);
  assert.equal(revised.active.size,2);
  assert.equal(revised.checks.size,2);
  changeStudyModes(s,[{id:'paper:s0',mode:'off'}]);
  const scoped=analyze(s);
  assert.equal(scoped.pace.base.get(subject).count,20);
  assert.equal(scoped.checks.size,1);
  assert.equal(scoped.active.size,1);
  delete s.sessions[1].grading.pace;
  assert.equal(analyze(s).focus.score,scoped.focus.score);
});
test('retaking an original is distinct from first independent transfer, and later failure retracts transfer',()=>{
  const unit={theme,key:theme},e=(i,k,correct,fresh)=>({day:time(i).slice(0,10),subject,kind:'grade',key:k,
    id:k,session:'s'+i,correct,fresh,number:1,weight:1,groups:[unit]});
  const events=[e(1,'A',false,true),e(3,'A',true,false)];
  const card=()=>memorySchedule(events,{today:'2026-10-15'}).find(row=>row.key==='A');
  const retry=card();assert.equal(retry.transfer,0);assert.equal(retry.streak,1);
  events.push(e(2,'B',true,true));assert.equal(card().transfer,1);assert.ok(card().interval>retry.interval);
  events.push(e(4,'B',false,false));assert.equal(card().transfer,0);
  events.push(e(5,'B',true,false));assert.equal(card().transfer,0);
});
test('a single low-weight failure does not establish an urgent topic or mastery, nor do assisted wins',()=>{
  const {s}=create(1);
  const raw=performanceIndex(s).attempts.map(serializeAttempt);
  changeStudyModes(s,[{id:'paper:s0',mode:'practice'}]);
  const plan=analyze(s),history=performanceIndex(s);
  assert.equal(plan.focus.risk,'보충');
  assert.equal(reviewTargets(plan,subject).get(theme).urgent,false);
  assert.equal(trainingSignals(history,[{theme}])[0].status,'');
  assert.equal(scopedMastery(history,s).find(t=>t.theme===theme).status,'판단 보류');
  assert.deepEqual(history.attempts.map(serializeAttempt),raw);
  changeStudyModes(s,[{id:'paper:s0',mode:'normal',revision:s.studyModes[0].revision}]);
  s.sessions[0].grading.answerExposure={2:'key',3:'key',4:'reader',5:'reader'};
  const index=performanceIndex(s);
  assert.equal(scopedMastery(index,s).find(t=>t.theme===theme).status,'판단 보류');
  assert.deepEqual(index.attempts.map(serializeAttempt),raw);
});

test('a confirmed split worksheet joins paper evidence by source, global serial and subject only',async()=>{
  const sub='영어',{s,pages,read}=create(2,sub);
  s.documents.push({id:'kor',count:20,subject:'국어'});
  const hash='a'.repeat(64);
  const refs=['kor','p1'].flatMap(doc=>Array.from({length:20},(_,i)=>({doc,number:i+1})));
  const sheet={id:'pair',refs,numbering:'subjects-3-v1',practiceOrigin:'diagnosis',attempts:[],
    inkPaper:{hash,layout:{sizes:Array(40).fill(4)}}};
  const old=s.sessions.pop();s.events.pop();s.worksheets=[sheet];
  const attempt=markWorksheet(s,sheet.id,'english','',[21],true,[],undefined,undefined,sub);
  const record=pages.get(old.id),boardPicks={};
  for(let n=1;n<=20;n++)boardPicks[n+20]={...record.marks[n],keys:[1]};
  const date=time(1);
  Object.assign(attempt,{board:true,boardPicks,details:{21:{choice:2}},confirmedAt:date,updated:date});
  const event=s.events.find(e=>e.q==='p1#1');event.date=date;
  Object.assign(record,{hash,attempt:attempt.id,grade:attempt.revision});
  record.firstPicks.owner=sheet.id;
  pages.set(attempt.id,record);
  const load=()=>withDecisionEvidence(s,analyze(s,sub),sub,{read});
  assert.equal(delta(await load()),.02);
  const progress=()=>planProgress(s,date.slice(0,10),paceContext([]));
  assert.equal(progress().count,20);assert.equal(progress().missed,1);
  record.firstPicks.subject='국어';
  assert.equal(delta(await load()),0);
  record.firstPicks.subject=sub;
  changeStudyModes(s,[{id:'sheet:english',mode:'off'}]);
  assert.equal(delta(await load()),0);assert.equal(progress().count,0);
  assert.equal(s.worksheets[0].attempts[0].wrong[0],21);
});
test('seven-question mix, exposure and exclusion survive the real recommendation path and restoration',()=>{
  const {s}=create();
  const run=()=>{
    const plan=analyze(s),rows=papers(s,plan);
    const schedule=revisitPool({archive:s,papers:s.documents,subject,plan,files:new Set(s.documents.map(d=>d.hash)),index,now});
    const {item,alternate}=chooseRevisit(schedule,rows);
    return {rows,plan,schedule,review:[item,alternate].find(x=>x?.type==='review')};
  };
  const before=run();
  assert.equal(before.review.refs.length,7);assert.equal(before.review.transfer,1);
  assert.equal(before.review.refs.at(-1).doc,'p2');
  changeStudyModes(s,[{id:'paper:s0',mode:'off'}]);
  const after=run();
  assert.equal(after.plan.active.size,1);
  assert.ok(after.review.refs.every(r=>r.doc!=='p0'));
  assert.ok(after.schedule.retakes.every(r=>r.d.id!=='p0'));
  assert.ok(after.rows.every(r=>r.d.id!=='p0'));
  changeStudyModes(s,[{id:'paper:s0',mode:'normal',revision:s.studyModes[0].revision}]);
  assert.deepEqual(run().review.refs,before.review.refs);
});

test('exposure protection alone cannot count as studied topic coverage',()=>{
  const {s}=create(1);
  const pool=()=>exercisePool(s,index,new Set(s.documents.map(d=>d.hash)),now);
  const before=pool();
  assert.ok(before.usedTopic.size);
  changeStudyModes(s,[{id:'paper:s0',mode:'off'}]);
  const after=pool();
  assert.equal(after.usedTopic.size,0);
  assert.equal(after.seenIds.has('p0#1'),true);
  assert.equal(after.unseen.has('p0#1'),false);
  assert.equal(after.history.attempts.length,0);
});
test('success in another concept does not resolve the outstanding concept or supply a false trend',()=>{
  const {s}=create();
  s.sessions[1].grading.wrong=[];s.events.pop();
  for(const q of s.questions)q.concept=q.doc==='p1'?'선택 편향':'외적 타당성';
  const trend=()=>reviewTargets(analyze(s),subject).get(theme);
  assert.ok(!trend().recovering);
  for(const q of s.questions)q.concept='외적 타당성';
  assert.ok(trend().recovering);
  changeStudyModes(s,[{id:'paper:s1',mode:'practice'}]);
  assert.ok(!trend().recovering);
  assert.equal(papers(s,analyze(s))[0].strategy,'weak');
});
test('a lone support-only mistake or secondary topic does not determine automatic weakness mode',()=>{
  const {s}=create(1);
  changeStudyModes(s,[{id:'paper:s0',mode:'practice'}]);
  assert.equal(papers(s,analyze(s))[0].strategy,'exam');
  changeStudyModes(s,[{id:'paper:s0',mode:'normal',revision:s.studyModes[0].revision}]);
  s.questions.find(q=>q.id==='p1#1').theme='';
  assert.equal(papers(s,analyze(s))[0].strategy,'exam');
});

test('the same PDF, subject and number in a corrected edition cannot double the sample',async()=>{
  for(const same of [true,false]){
    const {s,pages,read}=create();
    for(let i=0;i<2;i++){
      const d=s.documents[i];
      d.practicePaper={series:'가상',subject,round:same?1:i+1,revision:i+1,
        questions:Array.from({length:20},(_,k)=>({number:k+1,kind:'가상'}))};
      if(i&&same){d.hash=s.documents[0].hash;pages.get('s1').hash=d.hash}
    }
    for(const q of s.questions)if(q.number>3)q.theme='';
    const p=analyze(s),fresh=p.observations().filter(e=>e.fresh&&e.groups.at(-1).theme===theme);
    const m=scopedMastery(performanceIndex(s),s).find(t=>t.theme===theme);
    assert.equal(fresh.length,same?3:6);assert.equal(m.first,fresh.length);
    let calls=0;
    assert.equal(delta(await adjust(s,id=>{calls++;return read(id)})),same?0:.02);
    assert.equal(calls,same?0:2);
  }
});
test('secondary mentions are capped even when there is one real primary match',()=>{
  const scores=[];
  for(const mentions of [0,1,3,5,15]){
    const {s}=create(1);
    for(const q of s.questions){
      q.theme=q.doc==='p1'&&q.number===2||q.number===1?theme:'v';
      q.secondary=q.doc==='p2'&&q.number>1&&q.number<=mentions+1?[theme]:[];
    }
    s.books[0].themes.push({id:'v',title:'기타',number:2});
    const rows=papers(s,analyze(s));
    assert.equal(rows[0].d.id,'p1');
    const older=rows.find(r=>r.d.id==='p2');
    assert.equal(older.links.length,mentions+1);
    scores.push(older.score);
  }
  assert.ok(scores[1]-scores[0]<1);
  assert.equal(new Set(scores.slice(1)).size,1);
});

test('a linked Korean reprint with new PDF bytes only shares provably unchanged questions',async()=>{
  const sub='국어';
  for(const kind of ['solution','missing','different round','prompt','choices','answer']){
    const {s,read}=create(2,sub);
    for(const q of s.questions)if(q.number>3)q.theme='';
    const [original,reprint]=s.documents;
    original.practiceHash='a'.repeat(64);reprint.practiceHash='b'.repeat(64);
    const questions=Array.from({length:20},(_,k)=>({number:k+1,prompt:'가상 '+(k+1),choices:['가','나','다','라'],answer:'1',solution:'풀이'}));
    original.practicePaper={series:'가상 검증',subject:sub,round:1,questions};
    reprint.practicePaper={...structuredClone(original.practicePaper),revision:2,replaces:original.practiceHash,
      corrections:[{number:20,note:'교정'}]};
    const p=reprint.practicePaper;
    p.questions[19].solution='해설 오탈자 교정';
    if(kind==='missing')p.replaces='f'.repeat(64);
    if(kind==='different round')p.round=2;
    if(kind==='prompt')p.questions[0].prompt='새 문제';
    if(kind==='choices')p.questions[0].choices.reverse();
    if(kind==='answer')p.questions[0].answer='2';
    const plan=analyze(s,sub);
    const graded=plan.observations().filter(e=>e.fresh&&e.groups.at(-1).theme===theme);
    assert.equal(graded.length,kind==='solution'?3:['missing','different round'].includes(kind)?6:4,kind);
    if(kind==='solution'){
      const m=scopedMastery(performanceIndex(s),s).find(t=>t.theme===theme);
      assert.equal(m.first,3);
      let calls=0;
      const revised=await withDecisionEvidence(s,plan,sub,{read:id=>{calls++;return read(id)}});
      assert.equal(delta(revised),0);assert.equal(calls,0);
    }
  }
});
