import test from 'node:test';
import assert from 'node:assert/strict';
import * as lib from 'ts-fsrs';
import {memorySchedule,recallRating,practiceTurns,subjectRotation,gradeStamp} from '../src/next-memory.js';
import {chooseRevisit,revisitPool} from '../src/next-revisit.js';
import {nextPapers} from '../src/next-paper.js';
import {recommendedOrder} from '../src/next-revisit-ui.js';
import {archiveSittings} from '../src/exam-sittings.js';
import {studyDay} from '../src/study-events.js';
import {paceContext} from '../src/pace-model.js';

const day=n=>new Date(Date.UTC(2026,0,n)).toISOString().slice(0,10);
const at=n=>day(n)+'T03:00:00Z';
const subject='행정법';
const unit={theme:'basic',key:'theme/basic'};
const event=(n,q,correct=true,opts={})=>({
  subject,day:day(n),time:at(n),kind:'grade',session:'s'+n,correct,fresh:true,weight:1,groups:[unit],
  doc:'p',number:q,id:'p#'+q,key:'p#'+q,...opts
});
const replay=(events,n=24,opts={})=>memorySchedule(events,{today:day(n),lib,...opts});
const single=(events,...args)=>replay(events,...args).find(r=>r.key==='p#1');

test('FSRS uses days in Korea and next day after a miss, never the clock of a viewing session',()=>{
  assert.equal(studyDay('2026-01-01T14:59:59Z'),day(1));
  assert.equal(studyDay('2026-01-01T15:00:00Z'),day(2));
  const wrong=event(1,1,false);
  const base=single([wrong],1);
  assert.equal(base.interval,1);assert.equal(base.due,day(2));assert.equal(base.overdue,-1);
  assert.equal(single([wrong],2).overdue,0);
  assert.deepEqual(single([wrong,event(1,1,true,{kind:'partial'}),event(4,1)],1),base);
  assert.equal(replay([event(1,1,true,{weight:0})]).length,0);
});

test('one retry, worksheet mirror and grade on the same day do not grant three spaced successes',()=>{
  const test=[event(1,1,false,{kind:'wrong'}),event(1,1,false),event(1,1,true,{kind:'review'}),
    event(1,1,true,{session:'try/source-1'})];
  const card=single(test);
  assert.equal(card.failures,1);assert.equal(card.streak,0);assert.equal(card.due,day(2));
  const again=single([...test,event(2,1,true,{fresh:false}),event(2,1,true,{kind:'review'})]);
  assert.equal(again.streak,1);assert.equal(again.failures,1);
  assert.deepEqual(single([...test].reverse()).due,card.due);
});

test('new independent success increases spacing, repeated failure shortens it and assisted recall is never a clean pass',()=>{
  const history=[event(1,1,false),event(4,1,true,{fresh:false})];
  const same=single(history);
  const better=single([...history,event(3,2)]);
  assert.equal(same.transfer,0);assert.equal(better.transfer,1);
  assert.ok(better.interval>same.interval);
  assert.equal(single([...history,event(3,2,true,{fresh:false})]).interval,same.interval);
  assert.equal(single([...history,event(3,2,true,{groups:[{key:'other',theme:'other'}]})]).transfer,0);
  assert.equal(single([...history,event(3,2,true,{weight:.5})]).transfer,0);
  assert.equal(single([...history,event(3,2,true,{sample:{assisted:true}})]).transfer,0);
  assert.equal(single([...history,event(8,1,false)]).interval,1);
  assert.equal(single([...history,event(8,1,true,{sample:{assisted:true}})]).interval,1);
  const good=single([...history,event(8,1,true,{fresh:false})]);
  assert.ok(good.interval>same.interval);
  assert.equal(single([...history,event(8,1,true,{uncertain:true})]).interval<=2,true);
  assert.equal(single([...history,event(9,2)],8).interval,same.interval);
});

test('only reliable measured time can lower a rating',()=>{
  const pace=paceContext(Array.from({length:10},(_,i)=>event(1,i+2,true,{sample:{choice:2,seconds:42,quality:'focus'}})));
  assert.equal(recallRating(event(2,1,true,{sample:{choice:2,seconds:110,quality:'focus'}}),pace),2);
  for(const quality of ['low',undefined])assert.equal(recallRating(event(2,1,true,{sample:{choice:quality?2:0,seconds:110,quality}}),pace),3);
  assert.equal(recallRating(event(2,1,true,{sample:{choice:2,seconds:14,quality:'focus'}}),pace),3);
  assert.equal(recallRating(event(2,1,false),pace),1);
});

test('an imminent target may advance a risky item, never push a due question later or repeat on the same day',()=>{
  const h=[event(1,1,false),event(5,1),event(11,1),event(23,1)];
  const a=single(h,23),b=single(h,23,{goalDay:day(25)});
  assert.ok(b.interval<a.interval&&b.interval>0);assert.equal(b.due,day(24));
  assert.equal(single(h,23,{goalDay:day(22)}).due,a.due);
  assert.equal(single(h,23,{lib:null}).interval>0,true);
});

test('a session split across documents counts once per subject, a visit does not rotate the queue',()=>{
  assert.equal(practiceTurns([event(1,1,true,{session:'a/source-0'}),event(1,2,true,{session:'a/source-1'})],day(3)).length,1);
  assert.equal(gradeStamp({sessions:[]}),gradeStamp({sessions:[{id:'ungraded',date:at(1)}]}));
  assert.notEqual(gradeStamp({sessions:[{grading:{confirmed:true,updated:at(1)}}]}),gradeStamp({sessions:[]}));
  const names=['국어','영어','행정법','행정학'],all=[],chosen=[];
  const p={focus:{subject:'국어'},ranked:[{subject:'국어',score:90}]};
  for(let i=1;i<=24;i++){
    const order=subjectRotation(names,all,p,day(i));
    chosen.push(order[0]);
    for(let q=1;q<=20;q++)all.push(event(i,q,order[0]!=='국어',{subject:order[0],key:order[0]+i+'#'+q}));
  }
  assert.equal(chosen[0],'국어');
  assert.ok(!chosen.some((x,i)=>x===chosen[i-1]));
  for(let i=0;i<=18;i++)assert.equal(new Set(chosen.slice(i,i+6)).size,4);
});

const d={id:'p',subject,title:'2025 국가직 9급 행정법',type:'기출문제지',count:20,year:'2025',exam:'국가직',grade:'9급',hash:'1'.repeat(64)};
const index={paperFor:()=>null};
const full=(n,misses=0)=>Array.from({length:20},(_,i)=>event(n,i+1,i>=misses,{session:'s'+n,fresh:n===1}));
function simulate(rounds,{when=35,archive={},more=[],papers=[d],files=new Set([d.hash])}={}){
  const s={documents:papers,events:[],questions:[],sessions:rounds.map(([n,misses=0])=>({id:'s'+n,doc:'p',date:at(n),solvedAt:at(n),
    grading:{confirmed:true,wrong:Array.from({length:misses},(_,k)=>k+1),total:20,updated:at(n)}})),...archive};
  const all=rounds.flatMap(([n,k])=>full(n,k)).concat(more);
  return revisitPool({archive:s,papers,subject,plan:{observations:()=>all},index,files,now:new Date(at(when)),lib});
}

test('full retake updates its baseline, changes the next date, and a worksheet never counts as another original',()=>{
  const first=simulate([[1,8]],{when:11});
  assert.equal(first.retakes.length,1);assert.equal(first.retakes[0].previous,60);
  assert.equal(simulate([[1,8],[11,0]],{when:21}).retakes.length,0);
  const low=simulate([[1,8],[11,7]],{when:21}).retakes[0];
  assert.equal(low.previous,65);assert.equal(low.rounds,2);
  const strong=simulate([[1,8],[11,0]],{when:34}).retakes[0];
  assert.equal(strong.previous,100);assert.equal(strong.gap,21);
  assert.equal(simulate([[1,8],[11,0],[34,0]],{when:55}).retakes.length,0);
  const today=simulate([[1,8]],{when:30,more:[event(30,1,true,{session:'mini/source-0',fresh:false})]});
  assert.equal(today.retakes.length,0);assert.ok(today.due.every(r=>r.latest.number!==1));
});

test('saved exclusions, duplicate files, paused items, held legal material and missing sources cannot leak into a review',()=>{
  const key=archiveSittings({documents:[d]},index)(d);
  for(const mode of ['skip','reserved','solved']){
    const p=simulate([[1,5]],{archive:{nextPaperPreferences:[{subject,keys:key.keys,mode}]}});
    assert.equal(p.retakes.length,0);assert.equal(p.due.length,0);
  }
  const p=simulate([[1,5]],{archive:{questions:[{id:'p#3',status:'숙지 완료'},{id:'p#4',lawReview:'확인 중'}]}});
  assert.equal(p.retakes.length,0);
  assert.ok(p.due.every(r=>![3,4].includes(r.latest.number)));
  const missing=simulate([[1]],{files:new Set()});
  assert.equal(missing.retakes.length+missing.due.length,0);
  const copy={...d,id:'copy'};
  const dup=simulate([[1]],{papers:[d,copy],more:full(1).map(e=>({...e,doc:'copy',key:'alias'+e.key}))});
  assert.equal(dup.history.length,20);
});

test('a due set can be primary, rotating it exposes fresh work and completing it prevents an endless review queue',()=>{
  const raw=[{d:{...d,id:'new'},id:'new',strategy:'weak',links:[],core:true}];
  const open=simulate([[1,5]],{when:7});
  const first=recommendedOrder(open,raw,new Set());
  assert.equal(first[0].type,'review');assert.equal(first[0].refs.length,6);
  assert.equal(recommendedOrder(open,raw,new Set([first[0].id]))[0].id,'new');
  const after=simulate([[1,5]],{when:8,more:[event(7,1,true,{session:'drill/source-0',fresh:false})]});
  assert.equal(chooseRevisit(after,raw).lead,false);
  assert.equal(recommendedOrder(after,raw,new Set())[0].id,'new');
  assert.ok(recommendedOrder(after,[],new Set())[0].type);
  assert.equal(recommendedOrder(simulate([[1,5]],{when:1}),[],new Set()).length,0);
});

test('a second miss comes back at the next opportunity but cannot take three consecutive turns from fresh papers',()=>{
  const rows=[{d:{...d,id:'fresh'},id:'fresh',strategy:'weak',links:[],core:true}];
  const attempts=[event(3,1,false,{session:'drill/source-0',fresh:false})];
  const next=simulate([[1,5]],{when:4,more:attempts});
  const [check]=recommendedOrder(next,rows,new Set());
  assert.equal(check.type,'review');assert.equal(check.repeat,1);
  assert.ok(check.refs.some(r=>r.number===1));
  const today=simulate([[1,5]],{when:3,more:attempts});
  assert.equal(chooseRevisit(today,rows).lead,false);
  const again=simulate([[1,5]],{when:5,more:[...attempts,event(4,1,false,{session:'other/source-0',fresh:false})]});
  assert.equal(recommendedOrder(again,rows,new Set())[0].id,'fresh');
});

test('a correct answer after help is due soon but must not be labelled a previous wrong answer',()=>{
  const helped=event(1,1,true,{sample:{assisted:true}});
  const a=single([helped]);assert.equal(a.interval,1);assert.equal(a.failures,0);assert.equal(a.miss,'');
  const b=single([event(1,1,false),helped]);assert.equal(b.failures,1);assert.equal(b.miss,day(1));
  const c=single([helped,event(1,1,false)]);assert.equal(c.failures,1);assert.equal(c.miss,day(1));
});

test('only an active partial grading prevents retaking a later completed paper',()=>{
  const old={id:'old',doc:'p',date:at(1),grading:{confirmed:false,updated:at(1),wrong:[3]}};
  const saved={id:'s5',doc:'p',date:at(5),solvedAt:at(5),grading:{confirmed:true,total:20,updated:at(5),wrong:[1,2]}};
  for(const sessions of [[old,saved],[saved,old]]){
    const archive={sessions};
    assert.equal(simulate([[5,2]],{archive,papers:[{...d,session:'old'}]}).retakes.length,0);
    assert.equal(simulate([[5,2]],{archive,papers:[{...d,session:'s5'}]}).retakes.length,1);
  }
});

test('a transfer problem must be unseen, on-topic, a different question and outside a protected exam window',()=>{
  const target={...d,id:'f',hash:'9'.repeat(64),year:'2024',title:'2024 지방직 9급 행정법',exam:'지방직'};
  const papers=[d,target],files=new Set(papers.map(t=>t.hash));
  const rows=[{d:target,core:true,links:[{number:4,direct:false,key:'basic'},{number:5,direct:true,key:'basic'},
    {number:6,direct:true,key:'basic'},{number:7,direct:true,key:'other'}]}];
  const build=archive=>simulate([[1,5]],{when:8,archive,papers,files});
  const pack=chooseRevisit(build({}),rows).item;
  assert.equal(pack.transfer,1);assert.deepEqual(pack.refs.at(-1),{doc:'f',number:5});
  assert.equal(chooseRevisit(build({targetExam:{day:day(16)}}),rows).item.transfer,0);
  assert.equal(chooseRevisit(build({}),[{...rows[0],held:1}]).item.transfer,0);
});

test('long-waiting misses retain a place even behind a full pack of chronic mistakes',()=>{
  const recent=[];
  for(const day of [6,12,18,25,32])for(let q=1;q<=9;q++)
    recent.push(event(day,q,false,{session:'retry-'+day+'/source-0',fresh:false}));
  const pool=simulate([[1,20]],{when:34,more:recent});
  const review=chooseRevisit(pool,[]).item;
  assert.equal(review.type,'review');
  const ns=review.refs.map(r=>r.number);
  assert.ok(ns.some(n=>n<=9));assert.ok(ns.filter(n=>n>9).length>=3);
  assert.equal(new Set(ns).size,ns.length);
  assert.ok(ns.length<=8);assert.equal(review.misses,ns.length);
});

test('when papers run out alternate overdue full tests with weak points and never bury an old error',()=>{
  const source=simulate([[1,0]],{when:50});
  assert.equal(source.retakes[0].waiting,20);
  const full={day:day(49),count:20,newCount:0};
  const short={day:day(48),count:6,newCount:0};
  const turns=[full,short];
  assert.equal(chooseRevisit({...source,turns},[]).item.type,'retake');
  assert.equal(chooseRevisit({...source,turns:[full,full,short]},[]).item.type,'review');
  const old=simulate([[1,2]],{when:50});
  assert.equal(chooseRevisit({...old,turns},[]).item.type,'review');
});

test('a short review defers the whole original and equivalent questions today without hiding manual choices',()=>{
  const source={...d,id:'drill',hash:'5'.repeat(64),year:2024,heldYear:2024,title:'2024 지방직 9급 행정법',exam:'지방직'};
  const other={...d,id:'other',hash:'7'.repeat(64),year:2023,heldYear:2023,title:'2023 국가직 9급 행정법'};
  const docs=[source,{...d,heldYear:2025},other],files=new Set(docs.map(a=>a.hash));
  const profiles=new Map([['drill',[{number:7,group:'same'}]],['p',[{number:5,group:'same'}]]]);
  const sheet={refs:[{doc:'drill',number:7}],attempts:[{confirmed:true,confirmedAt:at(7),wrong:[]}]};
  const rows=n=>nextPapers({worksheets:[sheet]}, {subject}, docs,files,{...index,notesFor:()=>new Map()},
    {now:new Date(at(n)),profiles});
  const current=rows(7),touching=current.filter(a=>a.overlapToday),clean=current.find(a=>!a.overlapToday);
  assert.deepEqual(touching.map(a=>a.d.id).sort(),['drill','p']);assert.equal(clean.d.id,'other');
  assert.ok(touching.every(a=>a.previouslySeen===1));
  const choices=[...touching,clean],automatic=simulate([],{when:7});
  const ordered=recommendedOrder(automatic,choices,new Set());
  assert.deepEqual(ordered,[clean,...touching]);
  assert.deepEqual(recommendedOrder(null,choices,new Set()),choices);
  assert.equal(recommendedOrder(automatic,choices,new Set([clean.id]))[0],touching[0]);
  assert.ok(rows(8).every(a=>!a.overlapToday));assert.ok(rows(6).every(a=>!a.previouslySeen));
  sheet.attempts[0].confirmed=false;
  assert.ok(rows(7).every(a=>!a.overlapToday));
});

test('a due set comes before an original with today’s answered items even after another review',()=>{
  const recent=simulate([[1,5]],{when:8,more:[event(7,1,true,{session:'drill/source-0',fresh:false})]});
  const row={d:{...d,id:'partial'},id:'partial',strategy:'weak',core:true,overlapToday:true,links:[]};
  const order=recommendedOrder(recent,[row],new Set());
  assert.equal(order[0].type,'review');assert.equal(order.at(-1),row);
  assert.deepEqual(recommendedOrder(simulate([]),[row],new Set()),[row]);
});
