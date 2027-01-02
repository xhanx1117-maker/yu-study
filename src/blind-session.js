import {transaction,digestBytes} from './db.js';
import {readingPosition} from './session-format.js';
import {sheetReadings} from './sheet-readings.js';
import {sourceStamp} from './ink-scoring.js';
import {practiceAnswer} from './topic-practice.js';
import {same,roundOwner} from './ink-batch.js';
import {keyOf,removedInkKey,blindDraftKey,validRecord} from './ink-records.js';
import {beginBlind,blindFront,editBlind,prepareBlindGrade} from './blind-attempt.js';

const stale=()=>Error('회차나 답안이 달라졌어요. 시험지에서 확인해 주세요.');
const ensure=value=>{if(!value)throw stale()};
const bytes=s=>new TextEncoder().encode(JSON.stringify(s));

// A temporary choice is local to a single board attempt. Never copy a PDF,
// drawing, correct key, explanation or another subject into that draft.
export async function startReview(board,minutes=0){
  const {doc,sheet,attempt,refs,serials,marks,sizes,signal}=board.blindSource();
  const page=board.store.get(0),owner=doc||sheet,id=attempt.id;
  const active=()=>{signal.throwIfAborted();ensure(board.valid()&&same(page,board.store.get(0)))};
  active();
  ensure(page.attempt===id&&page.page===0&&validRecord(page)&&!page.grade&&
    page.hash===(doc?.hash||sheet?.inkPaper?.hash||sheet?.hash)&&page.count===refs.length);
  const key=blindDraftKey(id);
  let previous;
  const guard=(meta,read,done)=>{
    read(meta.get(removedInkKey(id,page.hash)),gone=>ensure(!gone));
    read(meta.get(keyOf(page)),exists=>ensure(same(page,exists)));
    read(meta.get(key),value=>{active();done(value)});
  };
  const archive=await transaction(['meta'],'readonly',({meta},read,finish)=>{
    guard(meta,read,value=>{previous=value});
    read(meta.get('archive'),finish);
  });
  const identity=roundOwner(archive,page);
  const kind=doc?'paper':'sheet';
  ensure(identity?.[kind]===owner.id);
  const live=doc?archive.sessions.find(a=>a.id===id):archive.worksheets.find(w=>w.id===sheet.id).attempts.find(a=>a.id===id);
  const revision=(doc?live?.grading:live)?.revision||'';
  ensure(live&&!(doc?live.grading:live)?.confirmed&&revision===((doc?attempt.grading:attempt)?.revision||''));
  const rows=await sheetReadings(archive,{refs},{signal,bulkCards:true});
  const docs=[...new Map(rows.map(r=>[r.doc.subject,r.doc])).values()];
  const proof=s=>JSON.stringify(docs.map(d=>sourceStamp(s,d)));
  const stamp=proof(archive);
  const exposure=board.answers({count:refs.length,marks}).answerExposure||{};
  const labels=new Map();
  const keys={};
  ensure(rows.length===refs.length);
  const items=rows.map((row,i)=>{
    const n=i+1,ref=refs[i],serial=serials?.[i]??n;
    ensure(ref.doc===row.doc.id&&row.number===ref.number&&!row.doc.deleted&&
      (!sheet||same(sheet.refs[serial-1],ref))&&(!doc||row.doc.hash===doc.hash));
    const printed=sheet&&readingPosition(sheet,serial);
    if(sheet?.numbering&&!sheet.batchSize&&printed.subject)ensure(printed.subject===row.doc.subject);
    labels.set(serial,printed?.subject?printed.label:row.doc.subject+' '+serial+'번');
    keys[n]=[...new Set(practiceAnswer(row))].sort((a,b)=>a-b);
    return {serial,doc:ref.doc,sourceHash:row.doc.hash,form:row.doc.form||'',number:ref.number,
      occurrence:ref.occurrence||1,subject:row.doc.subject,size:sizes[n],exposed:!!exposure[n],
      assisted:!!page.pace?.items?.[n]?.assisted};
  });
  const evidence=await digestBytes(bytes([stamp,identity,keys]));
  active();
  const snapshot=picks=>({kind,owner:owner.id,attempt:id,subject:doc?.subject||attempt.gradedSubject||'전체',
    hash:page.hash,pageRevision:page.revision,evidence,gradeRevision:revision,graded:false,settled:true,
    rows:items.map((r,i)=>({...r,choice:picks[i+1]?.choice||0,doubt:!!picks[i+1]?.doubt}))});
  const original=snapshot(page.marks);
  const ended={at:Date.now(),elapsedMs:(page.pace?.seconds||0)*1000};
  const start=existing=>beginBlind(snapshot(marks),original,ended,existing);
  let current=start();
  if(!current)throw Error('답을 보지 않은 △ 문항이나 빈칸이 없어요. 기존 채점을 이용해 주세요.');
  if(!prepareBlindGrade(current,current.revision,original,keys).grade.ready)
    throw Error('정답 확인이 필요한 문항이 있어요. 시험지에서 채점해 주세요.');
  let needsReset=false;
  if(previous){
    try{current=start(previous)}catch{needsReset=true}
  }
  let busy=false,finished=false;
  async function exclusive(work){
    active();ensure(!busy&&!finished);busy=true;
    try{return await work()}finally{busy=false}
  }
  const save=async next=>{
    await transaction(['meta'],'readwrite',({meta},read)=>guard(meta,read,value=>{
      ensure(same(previous,value));
      meta.put(next,key);
    }));
    previous=current=next;
  };
  return {
    needsReset,rows,signal,label:serial=>labels.get(serial),
    front:()=>blindFront(current),
    restart:()=>exclusive(async()=>{ensure(needsReset);await save(start());needsReset=false}),
    pick:(n,pick)=>exclusive(async()=>{
      ensure(!needsReset&&Number.isInteger(pick));
      await save(editBlind(current,current.revision,n,pick));
    }),
    submit:()=>exclusive(async()=>{
      ensure(!needsReset);
      const {comparisons,grade}=prepareBlindGrade(current,current.revision,snapshot(marks),keys);
      ensure(grade.ready);
      const blind={
        attach(s,saved,actualKeys){
          active();
          ensure(same(keys,actualKeys)&&proof(s)===stamp&&same(identity,roundOwner(s,page)));
          if(comparisons.length)saved.blindReview={v:1,grade:saved.revision,rows:comparisons};
        },
        consume(meta,read){
          // The same transaction's page writer clears the local draft.
          read(meta.get(key),value=>ensure(same(previous,value)));
        }
      };
      const answers=original.rows.map(r=>r.choice);
      const result=await board.grade({answers,minutes,blind});
      ensure(Array.isArray(result.wrong));
      finished=true;
      return {comparisons,total:answers.length,wrong:result.wrong.length};
    })
  };
}
