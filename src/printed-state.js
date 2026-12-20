import {projectId} from './project-context.js';
import {paperKey,latestPractice,versionOf,versionLabel} from './practice-versions.js';
import {studyDay} from './study-events.js';

// A share is not a printer receipt. These optional marks stay on this
// device, outside question history, grade edits, exports and sync.
export const printedStorage='yu-study:printed:v1:'+projectId;
export function printMarks(){
  try{
    const list=JSON.parse(localStorage.getItem(printedStorage));
    if(Array.isArray(list))return list.filter(v=>typeof v?.id==='string'&&typeof v.key==='string'&&
      typeof v.at==='string'&&Number.isFinite(Date.parse(v.at))).slice(0,240);
  }catch{}
  return [];
}

// A lookup code or a title can collide. Only the exact source, revision,
// numbering and complete ordered sequence are reusable across regenerated PDFs.
export function originalKey(doc){
  if(!doc?.hash)return '';
  return JSON.stringify(['original',doc.hash,doc.practiceHash||doc.officialPaperId||doc.id,doc.form||'']);
}
export function printKey(sheet){
  if(!sheet?.refs?.length)return '';
  const docs=new Map(),refs=sheet.refs.map(r=>{
    if(!docs.has(r.doc))docs.set(r.doc,docs.size);
    return [docs.get(r.doc),r.number];
  });
  return JSON.stringify(['sheet',sheet.numbering||'',Array.from(docs.keys()),refs]);
}

export function editionHint(docs,used,latest=latestPractice(docs)){
  const versions=new Set(),newer=new Set();
  for(const doc of used){
    const p=doc?.practicePaper;
    if(!p)continue;
    const current=latest.get(paperKey(p));
    versions.add(versionLabel(p));
    if(current&&versionOf(current.practicePaper)>versionOf(p))newer.add(p.subject);
  }
  if(newer.size)return [...newer].join('·')+' 구판 · 새 판본 있음';
  return [...versions].join(' · ');
}

export function recentPrint(records,keys){
  const selected=new Set(keys.filter(Boolean));
  const found=records.filter(item=>selected.has(item.key));
  if(!found.length)return '';
  const day=studyDay(found[0].at).slice(5).replace('-','.');
  if(selected.size>1)return selected.size+'회분 중 '+new Set(found.map(x=>x.key)).size+'회분 출력 · 최근 '+day;
  return '지난 출력 '+day+(found.length>1?' · '+found.length+'회':'');
}
// A batch can lose an individual mark when the user unchecks a row on
// Home. A single remaining receipt cannot confirm the entire bundle.
export function outputPrintLabel(entry,marks){
  const records=marks.filter(m=>m.output&&m.output===entry.id);
  if(!records.length)return '';
  if(!entry.sheetIds?.length)return '출력함';
  const marked=new Set(records.map(r=>r.sheet));
  const count=entry.sheetIds.filter(id=>marked.has(id)).length;
  if(!count)return '';
  if(count===entry.sheetIds.length)return count>1?count+'권 출력함':'출력함';
  return entry.sheetIds.length+'권 중 '+count+'권 출력';
}
export function setPrinted(parts,undo=[]){
  const remove=new Set(undo),old=printMarks().filter(item=>!remove.has(item.id));
  const at=new Date().toISOString();
  const added=parts.filter(p=>p.key).map(p=>({...p,id:crypto.randomUUID(),at}));
  if(added.length>240)throw Error('한 번에 240회분까지 표시할 수 있어요.');
  const next=[...added,...old].slice(0,240);
  // Very large booklets can have long reference lists. Bound both dimensions.
  let length=0;
  const end=next.findIndex(item=>(length+=item.key.length)>400000);
  if(end>=0&&end<added.length)throw Error('이 묶음은 출력 표시로 보관하기에 너무 커요.');
  if(end>=0)next.splice(end);
  if(next.length)localStorage.setItem(printedStorage,JSON.stringify(next));
  else localStorage.removeItem(printedStorage);
  window.dispatchEvent(new Event('yu-print-mark'));
  return added.map(item=>item.id);
}

// A reprint of a finished worksheet starts a fresh grading round only on
// explicit confirmation. Link to the *preceding* completed attempt so a saved
// draft can be resumed, and the next confirmation consumes the marker.
function sheetBoundary(sheet){
  return sheet.attempts?.findLast(a=>a.confirmed)?.id||'';
}
export function stampPrints(s,parts){
  const sheets=new Map((s.worksheets||[]).map(w=>[w.id,w]));
  return parts.map(item=>{
    if(!item.sheet)return item;
    const sheet=sheets.get(item.sheet);
    if(!sheet||printKey(sheet)!==item.key)throw Error('보관한 문제지 구성이 바뀌었어요. 다시 열어 확인해 주세요.');
    return {...item,after:sheetBoundary(sheet)};
  });
}
export function queueReceipts(s,marks=printMarks()){
  const sheets=new Map((s.worksheets||[]).map(w=>[w.id,w])),keys=new Map();
  return marks.filter(item=>{
    if(item.unlisted)return false;
    if(!item.sheet)return true;
    const sheet=sheets.get(item.sheet);
    if(!sheet||(item.after||'')!==sheetBoundary(sheet))return false;
    if(!keys.has(sheet.id))keys.set(sheet.id,printKey(sheet));
    return item.key===keys.get(sheet.id);
  });
}

function queueTarget(item){
  return item.sheet?'s/'+JSON.stringify([item.sheet,item.after||'']):item.doc&&item.attempt?'d/'+JSON.stringify([item.doc,item.attempt]):'';
}
export function clearQueueMark(record){
  // Several explicitly marked reprints can point at the same pending grade.
  // Clear the queue once, keeping older receipt dates for reprint notices.
  const key=queueTarget(record);
  if(!key)return;
  const list=printMarks().filter(item=>item.id!==record.id);
  for(const item of list)if(queueTarget(item)===key)item.unlisted=true;
  if(list.length)localStorage.setItem(printedStorage,JSON.stringify(list));
  else localStorage.removeItem(printedStorage);
  window.dispatchEvent(new Event('yu-print-mark'));
}

export function printQueue(rows,records){
  const recent=new Map();
  for(const item of records){
    if(item.unlisted)continue;
    const id=item.sheet?'s/'+item.sheet:queueTarget(item);
    if(id&&!recent.has(id))recent.set(id,item);
  }
  return rows.map(r=>({...r,printed:recent.get(r.kind==='sheet'?'s/'+r.id:'d/'+JSON.stringify([r.doc,r.attempt]))}))
    .sort((a,b)=>Number(!!b.printed)-Number(!!a.printed)||
      (b.printed?.at||b.at).localeCompare(a.printed?.at||a.at));
}
