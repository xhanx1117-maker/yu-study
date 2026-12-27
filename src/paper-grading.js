import {record} from './model.js';
import {completeSession} from './study-events.js';
import {paperOmissions} from './analysis-policy.js';

export const answerStates=['미채점','정답','오답','미풀이'];
import {allReasons,validDuration} from './mark-details.js';
export const errorReasons=allReasons;

export function gradeSummary(attempt) {
  const marks=attempt?.grading;
  if(!marks?.confirmed || !Number.isInteger(marks.total) || marks.total<1 || !Array.isArray(marks.wrong)||
    new Set(marks.wrong).size!==marks.wrong.length||marks.wrong.some(n=>!Number.isInteger(n)||n<1||n>marks.total))return null;
  const wrong=marks.wrong.length,correct=marks.total-wrong;
  return {total:marks.total,correct,wrong,score:Math.round(correct*1000/marks.total)/10};
}

export function completedPaperRounds(sessions){
  const counts=new Map(),seen=new Set();
  for(const attempt of sessions){
    if(!attempt.id||!attempt.doc||seen.has(attempt.id)||attempt.kind==='worksheet'||!gradeSummary(attempt))continue;
    seen.add(attempt.id);
    counts.set(attempt.doc,(counts.get(attempt.doc)||0)+1);
  }
  return counts;
}

export function sessionWrongNumbers(attempt,events){
  return new Set([...(attempt?.grading?.wrong||[]),...events.filter(e=>e.session===attempt?.id).map(e=>e.number)]);
}

// A flagged answer earns full credit. It should never create a notebook error.
export function uncertainNumbers(attempt){
  const marks=attempt?.grading,wrong=new Set(marks?.wrong||[]),result=new Set();
  for(const [key,mark] of Object.entries(marks?.details||{})){
    const n=Number(key);
    if(mark?.uncertain===true&&mark.state==='정답'&&Number.isInteger(n)&&n>0&&n<=marks.total&&!wrong.has(n))result.add(n);
  }
  return result;
}

export function saveGrade(s,doc,sessionId,numbers,{finish=false,edits={},expected,uncertain,minutes,pace}={}) {
  const attempt=s.sessions.find(a=>a.id===sessionId&&a.doc===doc.id);
  if(!attempt||attempt.kind==='worksheet')throw Error('원본 시험지의 풀이 회차를 다시 선택하세요.');
  const old=attempt.grading||{}, details={...old.details}, wrong=new Set(numbers);
  if(expected!==undefined && expected!==(old.revision||''))throw Error('다른 창에서 채점 기록이 바뀌었습니다. 회차를 다시 여세요.');
  pace??=old.pace;
  const duration=minutes===undefined?old.minutes:minutes===null?undefined:minutes;
  if(!validDuration(duration))throw Error('풀이 시간은 1~999분으로 입력하세요.');
  // Apply the grid first, then explicit edits from the single-mark sheet.
  if(uncertain!==undefined){
    const flagged=new Set(uncertain);
    for(const n of uncertainNumbers(attempt))if(!flagged.has(n)){
      details[n]={...details[n]};delete details[n].uncertain;
    }
    for(const n of flagged){
      if(!Number.isInteger(n)||n<1||n>doc.count)throw Error('헷갈린 문항의 번호를 확인하세요.');
      if(!wrong.has(n))details[n]={...(details[n]||{reason:'',choice:0,note:''}),state:'정답',uncertain:true};
    }
  }
  for(const [raw,value] of Object.entries(edits)){
    const n=Number(raw);
    if(!Number.isInteger(n)||n<1||n>doc.count||!answerStates.includes(value.state)||
       !['',...errorReasons].includes(value.reason)||typeof value.note!=='string'||value.note.length>2000||
       (value.uncertain!==undefined&&typeof value.uncertain!=='boolean')||
       !Number.isInteger(value.choice)||value.choice<0||value.choice>10)throw Error('문항별 채점 내용을 확인하세요.');
    details[n]={...value};
    if(value.state==='오답')wrong.add(n);else wrong.delete(n);
  }
  for(const [raw,value] of Object.entries(details)){
    if(wrong.has(Number(raw)))details[raw]={...value,state:'오답'};
    else if(value.state==='오답')details[raw]={...value,state:'정답'};
    if(details[raw].reason==='추측 정답'&&(details[raw].state!=='정답'||!details[raw].uncertain))details[raw]={...details[raw],reason:''};
    if(details[raw].state!=='정답'&&details[raw].uncertain!==undefined){
      details[raw]={...details[raw]};delete details[raw].uncertain;
    }
  }
  if(finish && Object.values(details).some(v=>v.state==='미풀이'||v.state==='미채점')){
    const remaining=Object.entries(details).filter(([,v])=>v.state==='미풀이'||v.state==='미채점').map(([n])=>n+'번');
    throw Error('미풀이·미채점으로 지정한 문항을 먼저 채점하세요. '+remaining.slice(0,8).join(', '));
  }
  const ordered=[...wrong].sort((a,b)=>a-b);
  // Removing a notebook entry leaves its original grade in the session history.
  // Re-saving that grade must not move the removed entry back into the notebook.
  const priorWrong=new Set(old.wrong||[]),activeWrong=new Set(s.events.filter(e=>e.session===sessionId).map(e=>e.number));
  // Keep the complete score and retry marks. Only newly observed mistakes
  // can add a notebook entry or change mastery. Do not purge a legacy event.
  const same=old.total===doc.count && JSON.stringify(ordered)===JSON.stringify(old.wrong);
  const complete=finish || (old.confirmed && same && !Object.values(details).some(v=>v.state==='미풀이'||v.state==='미채점'));
  const blanks=paperOmissions({confirmed:complete,total:doc.count,wrong:ordered,details});
  const priorBlanks=paperOmissions(old);
  const errors=ordered.filter(n=>activeWrong.has(n)||
    !blanks?.has(n)&&(!priorWrong.has(n)||priorBlanks?.has(n)&&details[n]?.choice>0));
  record(s,doc,sessionId,errors,attempt.solvedAt||undefined);
  const sameAnswers=same&&pace===old.pace&&old.confirmed===Boolean(complete)&&
    JSON.stringify(details)===JSON.stringify(old.details||{});
  if(sameAnswers&&duration===old.minutes){
    if(finish)completeSession(s,attempt,old.updated||new Date().toISOString());
    return old;
  }
  attempt.grading={total:doc.count,wrong:ordered,details,...(pace?{pace}:{}),...(duration?{minutes:duration}:{}),confirmed:Boolean(complete),revision:crypto.randomUUID(),
    parents:old.revision?[...new Set([...(old.parents||[]),old.revision])]:[],updated:new Date().toISOString()};
  // A duration, note or reason edit does not create an independent answer.
  // Require the same confirmed grid, choices, flags and measured clock.
  if(old.answerExposure&&old.confirmed&&complete&&same&&pace===old.pace&&
     Object.entries(details).every(([n,m])=>{
       const prior=old.details?.[n];
       return (prior?.state??(wrong.has(+n)?'오답':'정답'))===m.state&&
         (prior?.choice??0)===m.choice&&Boolean(prior?.uncertain)===Boolean(m.uncertain);
     }))attempt.grading.answerExposure=old.answerExposure;
  if(sameAnswers&&old.confirmed&&old.priorStatus)attempt.grading.priorStatus=old.priorStatus;
  if(finish)completeSession(s,attempt,attempt.grading.updated);
  return attempt.grading;
}
