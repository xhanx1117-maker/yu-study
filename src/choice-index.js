import {resourcesFor} from './resource-store.js';
import {themes} from './model.js';
import {optionGuides,readingPages} from './option-guides.js';
import {choiceKey,choicePlan,printedChoices} from './choice-review.js';

const catalogs=new WeakMap();
export async function verifiedPages(s,row,note,priorities){
  if(!['행정법','행정학'].includes(row.doc?.subject)||!note?.options?.length||row.warning)return [];
  if(!catalogs.has(s)){
    const list=themes({schemaVersion:1,books:s.books||[]});
    catalogs.set(s,new Map(list.map(t=>[t.id,t])));
  }
  const topics=catalogs.get(s);
  const pages=await optionGuides(row,note,await resourcesFor(s),topics);
  return priorities?readingPages(pages,row.doc.subject,topics,priorities):pages;
}

async function firstOptions(s,row){
  for(const note of row.notes||[]){
    const pages=await verifiedPages(s,row,note);
    if(pages.some(set=>set?.length))return pages;
  }
  return [];
}

export async function handoutReferences(s,entries,attempt,signal){
  const out=[];
  for(const entry of entries){
    signal?.throwIfAborted();
    const d=entry.detail;
    if(!['행정법','행정학'].includes(d?.doc.subject)||d.created){out.push(entry);continue}
    const row={...d,...d.reading,parts:d.official?.parts,text:d.question?.text||''};
    const options=await firstOptions(s,row).catch(()=>[]);
    const lines=printedChoices({options,keys:choiceKey(row),flag:d.mark.mark==='flag',
      picked:attempt.details?.[d.mark.serial]?.choice});
    if(!lines.length){out.push(entry);continue}
    const at=entry.lines.findIndex(b=>b.kind==='answer')+1;
    out.push({...entry,lines:[...entry.lines.slice(0,at),...lines,...entry.lines.slice(at)]});
  }
  signal?.throwIfAborted();
  return out;
}

export async function focusPlan(s,rows,attempt,signal){
  const flags=new Set(attempt?.uncertain);
  const result=[];
  for(const row of rows){
    signal?.throwIfAborted();
    const {serial,label,doc,topics}=row;
    const options=await firstOptions(s,row);
    result.push({serial,label,topics,subject:doc?.subject,flag:flags.has(serial),
      picked:attempt?.details?.[serial]?.choice,keys:choiceKey(row),options});
  }
  return choicePlan(result);
}

// Use the same hash, note and option order as the on-screen highlight. An
// unverified statement may still be valid OX practice, without a page claim.
export async function oxPageLinks(s,items,readings,signal,priorities){
  const groups=new Map(readings.map(r=>[JSON.stringify([r.doc.id,r.number]),r]));
  const done=new Map();
  async function resolve(item){
    signal?.throwIfAborted();
    item.pages=[];
    const {doc,number,option,hash}=item.ref;
    const row=groups.get(JSON.stringify([doc,number])),note=row?.notes?.[item.noteIndex];
    if(!note||row.doc.hash!==hash)return;
    if(!done.has(row))done.set(row,new Map());
    const cache=done.get(row);
    // Share the in-flight digest for siblings. Awaiting each independently
    // serializes thousands of WebKit callbacks when opening the card library.
    if(!cache.has(note))cache.set(note,verifiedPages(s,row,note,priorities).catch(()=>[]));
    const pages=await cache.get(note);
    signal?.throwIfAborted();
    item.pages=pages[option-1]||[];
  }
  for(let i=0;i<items.length;i+=160)await Promise.all(items.slice(i,i+160).map(resolve));
}

export async function markedRows(s,sheet,attempt,signal){
  const {sheetReadings,sheetLabel}=await import('./sheet-readings.js');
  const serials=[...new Set([...(attempt.wrong||[]),...(attempt.uncertain||[])])]
    .filter(n=>Number.isInteger(n)&&n>0&&n<=sheet.refs.length).sort((a,b)=>a-b);
  const rows=await sheetReadings(s,{refs:serials.map(n=>sheet.refs[n-1])},{signal});
  return rows.map((row,i)=>({...row,serial:serials[i],label:sheetLabel(sheet,serials[i])}));
}
