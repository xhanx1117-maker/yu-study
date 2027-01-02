import {versioned} from './replica.js';

const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const token=v=>typeof v==='string'&&!!v&&v.length<=400;
const ordinal=v=>Number.isInteger(v)&&v>0&&v<=300;
// Tie a retrospective label to the exact finished grade and source, not
// to the current document ID, which can be remapped by a backup merge.
export function reflectionId(attempt,revision,paper,source,serial,number,choice){
  if(!hash(paper)||!hash(source.hash)||!token(attempt)||!token(revision)||!token(source.subject)||
    !ordinal(serial)||!ordinal(number)||!ordinal(choice)||choice>5)return '';
  return JSON.stringify([attempt,revision,paper,source.hash,source.subject,serial,number,choice]);
}
export function validateReflections(rows){
  const ids=new Set();
  const bad=()=>{throw Error('채점 회고 기록을 확인해 주세요.')};
  if(!Array.isArray(rows))bad();
  for(const r of rows){
    if(!r?.id||ids.has(r.id)||typeof r.sure!=='boolean'||!token(r.revision)||
      r.reason!==undefined&&(r.sure||!['guess','pair'].includes(r.reason))||
      !Array.isArray(r.parents)||!r.parents.every(token)||r.parents.includes(r.revision))bad();
    let parts;
    try{parts=JSON.parse(r.id)}catch{bad()}
    if(!Array.isArray(parts))bad();
    const [a,v,h,hash,subject,i,n,p]=parts;
    if(reflectionId(a,v,h,{hash,subject},i,n,p)!==r.id)bad();
    ids.add(r.id);
  }
}
export function mergeReflections(local=[],incoming=[],choices){
  const map=new Map(local.map(r=>[r.id,r]));
  for(const r of incoming)map.set(r.id,versioned(map.get(r.id),r,'채점 후 회고',choices));
  return [...map.values()];
}
export function reflect(s,id,expected,reason){
  const rows=s.answerReflections??=[];
  const pos=rows.findIndex(r=>r.id===id),old=rows[pos];
  if(old?.revision!==expected)throw Error('회고가 바뀌었어요. 회차를 다시 열어 주세요.');
  if(reason!==undefined&&!['','guess','pair'].includes(reason))throw Error('회고 표시를 확인해 주세요.');
  const next={id,sure:reason===undefined&&!old?.sure,...(reason?{reason}:{}),
    revision:crypto.randomUUID(),parents:old?[...old.parents,old.revision]:[]};
  validateReflections([next]);
  if(pos<0)rows.push(next);else rows[pos]=next;
  return next;
}
