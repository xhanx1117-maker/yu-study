import test from 'node:test';
import assert from 'node:assert/strict';
import * as fsrs from 'ts-fsrs';
import {
  canResume,defaults,dueAt,freshRevision,isDue,mergeRecall,newDeck,parseDraft,predictions,
  rate,reviseRun,spaced,startRun,subjects,todayPlan,undoRating,validateDeck,validTopic
} from '../src/recall-model.js';
import {studyDay} from '../src/study-events.js';
import {queueIds,recallIndex,remaining} from '../src/recall-queue.js';

const [law,admin]=subjects;
const now=Date.parse('2026-12-31T23:59:40+09:00'),midnight=now+20000;
const draft={subject:law,kind:'short',front:'무엇을 기억할까요?',answer:'절차',extra:'',topic:'AL-68'};
const card=(i=1,subject=law)=>({...draft,subject,topic:subject===law?'AL-68':'PA-145',
  ...freshRevision(),id:'mine-'+i,created:now-1000+i,priority:0,log:[]});
const deck=(...cards)=>({...newDeck(),revision:crypto.randomUUID(),cards});
const run=(d,mode='today',when=now)=>({...d,run:startRun(d.cards.map(c=>c.id),mode,'',when)});
const score=(d,n,t=now,pick)=>rate(d,d.cards.find(c=>c.id===d.run.ids[d.run.at]),fsrs,n,pick,t);
const context=d=>{
  const library=new Map(d.cards.map(c=>[c.id,{...c,pages:[]}]));
  return {deck:d,library,index:recallIndex(d,library,subjects)};
};
const ox={...card(),kind:'ox',id:'ox-'+'a'.repeat(64),verdict:'X',
  ref:{doc:'first',hash:'b'.repeat(64),number:25,option:4}};

test('an edit, deletion or hold preserves the other pending cards and only a still-valid undo',()=>{
  const d=score(score(run(deck(card(1),card(2),card(3),card(4))),4),1);
  const [a,b,c,e]=d.cards;
  const updated={...b,extra:'근거 추가',...freshRevision(b)};
  const edited={...d,cards:[a,updated,c,e],run:reviseRun(d.run,b.id,updated.revision)};
  validateDeck(edited);
  const restored=undoRating(edited);
  assert.equal(restored.cards[1].extra,'근거 추가');
  assert.equal(restored.cards[1].log.length,0);
  const removed={...d,cards:[b,c,e],run:reviseRun(d.run,a.id)};
  validateDeck(removed);
  assert.equal(removed.run.at,1);
  assert.equal(undoRating(removed).run.at,0);
  assert.equal(reviseRun(d.run,b.id).undo,null);
  const pending=reviseRun(d.run,c.id);
  assert.equal(pending.ids[pending.at],e.id);
  assert.equal(pending.undo.revision,b.revision);
  assert.equal(reviseRun(run(deck(a)).run,a.id),null);
});

test('one to five cloze blanks, subject boundaries and canonical saved answers',()=>{
  const make=front=>parseDraft({...draft,kind:'cloze',front,answer:'기존 답'});
  assert.equal(make('한 [[ 가지 ]]와 [[다른 것]]').answer,'가지 · 다른 것');
  for(const t of ['질문','[[답]]','[[ ]] 확인','질문 [[1]','질문 [[두\n줄]]','[[a]][[b]][[c]][[d]][[e]][[f]] 한도'])
    assert.throws(()=>make(t));
  assert.throws(()=>parseDraft({...draft,topic:'PA-145'}));
  for(const [s,id]of [[law,'AL-01'],[law,'AL-81'],[admin,'PA-001'],[admin,'PA-171']])assert.ok(validTopic(s,id));
  for(const id of [null,{},0,'AL-1','AL-82','PA-000','PA-172','PA-001-extra'])assert.ok(!validTopic(law,id)&&!validTopic(admin,id));
});

test('Korean midnight resets new limits but never shortens a timed learning step',()=>{
  const settings={...freshRevision(),limits:{[law]:1,[admin]:1},retention:90};
  const original=run({...deck(card(1),card(2),card(3,admin),card(4,admin)),settings});
  const d=score(original,1);
  const expected=now+60000;
  assert.equal(studyDay(now),'2026-12-31');
  assert.equal(studyDay(midnight),'2027-01-01');
  assert.equal(dueAt(d.cards[0].schedule),expected);
  assert.equal(todayPlan(d,now).buckets[law].left,0);
  assert.equal(todayPlan(d,now).buckets[admin].left,1);
  assert.equal(todayPlan(d,midnight).left,2);
  assert.equal(todayPlan(d,midnight).next,expected);
  assert.equal(todayPlan(d,expected-1).due.length,0);
  assert.deepEqual(todayPlan(d,expected).due,[d.cards[0]]);
  assert.equal(todayPlan(d,expected).left,3);
  assert.equal(queueIds(context(d),'today',[],law,expected)[0],d.cards[0].id);
  assert.equal(canResume(d.run,'2027-01-01'),false);
  assert.equal(canResume({...d.run,mode:'random'},'2027-01-01'),true);
});

test('FSRS daily intervals open at Korean midnight, exact undo even after learning and lapses',()=>{
  const before=run(deck(card())),after=score(before,4);
  const c=after.cards[0],s=c.schedule;
  const dayStart=Date.parse(studyDay(s.due)+'T00:00:00+09:00');
  assert.ok(s.scheduled_days>=1);
  assert.equal(isDue(c,dayStart-1),false);
  assert.equal(isDue(c,dayStart),true);
  assert.equal(todayPlan(after,now).done,1);
  const fail=score(run(after,'due',dayStart),1,dayStart);
  assert.equal(fail.cards[0].schedule.lapses,1);
  const undo=undoRating(fail);
  assert.equal(undo.run.at,0);
  assert.deepEqual(undo.cards[0].schedule,s);
  assert.deepEqual(undo.cards[0].log,c.log);
  assert.throws(()=>undoRating(undo));
  assert.equal(undoRating(after).cards[0].schedule,null);
  validateDeck(fail);validateDeck(undo);
});

test('FSRS predictions and stored state match every rating through 540 timed reviews',()=>{
  for(const retention of [80,90,97]){
    const settings={...defaults,...freshRevision(),retention};
    let d={...deck(card()),settings},time=now;
    for(let i=0;i<180;i++){
      const n=[1,3,3,2,1,4,2,3,1,3,2,3][i%12],c=d.cards[0];
      const preview=predictions(fsrs,c,retention,time);
      const snapshot=structuredClone(c);
      d=score(run(d,'due',time),n,time);
      assert.deepEqual(snapshot,c);
      assert.deepEqual(d.cards[0].schedule,preview[n]);
      assert.equal(d.cards[0].log.length,i+1);
      validateDeck(d);
      if(i%13===0){
        const restored=undoRating(d);validateDeck(restored);
        assert.deepEqual(restored.cards[0].log,c.log);
        assert.deepEqual(restored.cards[0].schedule??null,c.schedule??null);
      }
      time=dueAt(d.cards[0].schedule)+i*3500;
    }
  }
  assert.ok(predictions(fsrs,card(),80,now)[4].scheduled_days>predictions(fsrs,card(),97,now)[4].scheduled_days);
});

test('wrong OX cannot advance as a successful recall, even from a restored deck',()=>{
  const d=run(deck(ox));
  assert.throws(()=>score(d,2,now,'O'));
  assert.throws(()=>score(d,4,now,'?'));
  assert.throws(()=>score(run(deck(card())),3,now,'O'));
  assert.throws(()=>rate(d,{...ox,revision:'stale'},fsrs,4,'X',now));
  const missed=score(d,1,now,'O');
  assert.deepEqual(missed.cards[0].log,[[now,1,'O']]);
  const again=score(run(missed),3,now+60000,'X');
  validateDeck(again);validateDeck(undoRating(again));
  const malformed=structuredClone(again);malformed.cards[0].log[0][1]=3;
  assert.throws(()=>validateDeck(malformed));
});

test('independent new quotas, scheduled items never capped, held sources omitted, no stale resume',()=>{
  const cards=Array.from({length:48},(_,i)=>card(i,i%2?law:admin));
  cards[44].priority=4;cards[45].priority=5;cards[46].hold='report';
  const d=deck(...cards);
  const plan=todayPlan(d,now);
  assert.equal(plan.left,20);
  assert.deepEqual(plan.fresh.slice(0,2),[cards[45],cards[44]]);
  assert.equal(queueIds(context(d),'today',[],admin,now).length,10);
  const reviewed=cards.slice(0,29).map(c=>score(run(deck(c),'today',midnight),1,midnight).cards[0]);
  const mixed=deck(...reviewed,...cards.slice(29));
  const after=todayPlan(mixed,midnight+60000);
  assert.equal(after.due.length,29);assert.equal(after.fresh.length,0);
  const ctx=context(mixed);
  ctx.library.delete(reviewed[0].id);
  assert.equal(remaining(run(mixed,'today',midnight).run,ctx,midnight+60000).length,28);
  assert.equal(queueIds(ctx,'today',[],'',midnight+60000).length,28);
});

test('sibling spacing handles a family at the tail and never drops or invents a card',()=>{
  const group=x=>x[0],original=['A1','B1','C1','C2','C3'];
  assert.deepEqual(spaced(original,group),['C1','A1','C2','B1','C3']);
  assert.deepEqual(spaced(['a1','a2','a3'],group),['a1','a2','a3']);
  assert.equal(spaced(['a1','b1','a2','b2'],group,'a')[0],'b1');
  for(let a=0;a<7;a++)for(let b=0;b<7;b++)for(let c=0;c<7;c++){
    const input=[a,b,c].flatMap((n,k)=>Array.from({length:n},(_,i)=>'ABC'[k]+i));
    const out=spaced(input,group,'',true,()=>.48);
    assert.deepEqual(out.slice().sort(),input);
    const repeats=out.filter((x,i)=>i&&group(x)===group(out[i-1])).length;
    assert.equal(repeats,Math.max(0,2*Math.max(a,b,c)-input.length-1));
  }
});

test('backup: adoption, ancestry, independent edits, tombstones and source document remap',()=>{
  const d=run(deck(ox)),rated=score(d,3,now,'X'),docs=new Map([['first','copy']]);
  const adopted=mergeRecall(undefined,rated,docs);
  assert.equal(adopted.cards[0].ref.doc,'copy');
  assert.deepEqual(adopted.cards[0].log,rated.cards[0].log);
  assert.equal(mergeRecall(adopted,d,docs),adopted);
  assert.equal(mergeRecall(adopted,undefined,docs),adopted);
  const conflict=score(d,1,now,'O');
  let key;
  assert.throws(()=>mergeRecall(adopted,conflict,docs),e=>{key=e.conflict.key;return true});
  const merged=mergeRecall(adopted,conflict,docs,new Map([[key,'incoming']]));
  assert.equal(merged.run,null);
  assert.equal(merged.cards[0].log[0][1],1);
  const removed=deck({...merged.cards[0],removed:true,log:[],schedule:null,...freshRevision(merged.cards[0])});
  const final=mergeRecall(merged,removed,docs);
  assert.equal(final.cards[0].removed,true);
  assert.equal(mergeRecall(final,adopted,docs),final);
  validateDeck(final);
});

test('corrupt backup cannot silently change schedule, subject, identity or cursor',()=>{
  const d=score(run(deck(ox)),3,now,'X');
  validateDeck(undefined);validateDeck(d);
  for(const change of [
    v=>v.cards.push(v.cards[0]),v=>v.cards[0].schedule.difficulty=NaN,
    v=>v.cards[0].schedule.last_review++,v=>v.cards[0].ref.option=0,
    v=>v.cards[0].verdict='?',v=>v.cards[0].hold='test',
    v=>v.run.undo.revision='old',v=>v.run.at=3,v=>v.run.subject=admin,
    v=>v.settings={...defaults,...freshRevision(),retention:120},
    v=>v.cards[0].parents.push(v.cards[0].revision)
  ]){
    const copy=structuredClone(d);change(copy);assert.throws(()=>validateDeck(copy));
  }
});
