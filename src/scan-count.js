import {yearInfo} from './collection-model.js';

// Older local papers can carry a default of 20 without a confirmed count.
export function canDiscoverCount(doc,documents){
  if(!doc||doc.deleted||doc.combined||doc.officialPaperId||doc.countKnown||doc.countLocked)return false;
  function scopedYear(row){
    const year=yearInfo(null,row);
    return year.conflict?'':year.held||(year.listed!==year.recruitment?year.listed:'');
  }
  const year=scopedYear(doc);
  return Number(year)>=2015&&Number(year)<=2026&&
    documents.every(d=>d.deleted||d.hash!==doc.hash||scopedYear(d)===year);
}

export function expandedScanCount(doc,map,pageCount,questions){
  const numbers=Object.keys(map).map(Number).sort((a,b)=>a-b);
  if(numbers.length<=doc.count||numbers.some((n,i)=>n!==i+1))return null;
  if(questions.some(q=>q.doc===doc.id&&q.number>numbers.length))return null;
  const pages=new Set();
  for(const n of numbers){
    const content=map[n].regions?.filter(r=>!r.shared);
    if(!content?.length)return null;
    for(const r of content)pages.add(r.page);
  }
  if(pages.size!==pageCount||!pages.has(pageCount)||!map[numbers.length].regions.some(r=>!r.shared&&r.page===pageCount))return null;
  return numbers.length;
}
