import assert from 'node:assert/strict';
import test from 'node:test';
import {initial,validate} from '../src/model.js';
import {saveGrade} from '../src/paper-grading.js';
import {markWorksheet} from '../src/worksheet-model.js';
import {notebookIndex} from '../src/notebook-model.js';
import {diagnosisIndex} from '../src/diagnosis-model.js';
import {performanceIndex} from '../src/performance.js';
import {gradeWeight,changeStudyModes,validateStudyModes,mergeStudyModes,studyRounds,analysisArchive} from '../src/analysis-policy.js';
import {archiveSittings} from '../src/exam-sittings.js';
import {setNextPreference} from '../src/next-paper-preferences.js';
import {reviewEvidence,reviewQueue} from '../src/review-plan.js';
import {skillEvidence,studyActions,planProgress} from '../src/study-actions.js';
import {exercisePool} from '../src/study-pool.js';
import {itemTimer} from '../src/item-timer.js';
import {validPace,remapPace,paceWindow,mergeClock,paceContext,usableTime} from '../src/pace-model.js';
import {trackOutcomes} from '../src/recommendation-outcomes.js';
import {chooseGoal,goalRanking} from '../src/recommendation-ranking.js';

const resources={paperFor:()=>null,virtual:[]};
const date=(n,time=1)=>'2026-12-'+String(n).padStart(2,'0')+'T'+String(time).padStart(2,'0')+':00:00Z';
const day=n=>date(n).slice(0,10);
const sample=(seconds,flags={})=>({seconds,doubt:false,choice:2,quality:'focus',...flags});
function fixture(count=8){
  const s=initial();
  s.books=[{id:'b',title:'모의 교재',subject:'행정법',themes:['행정규칙','행정행위','처분'].map((title,i)=>({id:'u'+i,title,number:String(1+i)}))}];
  s.documents=Array.from({length:6},(_,i)=>{
    const year=String(2021+i),subject='행정법',exam=i%2?'지방직':'국가직',grade=i===1?'7급':'9급',title=year+' '+exam+' '+grade+' '+subject;
    return {id:'p'+i,title,filename:title+'.pdf',hash:String(i).repeat(64),year,heldYear:year,subject,exam,grade,form:'가',type:'기출문제지',count};
  });
  for(const d of s.documents)for(let n=1;n<=count;n++)s.questions.push({id:d.id+'#'+n,doc:d.id,number:n,theme:'u'+(n<=4?0:n<=6?1:2),secondary:[],regions:[],status:'미복습'});
  return s;
}
function grade(s,i,when,wrong=[],options={}){
  const d=s.documents[i],id='attempt-'+s.sessions.length;
  s.sessions.push({doc:d.id,id,date:when,solvedAt:when});
  const g=saveGrade(s,d,id,wrong,{finish:true,...options});
  g.updated=when;
  return 'paper:'+id;
}
function summary(s,today=day(26),budget=30){
  const scope=analysisArchive(s),notebook=notebookIndex(scope),index=diagnosisIndex(scope,notebook);
  const result=index.select('',day(1),today),all=index.select('','',today).timeline;
  const pool=exercisePool(s,resources,new Set(s.documents.map(d=>d.hash)),new Date(today));
  return {scope,notebook,result,all,pool,plan:result.plan,
    study:studyActions({archive:s,result,notebook,all,pool,today,budget})};
}
test('an excluded round changes analytics, never the archive, review notes or first-attempt eligibility',()=>{
  const s=fixture(),id=grade(s,0,date(18),[1,3,4]);
  grade(s,0,date(19),[4]);
  const before=structuredClone(s);
  assert.equal(summary(s).plan.active.get('p0#4').repeat,true);
  changeStudyModes(s,[{id,mode:'off'}]);validate(s);
  const {result,plan,study}=summary(s);
  assert.equal(result.total.tested,8);assert.equal(result.total.wrong,1);
  assert.equal(plan.active.get('p0#4').repeat,false);
  assert.equal(study.subjectStats.find(r=>r.subject==='행정법').fresh.n,0);
  assert.equal(performanceIndex(s).attempts[0].exposure,'repeat');
  assert.deepEqual({...s,studyModes:[]},{...before,studyModes:[]});
  assert.throws(()=>changeStudyModes(s,[{id,mode:'exam'}]),/다시 열어/);
  const prior=structuredClone(s.studyModes);
  changeStudyModes(s,[{...s.studyModes[0],mode:'normal'}]);
  assert.equal(summary(s).result.total.tested,16);
  assert.equal(mergeStudyModes(s.studyModes,prior)[0].mode,'normal');
  assert.equal(mergeStudyModes(prior,s.studyModes)[0].mode,'normal');
  assert.equal(studyRounds(s).length,2);
});
test('an older excluded source on a multi-source worksheet stays seen across an independent retake',()=>{
  const s=fixture(),id='b'.repeat(64);
  s.worksheets=[{id,hash:'a'.repeat(64),title:'기출',created:date(1),refs:[{doc:'p0',number:4},{doc:'p1',number:1},{doc:'p0',number:3}],attempts:[]}];
  const a=markWorksheet(s,id,'w1','',[1,2],true,[]);
  a.confirmedAt=a.updated=date(2);
  for(const e of [...s.events,...s.reviews])e.date=date(2);
  a.pace={v:1,seconds:100,items:{1:sample(50),2:sample(30),3:sample(20,{assisted:true})}};
  grade(s,0,date(4));
  const original=summary(s);
  assert.equal(original.all.find(e=>e.kind==='grade'&&e.id==='p0#3').sample.seconds,20);
  assert.equal(original.all.find(e=>e.kind==='grade'&&e.id==='p1#1').weight,.5);
  changeStudyModes(s,[{id:'sheet:w1',mode:'off'}]);validate(s);
  const {scope,all,result}=summary(s);
  assert.equal(result.total.tested,8);
  assert.equal(scope.reviews.length,0);assert.equal(scope.events.length,0);
  assert.equal(all.filter(e=>e.fresh).length,6);
  assert.equal(performanceIndex(s).attempts[0].firstCount,6);
  assert.ok(s.reviews.length&&s.events.length);assert.equal(s.worksheets[0].attempts.length,1);
});
test('policy revisions reject unknown modes and preserve both parents when conflicts are resolved',()=>{
  const s=fixture(),id=grade(s,0,date(1));
  const newer=structuredClone(s);
  changeStudyModes(s,[{id,mode:'off'}]);changeStudyModes(newer,[{id,mode:'exam'}]);
  let key;
  assert.throws(()=>mergeStudyModes(s.studyModes,newer.studyModes),e=>!!(key=e.conflict?.key));
  const accepted=mergeStudyModes(s.studyModes,newer.studyModes,new Map([[key,'incoming']]));
  assert.equal(accepted[0].mode,'exam');assert.equal(accepted[0].parents.length,2);
  assert.throws(()=>validateStudyModes([{...accepted[0],mode:'constructor'}]));
  assert.throws(()=>validateStudyModes(accepted.concat(accepted)));
  assert.throws(()=>changeStudyModes(s,[{id:'paper:unknown',mode:'off'}]));
});
test('9급 core evidence, 7급 supplement, mock and practice modes are distinct',()=>{
  const s=fixture(),[nine,seven]=s.documents;
  assert.equal(gradeWeight(nine),1);assert.equal(gradeWeight(seven),.5);
  assert.equal(gradeWeight({...nine,type:'모의고사'}),.8);
  const id=grade(s,0,date(24),[1,3]);grade(s,1,date(24),[5,6,7,8]);
  const a=summary(s);assert.equal(a.study.actions[0].theme,'u0');
  assert.equal(a.plan.focus.risk,'높음');
  assert.equal(a.study.subjectStats.find(t=>t.subject===nine.subject).fresh.n,8);
  changeStudyModes(s,[{id,mode:'practice'}]);
  assert.equal(summary(s).plan.active.get('p0#1').weight,.35);
});
test('prior paper experience excludes fresh claims without manufacturing a score, skip alone is not prior experience',()=>{
  const s=fixture(),d=s.documents[0],r={...archiveSittings(s,resources)(d),subject:d.subject,title:d.title};
  setNextPreference(s,r,'solved');assert.equal(summary(s).result.total.tested,0);
  grade(s,0,date(24),[1]);
  assert.equal(summary(s).all.filter(e=>e.fresh).length,0);
  assert.equal(performanceIndex(s).attempts[0].firstCount,0);
  setNextPreference(s,r,'skip');assert.equal(summary(s).all.filter(e=>e.fresh).length,8);
  assert.equal(s.events.length,1);
});
test('short-term recognition keeps tomorrow due and a later unassisted success earns a longer interval',()=>{
  const s=fixture();grade(s,0,date(10),[1]);grade(s,0,date(10,5));
  const queue=today=>{const rows=notebookIndex(s).rows;return reviewQueue(rows,reviewEvidence(s,rows),today)[0]};
  assert.equal(queue(day(10)).due,day(11));assert.equal(queue(day(10)).streak,0);
  assert.equal(summary(s,day(10)).study.scheduled,1);
  assert.equal(summary(s,day(11)).study.actions[0].kind,'due');
  grade(s,0,date(11),[],{pace:{v:1,seconds:5,items:{1:sample(5,{assisted:true})}}});
  assert.equal(queue(day(11)).streak,0);
  grade(s,0,date(12));assert.equal(queue(day(12)).streak,1);assert.equal(queue(day(12)).due,day(15));
  grade(s,0,date(13),[],{uncertain:[1]});assert.equal(queue(day(13)).due,day(14));
});
test('personal spacing adapts only with several days of real retests and ignores future outcomes',()=>{
  const rows=[],reviews=[];
  for(let i=0;i<17;i++){
    rows.push({id:'r'+i,latest:date(1),doc:{subject:'행정법'},question:{},count:1});
    reviews.push({q:'r'+i,date:date(i===0?5:2+i%3),outcome:i===0?'정답':'오답'});
  }
  const select=log=>reviewQueue(rows,log,day(20)).find(q=>q.row.id==='r0');
  assert.equal(select(reviews.slice(0,8)).interval,3);
  assert.equal(select(reviews).interval,2);
  const future=reviews.map(r=>({...r,date:date(12),outcome:'정답'})).slice(1);
  assert.equal(select(reviews.concat(future)).interval,2);
});
test('same wrong choice is attributable only on the same source, a relapse differs from cross-item mistakes',()=>{
  const s=fixture();
  const edits={1:{state:'오답',reason:'',choice:3,note:''}};
  grade(s,0,date(10),[1],{edits});grade(s,0,date(12));
  grade(s,0,date(13),[1,2],{edits});
  const {plan,study}=summary(s),r=plan.active.get('p0#1');
  assert.ok(r.repeat&&r.relapse&&r.sameChoice);
  assert.equal(plan.focus.risk,'매우 높음');assert.equal(study.actions[0].repeat,1);
  assert.equal(study.actions[0].multi,true);assert.equal(study.actions[0].evidence.misses,2);
  assert.equal(study.actions[0].evidence.repeats,1);
});
test('idle, missing, assisted and unsupported times are never treated as weakness evidence',()=>{
  const base=Array.from({length:9},(_,i)=>({subject:'국어',kind:'grade',fresh:true,weight:1,sample:sample(i?50:400)}));
  assert.equal(paceContext(base.slice(0,7)).compare({...base[0]}),null);
  const ctx=paceContext(base),check=m=>ctx.compare({...base[0],sample:m});
  assert.equal(ctx.base.get('국어').seconds,50);
  assert.ok(check(sample(90)).slow);assert.equal(check(sample(90,{quality:'estimate'})).slow,false);
  assert.ok(check(sample(11)).fast);
  for(const m of [sample(2),sample(620),sample(90,{quality:'low'}),sample(90,{assisted:true}),sample(90,{choice:0})]){
    assert.ok(!usableTime(m));assert.equal(check(m),null);
  }
});
test('focused item timing pauses, marks once, skips long inactivity and preserves help through edits',()=>{
  const draft={marks:{}};let t=0;
  const clock=itemTimer(draft,()=>t);
  clock.begin(0);t=7000;clock.pause();t=95000;clock.begin(0);t+=6000;
  draft.marks[0]={choice:2,doubt:true};clock.mark(0);
  t+=25000;clock.mark(0);clock.pause();
  assert.deepEqual(draft.pace.items[1],sample(13,{doubt:true}));
  clock.begin(1);t+=151000;clock.pause();
  assert.equal(draft.pace.items[2].quality,'low');assert.equal(draft.pace.seconds,13);
  clock.assisted(0);clock.mark(0);assert.ok(draft.pace.items[1].assisted);
  assert.ok(validPace(draft.pace,2));
});
test('Pencil bridge accepts only monotonic bounded time for the active item and maps skipped serials',()=>{
  const old={v:1,seconds:14,items:{1:sample(5),3:sample(9,{assisted:true})}};
  const next={v:1,seconds:20,items:{3:sample(15)}};
  assert.equal(validPace(old,2),false);
  assert.deepEqual(Object.keys(paceWindow(old,3).items),['3']);
  const value=mergeClock(old,next,3,{3:{choice:1,doubt:true}},3);
  assert.equal(value.items[3].assisted,true);assert.equal(value.items[3].choice,1);
  assert.equal(remapPace(value,[0,2]).items[2].seconds,15);
  assert.throws(()=>mergeClock(old,next,3,{},2));
  assert.throws(()=>mergeClock(value,next,3,{},1));
  assert.throws(()=>mergeClock(value,old,3,{},3));
  assert.throws(()=>mergeClock(value,{...next,items:{3:sample(1)}},3,{},3));
  for(const seconds of [NaN,Infinity,-1,0.5,90000])assert.ok(!validPace({...next,seconds},3));
});
test('fast correct retakes alone cannot certify mastery, independent timed items on two days can',()=>{
  const s=fixture();
  const pace={v:1,seconds:320,items:Object.fromEntries(Array.from({length:8},(_,i)=>[i+1,sample(40)]))};
  const status=()=>{const {result}=summary(s);return skillEvidence(result.groups.find(g=>g.unit.theme==='u0'),result.pace,day(26))};
  grade(s,0,date(4),[],{pace});grade(s,0,date(5),[],{pace});
  assert.equal(status().status,'확인 중');assert.equal(status().attempts,4);
  grade(s,2,date(6),[],{pace});
  assert.equal(status().status,'숙지 안정');
  grade(s,3,date(7),[],{pace:{...pace,items:{...pace.items,1:sample(110)}}});
  const {plan}=summary(s);
  assert.equal(plan.checks.get('p3#1').check,'slow');assert.notEqual(status().status,'숙지 안정');
});
test('a plan never exceeds its time, never duplicates originals, and avoids uncertain law sources',()=>{
  const s=fixture();grade(s,0,date(24),[1,2,3,4,5,7],{uncertain:[6]});
  for(const budget of [10,15,30,45,60,90,120,240,360]){
    const {study}=summary(s,day(26),budget);
    const all=study.actions.flatMap(a=>a.refs);
    assert.equal(new Set(all).size,all.length);
    assert.ok(study.minutes<=budget);
    assert.ok(study.count>0&&study.count===all.length);
    assert.ok(study.actions[0].original>0&&study.actions[0].fresh>0);
  }
  const {notebook,result,all,pool}=summary(s);
  pool.safe=()=>false;
  const study=studyActions({archive:s,notebook,result,all,pool,today:day(26)});
  assert.ok(study.actions.every(a=>!a.original));
});
test('completed diagnosis sets spend only today’s submitted minutes and cannot loop into the same question',()=>{
  const s=fixture(),id='b'.repeat(64);
  s.worksheets=[{id,hash:'a'.repeat(64),title:'기출',created:date(1),refs:[{doc:'p0',number:3}],attempts:[],practiceOrigin:'diagnosis'}];
  const a=markWorksheet(s,id,'w1','',[1],true,[]);
  s.worksheets[0].topicPicks={attempt:'w1'};a.confirmedAt=a.updated=date(26);
  for(const e of [...s.events,...s.reviews])e.date=date(26);
  a.pace={v:1,seconds:80,items:{1:sample(80)}};
  const {study,result}=summary(s);
  assert.equal(study.progress.minutes,2);
  assert.equal(study.remaining,28);
  assert.ok(!study.actions.some(a=>a.refs.includes('p0#3')));
  assert.equal(planProgress(s,day(27),result.pace).count,0);
  assert.equal(planProgress(s,day(26),result.pace,'영어').count,0);
});
test('recommendations only learn from the tracked subset and an independent later-day answer, once',()=>{
  const now=Date.parse(date(20)),d={id:'d',hash:'h'};
  const t=trackOutcomes([{hash:'h',at:Date.parse(date(1)),source:'d',sheetId:'paper',items:[[1,'review'],[2,'check']]}],now);
  const miss={time:date(2),correct:false,key:'k'};
  t.firstGrade(d,1,miss,'different','t');
  t.firstGrade(d,2,{...miss,sample:sample(9,{assisted:true})},'paper','t');
  assert.equal(t.finish().all.tested,0);
  t.firstGrade(d,1,miss,'paper','t');
  t.firstGrade(d,3,{time:date(2,4),correct:true},null,'t');
  t.firstGrade(d,3,{time:date(3),correct:true,fresh:false},null,'t');
  assert.equal(t.finish().transfer.tested,0);
  t.firstGrade(d,4,{time:date(4),correct:true,uncertain:true},null,'t');
  t.firstGrade(d,5,{time:date(5),correct:true},null,'t');
  assert.deepEqual(t.finish().transfer,{tested:1,secure:0});assert.equal(t.finish().weights.size,0);
});
test('mode chooses an intact target near the exam, otherwise favors direct weaknesses',()=>{
  const first={id:'one',d:{count:20},core:true,links:[{direct:true}],checks:[],gaps:[],goalDay:day(24),goalRank:0};
  assert.equal(chooseGoal([first],new Date(date(15))).goal,'exam');
  assert.equal(chooseGoal([first],new Date(date(2))).goal,'weak');
  assert.equal(goalRanking([{...first,held:2},first],'exam',new Date(date(15))).length,1);
  assert.equal(goalRanking([{...first,previouslySeen:1}],'exam',new Date(date(15))).length,0);
});

import {achievement,coverageIndex,coverageSlice} from '../src/study-coverage.js';
import {reviewAdjustment} from '../src/review-plan.js';
const coverage=(s,filters={})=>{
  const {result,pool,all}=summary(s);
  return coverageSlice(coverageIndex(s,pool,all,result.pace,day(26)),{subject:'행정법',period:'all',...filters});
};
test('coverage deduplicates forms, protects reserved originals, counts past experience and two independent days',()=>{
  const s=fixture();
  s.documents.push({...s.documents[2],id:'p6',hash:'6'.repeat(64),form:'나'});
  const unattempted=coverage(s);
  assert.equal(unattempted.total,40);assert.equal(unattempted.papers.length,5);
  assert.equal(coverage(s,{grade:'7급'}).total,8);
  assert.equal(coverage(s,{period:'recent'}).total,32);
  const d=s.documents[4];
  const entry={...archiveSittings(s,resources)(d),subject:d.subject,title:d.title};
  setNextPreference(s,entry,'reserved');
  assert.equal(coverage(s).newItems.filter(q=>q.doc===d.id).length,0);
  assert.equal(coverage(s).left,40);
  setNextPreference(s,entry,'solved');
  assert.equal(coverage(s).left,32);
  grade(s,0,date(1),[1]);grade(s,0,date(1,7),[]);grade(s,0,date(2),[],{uncertain:[8]});
  const r=coverage(s);
  assert.equal(r.twice,8);assert.equal(r.stable,6);assert.equal(r.done,16);
  assert.equal(coverage(s,{theme:'u0'}).total,20);
  assert.equal(r.estimate,'');
});
test('a paper with an unresolved source review never participates in a drill',()=>{
  const s=fixture();
  s.documents[0].lawReview='법령 확인';grade(s,0,date(11),[1,2]);
  s.questions.find(q=>q.id==='p2#4').lawReview='확인 필요';
  const {study,pool}=summary(s);
  assert.ok(!pool.safe('p0#1')&&!pool.safe('p2#4'));
  assert.ok(study.actions.flatMap(a=>a.refs).every(id=>!id.startsWith('p0#')&&id!=='p2#4'));
  assert.ok(coverage(s).newItems.every(q=>q.id!=='p2#4'));
});
test('an independent transfer check needs an earlier missed topic and records failures as well as successes',()=>{
  const s=fixture();grade(s,0,date(4),[1]);grade(s,0,date(5),[1]);grade(s,2,date(6),[1]);
  const a=summary(s),r=achievement(a.result,a.all,a.pool.history,a.study.actions)[0];
  assert.equal(r.transfer.n,1);assert.equal(r.transfer.correct,0);
  assert.equal(r.first.n,16);assert.equal(r.retry.n,8);assert.ok(!r.range);
});
test('complete fresh papers count equally with and without a timer, but repeats and advanced papers do not inflate the range',()=>{
  const s=fixture(20),ids=[];
  const report=()=>{const a=summary(s);return achievement(a.result,a.all,a.pool.history)[0]};
  for(let i=0;i<5;i++)ids.push(grade(s,i,date(4+i),Array.from({length:i},(_,k)=>k+1)));
  assert.equal(report().recent.length,4);
  assert.equal(report().range,undefined);
  ids.push(grade(s,5,date(9),[1,2,3,4,5]));
  const expected={low:75,high:100,mean:86};
  assert.deepEqual(report().range,expected);
  changeStudyModes(s,[{id:ids[0],mode:'exam'}]);
  assert.deepEqual(report().range,expected);
  grade(s,3,date(16),[]);
  assert.equal(report().recent.length,5);
  assert.deepEqual(report().range,expected);
  changeStudyModes(s,[{id:ids[5],mode:'advanced'}]);
  assert.equal(report().recent.length,4);
  assert.equal(report().range,undefined);
});
test('future grades cannot extend a scheduled review, recent success on other items can, and exam compression is bounded',()=>{
  const s=fixture();grade(s,0,date(4),[1]);grade(s,0,date(5));grade(s,2,date(8));grade(s,0,date(9));
  const row=notebookIndex(s).rows[0];
  const peer=reviewAdjustment(s,day(10));
  assert.equal(peer(row,day(4),day(5)).peer,1);
  assert.equal(peer(row,day(4),day(9)).peer,1.2);
  const queue=()=>reviewQueue([row],reviewEvidence(s,[row]),day(10),{archive:s})[0];
  assert.equal(queue().baseline,7);assert.equal(queue().interval,8);
  s.targetExam={name:'목표 9급',day:day(13)};
  const compressed=queue();
  assert.ok(compressed.compressed);assert.ok(compressed.due<day(13));assert.ok(compressed.due>day(9));
  s.targetExam=undefined;
  changeStudyModes(s,[{id:'paper:attempt-2',mode:'off'}]);assert.equal(queue().interval,7);
});
test('scheduling and history do not credit uncertain, excluded or assisted worksheet outcomes twice',()=>{
  const s=fixture();grade(s,0,date(3),[1]);grade(s,0,date(4),[],{uncertain:[1]});
  const row=notebookIndex(s).rows[0];
  const evidence=reviewEvidence(s,[row]);
  assert.equal(evidence[0].outcome,'△');
  const q=reviewQueue([row],evidence,day(5),{archive:s})[0];
  assert.equal(q.streak,0);assert.equal(q.due,day(5));
  assert.equal(summary(s).study.actions.some(x=>x.refs.includes('p0#1')),true);
});

import {practicePolicies} from '../src/exam-sittings.js';
import {attemptEvidence} from '../src/mock-model.js';
import {chooseSection} from '../src/mock-session.js';

test('manual reserve protects alternate forms and duplicate content without inventing an attempt',()=>{
  const s=fixture(4),d=s.documents[2],alt={...d,form:'나',id:'other',hash:'c'.repeat(64)};
  s.documents.push(alt);
  function flag(mode){
    setNextPreference(s,{...archiveSittings(s,resources)(d),title:d.title,subject:d.subject},mode);
  }
  flag('reserved');
  const {reserved,solved}=practicePolicies(s,resources);
  assert.deepEqual([...reserved].sort(),['other','p2']);
  assert.equal(solved.size,0);
  const files=new Set(s.documents.map(d=>d.hash)),pool=exercisePool(s,resources,files);
  assert.equal(pool.unseen.has('other#2'),false);
  assert.equal(pool.safe('p2#3'),false);
  assert.equal(pool.seen.size,0);
  const rows=[alt,s.documents[4],s.documents[0]].map((doc,i)=>({id:doc.id,doc,subject:d.subject,number:1,ready:'ready',
    years:{examYear:doc.year},mockEligible:true,answer:'공개 정답',detail:{answer:'3',group:i<2?'protected':''},themeIds:['u0']}));
  const section=chooseSection(rows,{}, {reserved,subject:d.subject,per:25,year:2026,unseen:false,unprinted:false});
  assert.deepEqual(section.items.map(r=>r.docId),['p0']);
  flag('available');
  assert.equal(practicePolicies(s,resources).reserved.size,0);
  assert.equal(exercisePool(s,resources,files).safe('p2#3'),true);
  flag('solved');
  const signals=attemptEvidence(s,resources);
  assert.ok(signals.done.has('p2#2')&&signals.done.has('other#4'));
  assert.equal(signals.reserved.size,0);
  assert.equal(s.sessions.length,0);
});

test('excluded grades remain exposure in the mock bank and are not used as first attempts',()=>{
  const s=fixture(4);
  grade(s,2,date(10),[2]);
  changeStudyModes(s,[{id:'paper:'+s.sessions[0].id,mode:'off'}]);
  const view=analysisArchive(s);
  assert.equal(view.sessions.length,0);
  assert.deepEqual([...attemptEvidence(view,resources).done].sort(),[1,2,3,4].map(n=>'p2#'+n));
});
