export const outputTypes=['문제지','정답표','문항별 해설'];
export function mergeOutputs(local=[],incoming=[]){
  const map=new Map(local.map(e=>[e.id,e]));for(const e of incoming)if(!map.has(e.id))map.set(e.id,e);
  return [...map.values()];
}
export function validateOutputs(list){
  if(!Array.isArray(list)||new Set(list.map(e=>e?.id)).size!==list.length||list.some(e=>!e||typeof e.id!=='string'||!e.id||
    !Number.isFinite(Date.parse(e.at))||!outputTypes.includes(e.type)||!Array.isArray(e.subjects)||e.subjects.some(s=>typeof s!=='string')||
    e.questions!==undefined&&(!Array.isArray(e.questions)||e.questions.some(q=>typeof q!=='string'))||!Number.isInteger(e.count)||e.count<1))throw Error('PDF 출력 기록 형식을 확인하세요.');
}
export async function logOutput(type,count,subjects,questions){
  const {change}=await import('./db.js');const e={id:crypto.randomUUID(),at:new Date().toISOString(),type,count,...(questions?{questions:[...new Set(questions)]}:{}),subjects:[...new Set(subjects.filter(Boolean))]};
  await change(s=>{(s.outputLog??=[]).push(e)});
}
