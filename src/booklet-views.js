import {matchesBooklet} from './booklet-catalog.js';
import {readableNoteNumbers} from './study-resources.js';
import {identity,conflict} from './exam-identity.js';

export function bookletGroups(rows,s,resources,counts=new Map(),automatic=[]){
  const verified=new Map();
  for(const pair of s.verifiedBookletPairs||[])for(const edition of pair)verified.set(edition.id,{edition,groupId:pair[0].id});
  for(const editions of automatic){
    // Exact inferred mappings can extend an imported pair to more forms while
    // retaining its existing preference ID. Conflicting imported sets win.
    const imported=new Set(editions.map(e=>verified.get(e.id)?.groupId).filter(Boolean));
    if(imported.size>1)continue;
    const groupId=[...imported][0]||editions[0].id;
    for(const edition of editions)if(!verified.has(edition.id))verified.set(edition.id,{edition,groupId});
  }
  if(!verified.size)return new Map();
  const possible=new Map();
  for(const {d} of rows){
    if(d.deleted||resources.aliases.has(d.id)||resources.exactCopies.has(d.id))continue;
    const p=resources.paperFor(d),match=verified.get(p?.id);
    if(!match||!matchesBooklet(p,match.edition))continue;
    if(d.hash!==p.pdfHash||d.subject!==p.subject||conflict(identity(d),identity(p))||d.form&&d.form!==p.form||
      d.year&&String(d.year)!==p.year||d.count!==p.count)continue;
    if(!possible.has(match.groupId))possible.set(match.groupId,[]);
    possible.get(match.groupId).push({d,p});
  }
  const byDoc=new Map();
  if(!possible.size)return byDoc;
  const practiced=new Set(s.sessions.filter(a=>a.solvedAt||a.grading?.confirmed||a.grading?.wrong?.length||Object.keys(a.grading?.details||{}).length).map(a=>a.doc));
  const attempts=new Map(s.sessions.map(a=>[a.id,a.doc]));
  for(const event of s.events)practiced.add(attempts.get(event.session));
  for(const [groupId,entries] of possible){
    if(entries.length<2||new Set(entries.map(e=>e.p.id)).size!==entries.length)continue;
    const choice=s.bookletPreferences?.find(r=>r.id===groupId)?.paperId;
    const options=entries.map(({d,p})=>{
      const studied=[d,...resources.originalsFor(d),p].some(doc=>practiced.has(doc.id));
      const notes=readableNoteNumbers(resources.notesFor(d),p.count).size;
      const answer=counts.get(p.contentHash);
      const final=answer?answer.final===p.count:!answer?.unreadable;
      const score=Number(final)*p.count+notes;
      return {id:d.id,paperId:p.id,form:p.form,studied,notes,score,complete:final&&notes===p.count,linked:final&&!d.bankOnly};
    }).sort((a,b)=>Number(b.paperId===choice)-Number(a.paperId===choice)||Number(b.studied)-Number(a.studied)||
      Number(b.complete)-Number(a.complete)||Number(b.linked)-Number(a.linked)||b.score-a.score||b.notes-a.notes||a.form.localeCompare(b.form,'ko',{numeric:true})||a.paperId.localeCompare(b.paperId));
    const group={id:groupId,options,representative:options[0]};
    for(const row of options)byDoc.set(row.id,group);
  }
  return byDoc;
}
export function collapseBooklets(rows,groups){
  const available=new Set(rows.map(r=>r.d.id));
  return rows.filter(({d})=>{
    const g=groups.get(d.id);return !g||g.options.find(o=>available.has(o.id))?.id===d.id;
  });
}

// An opt-in library view: title and verified group must both match. The
// edited/hidden/trash views and all underlying document records are unchanged.
export function hideUnexplainedBookletCopies(rows,groups,hasSolution=()=>false){
  const eligible=new Map(),protectedIds=new Set();
  for(const {d} of rows){
    const g=groups.get(d.id);
    if(!g||!d.title)continue;
    const o=g.options.find(o=>o.id===d.id);
    if(!o||!(o.notes>0||hasSolution(d.id)))continue;
    protectedIds.add(d.id);
    if(!eligible.has(g.id))eligible.set(g.id,new Set());
    eligible.get(g.id).add(d.title);
  }
  return rows.filter(({d})=>protectedIds.has(d.id)||!eligible.get(groups.get(d.id)?.id)?.has(d.title));
}
