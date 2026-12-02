import {record} from './model.js';
import {versioned} from './replica.js';
import {validDay} from './study-events.js';

const digest=/^[a-f0-9]{64}$/;
const invalid=()=>{throw Error('저장한 문제지의 문항 번호와 원본 연결을 확인하세요.')};
const inRange=(n,max)=>Number.isInteger(n)&&n>0&&n<=max;
const refsKey=refs=>JSON.stringify(refs.map(r=>[r.doc,r.number,r.occurrence||'',r.wrongSession||'',r.wrongDay||'']));

export function checkWorksheets(sheets,docs) {
  if(!Array.isArray(sheets))invalid();
  const ids=new Set();
  for(const sheet of sheets){
    if(!sheet||!digest.test(sheet.hash)||!digest.test(sheet.id)||ids.has(sheet.id)||
      typeof sheet.title!=='string'||!sheet.title||!Array.isArray(sheet.refs)||!sheet.refs.length||
      !Array.isArray(sheet.attempts)||!Number.isFinite(Date.parse(sheet.created)))invalid();
    ids.add(sheet.id);
    const keys=new Map(),attempts=new Set();
    for(const r of sheet.refs){
      if(!r||!inRange(r.number,docs.get(r.doc)?.count))invalid();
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
        !Array.isArray(a.wrong)||new Set(a.wrong).size!==a.wrong.length||a.wrong.some(n=>!inRange(n,sheet.refs.length)))invalid();
      attempts.add(a.id);
    }
  }
}

export function mergeWorksheets(existing,incoming,docs,choices){
  const byId=new Map(existing.map(w=>[w.id,w]));
  for(const source of incoming){
    const refs=source.refs.map(r=>({...r,doc:docs.get(r.doc)||r.doc})),sheet=byId.get(source.id);
    if(!sheet){byId.set(source.id,{...source,refs});continue}
    if(sheet.hash!==source.hash||refsKey(sheet.refs)!==refsKey(refs))invalid();
    const tries=new Map(sheet.attempts.map(a=>[a.id,a]));
    for(const attempt of source.attempts){
      const prior=tries.get(attempt.id);
      tries.set(attempt.id,versioned(prior,attempt,'맞춤 문제지 채점 '+sheet.title,choices));
    }
    sheet.attempts=[...tries.values()];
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

export function markWorksheet(s,id,attemptId,expected,wrong,finish){
  const sheet=s.worksheets?.find(w=>w.id===id);if(!sheet)invalid();
  const old=sheet.attempts.find(a=>a.id===attemptId);
  if((old?.revision||'')!==expected)throw Error('다른 창에서 이 문제지의 채점 기록이 바뀌었습니다. 다시 여세요.');
  const chosen=new Set(wrong);if([...chosen].some(n=>!inRange(n,sheet.refs.length)))invalid();
  const time=new Date().toISOString(),docs=new Map(s.documents.map(d=>[d.id,d])),groups=new Map();
  sheet.refs.forEach((r,i)=>{
    const d=docs.get(r.doc);if(!d||d.deleted||!inRange(r.number,d.count))throw Error('원본 시험지를 복구한 뒤 다시 채점하세요.');
    if(!groups.has(d.id))groups.set(d.id,[]);
    if(chosen.has(i+1))groups.get(d.id).push(r.number);
  });
  const sessionMap=new Map(s.sessions.map(a=>[a.id,a]));
  for(const [doc,numbers] of groups){
    const session=attemptId+'/source-'+sheet.refs.findIndex(r=>r.doc===doc);
    if(!sessionMap.has(session))s.sessions.push({id:session,doc,date:time,kind:'worksheet',worksheetId:id});
    else if(sessionMap.get(session).worksheetId!==id)invalid();
    record(s,docs.get(doc),session,numbers);
  }
  const previous=old?.wrong||[],kept=Boolean(old?.confirmed)&&previous.length===chosen.size&&previous.every(n=>chosen.has(n));
  const confirmed=Boolean(finish||kept);
  const value={id:attemptId,created:old?.created||time,updated:time,confirmed,wrong:[...chosen].sort((a,b)=>a-b),
    revision:crypto.randomUUID(),parents:old?[...new Set([...(old.parents||[]),old.revision])]:[]};
  const previousReviews=new Map(s.reviews.filter(r=>r.worksheetAttempt===attemptId).map(r=>[r.q,r]));
  s.reviews=s.reviews.filter(r=>r.worksheetAttempt!==attemptId);
  const known=new Set(s.questions.map(q=>q.id));
  // The sheet keeps each marked print position; one grading session records a source question once.
  const positions=new Map();
  sheet.refs.forEach((r,i)=>{
    const q=r.doc+'#'+r.number;
    if(!positions.has(q)||chosen.has(i+1))positions.set(q,i+1);
  });
  for(const [q,position] of positions){
    const outcome=chosen.has(position)?'오답':confirmed?'정답':'';
    if(!outcome||!known.has(q))continue;
    const prior=previousReviews.get(q);
    s.reviews.push(prior?.outcome===outcome?prior:{id:attemptId+'/q'+position,q,date:time,outcome,worksheetAttempt:attemptId});
  }
  if(old)Object.assign(old,value);else sheet.attempts.push(value);
  return value;
}
