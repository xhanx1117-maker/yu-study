import {change} from './db.js';
import {removeRoundLog} from './study-store.js';

// A wrong answer can move a mastered item back to review. Remember only
// actual transitions, and never undo a newer review of the same question.
export function beforeGrade(archive){
  const old=new Map(archive.questions.filter(q=>['숙지 완료','이해 완료','부분 이해'].includes(q.status)).map(q=>[q.id,q.status]));
  return grade=>{
    const changed=archive.questions.filter(q=>old.has(q.id)&&q.status==='복습 필요').map(q=>[q.id,old.get(q.id)]);
    if(changed.length)grade.priorStatus=changed;
  };
}
const changed=()=>Error('이 회차의 기록이 바뀌었어요. 다시 열어 주세요.');
function withdraw(s,ids,attempt,grade){
  const belongs=r=>ids.has(r.session);
  const when=grade.confirmedAt||grade.updated;
  const affected=new Set(s.events.filter(belongs).map(e=>e.q));
  s.events=s.events.filter(e=>!belongs(e));
  s.reviews=s.reviews.filter(r=>!belongs(r)&&(!attempt||r.worksheetAttempt!==attempt));
  const later=new Set([...s.events,...s.reviews].filter(e=>e.date>=when).map(e=>e.q));
  for(const [id,status] of grade.priorStatus||[]){
    if(!affected.has(id)||later.has(id)||!['숙지 완료','이해 완료','부분 이해'].includes(status))continue;
    const q=s.questions.find(q=>q.id===id);
    if(q?.status==='복습 필요')q.status=status;
  }
  for(const key of Object.keys(s.mistakeChanges||{})){
    const [event]=JSON.parse(key);
    if(ids.has(event.slice(0,event.lastIndexOf('#'))))delete s.mistakeChanges[key];
  }
  if(s.removedMistakes)s.removedMistakes=s.removedMistakes.map(b=>({...b,events:b.events.filter(e=>!belongs(e))})).filter(b=>b.events.length);
}
function draft(g){
  return {confirmed:false,wrong:[],updated:new Date().toISOString(),revision:crypto.randomUUID(),
    parents:[...new Set([...(g.parents||[]),g.revision])]};
}

// Keep the attempt and its answer row. Invalidate the exact grade revision
// and withdraw only the events, reviews and log rows it owned, atomically.
export async function undoGrade({store,doc,sheet,attempt,signal}){
  await store.flush();
  const row=store.get(0),count=sheet?sheet.refs.length/(attempt.gradedSubject?2:1):doc.count;
  const expected=sheet?attempt:attempt.grading;
  const legacy=sheet?.topicPicks?.attempt===attempt.id&&!attempt.board?sheet.topicPicks.rows:null;
  if(!expected?.confirmed||row.attempt!==attempt.id||row.hash!==(sheet?.inkPaper?.hash||sheet?.hash||doc?.hash)||
     !(legacy&&!row.grade||row.grade===expected.revision&&row.count===count))throw changed();
  const marks=legacy?Object.fromEntries(legacy.flatMap((v,i)=>v.choice||v.doubt?
    [[i+1,{choice:v.choice||0,doubt:!!v.doubt,...(v.blue?{blue:true}:{})}]]:[])):row.marks;
  const pace=row.pace||expected.pace;
  // Only this board's confirmed result disclosed these local keys. Carry
  // that fact through a retry without manufacturing clock time or a hint tap.
  const answerExposure={};
  if(!legacy&&row.grade&&row.grade===expected.revision){
    for(let n=1;n<=count;n++){
      const keys=row.keys?.[n];
      if(Array.isArray(keys)&&keys.length&&keys.every(k=>Number.isInteger(k)&&k>0&&k<=5))
        answerExposure[n]='key';
    }
  }
  const record=store.confirm({count,marks,...(pace?{pace}:{}),...(Object.keys(answerExposure).length?{answerExposure}:{})});
  let archive,retired,next;
  await change(s=>{
    signal?.throwIfAborted();
    archive=s;
    if(sheet){
      const w=s.worksheets?.find(v=>v.id===sheet.id);
      const a=w?.attempts.find(v=>v.id===attempt.id);
      if(!a?.confirmed||a.gradedSubject!==attempt.gradedSubject||a.revision!==expected.revision||(w.inkPaper?.hash||w.hash)!==row.hash||
          w.refs.length!==sheet.refs.length||legacy&&w.topicPicks?.attempt!==a.id)throw changed();
      const source=new Map();
      w.refs.forEach(({doc},i)=>{if(!source.has(doc))source.set(doc,a.id+'/source-'+i)});
      retired=s.sessions.filter(v=>v.kind==='worksheet'&&v.worksheetId===w.id&&source.get(v.doc)===v.id);
      const ids=new Set(retired.map(a=>a.id));
      withdraw(s,ids,a.id,a);
      s.sessions=s.sessions.filter(v=>!ids.has(v.id));
      const index=w.attempts.indexOf(a);
      next=w.attempts[index]={id:a.id,created:a.created,board:true,...(a.gradedSubject?{gradedSubject:a.gradedSubject}:{}),...draft(a),...(a.boardMinutes?{boardMinutes:a.boardMinutes}:{})};
      if(w.topicPicks?.attempt===a.id)delete w.topicPicks;
    }else{
      const paper=s.documents.find(d=>d.id===doc.id&&!d.deleted&&d.hash===doc.hash&&d.count===count);
      const a=s.sessions.find(v=>v.id===attempt.id&&v.doc===doc.id&&v.kind!=='worksheet');
      if(!paper||!a?.grading?.confirmed||a.grading.revision!==expected.revision)throw changed();
      retired=[a];
      withdraw(s,new Set([a.id]),null,a.grading);
      a.grading={...draft(a.grading),total:count,details:{},...(a.grading.minutes?{minutes:a.grading.minutes}:{})};
      delete a.solvedAt;
      if(paper.studyState==='풀이 완료'&&!s.sessions.some(v=>v.doc===doc.id&&v.solvedAt))delete paper.studyState;
      next=a;
    }
  },[],false,(meta,read,log)=>{
    record.save(meta,read);
    removeRoundLog(log,read,archive,retired,new Set(retired.map(a=>a.doc)));
  });
  record.accept();
  return next;
}
