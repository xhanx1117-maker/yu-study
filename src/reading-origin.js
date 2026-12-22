import {get} from './db.js';
import {cropProblem} from './region-records.js';
import {openPdf,detect,paint} from './pdf.js';
import {readingParts} from './official-shared-prompts.js';
import {separateChoices} from './choice-compare.js';

// Keep only the active document open. Decoding the same scan in a new PDF
// worker for every arrow press is especially expensive on tablets.
const sessions=new WeakMap();
function sessionFor(signal){
  signal.throwIfAborted();
  if(sessions.has(signal))return sessions.get(signal);
  const session={maps:new Map()};
  sessions.set(signal,session);
  signal.addEventListener('abort',()=>{
    session.file?.life.abort();
    session.maps.clear();
    sessions.delete(signal);
  },{once:true});
  return session;
}
function activeFile(session,hash){
  if(session.file?.hash===hash)return session.file;
  session.file?.life.abort();
  const life=new AbortController();
  const file=session.file={hash,life};
  file.pdf=get('files',hash).then(blob=>{
    life.signal.throwIfAborted();
    if(!blob)throw Error('원본 PDF를 찾을 수 없어요.');
    return openPdf(blob,undefined,life.signal);
  });
  life.signal.addEventListener('abort',()=>{
    file.paint?.abort();dropPage(file);
    file.pdf.then(pdf=>pdf.destroy()).catch(()=>{});
  },{once:true});
  file.pdf.catch(()=>{if(session.file===file)session.file=null});
  return file;
}

// Scans are often a single very large image. Decode a page just once
// for adjacent questions. Keep one bounded bitmap, never the entire test.
function dropPage(file){
  if(!file.page)return;
  const {life,canvas}=file.page;
  file.page=null;
  life.abort();
  canvas.width=canvas.height=1;
}
async function drawRegion(file,pdf,signal,canvas,r,width){
  signal.throwIfAborted();
  if(file.page?.number!==r.page||file.page.width!==width){
    dropPage(file);
    const life=new AbortController(),image=document.createElement('canvas');
    const ready=paint(pdf,r.page,image,width,null,life.signal,'display',3500000);
    const page=file.page={number:r.page,width,canvas:image,ready,life};
    ready.catch(()=>{if(file.page===page)dropPage(file)});
  }
  const page=file.page;
  await page.ready;
  signal.throwIfAborted();page.life.signal.throwIfAborted();
  const source=page.canvas,x=Math.floor(r.x*source.width),y=Math.floor(r.y*source.height);
  const w=Math.ceil((r.x+r.w)*source.width)-x,h=Math.ceil((r.y+r.h)*source.height)-y;
  canvas.width=w;canvas.height=h;
  canvas.getContext('2d').drawImage(source,x,y,w,h,0,0,w,h);
}

// The reader owns this PDF. A new paint cancels the obsolete canvas only,
// so the text, options and guide links remain usable while it is loading.
export async function originalPaint(hash,signal){
  const file=activeFile(sessionFor(signal),hash);
  file.paint?.abort();
  const job=file.paint=new AbortController();
  const pdf=await file.pdf;
  job.signal.throwIfAborted();
  return {pdf,signal:job.signal,draw:(canvas,r,width)=>drawRegion(file,pdf,job.signal,canvas,r,width)};
}

async function regionsFor(doc,signal){
  const session=sessionFor(signal),key=doc.hash+'#'+doc.count;
  if(session.maps.has(key))return session.maps.get(key);
  const file=activeFile(session,doc.hash),work=file.life.signal;
  const result=file.pdf.then(pdf=>detect(pdf,doc.count,{signal:work})).catch(()=>null);
  session.maps.set(key,result);
  const discard=()=>session.maps.delete(key);
  work.addEventListener('abort',discard,{once:true});
  const map=await result;
  work.removeEventListener('abort',discard);
  return work.aborted?null:map;
}

export async function findOriginal(row,signal){
  const {doc,number}=row;
  if(signal.aborted||!doc.hash||doc.deleted||doc.practicePaper||doc.generatedItem||
    row.question?.reviewed===true||doc.detected?.[number]?.reviewed===true)return;
  const map=await regionsFor(doc,signal),entry=map?.[number];
  if(!entry||signal.aborted||cropProblem({...doc,countKnown:true},number,entry,map))return;
  return entry;
}

// Only upgrade the numbered buttons when both the printed number and the
// complete sequence of choices agree. Complex layouts stay in the PDF.
export function originalChoices(row,record){
  if(record.regions.some(r=>r.shared)||!record.text||/[\uFFFD⑥-⑳]|밑줄\s*(?:친|그은)|(?:다음|위|아래)\s*(?:그림|도표|표|그래프)/u.test(record.text))return;
  const match=/^\s*(?:문\s*제?\s*)?(\d{1,3})\s*[.)．](?!\d)\s*/u.exec(record.text);
  if(!match||Number(match[1])!==row.number)return;
  const parsed=separateChoices(record.text.slice(match[0].length),row.notes);
  if(!parsed?.body.trim())return;
  const parts=readingParts(row.doc,row.number,['',parsed.body,'',...parsed.choices],row.paperHash);
  const clean=s=>s.trim().replace(/\s+([,?.!])/gu,'$1');
  return {body:parts.slice(0,3).filter(Boolean).map(clean).join('\n'),choices:parts.slice(3).map(clean)};
}
