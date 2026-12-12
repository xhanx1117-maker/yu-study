import {projectId} from './project-context.js';

// Uncommitted marks belong to this tab only. The archive, Drive sync, daily
// counts and exports continue to see the last explicitly saved grade.
const keyOf=(doc,attempt)=>JSON.stringify([doc.id,attempt.id]);
function delta(selected,baseline){
  return {add:[...selected].filter(n=>!baseline.has(n)),remove:[...baseline].filter(n=>!selected.has(n))};
}
export function mergeDraft(current,draft){
  const values=new Set(current);
  for(const n of draft?.add||[])values.add(n);
  for(const n of draft?.remove||[])values.delete(n);
  return values;
}
const patches=draft=>[draft.add,draft.remove,draft.flags.add,draft.flags.remove];
const hasMarks=draft=>patches(draft).some(list=>list.length);
const limit=16;

export function gradeDrafts(storage,project){
  const entries=new Map(),key='yu-study:paper-marks:1:'+project;
  let pending;
  const flush=()=>{
    clearTimeout(pending);pending=null;
    if(!storage)return;
    try{
      if(entries.size)storage.setItem(key,JSON.stringify([...entries]));
      else storage.removeItem(key);
    }catch{
      // Private browsing or a full store must never prevent grading in memory.
      try{storage.removeItem(key)}catch{}
    }
  };
  try{
    const saved=JSON.parse(storage?.getItem(key)||'[]');
    if(Array.isArray(saved))for(const item of saved.slice(-limit)){
      if(!Array.isArray(item)||item.length!==2)continue;
      const [id,d]=item;
      if(typeof id!=='string'||typeof d?.hash!=='string'||typeof d.revision!=='string'||!d.flags)continue;
      if(patches(d).every(Array.isArray)&&hasMarks(d))entries.set(id,d);
    }
  }catch{/* Ignore damaged scratch data. */}
  function read(doc,attempt){
    if(!entries.size||!attempt||attempt.doc!==doc.id||attempt.kind==='worksheet')return;
    const draft=entries.get(keyOf(doc,attempt));
    if(!draft||draft.hash!==doc.hash||draft.revision!==(attempt.grading?.revision||''))return;
    if(patches(draft).every(list=>list.every(n=>Number.isSafeInteger(n)&&n>0&&n<=doc.count)))return draft;
  }
  function latest(doc,sessions){
    if(!doc||!entries.size)return;
    for(const id of [...entries.keys()].reverse()){
      const attempt=sessions.find(a=>a.doc===doc.id&&keyOf(doc,a)===id);
      if(read(doc,attempt))return attempt;
    }
  }
  function remember(doc,attempt,wrong,baseline,flags,original){
    if(!attempt)return;
    const id=keyOf(doc,attempt);
    const draft={hash:doc.hash,revision:attempt.grading?.revision||'',...delta(wrong,baseline),flags:delta(flags,original)};
    entries.delete(id);
    if(hasMarks(draft))entries.set(id,draft);
    if(entries.size>limit)entries.delete(entries.keys().next().value);
    // Coalesce a burst of taps. A page hide flushes the last tap immediately.
    if(storage&&!pending)pending=setTimeout(flush,120);
  }
  function forget(doc,attempt,number,revision){
    if(!attempt)return;
    const id=keyOf(doc,attempt),draft=entries.get(id);
    if(!draft)return;
    if(number!=null){
      // A single-mark save must neither commit nor drop other unsaved numbers.
      for(const patch of [draft,draft.flags]){
        patch.add=patch.add.filter(n=>n!==number);
        patch.remove=patch.remove.filter(n=>n!==number);
      }
      draft.revision=revision||'';
      if(hasMarks(draft)){flush();return}
    }
    entries.delete(id);flush();
  }
  return {read,latest,remember,forget,clear:()=>{entries.clear();flush()},flushPending:()=>{if(pending)flush()}};
}
let store;
try{if(typeof window!=='undefined')store=window.sessionStorage}catch{}
export const paperDrafts=gradeDrafts(store,projectId);
if(store){
  window.addEventListener('pagehide',paperDrafts.flushPending);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)paperDrafts.flushPending()});
}
