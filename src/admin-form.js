import {officialPromptAreas,officialSharedPrompt,officialSharedPrompts} from './official-shared-prompts.js';

export const adminSubject=subject=>subject==='행정법'||subject==='행정학';
export const examSource=doc=>!!doc&&!doc.generatedItem&&!doc.practicePaper&&
  (adminSubject(doc.subject)||doc.subject==='국어'||doc.subject==='영어');
export const examProducer='Yu: study / exam-v2';
export const adminSettings={mode:'two',orientation:'portrait',scale:100,margin:5,gap:6,divider:true,balance:false,serial:true,
  sections:false,answers:false,theme:false,bookPage:false,count:false,memo:false,source:false,number:false,order:'current'};

// Keep only verified, small text/geometry results, never the user's PDF.
const cache=new Map();
export function clearPromptCache(){cache.clear()}
export async function adminInstructions(doc,open,signal){
  const areas=officialPromptAreas(doc);
  if(areas.size)return {areas,prompts:new Map([...areas.keys()].map(n=>[n,officialSharedPrompt(doc,n)]))};
  const count=Number.isInteger(doc.count)&&doc.count>0?doc.count:300;
  const key=doc.hash+'#'+count;
  if(doc.hash&&cache.has(key))return cache.get(key);
  const pdf=await open();
  const prompts=await officialSharedPrompts(pdf,{areas,signal,count});
  signal.throwIfAborted();
  const result={areas,prompts};
  if(doc.hash){
    cache.set(key,result);
    if(cache.size>48)cache.delete(cache.keys().next().value);
  }
  return result;
}

// A shared instruction may be stored as a separate rectangle, at the end
// of the preceding question, or at the top of the first case. Only detach
// an edge band in its own column. Leave unrelated tables/passages intact.
export function detachInstruction(regions,areas){
  let parts=regions;
  for(const a of areas){
    parts=parts.flatMap(r=>{
      if(r.page!==a.page)return [r];
      const width=Math.min(r.x+r.w,a.x+a.w)-Math.max(r.x,a.x);
      const overlap=Math.min(r.y+r.h,a.y+a.h)-Math.max(r.y,a.y);
      if(width<r.w*.58||overlap<Math.min(a.h,r.h)*.55)return [r];
      const before=a.y-r.y,after=r.y+r.h-(a.y+a.h),pad=.005;
      if(before<=pad&&after<=pad)return [];
      if(after<=pad)return [{...r,h:before}];
      if(before<=pad)return [{...r,y:a.y+a.h,h:after}];
      return [r];
    });
  }
  return parts;
}
// The same four known cases can also appear as image-only notebook crops.
export function readingRegions(doc,number,regions){
  const areas=officialPromptAreas(doc);
  if(!areas.size||!Number.isInteger(number)||!regions?.length)return regions;
  const lead=areas.get(number),trailing=areas.get(number+1);
  if(!lead&&!trailing)return regions;
  const body=detachInstruction(regions,[lead||trailing]);
  if(!body.length)return regions;
  if(!lead)return body;
  // A saved full-column selection can already contain the entire heading.
  if(body.some(r=>r.page===lead.page&&r.y<=lead.y&&r.y+r.h>=lead.y+lead.h&&
    r.x<=lead.x+.03&&r.x+r.w>=lead.x+lead.w-.03))return body;
  return [{...lead,shared:true},...body];
}

// Check the retained image, not cached question text. Text extraction can
// report a heading outside the selected crop, or miss one inside it.
export function missingInstruction({number,regions},info){
  const lead=info.areas.get(number);
  if(!lead||regions.some(r=>r.page===lead.page&&r.x<=lead.x+.03&&r.x+r.w>=lead.x+lead.w-.01&&
    r.y<=lead.y+lead.h*.25&&r.y+r.h>=lead.y+lead.h*.8))return;
  return info.prompts.get(number);
}

export function withInstructions(row,info){
  if(!info?.areas.size)return row;
  const q=row.question;
  const regions=detachInstruction(q.regions,info.areas.values());
  const instruction=missingInstruction({number:q.number,regions},info);
  if(!regions.length||regions.every(r=>r.shared))throw Error(row.doc.title+' · '+q.number+'번 본문 영역을 확인해 주세요.');
  const detached=instruction&&!regions.some(r=>r.shared);
  return {...row,instruction,passageLength:detached?undefined:row.passageLength,question:{...q,regions}};
}
