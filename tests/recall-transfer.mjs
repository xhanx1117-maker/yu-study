import test from 'node:test';
import assert from 'node:assert/strict';
import * as fsrs from 'ts-fsrs';
import {subjects,newDeck,validateDeck,mergeRecall,rate,startRun,todayPlan,live,
  undoRating,unregisterChoice} from '../src/recall-model.js';
import {addCards,buildLibrary} from '../src/recall-source.js';
import {recallIndex} from '../src/recall-queue.js';
import {pairKey,groupIndex,related,examSet,loadGroups} from '../src/recall-relations.js';
import {groups} from '../src/recall-pairs.js';

const now=Date.parse('2026-08-12T08:00:00Z');
const [law,admin]=subjects;
function option(n,verdict='X',year=2020+n,subject=law){
  const hex=n.toString(16),statement='회의는 '+n+'시에 시작한다.';
  return {kind:'ox',id:'ox-'+hex.repeat(64),subject,verdict,
    ref:{doc:'copy'+n,hash:hex.repeat(64),number:3,option:2},
    heading:'회의',front:statement,statement,context:'운영 일정',reason:'자료 '+n+' 확인',
    source:year+'년 9급 합성 자료',pages:[],labels:[],priority:0};
}
const enroll=(...items)=>addCards({...newDeck(),revision:crypto.randomUUID()},items,now-1000).next;
const begin=d=>({...d,run:startRun(d.cards.map(c=>c.id),'today','',now)});
const library=(...items)=>new Map(items.map(c=>[c.id,c]));

test('detaching and reattaching a rated option preserves history and launch limits, not a stale undo',()=>{
  const a=option(1),b=option(2,'O'),initial=begin(enroll(a,b));
  const rated=rate(initial,initial.cards[0],fsrs,1,'O',now);
  const off=unregisterChoice(rated,a.id);
  validateDeck(off);
  assert.deepEqual(off.run.ids,[b.id]);
  assert.equal(off.run.at,0);
  assert.ok(!off.run.undo);
  assert.throws(()=>undoRating(off));
  assert.equal(live(off.cards[0]),false);
  assert.deepEqual(off.cards[0].log,[]);
  assert.equal(off.cards[0].schedule,undefined);
  assert.deepEqual(off.cards[0].savedReview.log,rated.cards[0].log);
  assert.equal(todayPlan(off,now).buckets[law].started,1);
  assert.deepEqual(recallIndex(off,library(a,b),subjects).mine,[b.id]);
  assert.equal(unregisterChoice(off,a.id),off);
  assert.equal(unregisterChoice(off,'unknown'),off);
  const backup=JSON.parse(JSON.stringify(off));
  const imported=mergeRecall(rated,backup,new Map([['copy1','local1']]));
  assert.equal(imported.cards[0].ref.doc,'local1');
  assert.equal(imported.run,null);
  assert.throws(()=>addCards(imported,[{...a,verdict:'O'}]));
  assert.throws(()=>addCards(imported,[{...a,subject:admin}]));
  const {added,next}=addCards(imported,[{...a,ref:{...a.ref,doc:'local1'}},a],now+5000);
  assert.equal(added,1);
  validateDeck(next);
  assert.equal(next.cards[0].removed,undefined);
  assert.equal(next.cards[0].savedReview,undefined);
  assert.equal(next.cards[0].created,rated.cards[0].created);
  assert.deepEqual(next.cards[0].log,rated.cards[0].log);
  assert.deepEqual(next.cards[0].schedule,rated.cards[0].schedule);
  assert.equal(todayPlan(next,now+5000).buckets[law].started,1);
  assert.equal(mergeRecall(next,off,new Map()),next);
  assert.deepEqual(off.cards[0].savedReview.log,[[now,1,'O']]);
  assert.ok(rated.cards[0].schedule);
  assert.deepEqual(next.cards[1],rated.cards[1]);
});

test('detaching a different pending option preserves undo, holds and reports are never silently cleared',()=>{
  const a=option(1),b=option(2),c=option(3),deck=begin(enroll(a,b,c));
  const scored=rate(deck,deck.cards[0],fsrs,3,'X',now);
  const off=unregisterChoice(scored,b.id);
  validateDeck(off);
  assert.deepEqual(off.run.ids,[a.id,c.id]);
  assert.equal(off.cards[1].savedReview,undefined);
  const back=undoRating(off);
  validateDeck(back);
  assert.equal(back.run.at,0);
  assert.ok(!live(back.cards[1]));
  const held=enroll(a);
  held.cards[0].hold='report';held.cards[0].report='자료 확인';
  const removed=unregisterChoice(held,a.id);
  assert.equal(buildLibrary(removed,library(a),new Map()).has(a.id),false);
  const again=addCards(removed,[a]).next;
  validateDeck(again);
  assert.equal(again.cards[0].hold,'report');
  assert.equal(again.cards[0].report,'자료 확인');
  assert.equal(live(again.cards[0]),false);
  assert.equal(unregisterChoice(begin(enroll(b)),b.id).run,null);
});

test('a corrupted saved schedule, extra archived data and a live card with an archive are rejected',()=>{
  const a=option(4,'O'),original=begin(enroll(a)),rated=rate(original,original.cards[0],fsrs,4,'O',now);
  const off=unregisterChoice(rated,a.id);
  for(const change of [
    c=>{c.savedReview.schedule.reps=0},c=>{c.savedReview.log[0][2]='X'},
    c=>{c.removed=false},c=>{c.savedReview.hidden='unexpected'},c=>{c.savedReview.log=[]}
  ]){
    const copy=structuredClone(off);change(copy.cards[0]);
    assert.throws(()=>validateDeck(copy));
  }
  assert.equal(live(rated.cards[0]),true);
});

const index=(...items)=>groupIndex([['회의 시각',items.map(pairKey).join(' ')]]);
test('recent comparison requires two verified responses and excludes withdrawn or edited prompts',async()=>{
  const {contrastId,stableExamples}=await import('../src/recall-suggest.js');
  const a=option(1),b=option(2,'O'),c=option(3,'X',2023,admin);
  const keys=index(a,b),all=library(a,b,c),ids=[a.id,b.id],verified=new Set(ids);
  assert.equal(contrastId(ids,new Set([a.id]),all,new Map(),keys),undefined);
  assert.equal(contrastId(ids,verified,all,new Map(),keys),a.id);
  assert.equal(contrastId(ids,verified,all,new Map([[b.id,{hold:'pause'}]]),keys),undefined);
  assert.equal(contrastId(ids,verified,library(a,{...b,reason:'편집'}),new Map(),keys),undefined);
  assert.deepEqual(stableExamples({library:all,index:{stable:[...ids,c.id]}},law,[a.id]),[b.id]);
});
test('comparison requires the specific context, exact protected explanation and subject, with no duplicate prompts',()=>{
  const a=option(1),b=option(2,'O'),c=option(3),d=option(4,'O',2024,admin);
  const keys=index(a,b,c,d),all=library(a,b,c,d),held=new Map([[b.id,{hold:'pause'}]]);
  assert.deepEqual(related(a,all,new Map(),keys).map(l=>l.other),[b,c]);
  assert.deepEqual(related(a,all,held,keys).map(l=>l.other),[c]);
  assert.deepEqual(related(b,all,held,keys),[]);
  for(const patch of [{context:'다른 회의'},{verdict:'X'},{reason:'다른 설명'},{front:'편집'}, {subject:admin}]){
    assert.deepEqual(related(a,library(a,{...b,...patch}),new Map(),keys),[]);
  }
  const alias={...b,statement:a.statement,front:a.statement};
  assert.deepEqual(related(a,library(a,alias),new Map(),index(a,alias)),[]);
  const collision={...c,id:b.id.slice(0,19)+c.id.slice(19)};
  assert.deepEqual(related(a,library(a,b,collision),new Map(),keys),[]);
});

test('transfer excludes overlapping years and editions, duplicate target questions and reverse retests',()=>{
  const a=option(1),b=option(2,'O'),c=option(3),d=option(4,'O');
  const keys=index(a,b,c,d),records=new Map();
  for(const alias of [{...b,source:a.source},{...b,source:'연도 불명'},{...b,ref:a.ref},
    {...b,choices:[b,{...b,source:a.source}]},{...b,choices:[b,{...b,ref:a.ref}]}]){
    assert.deepEqual(examSet([a.id],library(a,alias),records,keys),[]);
  }
  const sibling={...d,ref:{...b.ref,option:1}};
  const queue=examSet([a.id,c.id,a.id],library(a,b,c,sibling),records,keys);
  assert.equal(queue.length,1);
  assert.equal(queue[0].other.ref.hash,b.ref.hash);
  const mutual=examSet([a.id,b.id],library(a,b),records,keys);
  assert.equal(mutual.length,1);
  assert.equal(mutual[0].item,a);
  assert.equal(mutual[0].other,b);
});

test('bundled comparisons use distinct opaque keys and no duplicated relationship within a topic',async()=>{
  const all=await loadGroups(),seen=new Set();
  assert.ok(groups.length>0);
  for(const [title,raw]of groups){
    const keys=raw.split(' ');
    assert.ok(title.trim()&&keys.length>=2);
    assert.equal(keys.length,new Set(keys).size);
    for(const key of keys){
      assert.match(key,/^[a-f0-9]{32}$/);
      assert.ok(all.get(key)?.some(g=>g.title===title));
    }
    const identity=title+' '+keys.sort().join(' ');
    assert.ok(!seen.has(identity));
    seen.add(identity);
  }
});
