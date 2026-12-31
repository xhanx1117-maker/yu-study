import test from 'node:test';
import assert from 'node:assert/strict';
import * as fsrs from 'ts-fsrs';
import {
  again,latestMiss,mergeRecall,misses,newDeck,rate,recovered,subjects,
  startRun,uncertainPick,undoRating,validateDeck
} from '../src/recall-model.js';
import {savedCard} from '../src/recall-source.js';
import {practiceIds,practicePools,recentState,practiceSnapshot,resumePractice,responseProof} from '../src/recall-practice.js';
import {unregisterChoice} from '../src/recall-model.js';
import {filtered,listView,previewScore,recallIndex,reviewGroups,studyChoices} from '../src/recall-queue.js';
import {errorInk} from '../src/recall-ink.js';
import {reviewedInk} from '../src/recall-ink-data.js';
import {contextEdits} from '../src/recall-context-data.js';
import {promptParts} from '../src/recall-prompt.js';
import {reviewKey} from '../src/recall-review.js';

const now=Date.parse('2026-12-24T09:00:00+09:00'),day=86400000;
const [law,admin]=subjects,unsure=uncertainPick;
function fixture(i,subject=law){
  const key=subject===law?'a':'b',hash=key.repeat(64),statement='회의는 월요일 오전에 시작되고 두 시간 동안 열렸다.';
  return {id:'ox-'+key+i.toString(16).padStart(63,'0'),verdict:i%2?'X':'O',kind:'ox',subject,statement,front:statement,
    heading:'회의 진행',reason:'화요일 오전에 시작해 한 시간 동안 진행했다.',pages:[],labels:[],priority:0,
    ref:{doc:key,hash,number:1+Math.floor(i/4),option:i%4+1}};
}
function context(items,cards=[],recent){
  const deck={...newDeck(),revision:crypto.randomUUID(),cards};
  const library=new Map(items.map(it=>[it.id,it]));
  return {deck,library,index:recallIndex(deck,library,subjects),visible:subjects,recent};
}
const pick=(item,at,answer)=>[item.id,at,item.verdict,answer];

test('response priority is optional, balanced and does not touch schedules or recent mistakes',()=>{
  const items=subjects.flatMap(s=>Array.from({length:32},(_,i)=>fixture(i,s)));
  const cards=items.filter((_,i)=>i%32<4).map(it=>savedCard(it,now));
  const rows=items.filter((_,i)=>[4,5,6,7].includes(i%32)).map(it=>pick(it,now-1,unsure));
  const ctx=context(items,cards,recentState({rows},{},now)),before=JSON.stringify(ctx.deck);
  const pools=practicePools(ctx,'',now),rng=()=>.32;
  assert.equal(pools.unanswered.size,48);
  const ids=practiceIds(ctx,pools,'mixed',rng,true);
  assert.equal(ids.length,40);
  assert.equal(new Set(ids).size,40);
  assert.equal(ids.filter(id=>ctx.library.get(id).subject===law).length,20);
  assert.ok(ids.every(id=>pools.unanswered.has(id)));
  assert.deepEqual(practiceIds(ctx,pools,'recent',rng,true),practiceIds(ctx,pools,'recent',rng));
  assert.deepEqual(practiceIds(ctx,pools,law,rng,false),practiceIds(ctx,pools,law,rng));
  assert.equal(JSON.stringify(ctx.deck),before);
  ctx.recent.unavailable=true;
  assert.equal(practicePools(ctx,'',now).unanswered.size,0);
});

test('priority exhausts the unanswered tier first, no inference from siblings or a reveal',()=>{
  const items=Array.from({length:8},(_,i)=>fixture(i));
  const recent=recentState({rows:[pick(items[0],now-2,unsure),pick(items[4],now-1,'O')]},
    {draft:{id:'paused',rows:[]}},now);
  const ctx=context(items,[savedCard(items[5],now)],recent);
  const pool=practicePools(ctx,law,now);
  assert.deepEqual([...pool.unanswered],[1,2,3,6,7].map(i=>items[i].id));
  const ids=practiceIds(ctx,pool,law,()=>.2,true);
  assert.equal(ids.length,8);
  assert.deepEqual(new Set(ids.slice(0,5)),pool.unanswered);
  assert.deepEqual(new Set(ids),new Set(items.map(it=>it.id)));
});

test('retired △ needs the exact reading and option, undo drops its proof',()=>{
  const it=fixture(4),card=savedCard(it,now-100);
  const d={...context([it],[card]).deck,run:startRun([it.id],'today',law,now)};
  const rated=rate(d,card,fsrs,1,unsure,now,responseProof(it));
  assert.equal(undoRating(rated).cards[0].responseProof,undefined);
  const gone=unregisterChoice(rated,it.id);
  const testPool=item=>practicePools(context([item],gone.cards),law,now);
  assert.deepEqual(testPool(it).recent,[it.id]);
  for(const item of [{...it,heading:'다른 제목'},{...it,context:'다른 주체'},{...it,reason:'다른 이유'},
    {...it,ref:{...it.ref,option:3}},{...it,ref:{...it.ref,hash:'z'.repeat(64)}}]){
    assert.deepEqual(testPool(item).recent,[]);
    assert.equal(testPool(item).unanswered.size,0);
  }
  const recent=recentState(null,{id:it.id,verdict:it.verdict,pick:it.verdict,proof:responseProof(it)},now+10);
  assert.deepEqual(practicePools(context([it],gone.cards,recent),law,now+11).recent,[]);
});

test('△ enters relearning without creating an OX miss or a hit and survives merge and undo',()=>{
  const item=fixture(1),c=savedCard(item,now-100);
  const d={...context([item],[c]).deck,run:startRun([c.id],'today',law,now)};
  for(const rating of [2,3,4])assert.throws(()=>rate(d,c,fsrs,rating,unsure,now));
  const next=rate(d,c,fsrs,1,unsure,now),after=next.cards[0];
  assert.equal(again(after),1);
  assert.equal(misses(after),0);assert.equal(latestMiss(after),false);
  assert.deepEqual(after.log,[[now,1,'△']]);
  assert.equal(after.schedule.due,now+60000);
  const restored=mergeRecall(null,JSON.parse(JSON.stringify(next)),new Map([['a','replacement']]),{});
  assert.equal(restored.cards[0].ref.doc,'replacement');
  assert.equal(mergeRecall(restored,restored,new Map(),{}),restored);
  const bad=structuredClone(next);bad.cards[0].log[0][1]=3;
  assert.throws(()=>validateDeck(bad));
  const ctx=context([item],[after]);
  assert.deepEqual(ctx.index.difficult,[item.id]);
  assert.deepEqual(studyChoices(ctx,[item.id],now).missed,[]);
  assert.deepEqual(practicePools(ctx,'',now).recent,[item.id]);
  const undone=undoRating(restored);
  validateDeck(undone);
  assert.equal(undone.run.at,0);assert.deepEqual(undone.cards[0].log,[]);
  assert.deepEqual(practicePools(context([item],undone.cards),'',now).recent,[]);
});

test('three confident study days recover a repeat miss, one more failure returns it to priority',()=>{
  const item=fixture(1),id=item.id,log=[[now-1,1,'O'],[now,1,'O']];
  const c={...savedCard(item,now-2),log};
  const check=(group)=>{
    const ctx=context([item],[c]);
    const view=listView('missed',law);
    view.review=group;
    assert.deepEqual(filtered(ctx,view),[id]);
    assert.equal(studyChoices(ctx,[id],now).missed.length,Number(group==='missed'));
  };
  log.push([now+1,3,'X'],[now+2,4,'X'],[now+3,4,'X']);check('missed');
  log.push([now+day,4,'X'],[now+2*day,3]);
  assert.equal(recovered(c),false); // answer viewed, no independent judgement
  log.push([now+3*day,4,'X'],[now+4*day,2,'X'],[now+5*day,3,'X'],[now+6*day,4,'X']);
  check('missed');
  log.push([now+7*day,3,'X']);check('stable');
  log.push([now+8*day,1,unsure]);
  assert.deepEqual(context([item],[c]).index.stable,[]);
  assert.deepEqual(context([item],[c]).index.difficult,[id]);
  log.push([now+9*day,1,'O']);check('missed');
  assert.equal(misses(c),3);assert.equal(latestMiss(c),true);
  assert.equal(recovered({kind:'short',log:[[now,3],[now+day,4],[now+2*day,3]]}),true);
});

test('practice samples balanced sets, prefers different source questions and never offers a held card',()=>{
  const items=subjects.flatMap(s=>Array.from({length:s===law?130:83},(_,i)=>fixture(i,s)));
  const held={...savedCard(items[3],now),hold:'report'};
  const ctx=context([...items,{kind:'short',subject:law,id:'mine-7',pages:[]}],[held]);
  const pools=practicePools(ctx,'',now);
  let seed=5;
  const random=()=>((seed=seed*16807%2147483647)/2147483647);
  for(const key of [law,admin,'mixed']){
    for(let n=0;n<12;n++){
      const ids=practiceIds(ctx,pools,key,random);
      assert.equal(ids.length,key==='mixed'?40:20);
      assert.equal(new Set(ids).size,ids.length);
      assert.equal(ids.includes(held.id),false);
      const drawn=ids.map(id=>ctx.library.get(id));
      assert.equal(new Set(drawn.map(c=>c.subject+c.ref.number)).size,ids.length);
      for(const s of subjects)assert.equal(drawn.filter(c=>c.subject===s).length,s===key||key==='mixed'?20:0);
    }
  }
  assert.deepEqual(practiceIds(ctx,practicePools(ctx,law,now),'mixed'),[]);
  const partial=context([items[1],items[2],items[4],items.at(-1),items.at(-2)]);
  assert.equal(practiceIds(partial,practicePools(partial,'',now),'mixed').length,4);
});

test('recent uses the latest direct choice per card on this archive and expires at Korean midnight',()=>{
  const a=fixture(1),b=fixture(2),c=fixture(3,admin),d=fixture(4),e=fixture(5);
  const cutoff=now-29*day-9*3600000;
  const recent=recentState({rows:[pick(a,now-1,'X'),pick(b,now-2,unsure),pick(c,cutoff,'O'),pick(d,cutoff-1,'X'),
    [e.id,now,'O','X']]},{},now);
  const ctx=context([a,b,c,d,e],[{...savedCard(a),log:[[now-10,1,'O']]},{...savedCard(b),log:[[now,3,'O']]}],recent);
  assert.deepEqual(practicePools(ctx,'',now).recent,[c.id]);
  ctx.recent=recentState(recent,{id:a.id,verdict:a.verdict,pick:unsure},now);
  assert.deepEqual(practicePools(ctx,law,now).recent,[a.id]);
  assert.deepEqual(practicePools(ctx,'',now).recent,[a.id,c.id]);
  assert.deepEqual(practicePools(ctx,'',now+day).recent,[a.id]);
  ctx.recent=recentState(ctx.recent,{id:a.id},now);
  assert.deepEqual(recentState({rows:[pick(d,cutoff-1,'X')]},{},now).rows,[]);
  assert.equal(ctx.recent.rows.some(r=>r[0]===a.id),false);
  const score=previewScore({ids:[a.id,b.id,c.id,d.id,e.id],responses:new Map([
    [a.id,'X'],[b.id,unsure],[c.id,'O'],[d.id,null]
  ])},ctx.library);
  assert.deepEqual(score,{answered:2,wrong:[c.id],unsure:[b.id],skipped:2});
});

test('recents are bounded, unique per subject and ignore out of range topic IDs',()=>{
  const events=Array.from({length:525},(_,i)=>pick(fixture(i),now-i,'X'));
  const a=recentState({rows:events,topics:['AL-03','AL-04','AL-05','AL-82','PA-171','PA-154','PA-001','PA-088']},
    {topics:['AL-05','PA-099','AL-06']},now);
  assert.equal(a.rows.length,500);
  assert.deepEqual(a.topics,['AL-05','PA-099','AL-06','AL-03','PA-171','PA-154']);
  const ctx=context(events.map((_,i)=>fixture(i)),[],a);
  assert.equal(practiceIds(ctx,practicePools(ctx,'',now),'recent').length,40);
});

test('one interrupted set retains order, an unanswered front, a bare reveal and △ independently',()=>{
  const items=[fixture(0),fixture(1),fixture(2),fixture(3)],ctx=context(items);
  const ids=items.map(c=>c.id);
  const v={...startRun(ids,'preview',law,now),practice:true,responses:new Map(),at:3};
  assert.equal(practiceSnapshot(v,ctx.library),undefined);
  v.responses=new Map([[ids[0],null],[ids[1],unsure],[ids[2],'O']]);
  const draft=practiceSnapshot(v,ctx.library);
  assert.equal(JSON.stringify(draft).includes(items[0].statement),false);
  ctx.recent=recentState(null,{draft},now);
  const resumed=resumePractice(ctx,'',now);
  assert.deepEqual(resumed.ids,ids);assert.deepEqual(resumed.responses,v.responses);
  assert.equal(resumed.at,3);assert.equal(resumed.responses.has(ids[3]),false);
  assert.equal(resumePractice(ctx,admin,now),undefined);
  assert.equal(resumePractice(ctx,law,now+7*day+1),undefined);
  const replacement=context(items,[{...savedCard(items[0],now),hold:'pause'}],ctx.recent);
  assert.equal(resumePractice(replacement,'',now),undefined);
  const changed=context([{...items[0],reason:'서로 다른 근거'},...items.slice(1)],[],ctx.recent);
  assert.equal(resumePractice(changed,'',now),undefined);
  const broken=structuredClone(ctx.recent);broken.draft.rows[1]=broken.draft.rows[0];
  assert.equal(resumePractice({...ctx,recent:broken},'',now),undefined);
  assert.ok(recentState(ctx.recent,{finished:'stale'},now).draft);
  assert.equal(recentState(ctx.recent,{finished:draft.id},now).draft,undefined);
  assert.equal(recentState(ctx.recent,{id:ids[2]},now).draft,undefined);
});

test('the review shortcut can open difficult cards directly without double counting repeat misses',()=>{
  const items=[fixture(0),fixture(1),fixture(2,admin)];
  const ctx=context(items,items.map((c,i)=>({...savedCard(c,now-1),log:i===1?[[now,2,'X']]:
    i===2?[[now,1,unsure]]:[[now-1,1,'X'],[now,1,'X'],[now,1,unsure]]})));
  assert.equal(reviewGroups(ctx.index).total,3);
  assert.equal(reviewGroups(ctx.index,law).total,2);
  assert.equal(reviewGroups(ctx.index,law).first,'missed');
  assert.equal(reviewGroups(ctx.index,admin).first,'difficult');
});

test('context edit precedes ink, exact offsets cover only reviewed words, changed evidence drops ink',()=>{
  const item=fixture(1),base=promptParts(item).text,editKey=reviewKey(item,base);
  contextEdits.set(editKey,[0,0,'당일 ',true]);
  const text=promptParts(item).text,key=reviewKey(item,text);
  const a=text.indexOf('월요일'),b=text.indexOf('두 시간');
  reviewedInk.set(key,[[a,a+3,b,b+4],'화요일, 한 시간']);
  try{
    assert.equal(text,'당일 '+base);
    const ink=errorInk(item,text);
    assert.deepEqual([...ink.html.matchAll(/<mark class="rc-error">([^<]+)<\/mark>/g)].map(m=>m[1]),['월요일','두 시간']);
    assert.equal(ink.html.replace(/<[^>]*>/g,''),text);
    assert.equal(ink.fix,'화요일, 한 시간');
    assert.equal(errorInk(item,text+' '),undefined);
    for(const prop of ['id','heading','statement','context','front','reason','subject','kind','verdict'])
      assert.equal(errorInk({...item,[prop]:'변경'},text),undefined,prop);
    for(const range of [[-1,3],[3,3],[2,text.length+1],[2,8,4,8],[3],[]]){
      reviewedInk.set(key,[range,'교정']);
      assert.equal(errorInk(item,text),undefined);
    }
  }finally{reviewedInk.delete(key);contextEdits.delete(editKey)}
});
