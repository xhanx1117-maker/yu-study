import {materialKind} from './materials.js';

// A correct answer need not exist in the notebook. Use only the original
// identity here. The print preflight re-reads current crops from storage.
export function dailyPrintHits(items){
  const hits=[],seen=new Set();
  for(const {doc,number,question} of items){
    if(!doc?.id||!doc.hash||doc.deleted||doc.bankOnly||materialKind(doc)!=='문제지'||
      !Number.isInteger(number)||number<1||number>doc.count||
      question&&(question.doc!==doc.id||question.number!==number))
      throw Error('복습 문항의 원본 시험지와 번호를 다시 확인하세요.');
    const key=doc.id+'#'+number;
    if(seen.has(key))continue;
    seen.add(key);
    hits.push({doc,titleDoc:doc,number,key});
  }
  if(!hits.length)throw Error('복습할 문항을 먼저 선택하세요.');
  return hits;
}

export async function openDailyPrint(items,{title='오늘의 복습',signal=new AbortController().signal,
  progress=()=>{},open,refresh,onStored,batchSize,includeHeld}={}){
  if(signal.aborted)return;
  const hits=dailyPrintHits(items);
  try{
    const {printSearchQuestions}=await import('./library-search-print.js');
    if(signal.aborted)return;
    return await printSearchQuestions(hits,'',signal,progress,open,{title,daily:{signal,refresh,onStored,batchSize,includeHeld}});
  }catch(error){if(!signal.aborted)throw error}
}
