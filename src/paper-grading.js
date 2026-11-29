import {record} from './model.js';
import {completeSession} from './study-events.js';

export const answerStates=['미채점','정답','오답','미풀이'];
export const errorReasons=['개념 부족','판례 혼동','유사 개념 혼동','단순 실수','시간 부족','문제 해석 오류'];

export function gradeSummary(attempt) {
  const marks=attempt?.grading;
  if(!marks?.confirmed || !Number.isInteger(marks.total) || marks.total<1 || !Array.isArray(marks.wrong)||
    new Set(marks.wrong).size!==marks.wrong.length||marks.wrong.some(n=>!Number.isInteger(n)||n<1||n>marks.total))return null;
  const wrong=marks.wrong.length,correct=marks.total-wrong;
  return {total:marks.total,correct,wrong,score:Math.round(correct*1000/marks.total)/10};
}

export function saveGrade(s,doc,sessionId,numbers,{finish=false,edits={},expected}={}) {
  const attempt=s.sessions.find(a=>a.id===sessionId&&a.doc===doc.id);
  if(!attempt||attempt.kind==='worksheet')throw Error('원본 시험지의 풀이 회차를 다시 선택하세요.');
  const old=attempt.grading||{}, details={...old.details}, wrong=new Set(numbers);
  if(expected!==undefined && expected!==(old.revision||''))throw Error('다른 창에서 채점 기록이 바뀌었습니다. 회차를 다시 여세요.');
  for(const [raw,value] of Object.entries(edits)){
    const n=Number(raw);
    if(!Number.isInteger(n)||n<1||n>doc.count||!answerStates.includes(value.state)||
       !['',...errorReasons].includes(value.reason)||typeof value.note!=='string'||value.note.length>2000||
       !Number.isInteger(value.choice)||value.choice<0||value.choice>10)throw Error('문항별 채점 내용을 확인하세요.');
    details[n]={...value};
    if(value.state==='오답')wrong.add(n);else wrong.delete(n);
  }
  for(const [raw,value] of Object.entries(details)){
    if(wrong.has(Number(raw)))details[raw]={...value,state:'오답'};
    else if(value.state==='오답')details[raw]={...value,state:'미채점'};
  }
  if(finish && Object.values(details).some(v=>v.state==='미풀이'||v.state==='미채점')){
    throw Error('미풀이·미채점으로 지정한 문항을 먼저 채점하세요.');
  }
  const ordered=[...wrong].sort((a,b)=>a-b);
  record(s,doc,sessionId,ordered);
  const same=old.total===doc.count && JSON.stringify(ordered)===JSON.stringify(old.wrong);
  const complete=finish || (old.confirmed && same && !Object.values(details).some(v=>v.state==='미풀이'||v.state==='미채점'));
  attempt.grading={total:doc.count,wrong:ordered,details,confirmed:Boolean(complete),revision:crypto.randomUUID(),
    parents:old.revision?[...new Set([...(old.parents||[]),old.revision])]:[],updated:new Date().toISOString()};
  if(finish)completeSession(s,attempt,attempt.grading.updated);
  return attempt.grading;
}
