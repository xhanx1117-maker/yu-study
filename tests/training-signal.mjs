import {test} from 'node:test';
import assert from 'node:assert/strict';
import {trainingSignals} from '../src/training-signal.js';
import {candidateBank,selectTraining} from '../src/weak-training.js';
const item=(theme,key,wrong=false,first=true,flag=false)=>({theme,key,wrong,flag,first});
const set=(entries,day='2026-01-02')=>({subject:'국어',day,entries});
const topics=['one','two','three'].map(theme=>({theme,priority:1}));
test('duplicate copies in a single grade use one worst result, then a new sitting can settle the repeat',()=>{
  const attempts=[set([item('one',1),item('one',1,true),item('one',1,true),item('two',2,true)]),
    set([item('one',1,true,false),item('two',2,false,false),item('three',3,false,true,true)])];
  const before=JSON.stringify(attempts);
  const scored=trainingSignals({attempts},topics);
  assert.deepEqual(scored.map(x=>x.theme),['one','three','two']);
  assert.equal(scored[0].repeat,1);assert.equal(scored[0].wrong,2);
  assert.equal(scored[2].resolved,1);
  assert.equal(JSON.stringify(attempts),before);
  attempts.push(set([item('one',1,false,false)]));
  assert.equal(trainingSignals({attempts},topics).find(t=>t.theme==='one').repeat,0);
});
test('a clean streak needs fresh distinct problems after a miss and respects the date and subject',()=>{
  const attempts=[set([item('one',1,true),item('two',2,true)]),
    set([item('one',3),item('one',4),item('one',5),item('two',2,false,false)]),
    set([item('one',1,true)],'2026-01-07'),{...set([item('one',1,true)]),subject:'영어'}];
  const signal=trainingSignals({attempts},topics,{subject:'국어',to:'2026-01-03'});
  assert.equal(signal.find(t=>t.theme==='one').improved,true);
  assert.equal(signal.find(t=>t.theme==='two').improved,false);
  assert.equal(trainingSignals({attempts},topics)[0].improved,false);
});
test('a short common reading is reserved across numbers, incomplete ranges and incorrect original numbers stay out',()=>{
  const d={id:'d',hash:'d',subject:'영어',count:6};
  const rows=Array.from({length:6},(_,i)=>({id:'d#'+(i+1),doc:d,subject:d.subject,number:i+1,
    sourceIds:[],themeIds:['one'],years:{},ready:'ready',answer:'공개 정답',text:'question '+(i+1),
    detail:{number:i+1,parts:[i<2?'A brief text.':'','q'+(i+1)]}}));
  rows[0].done=true;rows[2].detail.number=2;rows[3].explanation=true;
  rows[5].text='[6~7] Read the attached passage.';
  const s={worksheets:[],studyNotes:[],documents:[d],questions:[],sessions:[],events:[]};
  const pool=candidateBank(s,{paperFor:()=>null},{describe:()=>null,seen:new Map(),docs:new Map()},d.subject,{rows},new Set());
  assert.deepEqual(pool.map(v=>v.number),[4,5]);
  const chosen=selectTraining(pool,topics,1,{random:()=>0});
  assert.equal(chosen.hits[0].number,4);
  assert.ok(chosen.reserved.includes('d#4'));
});

test('a recent cluster outranks high lifetime volume after fresh successes',()=>{
  const tries=(name,n,miss,start)=>Array.from({length:n},(_,i)=>item(name,start+i,i<miss));
  const attempts=[set([...tries('one',45,10,1),...tries('two',5,2,1)],'2026-01-01'),
    set([...tries('one',5,0,46),...tries('two',5,3,6)],'2026-01-07')];
  const [b,a]=trainingSignals({attempts},topics,{to:'2026-01-12'});
  assert.equal(b.theme,'two');assert.equal(b.status,'최근 취약');
  assert.equal(b.wrong,5);assert.deepEqual(b.recent,{tested:5,misses:3});
  assert.equal(a.theme,'one');assert.equal(a.wrong,10);assert.equal(a.fresh,5);
  assert.equal(a.status,'회복 중');assert.ok(a.priority<b.priority);
  assert.equal(trainingSignals({attempts},topics,{to:'2026-02-08'}).find(t=>t.theme==='two').status,'');
});

test('a repeat needs an actual miss, one sitting is indivisible, and a flag breaks recovery',()=>{
  const seven=Array.from({length:7},(_,i)=>item('two',i,i>=4));
  const attempts=[set([item('one',1,true),item('three',2,true),...seven]),
    set([item('one',1,true,false),item('three',2,false,false,true)])];
  const rows=()=>new Map(trainingSignals({attempts},topics).map(t=>[t.theme,t]));
  assert.equal(rows().get('one').status,'반복 취약');
  assert.equal(rows().get('three').status,'');
  assert.deepEqual(rows().get('two').recent,{tested:7,misses:3});
  attempts[0].entries.reverse();
  assert.deepEqual(rows().get('two').recent,{tested:7,misses:3});
  attempts.push(set([item('one',2),item('one',3),item('one',4)]));
  assert.equal(rows().get('one').status,'회복 중');
  attempts.push(set([item('one',5,false,true,true)]));
  assert.equal(rows().get('one').fresh,0);
  assert.equal(rows().get('one').status,'반복 취약');
  attempts.push(set([item('one',1,false,false)]));
  assert.equal(rows().get('one').status,'');
});
