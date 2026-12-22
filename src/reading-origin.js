import {get} from './db.js';
import {cropProblem} from './region-records.js';
import {openPdf,detect} from './pdf.js';
import {readingParts} from './official-shared-prompts.js';
import {separateChoices} from './choice-compare.js';

// Older imports can have complete notes but no saved question regions.
// Share one in-flight PDF read per dialog. Keep it local to the reader, so
// viewing an explanation never changes user-reviewed crops or grading data.
const sessions=new WeakMap();
async function read(doc,signal){
  const file=await get('files',doc.hash);
  if(!file||signal.aborted)return;
  const pdf=await openPdf(file,undefined,signal);
  try{return await detect(pdf,doc.count,{signal})}
  finally{await pdf.destroy()}
}
async function regionsFor(doc,signal){
  let session=sessions.get(signal);
  if(!session){
    session={maps:new Map()};
    sessions.set(signal,session);
    signal.addEventListener('abort',()=>{session.work?.abort();session.maps.clear()},{once:true});
  }
  const key=doc.hash+'#'+doc.count;
  if(session.maps.has(key))return session.maps.get(key);
  session.work?.abort();
  const work=session.work=new AbortController();
  const result=read(doc,work.signal).catch(()=>null);
  session.maps.set(key,result);
  work.signal.addEventListener('abort',()=>session.maps.delete(key),{once:true});
  const map=await result;
  if(session.work===work)session.work=null;
  return map;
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
