import test from 'node:test';
import assert from 'node:assert/strict';
import {applyRecallDoubts,repeatedTiming} from '../src/daily-study.js';
import {reflectionId} from '../src/answer-reflection.js';
import {paceContext} from '../src/pace-model.js';
const subject='국어',doc={id:'doc',subject,count:20,hash:'f'.repeat(64)};
const docs=new Map([[doc.id,doc]]);
const e={kind:'grade',session:'r',subject,doc:'doc',number:1,correct:true,fresh:true,weight:1,day:'2026-12-10',
  sample:{quality:'focus',seconds:90},groups:[{theme:'ko',key:'k',themeTitle:'독해'}]};
test('post-grade uncertainty is local to a valid original and never changes the saved score',()=>{
  const id=reflectionId('r','v',doc.hash,doc,1,1,2);
  const g={confirmed:true,total:20,revision:'v',details:{1:{choice:2}},wrong:[]};
  const s={sessions:[{id:'r',doc:doc.id,grading:g}],answerReflections:[{id,sure:false,reason:'guess'}]};
  const view=()=>applyRecallDoubts([e],s,docs,subject)[0];
  assert.ok(view().uncertain);assert.ok(view().correct);assert.equal(e.uncertain,undefined);
  assert.deepEqual(g.wrong,[]);
  g.revision='next';assert.equal(view(),e);g.revision='v';
  g.details[1].choice=4;assert.equal(view(),e);
  g.details[1].choice=2;delete s.answerReflections[0].reason;assert.equal(view(),e);
});
test('worksheet recovery matches the printed reference, not another grade or duplicate',()=>{
  const hash='d'.repeat(64),id=reflectionId('r','v',hash,doc,2,1,2);
  const ref={doc:doc.id,number:1},sheet={refs:[{...ref,number:3},ref],inkPaper:{hash},
    attempts:[{id:'r',revision:'v',confirmed:true,board:true,boardPicks:{2:{choice:2}}}]};
  const s={worksheets:[sheet],answerReflections:[{id,reason:'pair'}]};
  const view=()=>applyRecallDoubts([{...e,session:'r/source-2'}],s,docs,subject)[0];
  assert.ok(view().uncertain);sheet.refs.push(ref);assert.equal(view().uncertain,undefined);
});
test('timing insight needs multiple fresh sources on different days, not a shared passage',()=>{
  const ctx=paceContext(Array(12).fill({...e,sample:{quality:'focus',seconds:50}}));
  const schedule={docs,available:()=>true,today:'2026-12-20',history:[{latest:e,key:'1'},
    {latest:{...e,number:2,day:'2026-12-12',session:'q'},key:'2'}],passageOf:()=>'',bodyOf:()=>''};
  const check=()=>repeatedTiming(schedule,ctx,'2026-12-01',subject);
  assert.deepEqual(check(),{id:'ko',title:'독해',count:2,seconds:90});
  schedule.bodyOf=()=>1;assert.equal(check(),undefined);schedule.bodyOf=()=>'';
  schedule.passageOf=()=>1;assert.equal(check(),undefined);schedule.passageOf=()=>'';
  schedule.history[1].latest.day=e.day;assert.equal(check(),undefined);
});
