import {get,putMeta} from './db.js';
import {answerLines} from './answer-lines.js';
import {answerLabel} from './materials.js';
import {identity,conflict,subjectName} from './exam-identity.js';
import {noteAnswer} from './explanation-presentation.js';

const pending=new Map();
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
  if(!key||key.combined||key.forms?.length>1||subjectName(key.subject)!==subjectName(doc.subject)||
    key.fileMissing||conflict(identity(key),identity(doc))||
    ['판정 보류','후보 검토'].includes(group.status?.answers?.state))return new Map();
  const map=await mappedAnswers(key,doc.count);return new Map([...map].map(([n,answer])=>[n,{answer,status:answerLabel(key),source:key.title}]));
}
export function readingAnswer(official,local,manual,generated){
  if(official?.answer||official?.status==='검토 필요')return official;
  if(local)return local;
  if(manual)return {answer:manual,status:'사용자 입력'};
  if(generated?.answer)return {answer:generated.answer,status:'사용자 검토 · 생성 문항'};
  return official;
}

export function questionAnswer(official,local,manual,generated,notes){
  const answer=readingAnswer(official,local,manual?.size===1?[...manual][0]:null,generated);
  if(answer?.answer||answer?.status==='검토 필요')return answer;
  if(manual?.size>1)return {status:'검토 필요',source:'같은 시험의 원본별 사용자 입력이 다릅니다.'};
  return noteAnswer(notes)||answer||{};
}
