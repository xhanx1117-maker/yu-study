import {confidenceRows} from './answer-review.js';
import {analysisArchive,policyKey} from './analysis-policy.js';
import {studyDay} from './study-events.js';
import {pointProgress} from './training-evidence.js';
import {covers} from './subject-grading.js';

const source=(doc,n)=>JSON.stringify([doc.id,doc.subject,doc.hash,String(doc.form||''),n]);
const stableTime=t=>typeof t==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(t)&&!!studyDay(t);
const keysOf=keys=>JSON.stringify([...keys].sort());
const identity=({doc,sheet,attempt})=>policyKey(attempt.id,!!sheet);
const result=({doc,attempt})=>doc?attempt.grading:attempt;
const timeOf=input=>input.doc?input.attempt.solvedAt:input.attempt.confirmedAt;

// Read only committed page zero. Regraded, manual, assisted, excluded, legacy
// or ambiguous copies must never produce a later-day success badge.
export function observations(input,docs){
  const {record,attempt,sheet,doc}=input;
  const t=record?.practiceTrace,first=record?.firstPicks,time=timeOf(input);
  if(!stableTime(time)||t?.v!==1||t.grade!==record.grade||first?.tracked!==true||first.v!==1||
     first.owner!==(doc||sheet).id||first.subject!==(doc?.subject||attempt.gradedSubject||''))return [];
  const serials=sheet?sheet.refs.flatMap((_,i)=>covers(sheet,attempt,i+1)?[i+1]:[]):[];
  const copies=new Map();
  if(sheet)for(const serial of serials){
    const r=sheet.refs[serial-1],d=docs.get(r.doc);
    if(!d)continue;
    const id=source(d,r.number);
    copies.set(id,(copies.get(id)||0)+1);
  }
  const rows=[];
  const doubts=new Set((input.archive?.answerReflections||[]).filter(r=>r.reason).map(r=>r.id));
  for(const row of confidenceRows(input)){
    const d=docs.get(row.doc),n=doc?row.serial:serials.indexOf(row.serial)+1;
    const key=d&&source(d,row.number),pick=first.first?.[n];
    if(!key||sheet&&copies.get(key)!==1||!Number.isInteger(pick)||pick<1||pick>5||
       JSON.stringify(t.sources?.[n])!==key)continue;
    rows.push({id:row.id,subject:d.subject,source:key,edition:d.hash,keyRevision:keysOf(row.keys),
      attempt:identity(input),time,correct:!row.wrong,doubt:row.doubt||doubts.has(row.id),verified:true,firstFinal:true,
      original:true,conflict:false,manual:false,help:false,exposedBeforeAnswer:false,omitted:false});
  }
  return rows;
}

export function daySummary(current,history){
  const out=new Map();
  for(const row of current){
    if(row.correct&&!row.doubt)continue;
    const at=studyDay(row.time),matches=history.filter(r=>r.source===row.source&&r.attempt!==row.attempt);
    if(matches.some(r=>r.keyRevision!==row.keyRevision))continue;
    const earlier=matches.filter(r=>studyDay(r.time)<at).sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));
    const repeated=earlier.some(r=>r.correct===false);
    // A doubtful correct answer needs a clean later recall too, but never
    // turn it into an incorrect answer in the official score.
    const progress=row.correct?null:pointProgress(row,matches);
    const laterMiss=matches.some(r=>studyDay(r.time)>at&&!r.correct);
    const later=matches.filter(r=>studyDay(r.time)>at);
    const last=lexicalLast(later.map(r=>studyDay(r.time)));
    const clean=last&&later.filter(r=>studyDay(r.time)===last).every(r=>r.correct&&!r.doubt);
    if(clean&&(row.correct||progress?.stage==='recovered'))out.set(row.id,'recovered');
    else if(laterMiss||repeated)out.set(row.id,'repeat');
  }
  return out;
}

function lexicalLast(days){
  return days.reduce((a,b)=>a>b?a:b,'');
}

export async function practiceHistory(input,read,active=()=>true){
  const archive=analysisArchive(input.archive),docs=new Map(archive.documents.filter(d=>!d.deleted).map(d=>[d.id,d]));
  const current=observations({...input,archive},docs);
  const wanted=new Map();
  for(const r of current)if(!r.correct||r.doubt){
    const [id,,,,n]=JSON.parse(r.source);
    if(!wanted.has(id))wanted.set(id,new Set());
    wanted.get(id).add(n);
  }
  if(!wanted.size)return new Map();
  const candidates=[];
  const skip=new Set((archive.studyModes||[]).filter(m=>['off','practice'].includes(m.mode)).map(m=>m.id));
  if(skip.has(identity(input)))return new Map();
  function consider(other){
    if(!result(other)?.confirmed||identity(other)===identity(input)||skip.has(identity(other)))return;
    candidates.push(other);
  }
  for(const attempt of archive.sessions){
    if(attempt.kind!=='worksheet'&&wanted.has(attempt.doc)&&docs.has(attempt.doc))consider({doc:docs.get(attempt.doc),attempt});
  }
  for(const sheet of archive.worksheets||[]){
    if(sheet.refs.some(r=>wanted.get(r.doc)?.has(r.number)))
      for(const attempt of sheet.attempts)if(attempt.board)consider({sheet,attempt});
  }
  // Do not scan an unbounded library on opening the result, or interpret a
  // partial scan as a complete chronology.
  if(candidates.length>64)return new Map();
  const history=[];
  for(let i=0;i<candidates.length;i+=6){
    if(!active())return new Map();
    const block=await Promise.all(candidates.slice(i,i+6).map(async other=>{
      const record=await read(other);
      return observations({...other,record,archive},docs);
    }));
    for(const rows of block)history.push(...rows);
  }
  return daySummary(current,history);
}
