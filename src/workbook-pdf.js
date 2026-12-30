import {get,state,change,hash,transaction} from './db.js';
import {keepWorksheet} from './worksheet-model.js';
import {prepareWorkbook,renderArea} from './workbook-source.js';
import {adminSettings,examProducer} from './admin-form.js';
import {writeWorkbook} from './export.js';
import {openPdf} from './pdf.js';
import {knownTargets,locateTargets,insideFrame,targetIndex} from './ink-targets.js';
import {cachePrintSources} from './print-review.js';
import {projectWorkbook,validLayout,readPrintLayout} from './workbook-map.js';
import {regionRecord,needsRepair} from './region-records.js';

import {draftStorageKey,inkPrefix} from './ink-records.js';
import {openInk} from './ink-store.js';

const stale=()=>Error('시험지나 원본이 바뀌었어요. 목록에서 다시 열어 주세요.');
const same=(refs,expected)=>refs.length===expected.length&&refs.every((r,i)=>
  r.doc===expected[i].doc&&r.number===expected[i].number&&r.occurrence===expected[i].occurrence);
export const paperKey=sheet=>sheet.inkPaper?.hash||sheet.hash;
export const paperOf=(s,id)=>s.worksheets?.find(w=>w.id===id);
export function currentSheet(s,sheet){
  const w=paperOf(s,sheet.id);
  if(!w||paperKey(w)!==paperKey(sheet)||!same(w.refs,sheet.refs))throw stale();
  return w;
}
async function positions(rows,signal,read){
  const result=new Map();
  for(const doc of new Map(rows.map(r=>[r.doc.id,r.doc])).values()){
    signal.throwIfAborted();
    let source=await knownTargets(doc);
    if(!source){
      let pdf;
      try{
        pdf=await openPdf(await read(doc.hash),undefined,signal);
        source=await locateTargets(pdf,doc,doc.detected,signal);
      }catch{
        signal.throwIfAborted();source=targetIndex([],doc.count);
      }finally{await pdf?.destroy()}
    }
    result.set(doc.id,source);
  }
  return result;
}
// An exact source map can fill an old machine crop without changing the
// saved original or a confirmed manual selection. Preserve shared passages.
async function preparedRows(rows,indices,signal){
  const {findFrames}=await import('./ink-original.js');
  const list=[];
  for(const row of rows){
    const {doc,question:q}=row,n=q.number,index=indices.get(doc.id),points=index.numbers.get(n);
    const record=regionRecord(doc,q),parts=record.regions||[];
    const covers=rects=>points?.every(t=>rects.some(r=>!r.shared&&r.page===t.page&&insideFrame(t,r)));
    if(!points?.length||record.reviewed===true||!needsRepair(record)&&covers(parts)){list.push(row);continue}
    const frames=await findFrames({doc,number:n,question:q},index,signal);
    if(!frames.length||frames.some(p=>p.w>.98&&p.h>.98)||!covers(frames)){list.push(row);continue}
    const kept=parts.filter(r=>r.shared&&!frames.some(f=>f.page===r.page&&f.x===r.x&&f.y===r.y));
    list.push({...row,question:{...q,regions:[...kept,...frames],reviewed:true}});
  }
  return list;
}
export async function layoutForPrint(book,rows,signal,read){
  if(!book.plan||book.questionOrder.length>300||book.options?.mode==='original')return;
  const indices=await positions(rows,signal,read);
  return projectWorkbook(book,indices);
}
async function compose(questions,title,signal,status,options={}){
  const {printable}=await import('./mock-ui.js');
  const progress=(label,i,total)=>{if(!signal.aborted)status.textContent=label+(total?' · '+i+' / '+total:'')};
  const read=cachePrintSources(key=>get('files',key),signal);
  return printable(questions,()=>!signal.aborted,status,title,{signal,preserveSources:true,compose:async(s,rows)=>{
    const refs=rows.map(r=>({doc:r.doc.id,number:r.question.number,occurrence:r.printOccurrence}));
    const indices=await positions(rows,signal,read);
    const source=options.existing?rows:await preparedRows(rows,indices,signal);
    const filters={preserveSources:true,reconstructed:true,subjectPages:true,adminForm:true,
      numbering:options.numbering,training:options.training,topicPaper:!!options.topicPaper,blindMock:!options.topicPaper,themeIds:[]};
    const book=await prepareWorkbook(s,source,filters,adminSettings,signal,progress,read);
    if(!same(book.questionOrder,refs))throw Error('문항 순서와 원본을 확인해 주세요.');
    const {file}=await writeWorkbook(book,title,signal,progress,read);
    const layout=projectWorkbook(book,indices,questions.map(q=>q.size));
    const sources=new Map(rows.map(r=>[r.doc.id,r.doc]));
    return {file,layout,refs:book.questionOrder,sources};
  }});
}
function checkedSources(archive,sources){
  const docs=new Map(archive.documents.map(d=>[d.id,d]));
  for(const [id,source] of sources){
    const doc=docs.get(id);
    if(!doc||doc.deleted||doc.hash!==source.hash||doc.subject!==source.subject||doc.count!==source.count)throw stale();
  }
}
const existingQuestions=refs=>refs.map(r=>({...r,docId:r.doc}));
export function workbookRound(subject){
  const now=new Date().toISOString();
  return {id:crypto.randomUUID(),created:now,updated:now,wrong:[],confirmed:false,board:true,
    revision:crypto.randomUUID(),parents:[],...(subject?{gradedSubject:subject}:{})};
}
function draftRange(draft){
  const start=inkPrefix+encodeURIComponent(draft.token)+':';
  return IDBKeyRange.bound(start,start+'\uffff');
}
export function hasDraftInk(draft){
  return transaction(['meta'],'readonly',({meta},read,done)=>read(meta.getKey(draftRange(draft)),v=>done(v!==undefined)));
}
// Old per-item PencilKit coordinates belong to that exact crop. Migrate only
// mark-only drafts, comparing both ink and revision in the commit transaction.
async function migrateDraft(draft,key,layout){
  const round=workbookRound(),store=await openInk(round.id,key),count=layout.sizes.length;
  if(count!==draft.refs.length||draft.refs.some((r,i)=>r.size!==layout.sizes[i]))throw stale();
  const marks=Object.fromEntries(Object.entries(draft.marks).map(([n,m])=>[Number(n)+1,m]));
  const row=store.confirm({count,marks,...(draft.pace?{pace:draft.pace}:{})});
  return {round,commit(meta,read){
    const k=draftStorageKey(draft);
    read(meta.getKey(draftRange(draft)),ink=>{if(ink!==undefined)throw stale()});
    read(meta.get(k),old=>{
      if(old?.revision!==draft.revision||old.token!==draft.token)throw stale();
      meta.delete(k);
    });
    row.save(meta,read);
  }};
}
export async function createPaper({items,refs,title,token=crypto.randomUUID(),origin,signal,status,parent,draft}){
  const id=await hash(new Blob(['topic practice 1',token]));
  const prior=paperOf(await state(),id);
  if(prior)return prior;
  const questions=items?items.map(r=>({docId:r.doc.bankOnly?undefined:r.doc.id,p:r.paper||r.doc,
    number:r.number,themeIds:r.ids,size:r.size})):existingQuestions(refs);
  if(!questions.length||questions.length>300)throw Error('한 묶음은 1~300문항으로 선택해 주세요.');
  // Only a newly laid out theme set gets source captions. Use the same
  // layout for the PDF and Pencil targets. Drills and mocks stay blind.
  const result=await compose(questions,title,signal,status,{topicPaper:(origin||'theme')==='theme'});
  const key=await hash(result.file),writes=[];
  const migrated=draft&&await migrateDraft(draft,key,result.layout);
  let saved;
  await change(s=>{
    signal.throwIfAborted();
    saved=paperOf(s,id);if(saved){if(migrated)throw stale();return}
    checkedSources(s,result.sources);
    saved=keepWorksheet(s,{id,hash:key,title,refs:result.refs,created:new Date().toISOString(),attempts:migrated?[migrated.round]:[],
      inkPaper:{hash:key,layout:result.layout},practiceRunId:token,practiceOrigin:origin||'theme',...(parent?{parentPaper:parent}:{})});
    writes.push([key,result.file]);
  },writes,false,migrated?.commit);
  return saved;
}

// Before layouts were saved the worksheet contained a PDF and references.
// Recompose only to recover coordinates. Require matching rendered ink on
// every page before using them on the unchanged, previously printed PDF.
async function matches(pdf,candidate,signal){
  const other=await openPdf(candidate,undefined,signal);
  try{
    if(other.numPages!==pdf.numPages)return false;
    for(let n=1;n<=pdf.numPages;n++){
      const a=await pdf.getPage(n),b=await other.getPage(n);
      const page=async p=>renderArea(p,{x:0,y:0,w:1,h:1},1.25,signal,1500000);
      let left,right;
      try{
        left=await page(a);right=await page(b);
        if(left.width!==right.width||left.height!==right.height)return false;
        const w=left.width,h=left.height;
        const ink=c=>c.getContext('2d').getImageData(0,0,w,h).data;
        const x=ink(left),y=ink(right);
        let total=0,different=0;
        for(let k=0;k<x.length;k+=4){
          if(Math.min(x[k],y[k])<218)total++;
          if(Math.abs(x[k]-y[k])>30)different++;
        }
        if(!total||different>total*.002)return false;
      }finally{
        if(left)left.width=left.height=1;
        if(right)right.width=right.height=1;
        a.cleanup();b.cleanup();
      }
    }
    return true;
  }finally{await other.destroy()}
}
let printLocations;
async function calibrated(sheet,signal){
  if(globalThis.yuDevice?.platform!=='iPad')return;
  printLocations??=fetch(new URL('pencil-sheet-map.json',document.baseURI)).then(r=>r.ok?r.json():{}).catch(()=>({}));
  const raw=(await printLocations)?.[sheet.hash];
  signal.throwIfAborted();
  return readPrintLayout(raw,sheet.refs.length);
}
async function fallbackSizes(refs){
  const s=await state(),docs=new Map(s.documents.map(d=>[d.id,d]));
  const lookup=new Map();
  for(const {doc} of refs){
    if(!lookup.has(doc))lookup.set(doc,await knownTargets(docs.get(doc)));
  }
  return refs.map(r=>lookup.get(r.doc)?.size(r.number)===4?4:5);
}
export async function preparePaper(sheet,signal,status){
  signal.throwIfAborted();
  const key=paperKey(sheet);
  const file=await get('files',key);
  if(!file)throw Error('보관한 시험지 PDF가 없어요. 백업에서 원본을 복구해 주세요.');
  if(sheet.inkPaper&&validLayout(sheet.inkPaper.layout,sheet.refs.length))return {sheet,file};
  const questions=existingQuestions(sheet.refs);
  let result;
  const known=sheet.topicPractice?undefined:await calibrated(sheet,signal);
  if(known){result={file,layout:known}}
  else if(sheet.topicPractice){
    // Build 8 saved only an answer grid for these runs. Keep the grid and
    // its identity intact; add a real paper as a second backed-up resource.
    result=await compose(questions,sheet.title,signal,status,{topicPaper:(sheet.practiceOrigin||'theme')==='theme'});
    if(!same(sheet.refs,result.refs))throw stale();
  }else{
    const pdf=await openPdf(file,undefined,signal);
    try{
      if(pdf.numPages<=90&&sheet.refs.length<=45&&(await pdf.getMetadata()).info?.Producer===examProducer){
        for(const topicPaper of sheet.numbering||sheet.training?[false]:[true,false]){
          try{
            const test=await compose(questions,sheet.title,signal,status,{existing:true,topicPaper,numbering:sheet.numbering,training:sheet.training});
            if(!same(sheet.refs,test.refs))continue;
            const layout=await matches(pdf,test.file,signal)?test.layout:
              !sheet.numbering?await (await import('./print-align.js')).recoverPrint(pdf,test.file,test.layout,signal):undefined;
            if(layout){result={...test,file,layout};break}
          }catch{signal.throwIfAborted()}
        }
      }
      if(!result){
        // Unrecognized custom print settings: preserve exact pages and
        // allow the answer panel, without inventing tap positions.
        const sizes=await fallbackSizes(sheet.refs);
        const layout={version:1,pages:pdf.numPages,sizes,targets:[],zones:[]};
        if(!sheet.numbering&&(await pdf.getMetadata()).info?.Producer===examProducer){
          const {numberedPages}=await import('./print-align.js');
          const headings=await numberedPages(pdf,signal);
          layout.targets=[...headings.values()].filter(t=>t.n<=sizes.length);
        }
        result={file,layout};
      }
    }finally{await pdf.destroy()}
  }
  const target=sheet.topicPractice?await hash(result.file):key;
  let stored;
  await change(s=>{
    signal.throwIfAborted();
    stored=currentSheet(s,sheet);
    if(result.sources)checkedSources(s,result.sources);
    if(stored.inkPaper&&stored.inkPaper.hash!==target)throw stale();
    stored.inkPaper={hash:target,layout:result.layout};
  },target===key?[]:[[target,result.file]]);
  return {sheet:stored,file:result.file};
}

// A short daily set can contain four subjects. Keep the chosen ordering in
// two continuous columns, without a page break for each subject.
export async function makeDailyPaper(archive,rows,title,signal,status){
  const read=cachePrintSources(key=>get('files',key),signal);
  const progress=(name,i,total)=>{if(!signal.aborted)status.textContent=name+(total?' · '+i+' / '+total:'')};
  const indices=await positions(rows,signal,read);
  const source=await preparedRows(rows,indices,signal);
  const config={preserveSources:true,blindMock:true,themeIds:[]};
  const book=await prepareWorkbook(archive,source,config,{...adminSettings,gap:3},signal,progress,read);
  if(!same(book.questionOrder,rows.map(r=>({doc:r.doc.id,number:r.question.number}))))throw stale();
  const {file}=await writeWorkbook(book,title,signal,progress,read);
  const layout=projectWorkbook(book,indices);
  return {title,file,refs:book.questionOrder,layout};
}
