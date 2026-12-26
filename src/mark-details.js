import {guideSubject} from './b5-types.js';

// Optional annotations never decide the grade. Preserve legacy names for old archives.
const common=['시간 부족','단순 실수','확신한 오답'];
const language=['어휘 부족','문법·구문 부족','논리 추론 실패','지문 이해 실패','선지 판단 실패'];
const major=['개념 미숙지','판례 미숙지','유사 개념 혼동','예외 규정 누락','숫자·기간 혼동','지엽적 지식 부족'];
export const reasonsFor=(subject,doubt=false)=>[...(guideSubject(subject)?language:major),...common,...(doubt?['추측 정답']:[])];
export const allReasons=[...new Set(['개념 부족','판례 혼동','유사 개념 혼동','단순 실수','시간 부족','문제 해석 오류',...language,...major,...common,'추측 정답'])];
export const validDuration=n=>n===undefined||Number.isInteger(n)&&n>=1&&n<=999;
export function validAnnotations(obj,total){
  return obj===undefined||Boolean(obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.entries(obj).every(([key,detail])=>
    String(Number(key))===key&&Number.isInteger(+key)&&+key>0&&+key<=total&&detail&&typeof detail==='object'&&!Array.isArray(detail)&&
    Object.keys(detail).every(k=>k==='choice'||k==='reason')&&['',...allReasons].includes(detail.reason)&&Number.isInteger(detail.choice)&&detail.choice>=0&&detail.choice<=10));
}
export const emptyAnnotation=()=>({reason:'',choice:0});
export function visibleAnnotations(input,wrong,doubts){
  const out={};
  for(const [key,value] of Object.entries(input||{})){
    if(!wrong.has(+key)&&!doubts.has(+key))continue;
    const reason=value.reason==='추측 정답'&&!doubts.has(+key)?'':value.reason||'';
    if(reason||value.choice)out[key]={reason,choice:value.choice||0};
  }
  return out;
}
export function sameAnnotations(a,b){
  return Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([k,v])=>v.reason===b[k]?.reason&&v.choice===b[k]?.choice);
}
export function paperEdits(input,prior,wrong,doubts){
  const edits={};
  for(const [key,detail] of Object.entries(input||{})){
    const n=+key,flag=doubts.has(n);
    if(!wrong.has(n)&&!flag)continue;
    edits[n]={note:'',...prior?.[n],...detail,state:flag?'정답':'오답',...(flag?{uncertain:true}:{})};
    if(!flag&&edits[n].reason==='추측 정답')edits[n].reason='';
  }
  return edits;
}

// Source sessions use the first serial of a document, even when the wrong
// question appears later. A repeated serial keeps its own annotation in export.
export function sourceAnnotations(s){
  const marks=new Map();
  for(const sheet of s.worksheets||[])for(const a of sheet.attempts||[]){
    if(!a.details)continue;
    const starts=new Map();
    for(const n of a.wrong){
      const r=sheet.refs[n-1];if(!r||!a.details[n])continue;
      if(!starts.has(r.doc))starts.set(r.doc,sheet.refs.findIndex(t=>t.doc===r.doc));
      const id=a.id+'/source-'+starts.get(r.doc)+'#'+r.number;
      if(!marks.has(id))marks.set(id,a.details[n]);
    }
  }
  return marks;
}
