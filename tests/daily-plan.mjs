import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyPlan,shortSet,reviewSelection} from '../src/daily-plan.js';
import {focusRows} from '../src/history-focus.js';
import {historyCounts} from '../src/diagnosis-model.js';
import {initial} from '../src/model.js';

function data(){
  const s=initial();
  const when='2026-05-03T15:10:00Z';
  s.documents=[{id:'a',count:20,subject:'행정법'},{id:'b',count:20,subject:'행정학'}];
  s.sessions.push({id:'first',doc:'a',solvedAt:when,grading:{total:20,wrong:[1],confirmed:true,updated:when,
    details:{1:{state:'오답',reason:'판례 혼동'},2:{state:'정답',uncertain:true},3:{state:'정답',uncertain:true}}}});
  s.events.push({id:'first#1',q:'a#1',number:1,session:'first',date:when});
  s.questions.push({id:'a#1',doc:'a',number:1});
  return s;
}
test('△ appears after Korean midnight, distinct from wrong, invisible if an original is hidden or removed',()=>{
  const s=data(),copy=structuredClone(s);
  const today=dailyPlan(s,s.documents,'2026-05-04');
  assert.equal(today.due.length,0);
  assert.deepEqual(today.flags.map(r=>r.number),[2,3]);
  assert.deepEqual(dailyPlan(s,s.documents,'2026-05-05').due.map(r=>r.number),[1,2,3]);
  assert.deepEqual(s,copy);
  assert.equal(dailyPlan(s,s.documents.slice(1)).all.length,0);
  s.documents[0].libraryHidden=true;
  assert.equal(dailyPlan(s,s.documents).all.length,0);
  s.documents[0].libraryHidden=false;s.documents[0].deleted=true;
  assert.equal(dailyPlan(s,s.documents).all.length,0);
});
test('partial marks wait, later answer by printed position clears only the exact source',()=>{
  const s=data();
  const sheet={daily:true,created:'2026-05-06',refs:[{doc:'b',number:2},{doc:'a',number:3},{doc:'a',number:2}],
    attempts:[{confirmed:false,updated:'2026-05-07',wrong:[],uncertain:[2]}]};
  s.worksheets=[sheet];
  const get=()=>dailyPlan(s,s.documents,'2026-05-08');
  assert.equal(get().pending,sheet);
  assert.equal(get().flags.length,2);
  sheet.attempts[0].confirmed=true;
  assert.equal(get().pending,undefined);
  assert.deepEqual(get().flags.map(x=>x.id),['a#3']);
  assert.equal(get().flags[0].due,'2026-05-08');
  s.sessions[0].grading.updated='2026-05-09';
  assert.equal(get().flags.length,1);
  s.sessions.push({id:'second',doc:'a',solvedAt:'2026-05-08',grading:{total:20,confirmed:true,wrong:[]}});
  assert.equal(get().flags.length,0);
  assert.equal(get().due.length,0);
  assert.equal(get().all[0].due,'2026-05-11');
});
test('repeat mistake and uncertainty appear once in final review; subsequent wrong stays scheduled',()=>{
  const s=data();
  s.events.push({...s.events[0],id:'earlier',date:'2026-05-01'});
  s.questions.push({id:'a#2',doc:'a',number:2});
  s.events.push({id:'next',q:'a#2',number:2,date:'2026-05-06'});
  const plan=dailyPlan(s,s.documents,'2026-05-07');
  assert.deepEqual(plan.final.map(x=>x.id),['a#1','a#3']);
  assert.equal(plan.all.find(x=>x.id==='a#2').kind,'wrong');
  assert.equal(plan.all.length,3);
});
test('short sets interleave subjects and uncertainty even with a large backlog',()=>{
  const [a,b]=data().documents;
  const rows=Array.from({length:500},(_,i)=>({doc:a,kind:'wrong',i}));
  rows.push({doc:b,kind:'wrong'},{doc:b,kind:'uncertain'});
  const chosen=shortSet(rows);
  assert.equal(chosen.length,10);assert.equal(new Set(chosen).size,10);
  assert.deepEqual(chosen.slice(0,3),[rows[0],rows[500],rows[501]]);
  assert.deepEqual(shortSet([],20),[]);
});
test('period analysis preserves official score and separates marked-correct and recorded reasons',()=>{
  const s=data(),rows=[];
  const counts=historyCounts(s,new Map(s.documents.map(d=>[d.id,d])),null,r=>rows.push(r));
  const range=['2026-05-04','2026-05-04'];
  assert.equal(counts('',...range).accuracy,95);
  assert.equal(focusRows(rows,'행정법',range).flags.length,2);
  assert.equal(focusRows(rows,'',range).causes[0][0],'판례 혼동');
  assert.equal(focusRows(rows,'행정학',range).flags.length,0);
  assert.equal(focusRows(rows,'',['','2026-05-03']).flags.length,0);
});
test('a shorter round cannot clear later numbers on a longer original or a different paper',()=>{
  const s=data();
  s.sessions.push({id:'short',doc:'a',solvedAt:'2026-05-06',grading:{total:2,confirmed:true,wrong:[]}},
    {id:'other',doc:'b',solvedAt:'2026-05-07',grading:{total:20,confirmed:true,wrong:[]}});
  const plan=dailyPlan(s,s.documents,'2026-05-08');
  assert.deepEqual(plan.flags.map(x=>x.id),['a#3']);
  assert.equal(plan.all.find(x=>x.id==='a#1').due,'2026-05-09');
  assert.equal(plan.all.find(x=>x.id==='a#1').streak,1);
});
test('sparse marks keep the same source number and Seoul day across a long paper',()=>{
  const s=data();
  s.documents[0].count=300;
  const date='2026-05-09T15:00:00.000Z';
  s.sessions.push({id:'long',doc:'a',solvedAt:date,grading:{total:300,confirmed:true,wrong:[],
    details:{300:{uncertain:true,state:'정답'}}}});
  const plan=dailyPlan(s,s.documents,'2026-05-11');
  assert.deepEqual(plan.flags.map(x=>[x.id,x.due]),[['a#300','2026-05-11']]);
  assert.ok(plan.due.some(x=>x.id==='a#300'));
});
test('a 58-item review produces independent 20/20/18 rounds, one mixed file or just the next 20',()=>{
  const [a,b]=data().documents;
  const rows=Array.from({length:58},(_,i)=>({doc:i%2?a:b,number:1+Math.floor(i/2),kind:i%3?'wrong':'uncertain'}));
  const options={subjects:[a.subject,b.subject],limit:20};
  const {rounds,items}=reviewSelection(rows,{...options,batch:true});
  assert.deepEqual(rounds.map(r=>r.length),[20,20,18]);
  assert.equal(new Set(items).size,58);
  for(const round of rounds)assert.deepEqual([...new Set(round.map(r=>r.doc))],[a,b]);
  const held=new Set(rounds[0].map(r=>r.doc.id+'#'+r.number));
  const next=reviewSelection(rows,{...options,held});
  assert.equal(next.matching,58);assert.equal(next.held,20);assert.equal(next.remaining,18);
  assert.deepEqual(next.items,rounds[1]);
  assert.deepEqual(reviewSelection(rows,{...options,limit:0}).rounds.map(r=>r.length),[58]);
  assert.equal(reviewSelection(rows,{subjects:[],limit:0}).items.length,0);
  assert.equal(reviewSelection(rows,{subjects:[a.subject],limit:0}).items.length,29);
});
test('equally due questions use their original numeric order before splitting into rounds',()=>{
  const s=initial(),date='2026-01-01T04:00:00.000Z';
  s.documents=[{id:'a',count:12,subject:'행정법'}];
  for(const number of [2,12,10,1,8,11,4,5,7,9,6,3]){
    const id='a#'+number;
    s.questions.push({id,doc:'a',number});
    s.events.push({q:id,date});
  }
  const select=()=>reviewSelection(dailyPlan(s,s.documents,'2026-02-03').due,
    {subjects:['행정법'],batch:true,limit:5}).rounds.map(part=>part.map(r=>r.number));
  assert.deepEqual(select(),[[1,2,3,4,5],[6,7,8,9,10],[11,12]]);
  s.events.push({q:'a#12',date});
  assert.deepEqual(select()[0],[1,2,3,4,12]);
});
test('ungraded daily sources can be released without deleting a saved worksheet',()=>{
  const s=data(),w={id:'w',daily:true,refs:[{doc:'a',number:1}],attempts:[],created:'2026-05-01'};
  s.worksheets=[w];const plan=()=>dailyPlan(s,s.documents,'2026-05-08');
  assert.ok(plan().held.has('a#1'));assert.equal(plan().pending,w);
  w.queue={hidden:true};assert.equal(plan().held.size,0);assert.equal(plan().pending,undefined);
  w.queue.hidden=false;w.attempts.push({confirmed:true,wrong:[],updated:'2026-05-08'});
  assert.equal(plan().held.size,0);
});
