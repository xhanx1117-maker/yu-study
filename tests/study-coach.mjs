import test from 'node:test';
import assert from 'node:assert/strict';
import {coachQuestion,scopedWrongRows,parseCoachPlan,coachPrompt} from '../src/study-coach.js';
import {checkNotes} from '../src/study-exchange.js';

test('coach export uses the Korean date, keeps lifetime repetitions and exports only observed choices',()=>{
  const row={id:'p#1',question:{number:1,theme:'A'},doc:{id:'p',subject:'행정법',title:'예시'},linked:[{id:'A',number:'01',title:'테마'}],count:3,
    events:[{session:'a',date:'2026-12-01T14:59:59Z'},{session:'b',date:'2026-12-01T15:00:00Z'},{session:'c',date:'2026-12-02T10:00:00Z'}]};
  assert.equal(scopedWrongRows([row],'영어',['','2026-12-05']).length,0);
  const selected=scopedWrongRows([row],'행정법',['2026-12-02','2026-12-02']);
  const marks=new Map([['b',{grading:{confirmed:true,details:{1:{choice:0,reason:''}}}}],['c',{grading:{confirmed:true,details:{1:{choice:2,reason:'시간 부족'}}}}]]);
  const value=coachQuestion(selected[0],{parts:['지문','질문','보기','가','나']},marks,[{title:'개념',body:'근거',options:[{number:1,ox:'O',reason:'이유'}]}],{answer:'1',status:'공식 최종 정답'});
  assert.equal(value.wrongCount,3);assert.equal(value.inPeriod,2);assert.equal(value.stem,'질문');
  assert.deepEqual(value.options,[{number:1,text:'가'},{number:2,text:'나'}]);
  assert.ok(!('chosenOption' in value.attempts[0]));assert.ok(!('recordedReason' in value.attempts[0]));
  assert.equal(value.attempts[1].chosenOption,2);assert.equal(value.attempts[1].recordedReason,'시간 부족');
  assert.equal(value.explanations[0].options.length,1);assert.equal(value.themes[0].role,'primary');
  assert.ok(coachQuestion(row,{text:'추출된 원문'},new Map(),[],{}).originalRequired);
  assert.match(coachPrompt({today:'2026-12-02',questions:[value]}),/yu-study-coach-plan/);
});
test('a coach plan accepts grounded tasks and rejects unknown papers, fabricated questions, duplicate or invalid dates',()=>{
  const row={day:'2026-12-12',type:'review',title:'복습',instruction:'근거 확인',questionIds:['d#1']};
  const parse=tasks=>parseCoachPlan(JSON.stringify({format:'yu-study-coach-plan',version:1,tasks}),new Set(['d#1']),new Set(['paper']));
  const [parsed]=parse([row]);assert.equal(parsed.kind,'reviewPlan');assert.equal(parsed.coach.day,'2026-12-12');
  const note={...parsed,id:'a',created:'2026-12-10T10:00:00Z'};assert.doesNotThrow(()=>checkNotes([note]));
  assert.throws(()=>checkNotes([{...note,coach:{...note.coach,completedAt:'bad'}}]));
  assert.equal(parse([{...row,type:'paper',paperRef:'paper',questionIds:[]}])[0].coach.paperRef,'paper');
  assert.equal(parse([{...row,type:'checklist',questionIds:[]}])[0].questionIds.length,0);
  for(const rows of [[row,row],[{...row,day:'2026-02-30'}],[{...row,type:'paper',paperRef:'unknown'}],[{...row,questionIds:['missing']}],[{...row,questionIds:[]}],[{...row,completedAt:'2026-12-01T12:00:00Z'}]])assert.throws(()=>parse(rows));
});
