import {beforeGrade} from './undo-grade.js';
import {stampPractice} from './practice-trace.js';
import {state,change} from './db.js';
import {sheetReadings} from './sheet-readings.js';
import {saveGrade} from './paper-grading.js';
import {regionRecord} from './region-records.js';
import {answerKeys,markAnswers,confirmedKeys} from './ink-grade.js';

// Re-read the current booklet, answer evidence and link warnings at the point
// of grading. A sheet review or a different form of the same exam is not a key.
export function sourceStamp(s,doc){
  const fields=({id,hash,count,year,subject,form,exam,type,title,deleted,practiceHash,officialPaperId,links,linkEvidence,generatedItem})=>
    [id,hash,count,year,subject,form,exam,type,title,deleted,practiceHash,officialPaperId,links,linkEvidence,generatedItem?.answer];
  return JSON.stringify([s.documents.filter(d=>d.id===doc.id||d.subject===doc.subject).map(fields),
    (s.officialPapers||[]).filter(p=>p.subject===doc.subject).map(p=>[p.id,p.pdfHash,p.contentHash,p.answerHash]),
    (s.studyNotes||[]).map(n=>[n.id,n.answer,n.status,n.revision]),
    s.questions.filter(q=>q.solution?.answer).map(q=>[q.id,q.solution.answer])]);
}
export async function gradePencil({doc,attempt,store,capture=data=>data,sizes,marks,signal,minutes,baseDoc,confirmations,scoreBlanks=false,blind}){
  await store.flush();
  signal.throwIfAborted();
  const s=await state();
  const check=archive=>{
    const current=archive.documents.find(d=>d.id===doc.id);
    if(!current||current.deleted||['hash','count','subject','form','year','exam','practiceHash'].some(k=>current[k]!==doc[k]))
      throw Error('원본이나 책형이 달라졌어요. 시험지를 다시 열어 주세요.');
    const round=archive.sessions.find(a=>a.id===attempt.id&&a.doc===doc.id&&a.kind!=='worksheet');
    if(!round||round.grading?.confirmed||round.grading?.revision!==attempt.grading?.revision)
      throw Error('이 회차의 채점 상태가 바뀌었어요. 시험지를 다시 열어 주세요.');
    return current;
  };
  check(s);
  const refs=Array.from({length:doc.count},(_,i)=>({doc:doc.id,number:i+1}));
  const rows=await sheetReadings(s,{refs},{signal,bulkCards:true});
  let keys=answerKeys(rows,doc,sizes),result=markAnswers(doc.count,sizes,marks,keys,{scoreBlanks});
  const manual=result.pending;
  if(confirmations){
    const combined=confirmedKeys(keys,manual,confirmations,sizes);
    if(!combined)throw Error('보류된 문항이나 정답 정보가 바뀌었어요. 시험지를 다시 열어 확인해 주세요.');
    keys=combined;result=markAnswers(doc.count,sizes,marks,keys,{scoreBlanks});
  }
  if(!result.ready)return result;
  const stamp=sourceStamp(s,doc);
  const {wrong,edits,uncertain}=result;
  let record;
  await change(archive=>{
    signal.throwIfAborted();
    const current=check(archive);
    if(sourceStamp(archive,doc)!==stamp)throw Error('채점 도중 정답 정보가 바뀌어 저장하지 않았어요. 다시 채점해 주세요.');
    const pace=store.get?.(0)?.pace;
    const remember=beforeGrade(archive);
    const saved=saveGrade(archive,current,attempt.id,wrong,{finish:true,edits,expected:attempt.grading?.revision||'',uncertain,minutes,pace});
    blind?.attach(archive,saved,keys);
    remember(saved);
    // A countdown is a local display aid. Grading never changes analysis preferences.
    for(const q of archive.questions.filter(q=>q.doc===doc.id)){
      const crop=regionRecord(baseDoc(current),q);if(crop!==q)Object.assign(q,crop);
    }
    const page=capture({count:doc.count,marks,keys,grade:saved.revision,...(pace?{pace}:{}),...(manual.length?{manual}:{})});
    if(page.answerExposure)saved.answerExposure=page.answerExposure;
    stampPractice(page,rows);
    record=store.confirm(page);
  },[],false,(meta,read)=>{
    record.save(meta,read);
    blind?.consume(meta,read);
  });
  record.accept();
  return result;
}
