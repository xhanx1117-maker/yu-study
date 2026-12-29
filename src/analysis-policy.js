import {gradeOf,identity} from './exam-identity.js';
import {versioned} from './replica.js';
import {studyDay} from './study-events.js';
import {covers} from './subject-grading.js';

export const studyModes=Object.freeze({normal:'기본 반영',advanced:'심화 훈련',practice:'단순 연습',off:'분석에서 제외'});
export const modeFactor=Object.freeze({normal:1,exam:1,advanced:.7,practice:.35,off:0});
// Read old timer tags without rewriting any existing archive or introducing a second study mode.
const effectiveMode=mode=>mode==='exam'?'normal':mode||'normal';
const token=v=>typeof v==='string'&&v.length>0&&v.length<=1024;
export const baseAttempt=id=>id?.replace(/\/source-\d+$/u,'');
export const policyKey=(id,sheet=false)=>(sheet?'sheet:':'paper:')+id;
export function validateStudyModes(rows){
  if(!Array.isArray(rows)||new Set(rows.map(r=>r?.id)).size!==rows.length||rows.some(r=>
    !r||!token(r.id)||!/^(paper|sheet):.+$/u.test(r.id)||!(r.mode==='exam'||Object.hasOwn(studyModes,r.mode))||
    !token(r.revision)||!Array.isArray(r.parents)||!r.parents.every(token)))throw Error('회차별 분석 설정을 확인하세요.');
}
export function mergeStudyModes(local=[],incoming=[],choices){
  const map=new Map(local.map(r=>[r.id,r]));
  for(const r of incoming)map.set(r.id,versioned(map.get(r.id),r,'회차별 분석 설정 · '+r.id,choices));
  return [...map.values()];
}
export function changeStudyModes(s,updates){
  const originals=new Set(s.sessions.filter(a=>a.kind!=='worksheet').map(a=>policyKey(a.id)));
  for(const w of s.worksheets||[])for(const a of w.attempts)originals.add(policyKey(a.id,true));
  const map=new Map((s.studyModes||[]).map(r=>[r.id,r]));
  for(const {id,mode,revision} of updates){
    const old=map.get(id);
    if(!originals.has(id)||!(mode==='exam'||Object.hasOwn(studyModes,mode))||old?.revision!==revision)
      throw Error('풀이 회차가 변경됐어요. 다시 열어 주세요.');
    if((old?.mode||'normal')===mode)continue;
    map.set(id,{id,mode,revision:crypto.randomUUID(),parents:old?[...old.parents,old.revision]:[]});
  }
  s.studyModes=[...map.values()];
}
export function studyRounds(s){
  const docs=new Map(s.documents.map(d=>[d.id,d])),modes=new Map((s.studyModes||[]).map(m=>[m.id,m]));
  const rows=[],counts=new Map(),events=new Map(s.events.map(e=>[e.session,e.date]));
  function add(id,a,title,subjects,number,date,score,clock){
    const m=modes.get(id);
    rows.push({id,title,subjects,number,day:studyDay(date),date,score,mode:effectiveMode(m?.mode),revision:m?.revision,clock});
  }
  for(const a of s.sessions){
    const d=docs.get(a.doc);
    if(!d||d.deleted||a.kind==='worksheet')continue;
    const number=1+(counts.get(d.id)||0);counts.set(d.id,number);
    if(!a.grading&&!a.solvedAt&&!events.has(a.id))continue;
    const g=a.grading;
    add(policyKey(a.id),a,d.title||d.filename||d.subject,[d.subject],number,a.solvedAt||g?.updated||events.get(a.id)||a.date,
      g?.confirmed?g.total-g.wrong.length+' / '+g.total:g?'부분 채점':'개별 기록',g?.pace);
  }
  for(const w of s.worksheets||[])for(const [i,a] of w.attempts.entries()){
    const subs=[...new Set(w.refs.map(r=>docs.get(r.doc)?.subject).filter(n=>n&&(!a.gradedSubject||a.gradedSubject===n)))];
    if(subs.length)add(policyKey(a.id,true),a,w.title||'맞춤 문제지',subs,i+1,a.confirmedAt||a.updated||a.created,
      (a.confirmed?'':'부분 채점 · ')+'오답 '+a.wrong.length+'개',a.pace);
  }
  return rows.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)||b.number-a.number);
}

// Views only. Keep raw grades, notebook entries and exposure history in the archive.
export const originalArchive=Symbol('original');
export function analysisArchive(s){
  if(s[originalArchive])return s;
  if(!s.studyModes?.some(m=>m.mode==='off'))return s;
  const off=new Set(s.studyModes.filter(m=>m.mode==='off').map(m=>m.id));
  const owners=new Map(),transitions=new Map();
  function remember(id,grade){
    for(const [q,status] of grade?.priorStatus||[]){
      if(!['숙지 완료','이해 완료','부분 이해'].includes(status))continue;
      if(!transitions.has(id))transitions.set(id,new Map());
      transitions.get(id).set(q,status);
    }
  }
  const sessions=(s.sessions||[]).filter(a=>{
    const id=a.kind==='worksheet'?policyKey(baseAttempt(a.id),true):policyKey(a.id);
    owners.set(a.id,id);
    if(!off.has(id))return true;
    remember(id,a.grading);
    return false;
  });
  const worksheets=(s.worksheets||[]).map(w=>({...w,attempts:(w.attempts||[]).filter(a=>{
    const id=policyKey(a.id,true);
    if(!off.has(id))return true;
    remember(id,a);
    return false;
  })}));
  const owner=id=>id&&(owners.get(id)||(/\/source-\d+$/u.test(id)?policyKey(baseAttempt(id),true):policyKey(id)));
  const prior=new Map(),hiddenAt=new Map();
  const events=(s.events||[]).filter(e=>{
    const id=owner(e.session);
    if(!off.has(id))return true;
    const status=transitions.get(id)?.get(e.q);
    const time=Date.parse(e.date);
    if(Number.isFinite(time)){
      hiddenAt.set(e.q,Math.max(hiddenAt.get(e.q)??-Infinity,time));
      if(status&&(!prior.has(e.q)||prior.get(e.q).time<time))prior.set(e.q,{status,time});
    }
    return false;
  });
  const reviews=(s.reviews||[]).filter(r=>!(r.worksheetAttempt&&off.has(policyKey(r.worksheetAttempt,true)))&&!off.has(owner(r.session)));
  // Paper grading may have no transition snapshot. Fall back only to an
  // explicit notebook status that is the last unambiguous visible action
  // before the excluded error. A tie, missing date or later review vetoes it.
  const latest=new Map();
  if(hiddenAt.size)for(const rows of [events,reviews])for(const r of rows){
    if(!hiddenAt.has(r.q))continue;
    const time=Date.parse(r.date),old=latest.get(r.q);
    if(!Number.isFinite(time)){latest.set(r.q,{time:Infinity});continue}
    if(old&&old.time>time)continue;
    const manual=rows===reviews&&!r.worksheetAttempt&&!r.session&&!r.outcome&&old?.time!==time;
    latest.set(r.q,{time,status:manual?r.status:undefined});
  }
  for(const [id,{time,status}] of latest){
    const snapshot=prior.get(id);
    if(snapshot&&snapshot.time>time)continue;
    if(time<hiddenAt.get(id)&&['숙지 완료','이해 완료','부분 이해'].includes(status))prior.set(id,{time,status});
    else prior.delete(id);
  }
  const questions=prior.size?s.questions?.map(q=>q.status==='복습 필요'&&prior.has(q.id)?
    {...q,status:prior.get(q.id).status}:q):s.questions;
  return {...s,[originalArchive]:s,sessions,events,reviews,worksheets,questions};
}
// Local imports and corrected practice editions may give the same PDF
// multiple document IDs. Only share the evidence key, never the grade ID.
// A combined PDF can represent distinct linked exams, so callers always
// give an official source or a canonical question group precedence.
export function localStudySource(){
  const owners=new Map();
  return (doc,fallback=doc.id)=>{
    if(!doc.subject||doc.generatedItem||!/^[a-f0-9]{64}$/.test(doc.hash))return fallback;
    const key=doc.subject+'|'+doc.hash;
    if(!owners.has(key))owners.set(key,fallback);
    return owners.get(key);
  };
}
export function gradeWeight(doc,paper){
  if(!doc)return 1;
  if(doc.practicePaper||doc.type==='모의고사'||doc.generatedItem)return .8;
  const d=doc.classificationLocked?doc:{...doc,exam:paper?.exam||doc.exam,grade:paper?.grade||doc.grade};
  const key=identity(d),grade=key.grade||gradeOf(d.title);
  if(/국회|군무원|소방|경찰/.test(key.exam))return .4;
  if(grade==='7급')return .5;
  if(key.exam==='서울시')return .9;
  return grade&&grade!=='9급' ? .4 : 1;
}

// Some restored rounds predate the empty-submit guard. No selection by
// itself is not proof of an omission on a hand-graded paper.
export function fullyOmitted(g,count){
  if(!g?.confirmed||!count||g.total!==count||g.wrong?.length!==count||
    !g.details||Object.keys(g.details).length!==count)return false;
  const wrong=new Set(g.wrong);
  for(let n=1;n<=count;n++){
    const mark=g.details[n];
    if(!wrong.has(n)||mark?.state!=='오답'||mark.choice!==0||mark.note!=='미응답'||mark.reason!=='')return false;
  }
  return true;
}

// Only analytics supplies the original count for legacy all-blank rounds.
// The live grading path still requires an actual selection for mixed sheets.
export function paperOmissions(g,count){
  if(count&&fullyOmitted(g,count))return new Set(g.wrong);
  if(!g?.confirmed||!g.wrong?.length||!g.details)return;
  const blanks=g.wrong.filter(n=>{
    const m=g.details[n];
    return m?.state==='오답'&&m.choice===0&&m.note==='미응답'&&!m.reason;
  });
  if(!blanks.length||blanks.length>=g.total||Object.keys(g.details).length!==g.total)return;
  const omitted=new Set(blanks);
  for(let n=1;n<=g.total;n++){
    const choice=g.details[n]?.choice;
    if(!omitted.has(n)&&(!Number.isInteger(choice)||choice<1||choice>5))return;
  }
  return omitted;
}

// On old topic sheets "manual" may mean a real hand-graded error. Only a
// positive witness from that submission can override it for a particular row.
function confirmedKeyPositions(w,a,rows){
  const proof=a.keyOnlyBlanks;
  if(!proof||!Array.isArray(rows)||!Array.isArray(w.refs)||a.board||a.boardPicks||a.gradedSubject||w.numbering||w.topicPractice!==true||
     (w.practiceOrigin&&w.practiceOrigin!=='theme')||!w.id||proof.sheet!==w.id||proof.attempt!==a.id||
     !w.practiceRunId||proof.run!==w.practiceRunId||!Array.isArray(proof.rows)||
     rows.length!==w.refs.length||proof.rows.length>rows.length)return;
  const positions=new Set(),seen=new Set();
  for(const row of proof.rows){
    const n=row?.n;
    if(!Number.isInteger(n)||n<1||n>rows.length||seen.has(n))return;
    seen.add(n);
    const m=rows[n-1],ref=w.refs[n-1],{keys,size}=row;
    if(m?.manual!==true||!ref?.doc||ref.doc!==row.doc||ref.number!==row.number||
       !Number.isInteger(row.number)||row.number<1||![4,5].includes(size)||
       !Array.isArray(keys)||!keys.length||keys.length>size||new Set(keys).size!==keys.length||
       !Array.isArray(m.keys)||m.keys.length!==keys.length||
       !keys.every((k,i)=>Number.isInteger(k)&&k>=1&&k<=size&&m.keys[i]===k))continue;
    positions.add(n);
  }
  return positions;
}

// Counts refer to the printed serial. A different submission, damaged
// evidence or a conflict must not take option 5 away from a legacy editor.
export function worksheetChoiceCount(w,a,n){
  const topic=token(a?.id)&&!a.board&&!a.boardPicks&&w.topicPractice===true&&token(w.practiceRunId)&&
    w.topicPicks?.attempt===a.id&&Array.isArray(w.topicPicks.rows)&&w.topicPicks.rows.length===w.refs.length?w.topicPicks:null;
  const row=topic?.rows?.[n-1],mark=a?.boardPicks?.[n]??row;
  const layout=w.inkPaper?.layout?.sizes,printed=topic?.sizes;
  let count;
  for(const sizes of [layout,printed]){
    if(sizes===undefined)continue;
    const size=sizes?.[n-1];
    if(!Array.isArray(sizes)||sizes.length!==w.refs.length||![4,5].includes(size)||count&&count!==size)return;
    count=size;
  }
  if(row?.manual&&a.keyOnlyBlanks&&confirmedKeyPositions(w,a,topic.rows)?.has(n)){
    const size=a.keyOnlyBlanks.rows.find(r=>r.n===n).size;
    if(count&&count!==size)return;
    count=size;
  }
  if(count===4&&(mark?.choice===5||Array.isArray(mark?.keys)&&mark.keys.includes(5)))return;
  return count;
}

// Only edits made against this original, ordinary zero can contribute to
// diagnosis. Never reconstruct an edit from an old annotation or a manual key.
export function ordinaryBlank(w,a,n){
  const picks=w.topicPicks;
  if(w.topicPractice!==true||!token(w.practiceRunId)||!token(a?.id)||a.board||a.boardPicks||a.gradedSubject||w.numbering||
     picks?.attempt!==a.id||!Array.isArray(picks.rows)||picks.rows.length!==w.refs.length)return false;
  const m=picks.rows[n-1];
  return m?.omitted===true&&m.choice===0&&(m.manual===undefined||m.manual===false);
}
export function validWrongChoice(w,a,n,choice){
  if(!Number.isInteger(choice)||choice<1||!ordinaryBlank(w,a,n))return false;
  const keys=w.topicPicks.rows[n-1].keys,size=worksheetChoiceCount(w,a,n);
  // 1–4 are shared by both supported formats. A newly entered 5 remains
  // readable without a size, but cannot on its own establish a mistake.
  if(!size&&(w.topicPicks.sizes!==undefined||w.inkPaper?.layout?.sizes!==undefined))return false;
  return choice<=(size??4)&&Array.isArray(keys)&&keys.length>0&&new Set(keys).size===keys.length&&
    keys.every(k=>Number.isInteger(k)&&k>=1&&k<=(size??5)&&k!==choice);
}
export function correctedOmission(w,a,n){
  const choice=a.omissionEdits?.[n];
  return choice===a.details?.[n]?.choice&&validWrongChoice(w,a,n,choice);
}

// Board selections arrive before the finalized snapshot is stored. Legacy
// topic selections are valid only for their original submission.
export function blankPositions(w,a){
  const positions=new Set();
  if(!a?.confirmed||!a.wrong?.length)return positions;
  const rows=a.id&&w.topicPicks?.attempt===a.id?w.topicPicks.rows:null;
  if(!a.boardPicks&&!rows)return positions;
  const keyOnly=confirmedKeyPositions(w,a,rows);
  for(const n of a.wrong){
    const m=a.boardPicks?a.boardPicks[n]:rows[n-1];
    if(m?.omitted!==true||m.choice!==0||m.manual&&!keyOnly?.has(n)||!covers(w,a,n))continue;
    if(!a.details?.[n]?.choice||a.omissionEdits?.[n]!==undefined&&ordinaryBlank(w,a,n)&&!correctedOmission(w,a,n))positions.add(n);
  }
  return positions;
}

// A worksheet emits one grade per serial but only one error per source.
// Keep the error whenever another occurrence was actually answered wrong.
export function omissionCheck(s){
  const papers=new Map(),sheets=new Map(),counts=new Map((s.documents||[]).map(d=>[d.id,d.count]));
  for(const a of s.sessions||[]){
    const omitted=paperOmissions(a.grading,counts.get(a.doc));
    if(omitted)papers.set(a.id,omitted);
  }
  for(const w of s.worksheets||[])for(const a of w.attempts||[]){
    const positions=blankPositions(w,a);
    if(!positions.size)continue;
    const sources=new Set(),errors=new Set();
    for(const n of a.wrong){
      if(!covers(w,a,n))continue;
      const r=w.refs[n-1],id=r.doc+'#'+r.number;
      if(positions.has(n))sources.add(id);else errors.add(id);
    }
    for(const id of errors)sources.delete(id);
    sheets.set(a.id,{positions,sources});
  }
  return (session,id,n,serial)=>{
    if(!session)return false;
    if(papers.has(session))return papers.get(session).has(n);
    if(!sheets.size)return false;
    const sheet=sheets.get(baseAttempt(session));
    return sheet&&(serial?sheet.positions.has(serial):sheet.sources.has(id));
  };
}

// This is a learning view only. Leave the measured pace and the scored
// answers intact, including when no time sample was recorded.
export function evidenceSample(grade,n){
  const sample=grade?.pace?.items?.[n],seen=grade?.answerExposure?.[n];
  if(!grade?.confirmed||sample?.assisted||seen!=='reader'&&seen!=='key')return sample;
  if(grade.wrong?.includes(n)||grade.uncertain?.includes(n)||grade.details?.[n]?.uncertain)return sample;
  return {...sample,assisted:true};
}

// Never infer confidence from an unchecked triangle. Time and doubt are
// secondary evidence only when tied to the exact source answer.
export function evidenceFor(s,docs,resources){
  const policies=new Map((s.studyModes||[]).map(m=>[m.id,m.mode]));
  const sessions=new Map(s.sessions.map(a=>[a.id,a])),works=new Map(),weights=new Map();
  for(const w of s.worksheets||[])for(const a of w.attempts||[])works.set(a.id,{a,w});
  const tags=new Map((s.officialPapers||[]).map(p=>[p.id,p]));
  return (doc,number,id,serial,isSheet=false)=>{
    if(!weights.has(doc)){
      const d=docs.get(doc);
      weights.set(doc,gradeWeight(d,d&&(resources?.paperFor?.(d)||tags.get(d.officialPaperId))));
    }
    const session=sessions.get(id),sheet=isSheet||session?.kind==='worksheet'||/\/source-\d+$/u.test(id||'');
    const attempt=sheet?baseAttempt(id):id,work=sheet?works.get(attempt):null;
    const mode=effectiveMode(policies.get(policyKey(attempt,sheet)));
    const sourceWeight=weights.get(doc);
    const weight=sourceWeight*modeFactor[mode];
    const grade=work?work.a:session?.grading;
    const position=!work?number:serial||1+work.w.refs.findIndex(r=>r.doc===doc&&r.number===number);
    const sample=evidenceSample(grade,position);
    const detail=grade?.details?.[position];
    const choice=detail&&Object.hasOwn(detail,'choice')?detail.choice:sample?.choice;
    return {mode,weight,sourceWeight,...(sample?{sample}:{}),...(choice?{choice}:{})};
  };
}
