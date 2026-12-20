import {versioned} from './replica.js';
import {linkOriginal,validQueue} from './grading-queue.js';
export {outputTarget,outputBlocked} from './output-target.js';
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
  const ids=v=>v===undefined||Array.isArray(v)&&v.length>0&&v.every(id=>typeof id==='string'&&id);
  if(!Array.isArray(list)||new Set(list.map(e=>e?.id)).size!==list.length||list.some(e=>!e||typeof e.id!=='string'||!e.id||
    !ids(e.sheetIds)||!ids(e.sourceKeys)||e.sheetIds&&new Set(e.sheetIds).size!==e.sheetIds.length||
    !validQueue(e.queue)||[e.originalSession,e.repeatSession].some(id=>id!==undefined&&(typeof id!=='string'||!id))||
    !Number.isFinite(Date.parse(e.at))||!outputTypes.includes(e.type)||!Array.isArray(e.subjects)||e.subjects.some(s=>typeof s!=='string')||
    e.questions!==undefined&&(!Array.isArray(e.questions)||e.questions.some(q=>typeof q!=='string'))||!Number.isInteger(e.count)||e.count<1))throw Error('PDF 출력 기록 형식을 확인하세요.');
}
export function recentOutputs(list=[],clearedThrough=''){
  // Fold reprints for the five Home shortcuts only. Separate editions,
  // grading attempts, differently ordered sets and unlinked logs stay distinct.
  const seen=new Set(),latest=[];
  for(const entry of list.filter(e=>e.at>(clearedThrough||'')).sort((a,b)=>b.at.localeCompare(a.at)||a.id.localeCompare(b.id))){
    const {type,count,sheetIds,sourceKeys,questions,originalSession,repeatSession}=entry;
    if(sheetIds?.length||sourceKeys?.length){
      const key=JSON.stringify([type,count,sheetIds,sourceKeys,questions,originalSession,repeatSession]);
      if(seen.has(key))continue;
      seen.add(key);
    }
    latest.push(entry);
    if(latest.length===5)break;
  }
  return latest;
}
export async function logOutput(type,count,subjects,questions,info={}){
  const {change}=await import('./db.js');const e={id:crypto.randomUUID(),at:new Date().toISOString(),type,count,...(info.method?{method:info.method}:{}),...(info.title?{title:info.title}:{}),...(questions?{questions:[...new Set(questions)]}:{}),subjects:[...new Set(subjects.filter(Boolean))]};
  // Keep navigation separate from questions, which also controls exclusions
  // from later mocks. Exporting an answer key isn't another paper attempt.
  if(info.sheetIds?.length)e.sheetIds=[...info.sheetIds];
  else if(info.sourceKeys?.length)e.sourceKeys=[...info.sourceKeys];
  await change(s=>{
    if(info.originalSession)linkOriginal(s,e,info.originalSession);
    (s.outputLog??=[]).push(e);
  });
  globalThis.dispatchEvent?.(new Event('yu-output-saved'));
  return e;
}
