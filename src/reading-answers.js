import {printedRangeFor,completePrintedKey} from './link-evidence.js';
import {get,putMeta,hash} from './db.js';
import {answerLines} from './answer-lines.js';
import {answerLabel} from './materials.js';
import {identity,conflict,subjectName} from './exam-identity.js';
import {noteAnswer} from './explanation-presentation.js';
import {heldFinalRow} from './held-final-keys.js';
import {publishedReading} from './published-reading.js';

const pending=new Map();
const hasPrintedClaim=key=>key?.linkEvidence?.some(e=>e.printedRange||e.printedRangeConflict);

export async function printedAnswerTable(doc,group){
  const range=printedRangeFor(doc,group);if(!range)return;
  const key=group.answers[0],id='reading-printed-key:1:'+doc.hash+'|'+key.hash;
  const [paper,blob]=await Promise.all([get('files',doc.hash),get('files',key.hash)]);
  if(!paper||!blob||await hash(paper)!==doc.hash||await hash(blob)!==key.hash)return;
  const cached=await get('meta',id),numbers=cached?new Map(cached):await answerLines(blob,999,{multiple:true});
  if(!completePrintedKey(range,numbers))return;
  if(!cached)await putMeta(id,[...numbers]);
  return {...range,numbers,status:answerLabel(key),source:key.title};
}
async function mappedAnswers(key,count){
  const id='reading-answers:1:'+key.hash+'|'+count;
  if(!pending.has(id)){
    const read=(async()=>{
      const cached=await get('meta',id);if(cached)return new Map(cached);
      const blob=await get('files',key.hash);if(!blob)return new Map();
      const numbers=await answerLines(blob,count);await putMeta(id,[...numbers]);return numbers;
    })().finally(()=>pending.delete(id));
    pending.set(id,read);
  }
  return pending.get(id);
}
export async function localAnswers(doc,group){
  const key=group?.answers?.length===1&&group.answers[0];
  if(hasPrintedClaim(key))return new Map();
  const final=key&&heldFinalRow(doc,group);
  if(final){
    const blob=await get('files',key.hash);
    if(!blob||await hash(blob)!==final.hash)return new Map();
    return new Map([...final.answers].map((answer,i)=>[i+1,{answer,status:'공식 최종 정답',source:final.source}]));
  }
  if(!key||key.combined||key.forms?.length>1||subjectName(key.subject)!==subjectName(doc.subject)||
    key.fileMissing||conflict(identity(key),identity(doc))||
    group.status?.answers?.needsReview)return new Map();
  const map=await mappedAnswers(key,doc.count);return new Map([...map].map(([n,answer])=>[n,{answer,status:answerLabel(key),source:key.title}]));
}
export function readingAnswer(official,local,manual,generated){
  if(generated?.drill)return {answer:generated.answer,status:'약점 훈련 정답'};
  if(generated?.practice)return {answer:generated.answer,status:'창작 모의고사 정답'};
  if(official?.answer||official?.status==='검토 필요')return official;
  if(local)return local;
  if(manual)return {answer:manual,status:'사용자 입력'};
  if(generated?.answer)return {answer:generated.answer,status:'사용자 검토 · 생성 문항'};
  return official;
}

export function questionAnswer(official,local,manual,generated,notes){
  const answer=readingAnswer(publishedReading(official,notes),local,manual?.size===1?[...manual][0]:null,generated);
  if(answer?.answer||answer?.status==='검토 필요')return answer;
  if(manual?.size>1)return {status:'검토 필요',source:'같은 시험의 원본별 사용자 입력이 다릅니다.'};
  return noteAnswer(notes)||answer||{};
}
