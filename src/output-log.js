import {versioned} from './replica.js';
import {linkOriginal,validQueue} from './grading-queue.js';
export const outputTypes=['문제지','정답표','문항별 해설'];
export function mergeOutputs(local=[],incoming=[],choices){
  const map=new Map(local.map(e=>[e.id,e]));
  for(const e of incoming){
    const prior=map.get(e.id);
    if(!prior)map.set(e.id,e);
    else if(e.queue)map.set(e.id,{...prior,queue:versioned(prior.queue,e.queue,'원본 채점 대기',choices)});
  }
  return [...map.values()];
}
export function validateOutputs(list){
  if(!Array.isArray(list)||new Set(list.map(e=>e?.id)).size!==list.length||list.some(e=>!e||typeof e.id!=='string'||!e.id||
    !validQueue(e.queue)||[e.originalSession,e.repeatSession].some(id=>id!==undefined&&(typeof id!=='string'||!id))||
    !Number.isFinite(Date.parse(e.at))||!outputTypes.includes(e.type)||!Array.isArray(e.subjects)||e.subjects.some(s=>typeof s!=='string')||
    e.questions!==undefined&&(!Array.isArray(e.questions)||e.questions.some(q=>typeof q!=='string'))||!Number.isInteger(e.count)||e.count<1))throw Error('PDF 출력 기록 형식을 확인하세요.');
}
export function recentOutputs(list=[],clearedThrough=''){
  return list.filter(entry=>entry.at>(clearedThrough||'')).sort((a,b)=>b.at.localeCompare(a.at)||a.id.localeCompare(b.id)).slice(0,5);
}
export async function logOutput(type,count,subjects,questions,info={}){
  const {change}=await import('./db.js');const e={id:crypto.randomUUID(),at:new Date().toISOString(),type,count,...(info.method?{method:info.method}:{}),...(info.title?{title:info.title}:{}),...(questions?{questions:[...new Set(questions)]}:{}),subjects:[...new Set(subjects.filter(Boolean))]};
  await change(s=>{
    if(info.originalSession)linkOriginal(s,e,info.originalSession);
    (s.outputLog??=[]).push(e);
  });
}
