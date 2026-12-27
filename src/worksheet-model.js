import {covers,validScope,blankSubject,pairSubjects} from './subject-grading.js';
import {validAnnotations,visibleAnnotations,sameAnnotations} from './mark-details.js';
import {validQueue} from './grading-queue.js';
import {validNumbering,validMinutes} from './session-format.js';
import {record} from './model.js';
import {versioned} from './replica.js';
import {validDay} from './study-events.js';
import {blankPositions} from './analysis-policy.js';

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

export function mergeWorksheets(existing,incoming,docs,choices){
  const byId=new Map(existing.map(w=>[w.id,w]));
  for(const source of incoming){
    const refs=source.refs.map(r=>({...r,doc:docs.get(r.doc)||r.doc})),sheet=byId.get(source.id);
    if(!sheet){byId.set(source.id,{...source,refs});continue}
    if(sheet.hash!==source.hash||sheet.numbering!==source.numbering||sheet.training!==source.training||refsKey(sheet.refs)!==refsKey(refs))invalid();
    if(source.inkPaper){
      if(sheet.inkPaper&&sheet.inkPaper.hash!==source.inkPaper.hash)invalid();
      sheet.inkPaper??=source.inkPaper;
    }
    if(source.queue)sheet.queue=versioned(sheet.queue,source.queue,'채점 대기 '+sheet.title,choices);
    const tries=new Map(sheet.attempts.map(a=>[a.id,a]));
    for(const attempt of source.attempts){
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
export function markWorksheet(s,id,attemptId,expected,wrong,finish,uncertain,minutes,annotations,gradedSubject,boardPicks){
  const sheet=s.worksheets?.find(w=>w.id===id);if(!sheet)invalid();
  const old=sheet.attempts.find(a=>a.id===attemptId);
  if((old?.revision||'')!==expected)throw Error('다른 창에서 이 문제지의 채점 기록이 바뀌었습니다. 다시 여세요.');
  uncertain??=(old?.uncertain||[]).filter(n=>!wrong.includes(n));
  if(minutes===undefined)minutes=old?.minutes;
  if(!validMinutes(sheet.numbering,minutes,sheet.training)||!validMarks(wrong,uncertain,sheet.refs.length))invalid();
  const chosen=new Set(wrong),doubt=new Set(uncertain);
  if(!validAnnotations(annotations,sheet.refs.length))throw Error('문항별 원인과 선지를 확인하세요.');
  const details=visibleAnnotations(annotations??old?.details,chosen,doubt);
  gradedSubject??=old?.gradedSubject;
  const scope={gradedSubject,wrong,uncertain,minutes,details};
  if((old&&old.gradedSubject!==gradedSubject)||!validScope(sheet,scope))invalid();
  const blanks=blankPositions(sheet,{...scope,id:attemptId,confirmed:finish,boardPicks});
  const time=new Date().toISOString(),docs=new Map(s.documents.map(d=>[d.id,d])),groups=new Map();
  sheet.refs.forEach((r,i)=>{
    if(!covers(sheet,scope,i+1))return;
    const d=docs.get(r.doc);if(!d||d.deleted||!inRange(r.number,d.count))throw Error('원본 시험지를 복구한 뒤 다시 채점하세요.');
    if(!groups.has(d.id))groups.set(d.id,[]);
    if(chosen.has(i+1)&&!blanks.has(i+1))groups.get(d.id).push(r.number);
  });
  const previous=old?.wrong||[],priorDoubt=old?.uncertain||[];
  const sameWrong=previous.length===chosen.size&&previous.every(n=>chosen.has(n));
  const confirmed=Boolean(finish||old?.confirmed&&sameWrong);
  if(old&&sameWrong&&old.confirmed===confirmed&&priorDoubt.length===doubt.size&&priorDoubt.every(n=>doubt.has(n))){
    const before=old.minutes||{},after=minutes||{};
    if(!sameAnnotations(old.details||{},details)||Object.keys(before).length!==Object.keys(after).length||Object.keys(after).some(k=>after[k]!==before[k])){
      // A timing correction must not recreate deleted errors or shift the study day.
      if(minutes||old.minutes)old.minutes={...after};
      if(old.details||Object.keys(details).length)old.details=details;
      old.parents=[...new Set([...(old.parents||[]),old.revision])];
      old.revision=crypto.randomUUID();
    }
    return old;
  }
  // Editing a result is not another study session. Keep the first confirmation
  // as its position in the timeline, even when a later edit returns it to draft.
  const confirmedAt=old?.confirmedAt||(old?.confirmed&&old.updated)||(confirmed?time:undefined);
  const sessionMap=new Map(s.sessions.map(a=>[a.id,a]));
  const priorBlanks=blankPositions(sheet,old);
  const priorWrong=new Set(previous.filter(n=>!priorBlanks.has(n)).map(n=>sheet.refs[n-1]).map(r=>r.doc+'#'+r.number));
  const active=priorWrong.size?new Set(s.events.filter(e=>priorWrong.has(e.q)).map(e=>e.session+'#'+e.number)):null;
  for(const [doc,numbers] of groups){
    const session=attemptId+'/source-'+sheet.refs.findIndex(r=>r.doc===doc);
    if(!sessionMap.has(session))s.sessions.push({id:session,doc,date:time,kind:'worksheet',worksheetId:id});
    else if(sessionMap.get(session).worksheetId!==id)invalid();
    // A past score survives notebook removal. Editing a different mark
    // must not restore the removed occurrence from the trash.
    const grades=active?numbers.filter(n=>!priorWrong.has(doc+'#'+n)||active.has(session+'#'+n)):numbers;
    record(s,docs.get(doc),session,grades,confirmedAt);
  }
  const value={id:attemptId,...(gradedSubject?{gradedSubject}:{}),created:old?.created||time,updated:time,confirmed,wrong:[...chosen].sort((a,b)=>a-b),
    ...(Object.keys(details).length||old?.details?{details}:{}),...(confirmedAt?{confirmedAt}:{}),...(minutes?{minutes:{...minutes}}:{}),
    ...(doubt.size||old?.uncertain?{uncertain:[...doubt].sort((a,b)=>a-b)}:{}),
    revision:crypto.randomUUID(),parents:old?[...new Set([...(old.parents||[]),old.revision])]:[]};
  const previousReviews=new Map(s.reviews.filter(r=>r.worksheetAttempt===attemptId).map(r=>[r.q,r]));
  s.reviews=s.reviews.filter(r=>r.worksheetAttempt!==attemptId);
  const known=new Set(s.questions.map(q=>q.id));
  // The sheet keeps each marked print position; one grading session records a source question once.
  const positions=new Map(),unresolved=worksheetDoubts(sheet,value);
  sheet.refs.forEach((r,i)=>{
    if(!covers(sheet,scope,i+1)||blanks.has(i+1))return;
    const q=r.doc+'#'+r.number;
    if(!positions.has(q)||chosen.has(i+1))positions.set(q,i+1);
  });
  for(const [q,position] of positions){
    const outcome=chosen.has(position)?'오답':confirmed&&!unresolved.has(q)?'정답':'';
    if(!outcome||!known.has(q))continue;
    const prior=previousReviews.get(q);
    const reviewId=attemptId+'/q'+position;
    s.reviews.push(prior?.outcome===outcome&&prior.id===reviewId?prior:{id:reviewId,q,date:confirmedAt||time,outcome,worksheetAttempt:attemptId});
  }
  if(old){
    // Manual corrections made on a different client supersede the frozen
    // auto-grading snapshot. Keep the ink in its original round.
    delete old.boardPicks;
    Object.assign(old,value);
  }else sheet.attempts.push(value);
  return value;
}
