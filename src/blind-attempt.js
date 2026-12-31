// Isolated decision layer for the pre-reveal review. The host must perform
// the owner check and compare-and-write inside the *same* grade transaction.
// This module neither owns an ink page nor writes a grade.
import {markAnswers} from './ink-grade.js';

const token=s=>typeof s==='string'&&!!s.trim()&&s.length<=400;
const pos=n=>Number.isSafeInteger(n)&&n>=1&&n<=300;
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const fail=()=>{throw Error('실전 종료 기록과 현재 회차가 일치하지 않아요.')};
function changed(s,expected){
  if(s?.v!==1||s.phase!=='review'||!token(expected)||s.revision!==expected||!token(s.id)||
    !Number.isSafeInteger(s.at)||s.at<1||!Number.isSafeInteger(s.elapsedMs)||s.elapsedMs<0||
    !s.original?.rows?.length||!s.targets?.length||!same(s.targets,eligible(s.original.rows))||
    !Array.isArray(s.blocked)||s.blocked.some(n=>!s.targets.includes(n))||
    !s.answers||Array.isArray(s.answers)||typeof s.answers!=='object'||
    Object.entries(s.answers).some(([n,pick])=>String(+n)!==n||!s.targets.includes(+n)||
      !Number.isInteger(pick)||pick<0||pick>s.original.rows[n-1].size))fail();
}

export function blindKey({kind,owner,attempt,subject}){
  if(!['paper','sheet','drill'].includes(kind)||![owner,attempt,subject].every(token))fail();
  return 'blind:1:'+JSON.stringify([kind,owner,attempt,subject]);
}
function snapshot(s){
  const key=blindKey(s);
  if(!hash(s.hash)||![s.pageRevision,s.evidence].every(token)||typeof s.gradeRevision!=='string'||
    !Array.isArray(s.rows)||!s.rows.length||s.rows.length>300||s.graded!==false||s.settled!==true)fail();
  const serials=new Set();
  const rows=s.rows.map((r,i)=>{
    const {serial,doc,sourceHash,form,number,occurrence,subject,size,choice,doubt,exposed,assisted}=r;
    if(!pos(serial)||serials.has(serial)||!pos(number)||!pos(occurrence)||!token(doc)||!token(subject)||
      s.subject!=='전체'&&subject!==s.subject||typeof form!=='string'||!hash(sourceHash)||![4,5].includes(size)||
      !Number.isInteger(choice)||choice<0||choice>size||![doubt,exposed,assisted].every(x=>typeof x==='boolean'))fail();
    serials.add(serial);
    return {local:i+1,serial,doc,sourceHash,form,number,occurrence,subject,size,choice,doubt,exposed,assisted};
  });
  return {key,hash:s.hash,pageRevision:s.pageRevision,gradeRevision:s.gradeRevision,evidence:s.evidence,rows};
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const source=r=>JSON.stringify([r.subject,r.sourceHash,r.form,r.number]);
function eligible(rows){
  const counts=new Map();
  for(const r of rows)counts.set(source(r),(counts.get(source(r))||0)+1);
  return rows.filter(r=>(r.doubt||!r.choice)&&!r.exposed&&!r.assisted&&counts.get(source(r))===1).map(r=>r.local);
}

export function beginBlind(live,stored,ended,existing){
  const original=snapshot(stored);
  if(!same(snapshot(live),original))fail();
  if(existing){
    changed(existing,existing.revision);
    if(!same(existing.original,original))fail();
    return existing;
  }
  if(!Number.isSafeInteger(ended?.at)||ended.at<1||!Number.isSafeInteger(ended.elapsedMs)||ended.elapsedMs<0)fail();
  const {rows}=original;
  // Duplicate copies still count toward the original score. They cannot
  // prove two independent comparisons, so omit them from this optional set.
  const targets=eligible(rows);
  if(!targets.length||!rows.some(r=>r.choice))return;
  return {v:1,phase:'review',id:crypto.randomUUID(),revision:crypto.randomUUID(),original,
    at:ended.at,elapsedMs:ended.elapsedMs,targets,answers:{},blocked:[]};
}
export function blindFront(s){
  changed(s,s.revision);
  return s.targets.filter(n=>!s.blocked.includes(n)).map(n=>{
    const r=s.original.rows[n-1];
    // Explicit allowlist. No original mark, explanation, key or ink.
    return {local:n,serial:r.serial,subject:r.subject,size:r.size,choice:s.answers[n]||0};
  });
}
export function editBlind(s,expected,n,pick){
  changed(s,expected);
  const r=s.original.rows[n-1];
  if(!s.targets.includes(n)||s.blocked.includes(n))fail();
  if(pick==='help')return {...s,revision:crypto.randomUUID(),blocked:[...s.blocked,n]};
  if(!Number.isInteger(pick)||pick<0||pick>r.size)fail();
  // Own-property 0 = cleared. Absence = untouched.
  return {...s,revision:crypto.randomUUID(),answers:{...s.answers,[n]:pick}};
}
export function prepareBlindGrade(s,expected,stored,keys,{skip=false,manual=[]}={}){
  changed(s,expected);
  if(!same(snapshot(stored),s.original))fail();
  const marks={},sizes={},comparisons=[];
  for(const r of s.original.rows){
    marks[r.local]={choice:r.choice,doubt:r.doubt};sizes[r.local]=r.size;
  }
  const grade=markAnswers(s.original.rows.length,sizes,marks,keys,{scoreBlanks:true});
  if(!grade.ready)return {grade,comparisons:[]};
  if(!skip)for(const n of s.targets){
    const r=s.original.rows[n-1],retry=s.answers[n];
    if(s.blocked.includes(n)||r.exposed||r.assisted||manual.includes(n)||
       !Number.isInteger(retry)||retry<=0||retry>r.size)continue;
    comparisons.push({serial:r.serial,original:r.choice,retry,doubt:r.doubt,
      correct:keys[n].includes(r.choice),retryCorrect:keys[n].includes(retry)});
  }
  return {grade,comparisons,elapsedMs:s.elapsedMs};
}
