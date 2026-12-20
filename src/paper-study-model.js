import {editionSubjects} from './guide-editions.js';
import {versioned} from './replica.js';

// An OX mark is not a new exam attempt. Keep both source and printed order
// intact across backup, regrading and duplicate-PDF remapping.
export const oxSubject=s=>s==='행정법'||s==='행정학';
export const oxKey=r=>JSON.stringify([r.doc,r.hash,r.number,r.option]);
const idOk=v=>typeof v==='string'&&v.length>0&&v.length<=512;
const hashOk=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const dayOk=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const validRef=r=>r&&idOk(r.doc)&&hashOk(r.hash)&&Number.isSafeInteger(r.number)&&r.number>0&&
  Number.isInteger(r.option)&&r.option>=1&&r.option<=10;
const revisions=r=>idOk(r.revision)&&(!r.parents||Array.isArray(r.parents)&&r.parents.every(idOk));
function requireValid(ok){
  if(!ok)throw Error('필기노트 연결 또는 OX 복습 자료를 확인하세요.');
}
export function validatePaperStudy(s){
  if(s.studyGuides!==undefined){
    requireValid(s.studyGuides&&typeof s.studyGuides==='object'&&!Array.isArray(s.studyGuides));
    for(const [subject,file] of Object.entries(s.studyGuides))requireValid(hashOk(file)&&editionSubjects(file).includes(subject));
  }
  for(const [list,key] of [[s.oxMarks,oxKey],[s.oxPapers,p=>p.id]]){
    if(list===undefined)continue;
    requireValid(Array.isArray(list));
    const seen=new Set();
    for(const r of list){
      requireValid(r&&revisions(r)&&!seen.has(key(r)));seen.add(key(r));
      if(list===s.oxMarks)requireValid(validRef(r)&&typeof r.keep==='boolean'&&dayOk(r.updated));
      else{
        requireValid(idOk(r.id)&&oxSubject(r.subject)&&dayOk(r.created)&&hashOk(r.problem)&&hashOk(r.solution)&&
          r.problem!==r.solution&&Array.isArray(r.refs)&&r.refs.length>0&&r.refs.length<=100&&
          r.refs.every(x=>validRef(x)&&hashOk(x.fingerprint))&&new Set(r.refs.map(x=>x.fingerprint)).size===r.refs.length);
        requireValid((r.wrong===undefined)===(r.graded===undefined));
        if(r.wrong!==undefined)requireValid(dayOk(r.graded)&&Array.isArray(r.wrong)&&new Set(r.wrong).size===r.wrong.length&&
          r.wrong.every(n=>Number.isInteger(n)&&n>=1&&n<=r.refs.length));
      }
    }
  }
}
export const paperStudyHashes=s=>[...Object.values(s.studyGuides||{}),...(s.oxPapers||[]).flatMap(p=>[p.problem,p.solution])];
const nextVersion=old=>({revision:crypto.randomUUID(),parents:old?[...new Set([...(old.parents||[]),old.revision])]:[]});
export function changeBookmark(s,ref,keep,priorRevision){
  const marks=s.oxMarks??=[],key=oxKey(ref),idx=marks.findIndex(x=>oxKey(x)===key),old=marks[idx];
  const paper=s.officialPapers?.find(d=>d.id===ref.doc);
  const card=paper&&s.libraryCards?.find(c=>c.id===paper.id);
  const doc=s.documents.find(d=>d.id===ref.doc)||(paper&&!card?.deleted&&!card?.excluded&&{...paper,hash:paper.pdfHash});
  if(!validRef(ref)||!doc||doc.deleted||doc.hash!==ref.hash||!oxSubject(doc.subject)||doc.count<ref.number)
    throw Error('문제지 원본을 다시 확인해 주세요.');
  if(old?.revision!==priorRevision&&old?.keep!==keep)throw Error('다른 창에서 표시를 바꿨어요. 문항을 다시 열어 주세요.');
  const {doc:id,hash,number,option}=ref;
  const mark={doc:id,hash,number,option,keep,updated:new Date().toISOString(),...nextVersion(old)};
  if(idx<0)marks.push(mark);else marks[idx]=mark;
  return mark;
}
export function storeOx(s,record){
  validatePaperStudy({oxPapers:[record]});
  if(!s.oxPapers?.some(p=>p.id===record.id))(s.oxPapers??=[]).push(record);
}
export function markOx(s,original,wrong){
  const row=s.oxPapers?.find(p=>p.id===original.id);
  if(!row||row.revision!==original.revision)throw Error('저장된 복습지를 다시 열어 주세요.');
  const next={...row,...nextVersion(row),wrong:[...wrong].sort((a,b)=>a-b),graded:new Date().toISOString()};
  validatePaperStudy({oxPapers:[next]});Object.assign(row,next);
  return next;
}
export function mergePaperStudy(local,remote,docs,choices){
  if(remote.studyGuides)local.studyGuides={...remote.studyGuides,...local.studyGuides};
  const ref=r=>({...r,doc:docs.get(r.doc)||r.doc});
  for(const field of ['oxMarks','oxPapers']){
    if(!remote[field])continue;
    const paper=field==='oxPapers',key=paper?r=>r.id:oxKey;
    const rows=new Map((local[field]||[]).map(r=>[key(r),r]));
    for(const incoming of remote[field]){
      const row=paper?{...incoming,refs:incoming.refs.map(ref)}:ref(incoming);
      const old=rows.get(key(row));
      if(paper&&old)requireValid(old.problem===row.problem&&old.solution===row.solution);
      rows.set(key(row),versioned(old,row,paper?'OX 복습지 채점':'선지 책갈피',choices));
    }
    local[field]=[...rows.values()];
  }
}
