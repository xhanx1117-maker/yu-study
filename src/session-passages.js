import {usableRegion} from './region-records.js';
import {passagePrefix} from './passage-range.js';
import {readingBookletRows} from './reading-booklet.js';

const clean=value=>String(value||'').normalize('NFKC').replace(/\s/g,'');
export const regionKey=(hash,r)=>[hash,r.page,...[r.x,r.y,r.w,r.h].map(v=>v.toFixed(6))].join('/');

// A common passage is a contiguous run from one original. "group" in the
// question bank instead denotes alternate forms of ONE question.
export function passageBlocks(rows){
  const sources=new Map(),blocks=[];
  for(const row of rows){
    const key=row.paper?.id||row.doc?.id||row.id;
    if(!sources.has(key))sources.set(key,[]);
    sources.get(key).push(row);
  }
  for(const source of sources.values()){
    source.sort((a,b)=>a.number-b.number);
    const regions=new Map(),linked=new Set(),missing=new Set(),numbers=new Set(source.map(r=>r.number));
    const details=source.filter(r=>r.detail?.parts?.length).map(r=>({...r.detail,number:r.number}));
    const shared=new Map(readingBookletRows(details).map(q=>[q.number,clean(q.parts[0])]));
    function pair(first,last){
      if(last<=first||first<1)return;
      // Mark every surviving part of an incomplete range. The first
      // question itself can be the one missing from the local collection.
      let complete=last-first<source.length;
      for(let n=first;complete&&n<=last;n++)complete=numbers.has(n);
      if(!complete){
        for(const n of numbers)if(n>=first&&n<=last)missing.add(n);
        return;
      }
      for(let n=first+1;n<=last;n++)linked.add(n);
    }
    for(const row of source){
      const n=row.number,passage=shared.get(n);
      if(passage&&passage===shared.get(n-1))pair(n-1,n);
      const header=passagePrefix.exec(passage||row.text?.slice(0,160)||'');
      if(header&&Number(header[1])<=n&&Number(header[2])>=n)pair(+header[1],+header[2]);
      const crops=row.examRegions||row.doc?.detected?.[n]?.regions||[];
      for(const area of crops){
        if(!usableRegion(area))continue;
        const id=regionKey(row.doc?.hash,area);
        if(!regions.has(id))regions.set(id,[]);
        regions.get(id).push({row,area});
      }
    }
    // Also support older manual shared crops if every participant has its own body.
    const bodies=new Set([...regions.values()].filter(a=>a.length===1&&!a[0].area.shared).map(a=>a[0].row));
    for(const group of regions.values())if(group.length>1&&(group.some(g=>g.area.shared)||group.every(g=>bodies.has(g.row))))
      pair(group[0].row.number,group.at(-1).row.number);
    let block;
    for(const row of source){
      if(!block||!linked.has(row.number)||block.rows.at(-1).number!==row.number-1){
        block={rows:[],incomplete:linked.has(row.number)};blocks.push(block);
      }
      block.rows.push(row);
      if(missing.has(row.number))block.incomplete=true;
    }
  }
  return blocks;
}

// Review sheets may intentionally contain just one member of a set. A
// separate run prints its own copy, even if an earlier run used that text.
export function reviewPassages(rows,knownShared){
  const starts=new Map(),groups=new Map(),labels=new Map();
  for(const [i,row] of rows.entries()){
    const keys=new Set(row.question.regions.map(r=>regionKey(row.doc.hash,r)).filter(k=>knownShared.has(k)));
    if(!keys.size)continue;
    const tag=JSON.stringify([row.doc.id,...[...keys].sort()]);
    const previous=groups.get(tag);
    const first=previous?.last===i-1?previous.first:i;
    groups.set(tag,{first,last:i});starts.set(i,first);
    if(first!==i){
      labels.set(first,'문항 '+(first+1)+'~'+(i+1)+' 공통 지문');
      labels.set(i,'문항 '+(first+1)+'의 지문 참조');
    }
  }
  return {starts,labels};
}

// Validate again after PDF detection and any crop repairs. Never print a
// passage once and leave one of its questions several pages away.
export function sessionPassageLabels(rows,position,knownShared){
  const labels=new Map(),linked=new Map(),included=new Set(rows.map(r=>r.doc.id+'#'+r.question.number));
  const problem=r=>{throw Error(r.doc.title+' · 원문 '+r.question.number+'번의 공통 지문과 연결 문항을 확인한 뒤 다시 구성해 주세요.')};
  for(const [i,row] of rows.entries()){
    for(const area of row.question.regions){
      const key=regionKey(row.doc.hash,area);
      if(!knownShared.has(key))continue;
      if(!linked.has(key))linked.set(key,new Set());
      linked.get(key).add(i);
    }
  }
  for(const doc of new Set(rows.map(row=>row.doc))){
    for(const [number,data] of Object.entries(doc.detected||{})){
      if(included.has(doc.id+'#'+number))continue;
      for(const area of data.regions||[]){
        if(!area.shared||!usableRegion(area))continue;
        const group=linked.get(regionKey(doc.hash,area));
        if(group)problem(rows[group.values().next().value]);
      }
    }
  }
  for(const [i,row] of rows.entries()){
    if(!row.passageLength)continue;
    if(!row.question.regions.some(r=>{
      const set=linked.get(regionKey(row.doc.hash,r));
      return set?.size===row.passageLength&&set.values().next().value===i;
    }))problem(row);
  }
  for(const indices of linked.values()){
    const first=indices.values().next().value,last=first+indices.size-1,head=rows[first];
    if(indices.size<2)problem(head);
    for(let i=first;i<=last;i++){
      if(!indices.has(i)||rows[i].doc.id!==head.doc.id||rows[i].question.number!==head.question.number+i-first)problem(head);
    }
    const start=position(first+1),end=position(last+1);
    if(start.subject!==end.subject)problem(head);
    labels.set(first,start.subject+' '+start.number+'~'+end.number+'번 공통 지문');
  }
  return labels;
}
