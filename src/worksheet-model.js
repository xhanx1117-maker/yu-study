import {covers,validScope,blankSubject,pairSubjects} from './subject-grading.js';
import {validAnnotations,visibleAnnotations,sameAnnotations} from './mark-details.js';
import {validQueue} from './grading-queue.js';
import {validNumbering,validMinutes} from './session-format.js';
import {record} from './model.js';
import {versioned} from './replica.js';
import {validDay} from './study-events.js';
import {blankPositions,ordinaryBlank,validWrongChoice,worksheetChoiceCount} from './analysis-policy.js';

const digest=/^[a-f0-9]{64}$/;
const invalid=()=>{throw Error('저장한 문제지의 문항 번호와 원본 연결을 확인하세요.')};
const inRange=(n,max)=>Number.isInteger(n)&&n>0&&n<=max;
// Before the search origin was stored, these were the two titles assigned
// by library-search-print. No conversion or rewrite of old worksheets.
export function isSearchWorksheet(sheet){
  if(sheet.training||sheet.daily||sheet.numbering||sheet.planId)return false;
  return sheet.fromSearch===true||sheet.title==='검색 선택 문항'||sheet.title.startsWith('문항 검색 · ');
}
function validMarks(wrong,uncertain,total){
  const valid=list=>Array.isArray(list)&&list.every(n=>inRange(n,total));
  return valid(wrong)&&valid(uncertain)&&new Set([...wrong,...uncertain]).size===wrong.length+uncertain.length;
}
// A source can occur at multiple serials. Only count a confident re-test
// when none of its appearances is marked for another look.
export function worksheetDoubts(sheet,attempt){
  return new Set((attempt.uncertain||[]).map(n=>sheet.refs[n-1]).map(r=>r.doc+'#'+r.number));
}
const refsKey=refs=>JSON.stringify(refs.map(r=>[r.doc,r.number,r.occurrence||'',r.wrongSession||'',r.wrongDay||'']));

import {validLayout} from './workbook-map.js';
import {validTopicPicks} from './ink-records.js';

function validBoard(sheet,a){
  if(a.board!==undefined&&typeof a.board!=='boolean')return false;
  if(a.boardMinutes!==undefined&&!inRange(a.boardMinutes,999))return false;
  if(!a.boardPicks)return a.boardPicks===undefined;
  if(!a.board||!a.confirmed||!sheet.inkPaper||typeof a.boardPicks!=='object'||Array.isArray(a.boardPicks))return false;
  const {sizes}=sheet.inkPaper.layout;
  let seen=0;
  for(const [i,size] of sizes.entries()){
    const n=i+1;
    if(!covers(sheet,a,n))continue;
    const m=a.boardPicks[n];
    if(!m||typeof m.doubt!=='boolean'||m.blue!==undefined&&typeof m.blue!=='boolean'||
       (m.omitted===true?m.choice!==0:!inRange(m.choice,size))||!Array.isArray(m.keys)||!m.keys.length||
       m.keys.length>size||new Set(m.keys).size!==m.keys.length||!m.keys.every(k=>inRange(k,size))||
       a.wrong.includes(n)===m.keys.includes(m.choice))return false;
    seen++;
  }
  return seen===Object.keys(a.boardPicks).length;
}

export function checkWorksheets(sheets,docs) {
  if(!Array.isArray(sheets))invalid();
  const ids=new Set();
  for(const sheet of sheets){
    if(!sheet||!digest.test(sheet.hash)||!digest.test(sheet.id)||ids.has(sheet.id)||
      typeof sheet.title!=='string'||!sheet.title||!Array.isArray(sheet.refs)||!sheet.refs.length||
      !validNumbering(sheet.numbering,sheet.refs.length)||!Array.isArray(sheet.attempts)||!Number.isFinite(Date.parse(sheet.created)))invalid();
    if(sheet.training!==undefined&&(!['국어','영어','행정법','행정학'].includes(sheet.training)||sheet.daily||sheet.numbering||sheet.planId))invalid();
    if(sheet.inkPaper!==undefined&&(!digest.test(sheet.inkPaper?.hash)||!validLayout(sheet.inkPaper.layout,sheet.refs.length)||
       (sheet.inkPaper.hash!==sheet.hash&&!sheet.topicPractice)))invalid();
    if(!validQueue(sheet.queue)||!validTopicPicks(sheet))invalid();
    ids.add(sheet.id);
    const keys=new Map(),attempts=new Set();
    for(const r of sheet.refs){
      if(!r||!inRange(r.number,docs.get(r.doc)?.count)||sheet.training&&docs.get(r.doc)?.subject!==sheet.training)invalid();
      if(r.occurrence!==undefined&&(typeof r.occurrence!=='string'||!r.occurrence||
        (r.wrongDay&&!validDay(r.wrongDay))||(r.wrongSession!==undefined&&typeof r.wrongSession!=='string')))invalid();
      const k=JSON.stringify([r.doc,r.number]),occurrence=r.occurrence||'';
      if(!keys.has(k))keys.set(k,new Set());
      const prior=keys.get(k);
      if(prior.has(occurrence)||prior.has('')||(!occurrence&&prior.size))invalid();
      prior.add(occurrence);
    }
    for(const a of sheet.attempts){
      if(!a||typeof a.id!=='string'||attempts.has(a.id)||!a.revision||typeof a.confirmed!=='boolean'||
        a.confirmedAt!==undefined&&(typeof a.confirmedAt!=='string'||!Number.isFinite(Date.parse(a.confirmedAt)))||
        !validAnnotations(a.details,sheet.refs.length)||!validMinutes(sheet.numbering,a.minutes,sheet.training)||!validMarks(a.wrong,a.uncertain===undefined?[]:a.uncertain,sheet.refs.length))invalid();
      if(!validScope(sheet,a)||!validBoard(sheet,a))invalid();
      attempts.add(a.id);
    }
  }
}

// A partial edit of a submitted round keeps its original confirmation date.
// Only carry forward positions that were already valid before the edit.
function savedBlanks(sheet,a){
  return blankPositions(sheet,(a?.keyOnlyBlanks||a?.omissionEdits)&&a.confirmedAt&&!a.confirmed?{...a,confirmed:true}:a);
}
function keyOnlyProof(sheet,proof,positions){
  if(!positions.size||!Array.isArray(proof?.rows))return;
  const rows=proof.rows.filter(r=>positions.has(r?.n)&&sheet.topicPicks?.rows?.[r.n-1]?.manual===true);
  if(rows.length)return {...proof,rows};
}

export function mergeWorksheets(existing,incoming,docs,choices){
  const byId=new Map(existing.map(w=>[w.id,w]));
  for(const source of incoming){
    const refs=source.refs.map(r=>({...r,doc:docs.get(r.doc)||r.doc})),sheet=byId.get(source.id);
    // A restored document can receive another local ID. Remap only witnesses
    // that already matched the incoming sheet, before version selection.
    const attempts=refs.some((r,i)=>r.doc!==source.refs[i].doc)?source.attempts.map(a=>{
      if(!a.keyOnlyBlanks)return a;
      const {keyOnlyBlanks,...rest}=a;
      if(a.board||a.boardPicks)return rest;
      const proof=keyOnlyProof(source,keyOnlyBlanks,savedBlanks(source,a));
      if(!proof)return rest;
      const rows=proof.rows.map(r=>({...r,doc:refs[r.n-1].doc}));
      return {...rest,keyOnlyBlanks:{...proof,rows}};
    }):source.attempts;
    if(!sheet){byId.set(source.id,{...source,refs,attempts});continue}
    if(sheet.hash!==source.hash||sheet.numbering!==source.numbering||sheet.training!==source.training||refsKey(sheet.refs)!==refsKey(refs))invalid();
    if(source.inkPaper){
      if(sheet.inkPaper&&sheet.inkPaper.hash!==source.inkPaper.hash)invalid();
      sheet.inkPaper??=source.inkPaper;
    }
    if(source.queue)sheet.queue=versioned(sheet.queue,source.queue,'채점 대기 '+sheet.title,choices);
    const tries=new Map(sheet.attempts.map(a=>[a.id,a]));
    for(const attempt of attempts){
      const prior=tries.get(attempt.id);
      tries.set(attempt.id,versioned(prior,attempt,'맞춤 문제지 채점 '+sheet.title,choices));
    }
    sheet.attempts=[...tries.values()];
    if(sheet.topicPicks&&tries.get(sheet.topicPicks.attempt)?.board)delete sheet.topicPicks;
  }
  return [...byId.values()];
}

export function keepWorksheet(s,item){
  const sheets=s.worksheets??=[];
  const old=sheets.find(w=>w.id===item.id);
  if(old)return old;
  checkWorksheets([item],new Map(s.documents.filter(d=>!d.deleted).map(d=>[d.id,d])));
  sheets.push(item);return item;
}

export function releaseBlankSubject(s,id,attemptId,revision,subject){
  const sheet=s.worksheets?.find(w=>w.id===id);
  const a=sheet?.attempts.find(v=>v.id===attemptId);
  if(!a||a.revision!==revision||!subject||blankSubject(sheet,a)!==subject)invalid();
  a.gradedSubject=pairSubjects.find(name=>name!==subject);
  a.parents=[...new Set([...(a.parents||[]),a.revision])];
  a.revision=crypto.randomUUID();
  const retained=new Set(sheet.refs.filter((r,i)=>covers(sheet,a,i+1)).map(r=>r.doc+'#'+r.number));
  s.reviews=s.reviews.filter(r=>r.worksheetAttempt!==attemptId||retained.has(r.q));
}

// A serial enters this sparse map only on a new edit to an original zero.
// Zero records a withdrawal. Null keeps an ambiguous selection readable
// without letting a later layout retroactively establish a mistake.
function editedBlanks(sheet,old,wrong,annotations){
  let edits=old?.omissionEdits;
  if(!annotations)return edits;
  const prior=new Set(old?.wrong);
  for(const [key,{choice}] of Object.entries(annotations)){
    const n=+key,before=old?.details?.[n]?.choice??0;
    if(before===choice)continue;
    const limit=choice>=5&&worksheetChoiceCount(sheet,old,n);
    if(limit&&choice>limit)
      throw Error('이 문항의 선택지 수를 확인하세요.');
    if(!old?.confirmedAt||!prior.has(n)||!wrong.has(n)||!ordinaryBlank(sheet,old,n)||
       before!==0&&edits?.[n]===undefined)continue;
    if(edits===old.omissionEdits)edits={...edits};
    edits[n]=!choice||validWrongChoice(sheet,old,n,choice)?choice:null;
  }
  return edits;
}

// A correction must not bypass deletion by assigning another event instance.
// Match both the worksheet source session and the original question. A live
// restored occurrence takes precedence, and another round has another ID.
function deletedErrors(s,tracked){
  const removed=new Map();
  function add(id,q){
    if(!tracked.has(q))return;
    if(!removed.has(id))removed.set(id,new Set());
    removed.get(id).add(q);
  }
  for(const b of s.removedMistakes||[])for(const e of b.events)add(e.id,e.q);
  const keys=new Set(s.purgedAttempts);
  for(const [key,v] of Object.entries(s.mistakeChanges||{}))if(v.state==='trash'||v.state==='purged')keys.add(key);
  for(const key of keys){
    try{
      const [id,q]=JSON.parse(key);
      if(typeof id==='string'&&typeof q==='string')add(id,q);
    }catch{/* Unrecognized legacy key. */}
  }
  return removed;
}

export function markWorksheet(s,id,attemptId,expected,wrong,finish,uncertain,minutes,annotations,gradedSubject,boardPicks,submittedBlanks){
  const sheet=s.worksheets?.find(w=>w.id===id);if(!sheet)invalid();
  const old=sheet.attempts.find(a=>a.id===attemptId);
  if((old?.revision||'')!==expected)throw Error('다른 창에서 이 문제지의 채점 기록이 바뀌었습니다. 다시 여세요.');
  uncertain??=(old?.uncertain||[]).filter(n=>!wrong.includes(n));
  if(minutes===undefined)minutes=old?.minutes;
  if(!validMinutes(sheet.numbering,minutes,sheet.training)||!validMarks(wrong,uncertain,sheet.refs.length))invalid();
  const chosen=new Set(wrong),doubt=new Set(uncertain);
  if(!validAnnotations(annotations,sheet.refs.length))throw Error('문항별 원인과 선지를 확인하세요.');
  const details=visibleAnnotations(annotations??old?.details,chosen,doubt);
  // A sparse reason-only patch for a sibling is not an explicit clear.
  if(old?.omissionEdits&&annotations)for(const n of Object.keys(old.omissionEdits)){
    if(chosen.has(+n)&&!Object.hasOwn(annotations,n)&&old.details?.[n]&&ordinaryBlank(sheet,old,+n))
      details[n]={...old.details[n]};
  }
  gradedSubject??=old?.gradedSubject;
  const scope={gradedSubject,wrong,uncertain,minutes,details};
  if((old&&old.gradedSubject!==gradedSubject)||!validScope(sheet,scope))invalid();
  const omissionEdits=boardPicks?undefined:editedBlanks(sheet,old,chosen,annotations);
  const previous=old?.wrong||[],priorDoubt=old?.uncertain||[];
  const sameWrong=previous.length===chosen.size&&previous.every(n=>chosen.has(n));
  const confirmed=Boolean(finish||old?.confirmed&&sameWrong);
  const sameGrade=old&&sameWrong&&old.confirmed===confirmed&&priorDoubt.length===doubt.size&&priorDoubt.every(n=>doubt.has(n));
  // Retain unaffected blanks when editing a completed sheet, including an
  // intermediate "save marks" step. Never infer proof from an older snapshot.
  const priorBlanks=savedBlanks(sheet,old);
  const priorProof=old?.board||old?.boardPicks?undefined:keyOnlyProof(sheet,old?.keyOnlyBlanks,priorBlanks);
  const proof=old?priorProof:finish?submittedBlanks:undefined;
  const blanks=blankPositions(sheet,{...scope,id:attemptId,confirmed:confirmed||!!priorProof||!!omissionEdits,boardPicks,keyOnlyBlanks:proof,omissionEdits});
  const keyOnlyBlanks=boardPicks?undefined:keyOnlyProof(sheet,proof,blanks);
  const corrected=priorProof?.rows.some(r=>!blanks.has(r.n));
  const changed=new Set(),changedDocs=new Set(),tracked=new Set();
  for(const key of Object.keys(omissionEdits||{})){
    const n=+key,r=sheet.refs[n-1];
    if(!r||!ordinaryBlank(sheet,old,n))continue;
    const q=r.doc+'#'+r.number;
    tracked.add(q);
    if(old.omissionEdits?.[n]!==omissionEdits[n]&&priorBlanks.has(n)!==blanks.has(n)){
      changed.add(q);changedDocs.add(r.doc);
    }
  }
  const time=new Date().toISOString(),docs=new Map(s.documents.map(d=>[d.id,d])),groups=new Map();
  sheet.refs.forEach((r,i)=>{
    if(!covers(sheet,scope,i+1))return;
    const d=docs.get(r.doc);if(!d||d.deleted||!inRange(r.number,d.count))throw Error('원본 시험지를 복구한 뒤 다시 채점하세요.');
    if(!groups.has(d.id))groups.set(d.id,[]);
    if(chosen.has(i+1)&&!blanks.has(i+1))groups.get(d.id).push(r.number);
  });
  if(sameGrade&&!corrected&&!changed.size){
    const before=old.minutes||{},after=minutes||{};
    if(!sameAnnotations(old.details||{},details)||Object.keys(before).length!==Object.keys(after).length||Object.keys(after).some(k=>after[k]!==before[k])){
      // A timing correction must not recreate deleted errors or shift the study day.
      if(minutes||old.minutes)old.minutes={...after};
      if(old.details||Object.keys(details).length)old.details=details;
      if(omissionEdits)old.omissionEdits=omissionEdits;
      old.parents=[...new Set([...(old.parents||[]),old.revision])];
      old.revision=crypto.randomUUID();
    }
    return old;
  }
  // Editing a result is not another study session. Keep the first confirmation
  // as its position in the timeline, even when a later edit returns it to draft.
  const confirmedAt=old?.confirmedAt||(old?.confirmed&&old.updated)||(confirmed?time:undefined);
  const sessionMap=new Map(s.sessions.map(a=>[a.id,a]));
  const priorWrong=new Set(previous.filter(n=>!priorBlanks.has(n)).map(n=>sheet.refs[n-1]).map(r=>r.doc+'#'+r.number));
  const active=new Set();
  if(priorWrong.size||tracked.size)for(const e of s.events)if(priorWrong.has(e.q)||tracked.has(e.q))active.add(e.session+'#'+e.number);
  const removed=tracked.size?deletedErrors(s,tracked):null,blocked=new Set();
  const only=sameGrade&&!corrected?changed:null;
  // A historical correction must not demote a status chosen after the exam.
  const statuses=changed.size?s.questions.filter(q=>changed.has(q.id)&&q.status).map(q=>[q,q.status]):[];
  for(const [doc,numbers] of groups){
    if(only&&!changedDocs.has(doc))continue;
    const session=attemptId+'/source-'+sheet.refs.findIndex(r=>r.doc===doc);
    if(!sessionMap.has(session))s.sessions.push({id:session,doc,date:time,kind:'worksheet',worksheetId:id});
    else if(sessionMap.get(session).worksheetId!==id||tracked.size&&sessionMap.get(session).doc!==doc)invalid();
    // A past score survives notebook removal. Editing a different mark
    // must not restore the removed occurrence from the trash.
    const grades=numbers.filter(n=>{
      const q=doc+'#'+n,key=session+'#'+n;
      if(only&&!only.has(q))return false;
      if(active.has(key))return true;
      if(tracked.has(q)&&removed?.get(key)?.has(q))blocked.add(q);
      return !priorWrong.has(q)&&!blocked.has(q);
    });
    if(only)for(const e of s.events)if(e.session===session&&!only.has(e.q))grades.push(e.number);
    record(s,docs.get(doc),session,grades,confirmedAt);
  }
  for(const [q,status] of statuses)q.status=status;
  const value={id:attemptId,...(gradedSubject?{gradedSubject}:{}),created:old?.created||time,updated:time,confirmed,wrong:[...chosen].sort((a,b)=>a-b),
    ...(omissionEdits?{omissionEdits}:{}),
    ...(keyOnlyBlanks?{keyOnlyBlanks}:{}),
    ...(Object.keys(details).length||old?.details?{details}:{}),...(confirmedAt?{confirmedAt}:{}),...(minutes?{minutes:{...minutes}}:{}),
    ...(doubt.size||old?.uncertain?{uncertain:[...doubt].sort((a,b)=>a-b)}:{}),
    revision:crypto.randomUUID(),parents:old?[...new Set([...(old.parents||[]),old.revision])]:[]};
  const previousReviews=new Map(s.reviews.filter(r=>r.worksheetAttempt===attemptId).map(r=>[r.q,r]));
  s.reviews=s.reviews.filter(r=>r.worksheetAttempt!==attemptId||only&&!only.has(r.q));
  const known=new Set(s.questions.map(q=>q.id));
  // The sheet keeps each marked print position; one grading session records a source question once.
  const positions=new Map(),unresolved=worksheetDoubts(sheet,value);
  sheet.refs.forEach((r,i)=>{
    if(!covers(sheet,scope,i+1)||blanks.has(i+1))return;
    const q=r.doc+'#'+r.number;
    if(only&&!only.has(q))return;
    if(!positions.has(q)||chosen.has(i+1))positions.set(q,i+1);
  });
  for(const [q,position] of positions){
    const outcome=chosen.has(position)?'오답':confirmed&&!unresolved.has(q)?'정답':'';
    if(!outcome||!known.has(q))continue;
    const prior=previousReviews.get(q);
    if(blocked.has(q)){
      if(prior?.outcome===outcome)s.reviews.push(prior);
      continue;
    }
    const reviewId=attemptId+'/q'+position;
    s.reviews.push(prior?.outcome===outcome&&prior.id===reviewId?prior:{id:reviewId,q,date:confirmedAt||time,outcome,worksheetAttempt:attemptId});
  }
  if(old){
    // Manual corrections made on a different client supersede the frozen
    // auto-grading snapshot. Keep the ink in its original round.
    delete old.boardPicks;
    delete old.keyOnlyBlanks;
    Object.assign(old,value);
  }else sheet.attempts.push(value);
  return value;
}
