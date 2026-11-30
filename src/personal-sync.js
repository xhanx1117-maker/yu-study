import {resourceIndex} from './study-resources.js';
import {materialIndex} from './materials.js';

// A stale records-only backup may still contain the previous explanation.
// Keep retirement markers small and scoped to exactly the old revision.
const stamp=n=>n.revision||n.updated||n.created;
export function retirement(j){
  return {id:j.id,at:j.at,added:j.added,notes:j.notes.map(n=>({id:n.id,revision:stamp(n)})),documents:j.documents.map(d=>({id:d.id,hash:d.hash,session:d.session||'',owner:j.owners?.[d.id]||''})),
    ...(j.restoredAt?{restoredAt:j.restoredAt}:{})};
}
export function checkRetirements(rows){
  const id=v=>typeof v==='string'&&v.length>0&&v.length<=250,sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
  if(!Array.isArray(rows)||rows.length>30000||new Set(rows.map(r=>r?.id)).size!==rows.length||rows.some(r=>
    !id(r?.id)||!Number.isFinite(Date.parse(r.at))||r.restoredAt&&!Number.isFinite(Date.parse(r.restoredAt))||
    !Array.isArray(r.added)||!r.added.length||r.added.some(n=>!sha(n?.id)||n.revision!==n.id)||
    !Array.isArray(r.notes)||r.notes.some(n=>!id(n?.id)||!id(n.revision))||
    !Array.isArray(r.documents)||r.documents.some(d=>!id(d?.id)||!sha(d.hash)||typeof d.session!=='string'||typeof d.owner!=='string')))throw Error('해설 교체 기록을 확인하세요.');
}
export function mergeRetirements(current,incoming,remap,proofs){
  const records=new Map((current.personalRetirements||[]).map(row=>[row.id,row]));
  for(const item of incoming.personalRetirements||[]){
    const row={...item,documents:item.documents.map(d=>({...d,id:remap.get(d.id)||d.id}))},prior=records.get(row.id);
    if(!prior||String(row.restoredAt||'')>String(prior.restoredAt||''))records.set(row.id,row);
  }
  if(!records.size)return;
  current.personalRetirements=[...records.values()];
  // Apply chains from newest to oldest: replacing B after A still retires A
  // when a device merges an archive from before B was ever written.
  const notes=current.studyNotes||[],witness=new Set(notes.filter(n=>n.personalExplanation).map(n=>n.id));
  const removed=new Set(),retiredDocs=new Map(),byId=new Map(notes.map(n=>[n.id,n]));
  for(const r of [...records.values()].sort((a,b)=>b.at.localeCompare(a.at))){
    if(r.restoredAt){
      for(const item of r.added){
        const n=byId.get(item.id);if(n?.personalExplanation&&stamp(n)===item.revision&&n.created<=r.restoredAt)removed.add(item.id);
      }
      continue;
    }
    if(!r.added.some(n=>witness.has(n.id)))continue;
    for(const item of r.notes){
      const n=byId.get(item.id);
      if(n?.kind==='explanation'&&stamp(n)===item.revision)removed.add(n.id);
      witness.add(item.id);
    }
    for(const d of r.documents)retiredDocs.set(d.id,d);
  }
  current.studyNotes=notes.filter(n=>!removed.has(n.id));
  if(!retiredDocs.size)return;
  const index=resourceIndex(current,proofs),materials=materialIndex([...current.documents,...index.virtual]);
  const incompatible=new Set();
  for(const g of materials.groups.values()){
    const owner=index.paperFor(g.paper)?.id||g.paper.id;
    for(const d of [...g.solutions,...(g.status.solutions.candidates||[])]){
      const marker=retiredDocs.get(d.id);if(marker&&marker.owner!==owner)incompatible.add(d.id);
    }
  }
  const gone=new Set();
  for(const d of current.documents){
    const old=retiredDocs.get(d.id);
    if(!old||!old.owner||incompatible.has(d.id)||old.hash!==d.hash||d.type!=='해설지'||d.combined||d.externalRegions||d.session&&d.session!==old.session)continue;
    if(current.documents.some(p=>p.id!==d.id&&(p.hash===d.hash||p.answerId===d.id||p.answerIds?.includes(d.id)||p.solutionIds?.includes(d.id)))||
      current.questions.some(q=>q.doc===d.id||q.solution?.doc===d.id)||current.sessions.some(a=>a.doc===d.id&&(a.id!==d.session||Object.keys(a).some(k=>!['id','doc','date'].includes(k))))||
      (current.worksheets||[]).some(w=>w.refs.some(r=>r.doc===d.id))||(current.collectionPlans||[]).some(w=>w.refs.some(r=>r.doc===d.id)))continue;
    // A newly edited or reused companion must survive the merge.
    if(Object.values(d.editVersions||{}).length||d.linkEvidence?.some(e=>e.kind!=='해설지'))continue;
    gone.add(d.id);
  }
  current.documents=current.documents.filter(d=>!gone.has(d.id));current.sessions=current.sessions.filter(a=>!gone.has(a.doc));
}
