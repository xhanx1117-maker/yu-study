import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {analysisArchive,changeStudyModes} from '../src/analysis-policy.js';
import {gradeSummary,saveGrade} from '../src/paper-grading.js';
import {markAnswers} from '../src/ink-grade.js';
import {setStatus} from '../src/notebook-model.js';
import {markWorksheet} from '../src/worksheet-model.js';
import {dailyPlan} from '../src/daily-plan.js';
import {performanceIndex,scopedMastery} from '../src/performance.js';
import {recommendationData,reviewTargets} from '../src/recommendation-focus.js';
import {revisitPool} from '../src/next-revisit.js';

const subject='행정학',index={paperFor:()=>null,notesFor:()=>new Map()};
const date=n=>new Date(Date.UTC(2026,8,n,2)).toISOString();
const now=new Date(date(15)),id='paper#1',numbers=Array.from({length:20},(_,i)=>i+1);
const all=f=>Object.fromEntries(numbers.map(n=>[n,f(n)]));
function setup(){
  const s=initial();
  s.books=[{id:'book',subject,title:'가상',themes:[{id:'t',title:'조직',number:1}]}];
  s.documents.push({id:'paper',subject,year:2025,heldYear:2025,exam:'국가직',grade:'9급',type:'기출문제지',
    hash:'c'.repeat(64),title:'가상',count:20});
  for(const number of numbers)s.questions.push({id:'paper#'+number,number,doc:'paper',status:'미복습',
    theme:number<=5?'t':'',regions:[],secondary:[]});
  return s;
}
function grade(s,round,day,wrong=[1],extra={}){
  s.sessions.push({id:round,doc:'paper',date:date(day),solvedAt:date(day)});
  return saveGrade(s,s.documents[0],round,wrong,{finish:true,...extra});
}
function sheet(s,refs=[1]){
  const w={id:'w',created:date(1),refs:refs.map((number,i)=>({doc:'paper',number,occurrence:String(i)})),attempts:[]};
  s.worksheets=[w];return w;
}
function inspect(s){
  const plan=recommendationData(s,index)(subject,now),topic=reviewTargets(plan,subject).get('t');
  const raw=analysisArchive(s);
  const mastery=scopedMastery(performanceIndex(s),s).find(t=>t.theme==='t');
  return {active:plan.active.size,daily:dailyPlan(s,s.documents).all.map(r=>r.id),hold:mastery?.status,
    risk:plan.focus?.risk,urgent:topic?.urgent,checks:[...plan.checks.keys()],status:raw.questions[0].status};
}
function demo(kind){
  const s=setup();grade(s,'real',1);
  setStatus(s,[id],'숙지 완료');s.reviews.at(-1).date=date(2);
  const w=kind==='sheet'&&sheet(s);
  if(w){
    markWorksheet(s,w.id,'demo','',[1],true,[]);
    s.events.find(e=>e.session.startsWith('demo/')).date=date(4);
  }else{
    const g=grade(s,'demo',4);
    if(kind==='timed'){
      g.priorStatus=[[id,'숙지 완료']];
      const changed=saveGrade(s,s.documents[0],'demo',[1],{finish:true,minutes:17});
      assert.deepEqual(changed.priorStatus,g.priorStatus);
    }
  }
  changeStudyModes(s,[{id:w?'sheet:demo':'paper:demo',mode:'off'}]);
  return s;
}
for(const kind of ['paper','sheet','timed'])test(kind+' respects explicit prior mastery without any archive repair',()=>{
  const s=demo(kind),snapshot=structuredClone(s);
  assert.equal(s.questions[0].status,'복습 필요');
  const p=inspect(s);
  assert.equal(p.status,'숙지 완료');assert.equal(p.active,0);assert.deepEqual(p.daily,[]);
  assert.deepEqual(s,snapshot);
  const m=s.studyModes[0];changeStudyModes(s,[{...m,mode:'normal'}]);
  assert.equal(inspect(s).active,1);
  assert.equal(s.events.length,2);
});
test('an absent, tied or superseded manual status cannot override a visible error or review',()=>{
  for(const edit of [
    s=>{s.reviews=[]},
    s=>{s.reviews[0].date=date(4)},
    s=>{s.reviews[0].date=''},
    s=>{s.reviews.push({q:id,date:date(2),status:'복습 필요'})},
    s=>{s.reviews.push({q:id,date:date(6),outcome:'오답'})},
    s=>grade(s,'intervening',3),
    s=>grade(s,'newer',5)
  ]){
    const s=demo('paper');edit(s);
    assert.equal(inspect(s).status,'복습 필요',String(edit));
  }
  const s=demo('paper');grade(s,'another',5,[2]);
  assert.equal(inspect(s).status,'숙지 완료');assert.deepEqual(inspect(s).daily,['paper#2']);
});
test('duration-only changes preserve answer exposure and do not change choices or the score',()=>{
  const s=setup(),{edits}=markAnswers(20,all(()=>4),all(()=>({choice:1})),all(()=>[1]));
  const g=grade(s,'board',1,[],{edits});
  g.answerExposure=all(n=>n%2?'key':'reader');
  const prior=structuredClone(g),score=gradeSummary(s.sessions[0]);
  assert.equal(inspect(s).hold,'판단 보류');
  for(const minutes of [24,32,null]){
    const updated=saveGrade(s,s.documents[0],'board',[],{finish:true,minutes});
    assert.deepEqual(updated.answerExposure,prior.answerExposure);
    assert.deepEqual(updated.details,prior.details);
    assert.equal(updated.minutes,minutes??undefined);
    assert.deepEqual(gradeSummary(s.sessions[0]),score);
    assert.equal(inspect(s).hold,'판단 보류');
  }
});
for(const origin of ['paper','sheet'])test(origin+' only an independent answer can retire a previous triangle',()=>{
  for(const hint of ['key','reader','clock','none']){
    const s=setup();grade(s,'first',1,[],{uncertain:[1]});
    const w=origin==='sheet'&&sheet(s);
    const g=w?markWorksheet(s,w.id,'second','',[],true,[]):grade(s,'second',3,[]);
    if(w){g.confirmedAt=date(3);s.reviews.at(-1).date=date(3)}
    if(hint==='clock')g.pace={items:{1:{assisted:true}}};
    else if(hint!=='none')g.answerExposure={1:hint};
    const result=inspect(s);
    assert.deepEqual(result.daily,hint==='none'?[]:[id],hint);
    assert.deepEqual(result.checks,result.daily,hint);
    assert.equal(result.active,0);
  }
});
test('all doubtful correct answers do not prove a weakness and one practice error is not a second core failure',()=>{
  const flags=setup();grade(flags,'flags',1,[],{uncertain:[1,2,3,4,5]});
  assert.equal(inspect(flags).hold,'판단 보류');
  assert.equal(inspect(flags).daily.length,5);
  assert.equal(gradeSummary(flags.sessions[0]).score,100);
  for(const mode of ['practice','advanced','off','normal']){
    const s=setup();grade(s,'supplement',1);grade(s,'ordinary',3);
    changeStudyModes(s,[{id:'paper:supplement',mode}]);
    const p=inspect(s);
    assert.equal(p.risk,mode==='normal'?'매우 높음':'주의',mode);
    assert.equal(p.urgent,mode==='normal',mode);
    assert.equal(s.events.length,2);
  }
});
test('three zeros keep the same score. Explicit blanks alone supply no concept mistakes',()=>{
  for(const kind of ['blank','mixed','paper','incomplete','unclear']){
    const s=setup(),g=grade(s,'legacy',1,numbers);
    if(kind!=='paper')g.details=all(()=>({choice:0,note:'미응답',reason:'',state:'오답'}));
    if(kind==='mixed')Object.assign(g.details[1],{choice:2,note:''});
    if(kind==='incomplete')delete g.details[20];
    if(kind==='unclear')delete g.details[20].reason;
    const expected=kind==='blank'?0:kind==='mixed'?1:20;
    const plan=recommendationData(s,index)(subject,now),snapshot=structuredClone(s);
    const r=revisitPool({archive:s,plan,papers:s.documents,files:new Set([s.documents[0].hash]),subject,index,now});
    const view=inspect(s);
    assert.equal(view.active,expected,kind);assert.equal(view.daily.length,expected,kind);
    assert.equal(r.history.length,expected,kind);
    assert.equal(view.hold,expected<5?'판단 보류':'집중',kind);
    assert.equal(gradeSummary(s.sessions[0]).score,0);
    assert.equal(g.wrong.length,20);assert.equal(s.events.length,20);assert.deepEqual(s,snapshot);
  }
});
test('conflicting duplicate positions cannot award stable mastery by printing the correct one first',()=>{
  const cases=[1,2].map(wrong=>{
    const s=setup(),w=sheet(s,[1,1,2,3,4,5]);
    const g=markWorksheet(s,w.id,'duplicated','',[wrong],true,[]);
    g.confirmedAt=date(4);s.events[0].date=date(4);
    return inspect(s).hold;
  });
  assert.deepEqual(cases,['판단 보류','판단 보류']);
});

test('editing a reason or a memo on one slot keeps the other released answers and actual score',()=>{
  const s=setup(),marks=all(n=>({choice:n===6?2:1}));
  const {wrong,edits}=markAnswers(20,all(()=>4),marks,all(()=>[1]));
  const before=grade(s,'board',1,wrong,{edits});
  before.answerExposure=all(()=>'key');
  const score=gradeSummary(s.sessions[0]);
  for(const meta of [{reason:'단순 실수'},{note:'다시 확인'}]){
    const edit={...s.sessions[0].grading.details[6],...meta};
    const result=saveGrade(s,s.documents[0],'board',wrong,{finish:true,edits:{6:edit},uncertain:new Set()});
    assert.equal(inspect(s).hold,'판단 보류');
    assert.deepEqual(result.answerExposure,before.answerExposure);
    assert.deepEqual(result.details[6],edit);
    assert.deepEqual(gradeSummary(s.sessions[0]),score);
  }
});
test('two conflicting printed pairs keep all seven scored positions but cannot determine mastery',()=>{
  const runs=[[2,4],[1,3]].map(wrong=>{
    const s=setup(),w=sheet(s,[1,1,2,2,3,4,5]);
    markWorksheet(s,w.id,'pairs','',wrong,true,[]);
    const history=performanceIndex(s),topic=scopedMastery(history,s).find(t=>t.theme==='t');
    assert.equal(history.attempts[0].wrong,2);assert.equal(history.attempts[0].total,7);
    assert.equal(topic.status,'판단 보류');assert.equal(topic.priority,0);
    return [topic.status,topic.priority,topic.confidentFreshAccuracy];
  });
  assert.deepEqual(runs[0],runs[1]);
});
