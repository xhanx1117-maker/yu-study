import assert from 'node:assert/strict';
import test from 'node:test';
import {gradeDrafts,mergeDraft,worksheetDraft} from '../src/grade-drafts.js';

const doc={id:'paper',count:25,hash:'file-v1',title:'Not part of a draft'};
const first={id:'one',doc:doc.id,grading:{revision:'r1',details:{1:{note:'Private note'}}}};
const second={id:'two',doc:doc.id};
function memory(){
  const data=new Map();
  return {data,getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
}
const mark=(cache,attempt=first)=>cache.remember(doc,attempt,new Set([2,9]),new Set([1,9]),new Set([1,20]),new Set([3,20]));

test('same-tab reload recovers per-round mark deltas without grades, titles or notes',()=>{
  const store=memory(),cache=gradeDrafts(store,'original');
  mark(cache,second);mark(cache);
  cache.flushPending();
  const text=[...store.data.values()][0];
  assert.doesNotMatch(text,/Private note|Not part of a draft|details|title|score/);
  const restored=gradeDrafts(store,'original'),delta=restored.read(doc,first);
  assert.deepEqual([...mergeDraft([1,9],delta)].sort(),[2,9]);
  assert.deepEqual([...mergeDraft([3,20],delta.flags)].sort(),[1,20]);
  assert.equal(restored.latest(doc,[first,second]),first);
  restored.forget(doc,first);
  assert.equal(restored.latest(doc,[first,second]),second);
  restored.clear();
  assert.equal(store.data.size,0);
});

test('drafts never cross projects, files, revisions, sheets or invalid question bounds',()=>{
  const store=memory(),cache=gradeDrafts(store,'a');
  mark(cache);cache.flushPending();
  assert.equal(gradeDrafts(store,'b').read(doc,first),undefined);
  assert.equal(cache.read({...doc,hash:'file-v2'},first),undefined);
  assert.equal(cache.read(doc,{...first,grading:{revision:'remote'}}),undefined);
  assert.equal(cache.read(doc,{...first,kind:'worksheet'}),undefined);
  assert.equal(cache.read({...doc,count:1},first),undefined);
  assert.equal(cache.read(doc,{...first,doc:'other-paper'}),undefined);
  assert.equal(cache.latest(doc,[second]),undefined);
  const [[key,value]]=store.data,rows=JSON.parse(value);
  rows[0][1].flags.add=['2'];
  store.setItem(key,JSON.stringify(rows));
  assert.equal(gradeDrafts(store,'a').read(doc,first),undefined);
  store.setItem(key,'[broken');
  assert.equal(gradeDrafts(store,'a').read(doc,first),undefined);
});

test('saving one question rebases only remaining deltas on the next revision',()=>{
  const store=memory(),cache=gradeDrafts(store,'a');
  mark(cache);
  cache.forget(doc,first,1,'r2');
  const next={...first,grading:{revision:'r2'}},updated=gradeDrafts(store,'a');
  assert.equal(updated.read(doc,first),undefined);
  const delta=updated.read(doc,next);
  assert.deepEqual(delta.add,[2]);assert.deepEqual(delta.remove,[]);
  assert.deepEqual(delta.flags,{add:[],remove:[3]});
  updated.remember(doc,next,new Set([9]),new Set([9]),new Set([1]),new Set([1]));
  updated.flushPending();assert.equal(store.data.size,0);
});

test('storage restrictions never block marking or clearing a draft in memory',()=>{
  const unavailable=()=>{throw Error('Storage unavailable')};
  for(const store of [undefined,{getItem:unavailable,setItem:unavailable,removeItem:unavailable}]){
    const cache=gradeDrafts(store,'a');
    mark(cache);cache.flushPending();assert.deepEqual(cache.read(doc,first).add,[2]);
    cache.clear();assert.equal(cache.latest(doc,[first]),undefined);
  }
});

test('worksheet drafts follow serials across reload, cancellation and explicit saves without changing history',()=>{
  const storage=memory(),cache=()=>gradeDrafts(storage,'a');
  const sheet={id:'s',hash:'h',numbering:'admin-pair-v1',refs:Array(50).fill({doc:'secret-title'}),
    attempts:[{id:'older',revision:'v1',wrong:[2],uncertain:[1]},{id:'latest',revision:'v3',wrong:[]}]};
  const original=structuredClone(sheet);
  const first=cache(),draft=worksheetDraft(sheet,'older',first);
  draft.wrong.delete(2);draft.uncertain.delete(1);draft.wrong.add(1);draft.uncertain.add(26);
  draft.remember();first.flushPending();
  assert.doesNotMatch([...storage.data.values()].join(''),/secret-title/);
  assert.deepEqual(sheet,original);
  assert.equal(worksheetDraft(sheet,'latest',cache()).dirty(),false);
  const restored=worksheetDraft(sheet,undefined,cache());
  assert.equal(restored.previous.id,'older');
  assert.deepEqual([...restored.wrong],[1]);assert.deepEqual([...restored.uncertain],[26]);
  assert.ok(restored.dirty());
  assert.equal(worksheetDraft({...sheet,hash:'changed'},'older',cache()).dirty(),false);
  assert.equal(worksheetDraft({...sheet,numbering:'other'},'older',cache()).dirty(),false);
  restored.forget();
  assert.equal(worksheetDraft(sheet,undefined,cache()).previous.id,'latest');
  const next=cache(),fresh=worksheetDraft(sheet,'new',next);
  fresh.wrong.add(26);fresh.remember();next.flushPending();
  assert.equal(worksheetDraft(sheet,undefined,cache()).previous,null);
  const concurrent=structuredClone(sheet);concurrent.attempts[1].revision='v4';
  assert.equal(worksheetDraft(concurrent,undefined,cache()).dirty(),false);
  fresh.saved();
  assert.equal(fresh.dirty(),false);assert.equal(storage.data.size,0);
  assert.deepEqual(sheet,original);
  assert.throws(()=>worksheetDraft(sheet,'missing',next));
});
test('time-only edits survive reload, a cleared time stays empty, and other revisions stay clean',()=>{
  const sheet={id:'abc',hash:'key',numbering:'admin-law-v1',refs:Array(25),attempts:[{id:'a',revision:'x',minutes:{행정법:21}}]};
  const store=memory(),cache=gradeDrafts(store,'p');
  const edit=worksheetDraft(sheet,'a',cache);
  delete edit.minutes.행정법;assert.ok(edit.dirty());edit.remember();cache.flushPending();
  const restored=worksheetDraft(sheet,undefined,gradeDrafts(store,'p'));assert.deepEqual(restored.minutes,{});
  assert.ok(restored.dirty());restored.saved();assert.equal(restored.dirty(),false);
  assert.deepEqual(sheet.attempts[0].minutes,{행정법:21});
});
