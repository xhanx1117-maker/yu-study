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
