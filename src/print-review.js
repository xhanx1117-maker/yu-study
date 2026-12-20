import {regionKey} from './session-passages.js';
import {needsRepair,usableRegion} from './region-records.js';

// One preview job only. Share immutable blobs across detection, sizing and
// clipping, without keeping decoded pages or worker buffers between jobs.
export function cachePrintSources(load,signal){
  const recent=new Map(),pending=new Map();
  let bytes=0;
  return async key=>{
    signal.throwIfAborted();
    if(recent.has(key)){
      const value=recent.get(key);
      recent.delete(key);recent.set(key,value);
      return value;
    }
    if(pending.has(key))return pending.get(key);
    const reading=read(key);
    pending.set(key,reading);
    try{return await reading}finally{pending.delete(key)}
  };
  async function read(key){
    const value=await load(key);
    signal.throwIfAborted();
    if(value instanceof Blob&&value.size<=8*1024*1024){
      while(recent.size>=5||bytes+value.size>12*1024*1024){
        const oldest=recent.keys().next().value;
        bytes-=recent.get(oldest).size;recent.delete(oldest);
      }
      recent.set(key,value);bytes+=value.size;
    }
    return value;
  }
}

function overlap(a,b){
  if(a.page!==b.page)return 0;
  const w=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x));
  const h=Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
  return w*h/Math.min(a.w*a.h,b.w*b.h);
}

// Only attach a known passage for this exact PDF and original question.
// Never extend or split a hand-selected body based on text similarity.
export function inspectPrintRow(row,detected,issues){
  const {question:q,doc}=row,source=detected?.[q.number];
  let regions=q.regions,containsPassage=false;
  if(!doc.practicePaper&&!doc.generatedItem){
    const local=source&&!needsRepair(source)?source.regions||[]:[];
    const shared=local.some(r=>r.shared&&usableRegion(r))?local:row.bankPassages||[];
    for(const common of shared){
      if(!common.shared||!usableRegion(common))continue;
      const key=regionKey(doc.hash,common);
      if(regions.some(r=>regionKey(doc.hash,r)===key)){
        if(regions.some(r=>regionKey(doc.hash,r)===key&&!r.shared)&&regions.length>1){
          regions=regions.map(r=>regionKey(doc.hash,r)===key?{...r,shared:true}:r);
        }
        continue;
      }
      const coverage=Math.max(0,...regions.map(r=>overlap(r,common)*Math.min(r.w*r.h,common.w*common.h)/(common.w*common.h)));
      if(coverage<.01){
        if(regions===q.regions)regions=[...regions];
        regions.push(common);
      }else if(coverage<.98)issues.add('공통 지문 경계');
      else if(q.reviewed!==false)containsPassage=true;
    }
  }
  if(!doc.practicePaper&&!doc.generatedItem){
    const next=detected?.[q.number+1];
    if(next&&!needsRepair(next)&&next.regions?.some(other=>!other.shared&&usableRegion(other)&&
      regions.some(r=>!r.shared&&overlap(r,other)>.08)))issues.add('다음 문항 경계');
    // Four distinct markers are a useful check only for standard MCQ papers.
    if(/[①][^①]*②[^②]*③/u.test(q.text||'')&&!q.text.includes('④')&&!doc.scanned)
      issues.add('마지막 선택지');
    if(row.passageLength>1&&!containsPassage&&!regions.some(r=>r.shared)&&!row.instruction)issues.add('공통 지문');
  }
  if(row.requiresPassage&&issues.has('공통 지문 경계'))
    throw Error(doc.title+' · 원문 '+q.number+'번의 공통 지문과 본문이 일부 겹쳐요. 자료실에서 영역을 확인해 주세요.');
  const checked=regions===q.regions?row:{...row,question:{...q,regions}};
  return containsPassage?{...checked,containsPassage:true}:checked;
}

export function printWarnings(items){
  const warnings=new Map();
  for(const item of items){
    if(!item.check)continue;
    const {label,issues}=item.check;
    for(const part of item.parts){
      if(part.edgeIssue)issues.add(part.edgeIssue);
    }
    for(const issue of issues){
      if(!warnings.has(issue))warnings.set(issue,[]);
      warnings.get(issue).push(label);
    }
  }
  return [...warnings].map(([issue,labels])=>issue+' ('+labels.join(', ')+')');
}
