import test from 'node:test';
import assert from 'node:assert/strict';
import * as lib from 'ts-fsrs';
import {initial} from '../src/model.js';
import {resourceIndex} from '../src/study-resources.js';
import {recommendationData} from '../src/recommendation-focus.js';
import {nextPapers} from '../src/next-paper.js';
import {revisitPool,chooseRevisit} from '../src/next-revisit.js';
import {recommendedOrder} from '../src/next-revisit-ui.js';
import {practiceAlternatives,reservePapers} from '../src/recommendation-ranking.js';
import {examSittings} from '../src/exam-sittings.js';

const subject='행정법',at=n=>new Date(Date.UTC(2026,10,n,3)),wrong=[1,2,3,4,5];
function sample(exam='국가직',grade='9급',extra={}){
  const s=initial();
  s.books=[{id:'bk',subject,title:'가상',themes:[{id:'t',number:1,title:'행정규칙'},{id:'u',number:2,title:'허가'}]}];
  s.documents.push({id:'p',hash:'p',heldYear:2025,year:2025,exam,grade,subject,
    title:'2025 '+exam+' '+grade+' '+subject,count:20,type:'기출문제지',...extra});
  s.questions.push({doc:'p',number:1,id:'p#1',theme:'t',concept:'재량준칙',secondary:[],status:'미복습'});
  return s;
}
function grade(s,doc='p',day=2,misses=wrong){
  const id='a'+s.sessions.length,date=at(day).toISOString();
  s.sessions.push({id,doc,date,solvedAt:date,grading:{total:20,confirmed:true,updated:date,wrong:misses,details:{}}});
  for(const number of misses)s.events.push({session:id,id:id+'#'+number,q:doc+'#'+number,number,date});
  return id;
}
function view(s,expanded=false,options={}){
  const now=at(15),papers=s.documents,index=resourceIndex(s),files=new Set(papers.map(d=>d.hash));
  const plan=recommendationData(s,index)(subject,now);
  const args={now,plan,expanded,files,...options};
  const rows=nextPapers(s,options.source||{subject},papers,args.files,index,{mode:'auto',...args});
  const pool=revisitPool({archive:s,papers,index,subject,lib,...args});
  const ready=(rows[0]?.strategy||'weak')==='weak'?practiceAlternatives(reservePapers(rows,now).available):rows;
  const ordered=recommendedOrder(pool,ready,new Set());
  return {rows,pool,ordered};
}
const has=(items,id='p')=>items.some(x=>x.d?.id===id||x.refs?.some(q=>q.doc===id));
function check(s,expected,options={}){
  const fresh=[false,true].map(x=>view(s,x,options));
  grade(s);
  const before=structuredClone(s);
  for(const [i,expanded] of [false,true].entries()){
    const {pool,ordered}=view(s,expanded,options);
    const seen=[has(fresh[i].rows),pool.due.some(r=>r.latest.doc==='p'),has(pool.retakes)];
    assert.deepEqual(seen,Array(3).fill(expected[i]),s.documents[0].title+' '+expanded);
    if(!expected[i])assert.equal(has(ordered),false);
    else if(s.documents.length===1)assert.ok(has(ordered)&&has(fresh[i].ordered));
  }
  assert.deepEqual(s,before);
}
test('fresh, due and retake agree on default sources and the explicit expansion',()=>{
  for(const name of ['국가직','지방직','서울시'])check(sample(name),[true,true]);
  for(const name of ['군무원','국회','소방','소방간부'])check(sample(name),[false,true]);
  for(const name of ['경찰','해경','법원직','변호사시험','교육청','기타'])check(sample(name),[false,false]);
});
test('the same year, subject, material and file checks apply after a real miss',()=>{
  for(const change of [{heldYear:undefined,year:undefined},{heldYear:2024},{heldYearConflict:true},
    {year:2014,heldYear:2014,title:'2014 국가직 9급 행정법'},{examDate:'2026-12-22',year:2026,heldYear:2026,title:'2026 국가직 9급 행정법'},
    {subject:'영어'},{libraryHidden:true},{deleted:true},{type:'모의고사'},{type:'정답지'},{track:'psat-verbal'}])
    check(sample('국가직','9급',change),[false,false]);
  check(sample(),[false,false],{files:new Set()});
  check(sample('국가직','9급',{heldYear:undefined,examDate:'2025-03-01'}),[true,true]);
});
test('the same PDF with conflicting year evidence stays out even if one copy is hidden',()=>{
  const s=sample();
  s.documents.push({...s.documents[0],id:'other',year:2023,heldYear:2023,title:'2023 국가직 9급 행정법',libraryHidden:true});
  check(s,[false,false]);
});
test('other grades require expansion and a matching issue independent of the attempted sitting',()=>{
  for(const [exam,g] of [['국가직','7급'],['국회','8급'],['소방간부','']]){
    check(sample(exam,g),[false,false]);
    for(const same of [true,false]){
      const s=sample(exam,g);
      s.documents.push({...sample('지방직').documents[0],id:'base',hash:'base'});
      s.questions.push({...s.questions[0],id:'base#1',doc:'base',...(same?{}:{theme:'u',concept:'영업허가'})});
      grade(s,'base',1,[1]);
      check(s,[false,same]);
    }
  }
});
test('stem-only clues still need an active issue from another sitting, with no classification hold',()=>{
  for(const mode of ['matched','other','hold','correct','off']){
    const s=sample('국회','8급');
    s.documents.push({...sample('지방직').documents[0],id:'base',hash:'base'});
    s.questions=[{...s.questions[0],id:'base#1',doc:'base',theme:'',concept:''}];
    const earlier=grade(s,'base',1,mode==='correct'?[]:[1]);
    if(mode==='off')s.studyModes=[{id:'paper:'+earlier,mode:'off'}];
    if(mode==='hold')s.questions.push({id:'p#1',doc:'p',number:1,classificationNeedsReview:true});
    const profiles=new Map([['base',[{number:1,concepts:['행정규칙']}]],
      ['p',[{number:1,concepts:[mode==='other'?'영업허가':'행정규칙']}]]]);
    check(s,[false,mode==='matched'],{profiles});
  }
});
test('a recently opened off-scope grade cannot silently change the automatic target',()=>{
  const source=sample('경찰','7급').documents[0];
  source.id='recent';source.hash='recent';
  for(const [exam,g,ok] of [['국가직','7급',false],['군무원','9급',true]]){
    const s=sample(exam,g);
    s.documents.push(source);grade(s,'recent',1,[]);
    check(s,[false,ok],{source});
  }
});
test('paper exclusions apply to all three routes, including all booklets, and can be restored',()=>{
  for(const mode of ['skip','reserved','solved','available']){
    const s=sample(),d=s.documents[0],{sitting}=examSittings(s,subject,[d],()=>null);
    s.nextPaperPreferences=[{subject,keys:sitting(d).keys,mode}];
    check(s,[mode==='available',mode==='available']);
  }
  const s=sample(),d=s.documents[0],copy={...d,id:'copy',hash:'copy',exam:'지방직',title:'2025 지방직 9급 행정법'};
  s.documents.push(copy);
  const {sitting}=examSittings(s,subject,s.documents,()=>null);
  s.nextPaperPreferences=[{subject,keys:sitting(copy).keys,mode:'skip'}];
  const group={id:'set',options:[d,copy]};
  check(s,[false,false],{booklets:new Map([['p',group],['copy',group]])});
});
test('excluding one attempt cannot hide or replace an earlier eligible retake or consume a draft',()=>{
  const s=sample(),first=grade(s),last=grade(s,'p',12,[]);
  s.studyModes=[{id:'paper:'+last,mode:'off'}];
  const {pool,rows}=view(s);
  assert.equal(pool.retakes[0].previous,75);
  assert.equal(pool.retakes[0].rounds,1);
  assert.ok(pool.history.every(r=>r.latest.session===first));
  assert.equal(has(rows),false);
  s.studyModes=[{id:'paper:'+first,mode:'off'}];
  assert.equal(view(s).pool.retakes.length,0);
  s.studyModes=[{id:'paper:'+last,mode:'off'}];
  s.documents[0].session='draft';
  s.sessions.push({id:'draft',doc:'p',date:at(14).toISOString(),grading:{confirmed:false,wrong:[2]}});
  assert.equal(view(s).pool.retakes.length,0);
});
test('out-of-scope history remains available but cannot be borrowed as a new transfer item',()=>{
  const s=sample(),outside={...sample('경찰').documents[0],id:'other',hash:'other'};
  s.documents.push(outside);grade(s);grade(s,'other',3);
  const {pool,ordered}=view(s,true);
  assert.ok(pool.history.some(r=>r.latest.doc==='other'&&r.priorRisk));
  assert.equal(has(ordered,'other'),false);
  const row={d:outside,core:true,links:[{number:17,direct:true,key:'t'}]};
  const {item,alternate}=chooseRevisit(pool,[row]);
  const review=[item,alternate].find(r=>r?.type==='review');
  assert.ok(review.refs.every(r=>r.doc==='p'));
});
