import test from 'node:test';
import assert from 'node:assert/strict';
import * as lib from 'ts-fsrs';
import {initial} from '../src/model.js';
import {saveGrade} from '../src/paper-grading.js';
import {markWorksheet} from '../src/worksheet-model.js';
import {analysisArchive,changeStudyModes} from '../src/analysis-policy.js';
import {recommendationData} from '../src/recommendation-focus.js';
import {practiceAlternatives,reservePapers} from '../src/recommendation-ranking.js';
import {nextPapers,recommendationQuestion} from '../src/next-paper.js';
import {subjectRotation} from '../src/next-memory.js';
import {revisitPool} from '../src/next-revisit.js';
import {recommendedOrder} from '../src/next-revisit-ui.js';
import {studyDay} from '../src/study-events.js';

const subjects=['국어','영어','행정법','행정학'];
const skills=['전제 보충','빈칸 추론','신뢰보호원칙','비용편익분석'];
const index={paperFor:()=>null,notesFor:()=>new Map()};
const at=i=>new Date(Date.UTC(2026,10,i,2));
function fixture(t){
  t.mock.timers.enable({apis:['Date'],now:+at(1)});
  const s={...initial(),worksheets:[]};
  s.books=subjects.map((subject,i)=>({id:'b'+i,subject,title:'가상 교재',
    themes:[{id:'unit'+i,title:'연습 단원',number:1}]}));
  const clock=i=>t.mock.timers.setTime(+at(i));
  function add(subject,year,settings={}){
    const i=s.documents.length+1,id='paper'+i,hash=i.toString(16).padStart(64,'0');
    const d={id,year,heldYear:year,hash,subject,title:year+' 국가직 9급 '+subject,exam:'국가직',
      grade:'9급',count:20,type:'기출문제지',...settings};
    s.documents.push(d);
    return d;
  }
  function tag(d,number,concept=skills[subjects.indexOf(d.subject)],options={}){
    const q={id:d.id+'#'+number,doc:d.id,number,theme:'unit'+subjects.indexOf(d.subject),concept,
      secondary:[],status:'미복습',...options};
    s.questions.push(q);
    return q;
  }
  function grade(d,day,wrong=[],uncertain=[],finish=true){
    clock(day);
    const a={id:'round'+s.sessions.length,doc:d.id,date:new Date().toISOString()};
    s.sessions.push(a);d.session=a.id;
    saveGrade(s,d,a.id,wrong,{finish,uncertain});
    return a;
  }
  function next(subject,day,options={}){
    clock(day);
    const now=new Date(),analysis=recommendationData(s,index),plan=analysis(subject,now);
    const papers=s.documents,files=new Set(papers.map(d=>d.hash));
    const latest=analysisArchive(s).sessions.findLast(a=>a.grading?.confirmed&&
      papers.some(p=>p.id===a.doc&&p.subject===subject));
    const source=papers.find(d=>d.id===latest?.doc)||{subject};
    const pool=nextPapers(s,source,papers,files,index,{mode:'auto',now,plan,...options});
    const rows=pool[0]?.strategy==='weak'?practiceAlternatives(reservePapers(pool,now).available):pool;
    const schedule=revisitPool({archive:s,subject,plan,papers,files,index,now,lib,...options});
    const order=recommendedOrder(schedule,rows,new Set());
    return {pool,rows,schedule,order,pack:order.find(r=>r.type==='review'),plan};
  }
  return {s,add,tag,clock,grade,next};
}

for(const subject of subjects)for(const doubt of [false,true]){
  test(subject+' '+(doubt?'△':'wrong')+' transfers to the unseen matching skill',t=>{
    const {add,tag,grade,next}=fixture(t);
    const source=add(subject,2023),other=add(subject,2021),exact=add(subject,2024);
    tag(source,1);tag(other,2,'다른 개념');tag(exact,4,'다른 개념');tag(exact,7);
    grade(source,1,doubt?[]:[1],doubt?[1]:[]);
    const {pack,order}=next(subject,5);
    assert.equal(order[0],pack);
    assert.equal(pack.refs.length,7);
    assert.equal(pack.transfer,1);
    assert.deepEqual(pack.refs.at(-1),{doc:exact.id,number:7});
    assert.ok(pack.refs.some(r=>r.doc===source.id&&r.number===1));
  });
}

function submit(s,refs,wrong=[],uncertain=[]){
  const id='sheet'+s.worksheets.length;
  s.worksheets.push({id,refs,attempts:[]});
  return markWorksheet(s,id,id+'-attempt','',wrong,true,uncertain);
}

test('automatic recommendations after successive grades include each subject without forcing quotas',t=>{
  const {s,add,grade,next,clock}=fixture(t);
  for(const subject of subjects)for(const year of [2020,2021,2022,2023,2024,2025])add(subject,year);
  const choices=[];
  for(let day=1;day<=12;day++){
    clock(day);
    const now=new Date(),plan=recommendationData(s,index)('',now);
    const recent=s.documents.find(p=>p.id===s.sessions.findLast(a=>a.grading?.confirmed)?.doc)?.subject;
    const sub=subjectRotation(recent?[recent,...subjects]:subjects,plan.observations(),plan,studyDay(now))[0];
    const {order}=next(sub,day),r=order[0];
    choices.push([sub,r?.type||r?.d.year]);
    assert.ok(r);
    if(r.type==='review')submit(s,r.refs);
    else grade(r.d,day,sub==='영어'?[1,4]:[]);
  }
  assert.ok(choices.some(([,kind])=>kind==='review'));
  assert.deepEqual(new Set(choices.map(r=>r[0])),new Set(subjects));
  assert.ok(choices.every(([sub],i)=>sub!==choices[i-1]?.[0]));
});

test('fresh matching papers of equal coverage follow rank, not oldest year',t=>{
  const {add,tag,next,grade}=fixture(t);
  const sub='행정학',d=add(sub,2023),old=add(sub,2020),recent=add(sub,2025);
  for(const p of [d,old,recent])tag(p,1);
  grade(d,1,[1]);
  const {rows,pack}=next(sub,5);
  assert.equal(rows[0].d.id,recent.id);
  assert.equal(pack.refs.at(-1).doc,recent.id);
});

test('assisted and key-exposed corrections stay distinct from a fresh success on another paper',t=>{
  const {s,add,tag,next,grade,clock}=fixture(t);
  const sub='국어',d=add(sub,2022),peer=add(sub,2024),third=add(sub,2025);
  for(const p of [d,peer,third])tag(p,1);
  grade(d,1,[1]);
  const target=day=>next(sub,day).schedule.history.find(r=>r.latest.doc===d.id&&r.latest.number===1);
  clock(2);submit(s,[{doc:d.id,number:1}]).answerExposure={1:'reader'};
  assert.equal(target(3).streak,0);
  grade(peer,3).grading.answerExposure={1:'key'};
  assert.equal(target(4).transfer,0);
  grade(peer,5);
  assert.equal(target(6).transfer,0);
  grade(third,7);
  assert.equal(target(8).transfer,1);
  grade(third,9,[1]);
  assert.equal(target(10).transfer,0);
});

test('actual checked-out retest, excluded demonstration and review remain separate',t=>{
  const {s,add,tag,next,grade}=fixture(t),sub='영어';
  const d=add(sub,2022);tag(d,1);
  const first=grade(d,1,[1]),demo=grade(d,5,[2,3]);
  changeStudyModes(s,[{id:'paper:'+demo.id,mode:'off'}]);
  const base=next(sub,28);
  assert.equal(base.schedule.history.length,20);
  assert.deepEqual(base.schedule.retakes.map(r=>r.day),[studyDay(first.date)]);
  const partial=grade(d,29,[7],[],false);
  const saved=structuredClone(s);
  for(let i=0;i<2;i++)assert.equal(next(sub,30).schedule.retakes.length,0);
  assert.deepEqual(s,saved);
  saveGrade(s,d,partial.id,[7],{finish:true});
  assert.equal(next(sub,31).schedule.retakes.length,0);
  assert.deepEqual(next(sub,78).schedule.retakes.map(r=>r.rounds),[2]);
});

test('an unseen sibling from the same passage is not a fresh application',t=>{
  const {s,add,tag,next,clock}=fixture(t),sub='영어';
  const d=add(sub,2023),external=add(sub,2025);
  for(const n of [1,2])tag(d,n,undefined,{text:'[1~2] 다음 글을 읽고 물음에 답하세요.\n'+n+'. 연습 문항'});
  tag(external,3);
  clock(1);
  submit(s,[{doc:d.id,number:1}],[1]);
  const {pack}=next(sub,5);
  assert.equal(pack?.refs.at(-1)?.doc,external.id);
  clock(7);submit(s,[{doc:d.id,number:2}]);
  assert.equal(next(sub,8).schedule.history.find(r=>r.latest.number===1).transfer,0);
});

test('same question in two editions is not two first applications',t=>{
  const {s,add,tag,next,clock,grade}=fixture(t),sub='국어';
  const d=add(sub,2023),p=add(sub,2024),other=add(sub,2025);
  for(const item of [d,p,other])tag(item,1);
  grade(d,1,[1]);
  clock(2);submit(s,[{doc:p.id,number:1}]).answerExposure={1:'reader'};
  clock(3);submit(s,[{doc:other.id,number:1}]);
  const parts=['공통 자료','예시 질문','','갑','을','병','정'];
  const profiles=new Map([p,other].map((a,i)=>[a.id,[recommendationQuestion(sub,{
    number:1,group:'edition'+i,parts:i?[...parts.slice(0,3),...parts.slice(3).reverse()]:parts
  })]]));
  const {schedule}=next(sub,4,{profiles});
  assert.equal(schedule.history.find(r=>r.latest.doc===d.id&&r.latest.number===1).transfer,0);
});

test('a shared passage success cannot cancel a different-paper check after a doubt',t=>{
  const {s,add,tag,next,clock}=fixture(t),sub='국어';
  const d=add(sub,2023),external=add(sub,2025);
  const shared={page:1,x:.1,y:.1,w:.8,h:.35,shared:true};
  for(const n of [1,2])tag(d,n,undefined,{regions:[shared]});
  tag(external,3);
  clock(1);submit(s,[{doc:d.id,number:1}],[],[1]);
  const evidence=day=>next(sub,day).pool.find(r=>r.d.id===external.id)?.checks.map(q=>q.number);
  assert.deepEqual(evidence(2),[3]);
  clock(3);submit(s,[{doc:d.id,number:2}]);
  assert.deepEqual(evidence(4),[3]);
  clock(5);submit(s,[{doc:external.id,number:3}]);
  assert.equal(next(sub,6).schedule.history.find(r=>r.latest.number===1).transfer,1);
});

test('an open memory paper keeps its serials when only the overdue ordering changes',t=>{
  const {s,add,clock,next}=fixture(t),sub='영어',d=add(sub,2023);
  const one={doc:d.id,number:1},two={doc:d.id,number:2};
  clock(1);submit(s,[one],[1]);
  clock(2);submit(s,[two],[1]);
  clock(3);submit(s,[two],[1]);
  const prior=next(sub,8).pack.refs;
  const later=next(sub,9).pack.refs;
  assert.deepEqual(prior,[two,one]);
  assert.deepEqual(later,[one,two]);
  const date=at(8).toISOString();
  s.worksheets.push({id:'draft',practiceOrigin:'next',practiceRunId:'run',refs:prior,
    attempts:[{id:'board',board:true,confirmed:false,wrong:[],created:date,updated:date,revision:'rev'}]});
  const saved=structuredClone(s);
  assert.deepEqual(next(sub,9).pack.refs,prior);
  assert.deepEqual(s,saved);
  const draft=s.worksheets.at(-1),attempt=draft.attempts[0];
  draft.attempts=[{...attempt,confirmed:true,confirmedAt:date}];
  assert.equal(next(sub,9).pack,undefined);
  for(const patch of [{board:false},{wrong:[1]},{uncertain:[2]},{gradedSubject:'국어'}]){
    draft.attempts=[{...attempt,...patch}];
    assert.deepEqual(next(sub,9).pack.refs,later);
  }
  draft.attempts=[attempt];
  draft.practiceOrigin='theme';
  assert.deepEqual(next(sub,9).pack.refs,later);
  draft.practiceOrigin='next';
  const other=add('국어',2024);
  for(const alt of [two,{doc:other.id,number:1},{doc:d.id,number:3}]){
    draft.refs=[two,alt];
    assert.deepEqual(next(sub,9).pack.refs,later);
  }
  draft.refs=prior;
  changeStudyModes(s,[{mode:'off',id:'sheet:board'}]);
  assert.deepEqual(next(sub,9).pack.refs,later);
});

test('excluded, secondary-only, unknown-year and other-skill questions cannot fill a transfer slot',t=>{
  const {s,add,tag,grade,next}=fixture(t),sub='행정법';
  const d=add(sub,2023),target=add(sub,2024),broad=add(sub,2022),unknown=add(sub,2025,{heldYear:undefined});
  tag(d,1);tag(target,4);tag(unknown,3);
  tag(broad,1,'다른 개념');tag(broad,2,'');
  tag(broad,3,'다른 개념',{theme:'',secondary:['unit2']});
  tag(broad,4,undefined,{classificationNeedsReview:true});
  grade(d,1,[1]);
  const before=next(sub,5);
  assert.deepEqual(before.pack.refs.at(-1),{doc:target.id,number:4});
  assert.ok(!before.pool.some(r=>r.d===unknown));
  const {keys}=before.pool.find(r=>r.d===target);
  for(const mode of ['skip','reserved','solved']){
    s.nextPaperPreferences=[{subject:sub,keys,mode}];
    const {pack}=next(sub,5);
    assert.equal(pack.transfer,0);
    assert.ok(pack.refs.every(r=>r.doc===d.id));
  }
  s.nextPaperPreferences=[];
  s.targetExam={day:studyDay(at(12))};
  assert.equal(next(sub,5).pack.transfer,0);
});

test('an exact named skill without a chapter still has an eligible counterpart',t=>{
  const {add,tag,grade,next}=fixture(t),sub='행정학';
  const d=add(sub,2022),p=add(sub,2024);
  for(const doc of [d,p])tag(doc,3,undefined,{theme:''});
  grade(d,1,[3]);
  assert.deepEqual(next(sub,5).pack.refs.at(-1),{doc:p.id,number:3});
});

test('two copies of one question retain both wrong records but only one place in a draw',t=>{
  const {s,add,tag,next,clock}=fixture(t),sub='국어';
  const a=add(sub,2024),b=add(sub,2025);
  const profiles=new Map();
  for(const [i,d] of [a,b].entries()){
    tag(d,1);
    profiles.set(d.id,[{number:1,group:d.id,content:'verified original and choices'}]);
    clock(1+i);submit(s,[{doc:d.id,number:1}],[1]);
  }
  const saved=structuredClone(s);
  assert.equal(s.events.length,2);
  const {pack,schedule}=next(sub,6,{profiles});
  assert.equal(pack.refs.length,1);
  assert.equal(schedule.due.length,2);
  assert.deepEqual(s,saved);
  profiles.get(b.id)[0].content='different original';
  assert.equal(next(sub,6,{profiles}).pack.refs.length,2);
});

test('common text does not merge two distinct wrong answers',t=>{
  const {s,add,tag,next,clock}=fixture(t),sub='영어',d=add(sub,2024);
  for(const number of [1,2])tag(d,number,undefined,{text:'[1~2] 다음 글을 읽고 물음에 답하세요.'});
  clock(1);submit(s,[{doc:d.id,number:1},{doc:d.id,number:2}],[1,2]);
  const {pack}=next(sub,6);
  assert.equal(pack.misses,2);
  assert.deepEqual(pack.refs.map(r=>r.number).sort(),[1,2]);
});
