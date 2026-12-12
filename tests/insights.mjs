import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {notebookIndex} from '../src/notebook-model.js';
import {diagnosisIndex,rankedGroups} from '../src/diagnosis-model.js';
import {coverageSummary,focusDrill} from '../src/study-insights.js';
import {challengeSignal,structuralChallenge,themeSimilarity} from '../src/challenge.js';
import {nextPapers,recommendationQuestion} from '../src/next-paper.js';

const now=new Date('2026-12-12T03:00:00Z'),day='2026-12-12',earlier='2026-12-09';
const index={paperFor:()=>null,notesFor:()=>new Map()};
const select=(s,from='2026-12-01')=>diagnosisIndex(s,notebookIndex(s),index).select('행정학',from,day);
function addPaper(s,id,year,count=10){
  const doc={id,hash:id,subject:'행정학',exam:'국가직',grade:'9급',type:'기출문제지',
    title:year+' 국가직 9급 행정학',year,heldYear:year,count};
  s.documents.push(doc);
  const rows=Array.from({length:count},(_,i)=>({id:id+'#'+(i+1),doc:id,number:i+1,status:'미복습',secondary:[]}));
  s.questions.push(...rows);
  return rows;
}
function mark(s,doc,id,total,wrong,date=day,confirmed=true){
  s.sessions.push({id,doc,date,grading:{confirmed,total,wrong,updated:date,details:{}}});
  for(const number of wrong)s.events.push({id:id+'#'+number,session:id,number,q:doc+'#'+number,date});
}

test('full grades and notebook totals reconcile by session and source, not subtraction',()=>{
  const s=initial();
  for(let n=0;n<18;n++){
    const id='d'+n,total=n===17?20:25;
    addPaper(s,id,2026-n%10,total);mark(s,id,'s'+n,total,[1,2,3]);
  }
  addPaper(s,'partial',2026);mark(s,'partial','p',10,[1,2,3,4],day,false);
  const copy=JSON.stringify(s),r=select(s);
  assert.deepEqual([r.total.tested,r.total.correct,r.total.wrong],[445,391,58]);
  assert.deepEqual(r.audit.counts,{matched:54,partial:4,graded:0,individual:0,sheet:0,unlinked:0});
  assert.equal(r.audit.retest.tested,0);
  assert.equal(JSON.stringify(s),copy);
  // Identical aggregate numbers can conceal a missing link AND a manual entry.
  s.events[0].session='manual';
  assert.equal(select(s).audit.counts.matched,53);
  assert.equal(select(s).audit.counts.unlinked,1);
  assert.equal(select(s).audit.counts.individual,1);
});

test('a worksheet position counted twice maps to one source entry, with no false retest',()=>{
  const s=initial();addPaper(s,'d',2025,1);
  s.worksheets=[{id:'w',refs:[{doc:'d',number:1},{doc:'d',number:1}],
    attempts:[{id:'try',confirmed:true,wrong:[1,2],updated:day}]}];
  const session='try/source-0';
  s.sessions=[{id:session,doc:'d',kind:'worksheet',date:day}];
  s.events=[{id:'e',number:1,session,q:'d#1',date:day}];
  const {counts,retest}=select(s).audit;
  assert.deepEqual([counts.matched,counts.unlinked,counts.sheet,retest.tested],[1,1,0,0]);
});

test('paired comparison only uses full grading of identical questions within the range',()=>{
  const s=initial();addPaper(s,'a',2026,2);
  mark(s,'a','first',2,[1],earlier);mark(s,'a','last',2,[2]);
  s.reviews=[{id:'r',q:'a#2',outcome:'정답',date:day}];
  mark(s,'a','p',2,[1],day,false);
  assert.deepEqual(select(s).audit.retest,{tested:2,before:1,after:1,improved:1,lost:1});
  assert.equal(select(s,day).audit.retest.tested,0);
});

test('theme coverage keeps one denominator despite overlapping concepts, and separates sparse data',()=>{
  const s=initial();
  s.books=[{id:'b',subject:'행정학',title:'교재',themes:['동기이론','정책 유형','재정','인사','주민참여'].map((title,i)=>({id:'t'+i,number:i+1,title}))}];
  const rows=addPaper(s,'a',2026,7);
  rows.forEach((q,i)=>{q.theme='t'+[0,0,1,1,1,2,3][i];q.concept=['욕구','기대','정책','정책','정책','',''][i]});
  mark(s,'a','one',7,[1,2,7]);
  const r=select(s),summary=coverageSummary(r);
  assert.deepEqual(summary.totals,{urgent:1,review:1,light:1,empty:1,stable:1});
  assert.equal(summary.studied,4);
  assert.equal(summary.priority[0].count,2);
  assert.equal(summary.rowFor(r.groups.find(g=>g.unit.concept==='정책')).level,'stable');
  assert.equal(rankedGroups(r,'priority')[0],r.plan.ranked[0].group);
  assert.match(focusDrill({subject:'행정법',concept:'국가배상 특례'}),/책임 주체/);
  assert.match(focusDrill({subject:'행정학',concept:'동기이론'}),/변수/);
});

test('difficulty labels separate explicit evaluations, readable structure and direct weak-topic links',()=>{
  const stem='옳은 것만 모두 고르면?',passage='ㄱ. 하나 ㄴ. 둘 ㄷ. 셋';
  const q={number:1,parts:['',stem,passage]},row=recommendationQuestion('행정학',q);
  const hit={kind:'주 테마',pending:1,label:'예시'};
  assert.equal(challengeSignal({...row,difficulty:'고난도'},hit,1).tier,3);
  assert.equal(challengeSignal({...row,difficulty:'보통'},hit,1),null);
  assert.equal(challengeSignal(row,hit,1).tier,2);
  assert.equal(challengeSignal({},hit,1).tier,1);
  assert.equal(challengeSignal({},{...hit,kind:'연관 테마'},1),null);
  assert.equal(challengeSignal({},{...hit,pending:0},1),null);
  for(const extra of [{visual:true},{warnings:['불명확']},{parts:['',stem,'',passage]}])
    assert.equal(recommendationQuestion('행정학',{...q,...extra}).challenge,'');
  assert.match(structuralChallenge('국어','본문에서 추론할 수 있는 것은?','근거 자료 '.repeat(52)),/추론/);
  assert.equal(structuralChallenge('행정학','예산이란 무엇인가?'),'');
});

test('target similarity needs enough tags, excludes own sitting and never counts another form as a year',()=>{
  const docs=['x','y','z','z2','sparse'].map(id=>({id,count:10}));
  const years=new Map(docs.map((d,i)=>[d.id,[2024,2025,2026,2026,2023][i]]));
  const rows=d=>new Map(Array.from({length:d.id==='sparse'?6:10},(_,i)=>[i+1,{theme:d.id==='x'&&i>=5?'b':'a'}]));
  const similar=themeSimilarity(docs,rows,d=>d.id[0],years,()=>({name:'국가직 9급',rank:0}));
  assert.deepEqual(similar(docs[0]),{percent:50,tagged:10,years:[2026,2025],name:'국가직 9급'});
  assert.equal(similar(docs[4]),null);
  const limited=themeSimilarity(docs.slice(1),rows,d=>d.id[0],years,()=>({name:'국가직 9급',rank:0}));
  assert.equal(limited(docs[1]),null);
});

test('next paper integrates reviewed prompts and target overlap without promoting unreviewed text',()=>{
  const s=initial();s.targetExam={name:'2027 국가직 9급',day:'2027-03-01'};
  for(const year of [2026,2025,2024,2023]){
    const rows=addPaper(s,String(year),year);
    rows.forEach((q,i)=>{if(year!==2023)q.theme=year===2024&&i>=5?'b':'a'});
    Object.assign(rows[0],{text:'옳은 것만 모두 고르면? ㄱ. 하나 ㄴ. 둘 ㄷ. 셋 ① A ② B',reviewed:year===2024});
  }
  const rank=mode=>nextPapers(s,{subject:'행정학'},s.documents,new Set(s.documents.map(d=>d.hash)),index,{now,mode});
  const rows=rank('weak');
  assert.equal(rows.find(r=>r.d.year===2024).fit.percent,50);
  assert.equal(rows.find(r=>r.d.year===2023).fit,null);
  assert.deepEqual(rank('challenge').map(r=>[r.d.year,r.challengeTier]),[[2024,2]]);
});
