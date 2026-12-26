import {practiceAnswer} from './topic-practice.js';

export function chooseAnswer(marks,n,choice,count,size){
  if(!Number.isInteger(n)||n<1||n>count||!Number.isInteger(choice)||choice<0||choice>size)return marks;
  const old=marks[n]||{},next={...marks};
  const pick=choice?{...old,choice:old.choice===choice?0:choice}:{...old,doubt:!old.doubt};
  if(!pick.choice&&!pick.doubt)delete next[n];else next[n]=pick;
  return next;
}

export function answerKeys(rows,doc,sizes){
  const keys={},seen=new Set();
  for(const row of rows){
    const n=row.number;
    if(!Number.isInteger(n)||n<1||n>doc.count||row.doc.id!==doc.id||row.doc.hash!==doc.hash||
       row.doc.subject!==doc.subject||seen.has(n))throw Error('시험지와 정답표의 과목과 문항 번호를 확인해 주세요.');
    seen.add(n);
    const accepted=[...new Set(practiceAnswer(row))].sort((a,b)=>a-b);
    if(accepted.length&&accepted.every(k=>Number.isInteger(k)&&k>0&&k<=sizes[n]))keys[n]=accepted;
  }
  return keys;
}

// A number is never a wrong-answer flag. Build every single mark, including
// correct selections; saveGrade must never infer a pass from an empty slot.
export function markAnswers(count,sizes,marks,keys,{scoreBlanks=false}={}){
  const wrong=[],uncertain=[],missing=[],pending=[],edits={};
  for(let n=1;n<=count;n++){
    const {choice=0,doubt}=marks[n]||{};
    // Only an explicit submission can turn a blank into a recorded error.
    // Corrupt numbers or a missing answer key still require resolution.
    if(![4,5].includes(sizes[n])||!Number.isInteger(choice)||choice<(scoreBlanks?0:1)||choice>sizes[n]){
      missing.push(n);continue;
    }
    const valid=keys[n];
    if(!Array.isArray(valid)||!valid.length||!valid.every(k=>Number.isInteger(k)&&k>0&&k<=sizes[n])){
      pending.push(n);continue;
    }
    const correct=valid.includes(choice);
    if(!correct)wrong.push(n);
    else if(doubt)uncertain.push(n);
    edits[n]={choice,state:correct?'정답':'오답',reason:'',note:choice?'':'미응답',...(correct&&doubt?{uncertain:true}:{})};
  }
  const ready=count>0&&!missing.length&&!pending.length;
  return {missing,pending,ready,...(ready?{wrong,uncertain,edits}:{})};
}

// Local confirmations are valid only for the exact pending set from
// this grading attempt. They never replace an available answer key.
export function confirmedKeys(keys,pending,local,sizes){
  if(!pending.length||!local||Object.keys(local).length!==pending.length)return;
  const out={...keys};
  for(const n of pending){
    const picks=local[n];
    if(keys[n]?.length||!Array.isArray(picks)||!picks.length||
      !picks.every(k=>Number.isInteger(k)&&k>=1&&k<=sizes[n])||new Set(picks).size!==picks.length)return;
    out[n]=[...picks].sort((a,b)=>a-b);
  }
  return out;
}

export function resultMarks(row,grading){
  if(!grading?.confirmed)return row.marks||{};
  const matches=row.grade&&row.grade===grading.revision;
  const out={},errors=new Set(grading.wrong);
  for(let n=1;n<=grading.total;n++){
    const m=grading.details?.[n],old=matches&&row.marks?.[n];
    out[n]={choice:m?.choice||0,doubt:m?.uncertain||old?.doubt,wrong:errors.has(n),...(errors.has(n)&&m?.choice===0&&m.note==='미응답'?{omitted:true}:{}),...(old?.blue?{blue:true}:{}),
      keys:matches?row.keys?.[n]:undefined};
  }
  return out;
}
