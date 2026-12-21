import {pendingSubject,latestGrade,pairSubjects} from './subject-grading.js';
import {materialKind} from './materials.js';
import {paperDisplayTitle} from './library-labels.js';

export function validQueue(q){
  return q===undefined||Boolean(q&&typeof q.hidden==='boolean'&&typeof q.revision==='string'&&q.revision&&
    Array.isArray(q.parents)&&q.parents.every(p=>typeof p==='string'));
}

export function setQueueHidden(item,hidden){
  const prev=item.queue;
  if(Boolean(prev?.hidden)===hidden)return;
  item.queue={hidden,revision:crypto.randomUUID(),parents:prev?[...prev.parents,prev.revision]:[]};
}

// A print request is not a study attempt. Reserve a fresh ID only for a
// reprint of a completed original, creating the actual attempt on first use.
export function linkOriginal(s,entry,session){
  const a=s.sessions.find(a=>a.id===session&&a.kind!=='worksheet');
  if(!a||!entry.questions?.length||entry.questions[0]!==a.doc+'#1')return;
  entry.originalSession=session;
  if(a.grading?.confirmed){
    const prior=s.outputLog?.findLast(e=>e.originalSession===session&&e.repeatSession&&!e.queue?.hidden);
    const round=prior&&s.sessions.find(a=>a.id===prior.repeatSession);
    entry.repeatSession=prior&&!round?.grading?.confirmed?prior.repeatSession:crypto.randomUUID();
  }
}

export function gradingQueue(s,visible,receipts=[]){
  const reprints=new Set(receipts.map(item=>item.sheet).filter(Boolean));
  const docs=new Map(visible.filter(d=>!d.deleted&&!d.libraryHidden).map(d=>[d.id,d])),list=[];
  for(const w of s.worksheets||[]){
    const last=w.attempts.at(-1);
    const pending=pendingSubject(w),done=last?.confirmed&&!pending;
    if(done&&!reprints.has(w.id)||!w.refs.length||w.refs.some(r=>!docs.get(r.doc)?.hash||r.number>docs.get(r.doc).count))continue;
    list.push({id:w.id,kind:'sheet',at:w.created,title:w.title+(pending&&last?.gradedSubject?' · '+pending:''),
      count:pending&&last?.gradedSubject?w.refs.length/2*pairSubjects.filter(name=>!latestGrade(w,name)?.confirmed).length:w.refs.length,
      partial:Boolean(last&&!done),
      ...(done?{newRound:true,after:last.id}:{}),
      version:w.queue?.revision,hidden:Boolean(w.queue?.hidden),daily:Boolean(w.daily)});
  }
  const sessions=new Map(s.sessions.map(a=>[a.id,a])),seen=new Set();
  const outputs=(s.outputLog||[]).filter(e=>e.originalSession&&e.type==='문제지').sort((a,b)=>b.at.localeCompare(a.at));
  for(const e of outputs){
    const original=sessions.get(e.originalSession),doc=docs.get(original?.doc),id=e.repeatSession||e.originalSession;
    if(!doc?.hash||original.kind==='worksheet'||doc.count!==e.count||materialKind(doc)!=='문제지'||
       e.questions?.length!==doc.count||e.questions.some((key,i)=>key!==doc.id+'#'+(i+1))||seen.has(id))continue;
    seen.add(id);
    const attempt=sessions.get(id);
    if(attempt&&(attempt.doc!==doc.id||attempt.kind==='worksheet'||attempt.grading?.confirmed))continue;
    list.push({id:e.id,kind:'original',at:e.at,title:paperDisplayTitle(doc),count:e.count,partial:Boolean(attempt?.grading),
      version:e.queue?.revision,hidden:Boolean(e.queue?.hidden),doc:doc.id,attempt:id,newRound:!attempt});
  }
  return list.sort((a,b)=>b.at.localeCompare(a.at));
}

// Only affect rows shown in this snapshot, including rows behind "more".
// Validate the entire batch before changing anything, even across other tabs.
const rowKey=row=>row.kind+'|'+row.id;
export function changeQueueVisibility(s,visible,rows,hidden,receipts=[]){
  const live=new Map(gradingQueue(s,visible,receipts).map(r=>[rowKey(r),r]));
  const items=new Map();
  for(const w of s.worksheets||[])items.set('sheet|'+w.id,w);
  for(const e of s.outputLog||[])items.set('original|'+e.id,e);
  for(const row of rows){
    const current=live.get(rowKey(row));
    if(!current||current.version!==row.version||current.hidden===hidden||
        current.attempt!==row.attempt||current.after!==row.after||current.doc!==row.doc||current.count!==row.count||current.at!==row.at)
      throw Error('다른 창에서 대기 목록이 바뀌었어요. 홈을 다시 여세요.');
  }
  return rows.map(row=>{
    const item=items.get(rowKey(row));
    setQueueHidden(item,hidden);
    return {...row,hidden,version:item.queue.revision};
  });
}

export function useOriginal(s,row){
  const d=s.documents.find(d=>d.id===row.doc);
  const active=gradingQueue(s,d?[d]:[]).find(o=>o.kind==='original'&&o.id===row.id&&o.attempt===row.attempt);
  if(!active)throw Error('시험지나 채점 상태가 달라졌어요. 홈에서 다시 확인하세요.');
  if(active.newRound){
    s.sessions.push({id:row.attempt,doc:d.id,date:new Date().toISOString()});
    d.session=row.attempt;
  }
}
