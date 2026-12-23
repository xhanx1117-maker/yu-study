import {editionSubjects,guideBooks,revisedGuideHash,numberedLawHash} from './guide-editions.js';
import {b5ById} from './b5-types.js';

// Anchor tuples contain the exact topic, printed page and one or two sets of
// rectangles. An explicit empty first-edition set means the text was added
// later. Book-local numbers are independent of a combined file's PDF offset.
export function guideRects(hash,topic,line){
  if(!topic||!Array.isArray(line))return;
  const {subject,id,start}=topic;
  if(!editionSubjects(hash).includes(subject)||line[0]!==id||line[1]!==start)return;
  const current=hash===revisedGuideHash[subject]||hash===numberedLawHash;
  const raw=current?line[2]:line[3]??line[2];
  if(!Array.isArray(raw)||!raw.length||raw.length%4||raw.length>48||
     raw.some(n=>!Number.isInteger(n)||n<0||n>10000))return;
  const rects=[];
  for(let i=0;i<raw.length;i+=4){
    const [l,t,r,b]=raw.slice(i,i+4);
    if(l>=r||t>=b)return;
    rects.push([l,t,r,b]);
  }
  return rects;
}

// Only use an exact action in the current lesson and a guide already attached
// to the question. A two-step explanation need not use manual stages 1 and 2.
export function guideSteps(key,count,table){
  const steps=table?.links?.[key];
  if(!Array.isArray(steps)||steps.length!==count)return [];
  return steps.map(row=>row.map(i=>table.lines[i]).filter(line=>{
    const t=b5ById.get(line?.[0]);
    return t&&t.page===line[1];
  }));
}

export function optionFocus(hash,topic,nearby,{options,lines}){
  const ref=topic.optionRef;
  if(!ref||!Number.isInteger(ref.index)||ref.index<0)return;
  const cell=options[ref.key]?.split(' ')[ref.index];
  if(!cell||cell==='-')return;
  const targets=cell.split('/').map(id=>/^(0|[1-9]\d*)$/.test(id)&&lines[Number(id)]);
  const pages=new Map(),seen=new Set();
  for(const t of [topic,...nearby]){
    if(t.subject!==topic.subject||t.optionRef?.key!==ref.key||t.optionRef.index!==ref.index||
       seen.has(t.start)||t.start!==t.end||t.start<1||t.start>guideBooks[t.subject].size)continue;
    // If two topics share a sheet, the one tapped takes priority even when
    // it lacks a line in this particular edition.
    seen.add(t.start);
    const line=targets.find(row=>row?.[0]===t.id&&row[1]===t.start);
    const rects=guideRects(hash,t,line);
    if(rects)pages.set(t.start,rects);
  }
  return pages.size?{pages}:undefined;
}

export async function guideFocus(hash,topic,nearby,selection){
  if(!editionSubjects(hash).includes(topic.subject))return;
  if(topic.guide){
    if(selection){
      const rects=guideRects(hash,topic,selection);
      if(rects)return {pages:new Map([[topic.start,rects]])};
      return;
    }
    // A direct type link, including a past exam with no guided explanation,
    // lets the reader choose one of the three steps printed in this column.
    const {stages,lines}=await import('./guide-steps.js');
    const choices=stages[topic.code]?.map(i=>guideRects(hash,topic,lines[i]));
    if(choices?.length===3&&choices.every(Boolean))return {page:topic.start,choices};
  }else if(selection?.recallLine){
    const rects=guideRects(hash,topic,selection.recallLine);
    if(rects)return {pages:new Map([[topic.start,rects]])};
  }else if(selection==='option'&&topic.optionRef){
    const [{options},{lines}]=await Promise.all([
      import('./guide-option-markers.js'),import('./guide-notelines.js')
    ]);
    return optionFocus(hash,topic,nearby,{options,lines});
  }
}
