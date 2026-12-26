import {materialIndex,materialKind} from './materials.js';
import {resourceIndex} from './study-resources.js';
import {excludeCards} from './library-cards.js';
import {isCourtExam} from './library-labels.js';

// Resolve references as if the selected originals were restored. Trashing a key
// must not make its live references disappear from the purge check.
export function courtPaperIds(s){return s.documents.filter(d=>materialKind(d)==='문제지'&&isCourtExam(d)).map(d=>d.id)}
export function trashPlan(s,ids,{scope='trash'}={}){
  const wanted=new Set(ids),court=scope==='court'?new Set(courtPaperIds(s)):null;
  const targets=s.documents.filter(d=>wanted.has(d.id)&&(court?court.has(d.id):d.deleted)),protectedIds=new Set();
  const targetIds=new Set(targets.map(d=>d.id));
  const paperIds=new Set(targets.filter(d=>materialKind(d)==='문제지').map(d=>d.id));
  for(const w of s.worksheets||[])for(const r of w.refs)protectedIds.add(r.doc);
  const index=materialIndex(s.documents.map(d=>d.deleted?{...d,deleted:false}:d));
  for(const d of s.documents)if(!targetIds.has(d.id)){
    for(const id of [d.answerId,...(d.answerIds||[]),...(d.solutionIds||[])])if(id)protectedIds.add(id);
    const group=index.groups.get(d.id);
    if(group)for(const linked of [...group.answers,...group.solutions])protectedIds.add(linked.id);
  }
  for(const q of s.questions)if(q.solution?.doc&&!paperIds.has(q.doc))protectedIds.add(q.solution.doc);
  const eligible=targets.filter(d=>!protectedIds.has(d.id)),removing=new Set(eligible.map(d=>d.id));
  const stats=new Map(eligible.map(d=>[d.id,{id:d.id,hash:d.hash,questions:0,events:0,reviews:0,trash:0,sessions:0}]));
  if(s.officialPapers?.length){
    const index=resourceIndex(s);
    for(const d of eligible){
      const paperId=index.deletedLinks.get(d.id)||d.officialPaperId;
      if(paperId)stats.get(d.id).paperId=paperId;
    }
    const local=new Set(s.documents.map(d=>d.id));
    if(!court)for(const d of index.virtualTrash)if(wanted.has(d.id)&&!local.has(d.id)){
      stats.set(d.id,{id:d.id,bankOnly:true,hash:d.contentHash,paperId:d.id,questions:0,events:0,reviews:0,trash:0,sessions:0});
    }
  }
  const questions=new Map();
  for(const q of s.questions)if(removing.has(q.doc)){const row=stats.get(q.doc);row.questions++;questions.set(q.id,row)}
  for(const e of s.events)if(questions.has(e.q))questions.get(e.q).events++;
  for(const r of s.reviews)if(questions.has(r.q))questions.get(r.q).reviews++;
  for(const a of s.sessions||[])if(removing.has(a.doc))stats.get(a.doc).sessions++;
  for(const b of s.removedMistakes||[])for(const e of b.events)if(questions.has(e.q))questions.get(e.q).trash++;
  const held=new Set(s.documents.filter(d=>!removing.has(d.id)).map(d=>d.hash));
  for(const paper of s.officialPapers||[])for(const key of bankHashes(paper))held.add(key);
  for(const w of s.worksheets||[]){held.add(w.hash);if(w.inkPaper)held.add(w.inkPaper.hash)}
  let bytes=0;for(const d of eligible)if(!held.has(d.hash)){bytes+=d.size||0;held.add(d.hash)}
  return {rows:[...stats.values()].sort((a,b)=>Number(paperIds.has(b.id))-Number(paperIds.has(a.id))),protectedCount:targets.length-eligible.length,bytes};
}
export function removeSources(s,items){
  // Never recreate the same paper from the catalogue or remove shared assets.
  excludeCards(s,items.map(row=>row.paperId).filter(Boolean));
  const ids=new Set(items.filter(row=>!row.bankOnly).map(row=>row.id));
  if(!ids.size)return;
  const qs=new Set(s.questions.filter(q=>ids.has(q.doc)).map(q=>q.id));
  s.documents=s.documents.filter(d=>!ids.has(d.id));
  s.questions=s.questions.filter(q=>!qs.has(q.id));s.sessions=s.sessions.filter(a=>!ids.has(a.doc));
  s.events=s.events.filter(e=>!qs.has(e.q));s.reviews=s.reviews.filter(r=>!qs.has(r.q));
  if(s.removedMistakes)s.removedMistakes=s.removedMistakes.map(b=>({...b,events:b.events.filter(e=>!qs.has(e.q))})).filter(b=>b.events.length);
}
import {bankHashes} from './official-model.js';
