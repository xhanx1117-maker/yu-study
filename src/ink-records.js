import {validPace} from './pace-model.js';
import {usableStroke} from './ink-model.js';

export const inkPrefix='pencil:1:';
// A deleted round may still be open in another view. Guard the first
// write to a previously blank page as well as ordinary revision checks.
export const removedInkPrefix='pencil:removed:';
export const removedInkKey=(attempt,hash)=>removedInkPrefix+encodeURIComponent(attempt)+':'+hash;
export function eraseRoundInk(meta,{id,hash}){
  const prefix=prefixOf(scopeOf(id,hash));
  meta.delete(IDBKeyRange.bound(prefix,prefix+'\uffff'));
  meta.put(true,removedInkKey(id,hash));
}
export const resetPrefix='topics:reset:1:';
export const practicePrefix='topics:practice:1:';
export const drillPrefix=practicePrefix+'drill:';
export const draftStorageKey=d=>d.origin?drillPrefix+d.token:practicePrefix+d.subject;
export const scopeOf=(attempt,hash,number=0)=>({attempt,hash,number});
export const prefixOf=s=>inkPrefix+encodeURIComponent(s.attempt)+':'+s.hash+':'+s.number+':';
export const keyOf=s=>prefixOf(s)+s.page;
const token=s=>typeof s==='string'&&!!s&&s.length<512&&!/[\x00-\x1f]/.test(s);
const between=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const validPencil=m=>(m.pencil===undefined||typeof m.pencil==='boolean')&&(m.blue===undefined||typeof m.blue==='boolean');
const tuple=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const stamp=s=>typeof s==='string'&&s.length<=40&&Number.isFinite(Date.parse(s));

export function validPicks(marks,limit=300,offset=1){
  return tuple(marks)&&Object.entries(marks).every(([n,m])=>String(+n)===n&&between(+n,offset,limit-1+offset)&&
    tuple(m)&&validPencil(m)&&between(m.choice??0,0,5)&&(m.doubt===undefined||typeof m.doubt==='boolean'));
}
export function practiceInkSource(sheet,attempt,n){
  const captured=attempt?.boardPicks?.[n];
  if(captured)return {mark:{...captured,choice:attempt.details?.[n]?.choice||captured.choice,wrong:!!attempt.wrong?.includes(n)}};
  if(!sheet?.practiceRunId||!attempt?.id||sheet.topicPicks?.attempt!==attempt.id)return;
  const m=sheet.topicPicks.rows[n-1];
  if(!m)return;
  const wrong=attempt.wrong?.includes(n);
  const choice=attempt.details?.[n]?.choice||m.choice;
  const same=choice===m.choice&&!!wrong===!m.keys.includes(m.choice);
  return {topic:sheet.practiceRunId,mark:{choice,...(same&&m.blue?{blue:true}:{}),...(m.pencil?{pencil:true}:{}),doubt:!!(attempt.uncertain?.includes(n)||wrong&&m.doubt),
    wrong,keys:same?m.keys:[]}};
}
export function validTopicPicks(sheet){
  const snaps=sheet.topicPicks;
  if(snaps===undefined)return true;
  const choice=k=>between(k,1,5);
  return !!sheet.topicPractice&&token(sheet.practiceRunId)&&token(snaps?.attempt)&&
    Array.isArray(snaps.rows)&&snaps.rows.length===sheet.refs.length&&snaps.rows.every(m=>
      (m?.omitted===true?m.choice===0:choice(m?.choice))&&validPencil(m)&&typeof m.doubt==='boolean'&&Array.isArray(m.keys)&&m.keys.length>0&&
      m.keys.length<=5&&m.keys.every(choice));
}
// Each sparse entry addresses a native PencilKit stroke. Flattened vector
// segments may split a single masked stroke into several pieces.
export function validInkStack(entries,archive){
  if(entries===undefined)return true;
  if(!archive||!Array.isArray(entries)||entries.length>30000)return false;
  let last=-1;
  for(const entry of entries){
    if(!Array.isArray(entry)||entry.length!==3||!between(entry[0],last+1,29999)||
       !between(entry[1],0,2147483647)||!between(entry[2],-1,1))return false;
    last=entry[0];
  }
  return true;
}
export function validRecord(row){
  if(!row||!token(row.attempt)||typeof row.hash!=='string'||!/^[a-f0-9]{64}$/.test(row.hash)||
    !between(row.number,0,300)||!between(row.page,0,100000)||!token(row.revision)||!stamp(row.updated)||
    !Array.isArray(row.parents)||row.parents.length>128||!row.parents.every(token))return false;
  if(row.page)return validInkStack(row.inkStack,row.pencilKit)&&(row.pencilKit===undefined||typeof row.pencilKit==='string'&&row.pencilKit.length<=48*1024*1024&&/^[A-Za-z0-9+/]*={0,2}$/.test(row.pencilKit))&&Array.isArray(row.strokes)&&row.strokes.length<=30000&&row.strokes.every(usableStroke);
  if(row.inkStack!==undefined||row.number||!validPicks(row.marks)||!between(row.count,1,300)||!validPace(row.pace,row.count))return false;
  if(row.manual!==undefined&&(!row.grade||!Array.isArray(row.manual)||!row.manual.length||
    row.manual.length>row.count||new Set(row.manual).size!==row.manual.length||
    !row.manual.every(n=>between(n,1,row.count)&&row.keys?.[n]?.length)))return false;
  return Object.keys(row.marks).every(n=>+n<=row.count)&&(!row.grade||
    token(row.grade)&&tuple(row.keys)&&Object.entries(row.keys).every(([n,v])=>between(+n,1,row.count)&&
      Array.isArray(v)&&v.length>0&&v.length<=5&&v.every(k=>between(k,1,5))));
}
const validSubject=s=>s==='행정학'||s==='행정법';
export function checkPencilBackup(pencil){
  const fail=()=>{throw Error('필기 또는 답안의 백업 형식을 확인해 주세요.')};
  if(pencil===undefined)return;
  if(!pencil||!Array.isArray(pencil.rows)||!Array.isArray(pencil.resets)||!Array.isArray(pencil.drafts))fail();
  const keys=new Set();
  for(const r of pencil.rows){
    if(!validRecord(r)||keys.has(keyOf(r)))fail();
    keys.add(keyOf(r));
  }
  const boundary=r=>tuple(r)&&between(r.at,0,8640000000000000)&&
    (r.rows===undefined||tuple(r.rows)&&Object.entries(r.rows).every(([key,n])=>token(key)&&between(n,0,8640000000000000)));
  for(const r of pencil.resets){
    if(!validSubject(r?.subject)||!boundary(r)||!stamp(r.updated)||!token(r.revision)||r.previous!==undefined&&!boundary(r.previous))fail();
  }
  const drafts=new Set();
  for(const d of pencil.drafts){
    const valid=d?.origin===undefined?validSubject(d?.subject):['next','diagnosis'].includes(d.origin)&&['국어','영어','행정학','행정법'].includes(d.subject);
    if(!valid||drafts.has(draftStorageKey(d))||!token(d.token)||!token(d.revision)||!Array.isArray(d.refs)||!d.refs.length||
      d.refs.length>20000||!validPace(d.pace,d.refs.length)||!between(d.position,0,d.refs.length-1)||!validPicks(d.marks,d.refs.length,0)||
      !d.refs.every(r=>token(r?.key)&&token(r.stable)&&typeof r.content==='string'&&typeof r.answers==='string'&&[4,5].includes(r.size)))fail();
    drafts.add(draftStorageKey(d));
  }
}
function existingScopes(archive,drafts){
  const docs=new Map(archive.documents.map(d=>[d.id,d.hash]));
  const sheets=new Set([...(archive.worksheets||[]).map(w=>w.practiceRunId),...drafts.map(d=>d.token)].filter(Boolean));
  const attempts=new Map(archive.sessions.map(s=>[s.id,docs.get(s.doc)]));
  for(const sheet of archive.worksheets||[])for(const a of sheet.attempts||[]){
    if((a.board||sheet.inkPaper)&&!attempts.has(a.id))attempts.set(a.id,sheet.inkPaper?.hash||sheet.hash);
  }
  return row=>row.number?sheets.has(row.attempt):attempts.get(row.attempt)===row.hash;
}

// Take the same transaction snapshot as the scores. Filter permanently
// removed sessions, not just archived ones. Unfinished topic runs belong to
// their own fresh tokens, never to the original paper's current session.
export function snapshotPencil(meta,read,snapshot){
  const pencil={};
  for(const [part,prefix] of [['rows',inkPrefix],['resets',resetPrefix],['drafts',practicePrefix]]){
    read(meta.getAll(IDBKeyRange.bound(prefix,prefix+'\uffff')),rows=>{pencil[part]=rows});
  }
  snapshot.pencil=pencil;
}
export function packPencil(archive,pencil){
  if(!pencil.rows.length&&!pencil.resets.length&&!pencil.drafts.length)return;
  pencil.rows=pencil.rows.filter(existingScopes(archive,pencil.drafts));
  return pencil;
}
export function clearPencil(meta){
  for(const prefix of [inkPrefix,removedInkPrefix,resetPrefix,practicePrefix])
    meta.delete(IDBKeyRange.bound(prefix,prefix+'\uffff'));
}
// Group IDs are page-local. Use the first tagged native stroke as the
// group's identity; vector segments can split and are not tag indices.
function stackSignature(entries=[]){
  const groups=new Map(),tags=[];
  for(const [index,group,layer] of entries){
    if(!group&&!layer)continue;
    if(group&&!groups.has(group))groups.set(group,index+1);
    tags.push([index,group?groups.get(group):0,layer]);
  }
  return JSON.stringify(tags);
}
export function restorePencil(meta,read,next,pencil,merge){
  if(!merge)clearPencil(meta);
  if(!pencil)return;
  const exists=existingScopes(next,pencil.drafts);
  for(const row of pencil.rows){
    if(!exists(row))continue;
    const key=keyOf(row);
    if(!merge)meta.put(row,key);
    else read(meta.get(key),old=>{
      if(!old||row.parents.includes(old.revision))meta.put(row,key);
      else if(old.revision!==row.revision&&!old.parents.includes(row.revision)){
        // Never combine conflicting answers or resurrect an erased stroke.
        if(JSON.stringify(row.strokes??row.marks)!==JSON.stringify(old.strokes??old.marks))
          throw Error('같은 회차를 두 기기에서 다르게 필기했어요. 양쪽 백업을 보관한 뒤 사용할 백업으로 복원해 주세요.');
        if(row.page&&stackSignature(row.inkStack)!==stackSignature(old.inkStack))
          throw Error('같은 회차의 필기 그룹이나 레이어가 달라 병합을 중단했어요. 양쪽 백업을 보관해 주세요.');
      }
    });
  }
  for(const r of pencil.resets){
    const key=resetPrefix+r.subject;
    if(!merge)meta.put(r,key);
    else read(meta.get(key),v=>{if(!v||Date.parse(v.updated)<Date.parse(r.updated))meta.put(r,key)});
  }
  for(const row of pencil.drafts){
    if(next.worksheets?.some(w=>w.practiceRunId===row.token))continue;
    const key=draftStorageKey(row);
    if(!merge)meta.put(row,key);
    else read(meta.get(key),old=>{if(!old)meta.put(row,key)});
  }
}
