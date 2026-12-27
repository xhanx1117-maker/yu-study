import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,validate} from '../src/model.js';
import {saveGrade} from '../src/paper-grading.js';
import {removeEvents,restoreEvents,trashEntries} from '../src/notebook-model.js';

function fixture(){
  const s=initial(),doc={id:'paper',hash:'a'.repeat(64),subject:'영어',count:4};
  s.documents.push(doc);
  s.sessions.push({id:'round',doc:doc.id});
  const grade=wrong=>saveGrade(s,doc,'round',wrong,{finish:true,uncertain:[3]});
  grade([]);
  grade([1,2]);
  return {s,grade};
}

test('a stale removal preview cannot move a re-registered mistake or part of its selection',()=>{
  const {s,grade}=fixture(),preview=structuredClone(s.events);
  grade([2]);
  grade([1,2]);
  const first=s.events.find(e=>e.number===1);
  assert.equal(first.id,preview[0].id);
  assert.equal(first.date,preview[0].date);
  assert.notEqual(first.instance,preview[0].instance);
  const saved=structuredClone(s);
  for(const selection of [[preview[0]],preview]){
    assert.throws(()=>removeEvents(s,selection),/변경/);
    assert.deepEqual(s,saved);
  }
  removeEvents(s,structuredClone(s.events));
  assert.equal(s.events.length,0);
  const restored=validate(JSON.parse(JSON.stringify(s)));
  const batch=trashEntries(restored)[0].batch;
  restoreEvents(restored,batch);
  assert.deepEqual(restored.events,saved.events);
  assert.deepEqual(restored.sessions,saved.sessions);
});

test('legacy registrations can still move and return, and date corrections invalidate previews',()=>{
  const {s}=fixture();
  for(const e of s.events)delete e.instance;
  const [plain,corrected]=s.events;
  const stale=structuredClone(corrected);
  corrected.registrationDate=corrected.date;
  corrected.date=new Date(Date.parse(corrected.date)+86400000).toISOString();
  assert.throws(()=>removeEvents(s,[stale]),/변경/);
  assert.throws(()=>removeEvents(s,[{...corrected,registrationDate:corrected.date}]),/변경/);
  const preview=JSON.parse(JSON.stringify([plain,corrected]));
  removeEvents(s,preview);
  assert.equal(s.events.length,0);
  restoreEvents(s,trashEntries(s)[0].batch);
  assert.deepEqual(s.events,preview);
});
