import {conflict,identity} from './exam-identity.js';

// The manifest supplies each printed question and physical PDF page explicitly.
// A printed number has no relation to the owner's local grading slots.
function normalize(entries){
  if(!Array.isArray(entries)||!entries.length||entries.length>300)return;
  const pages=new Map();
  for(const row of entries){
    if(!Number.isSafeInteger(row?.number)||row.number<1||row.number>999||
      !Number.isSafeInteger(row.page)||row.page<1||pages.has(row.number))return;
    pages.set(row.number,row.page);
  }
  return [...pages].sort((a,b)=>a[0]-b[0]).map(([number,page])=>({number,page}));
}

export function printedPageEvidence(raw,sourceHash){
  if(raw===undefined)return {};
  const entries=normalize(raw);
  return entries?{printedPages:{sourceHash,entries}}:{printedPagesConflict:true};
}

export function mergePrintedPages(a,b){
  if(a.printedPagesConflict||b.printedPagesConflict||
    a.printedPages&&b.printedPages&&JSON.stringify(a.printedPages)!==JSON.stringify(b.printedPages)){
    return {printedPagesConflict:true};
  }
  const claim=a.printedPages||b.printedPages;
  return claim?{printedPages:claim}:{};
}

export function solutionPageClaim(doc,group,printed){
  const solution=group?.solutions?.length===1&&group.solutions[0];
  if(!printed||!solution||doc.deleted||doc.fileMissing||solution.deleted||solution.fileMissing||
    doc.autoLink===false||solution.autoLink===false||solution.combined||
    group.status?.solutions?.state!=='연결 완료'||group.status.solutions.needsReview)return;
  const target=identity(doc),source=identity(solution);
  if(!target.subject||target.subject!==source.subject||target.forms.length!==1||
    source.forms.length!==1||target.forms[0]!==source.forms[0]||conflict(target,source))return;
  const claims=(solution.linkEvidence||[]).filter(e=>e.kind==='해설지'&&e.paper===doc.hash);
  if(claims.some(e=>!e.allow||e.blocked||e.printedPagesConflict))return;
  const maps=claims.filter(e=>e.printedPages);
  if(!maps.length||maps.some(e=>e.printedPages.sourceHash!==solution.hash||e.subject!==target.subject||
    e.form!==target.forms[0]||e.sourceForm!==source.forms[0]||
    conflict(target,{...e,forms:[e.form]})||
    JSON.stringify(maps[0].printedPages.entries)!==JSON.stringify(e.printedPages.entries)))return;
  const entries=normalize(maps[0].printedPages.entries);
  if(!entries||entries.some(row=>!printed.numbers.has(row.number)))return;
  return {solution,entries};
}

export async function printedSolutionPages(doc,group,printed){
  const claim=solutionPageClaim(doc,group,printed);
  if(!claim)return;
  const {solution,entries}=claim;
  const [{get,hash},{openPdf}]=await Promise.all([import('./db.js'),import('./pdf.js')]);
  const blob=await get('files',solution.hash);
  if(!blob||await hash(blob)!==solution.hash)return;
  const pdf=await openPdf(blob);
  try{
    if(entries.some(row=>row.page>pdf.numPages))return;
    return {id:solution.id,pages:new Map(entries.map(row=>[row.number,row.page]))};
  }finally{await pdf.destroy()}
}
