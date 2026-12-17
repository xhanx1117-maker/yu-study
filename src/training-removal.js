import {archiveHashes} from './official-model.js';

// The ID is deterministic for a PDF, its questions and the study day. A new
// copy saved later on that same day must survive a merge with an older backup.
const key=({id,hash,created})=>JSON.stringify([id,hash,created]);
export function checkTrainingRemovals(rows){
  const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
  if(!Array.isArray(rows)||rows.some(r=>!digest(r?.id)||!digest(r.hash)||typeof r.created!=='string'||!Number.isFinite(Date.parse(r.created)))||
    new Set(rows.map(key)).size!==rows.length)throw Error('삭제한 약점 훈련지 정보를 확인하세요.');
}
export function canRemoveTraining(s,w){
  return Boolean(w?.training&&!w.attempts.length&&!s.sessions.some(a=>a.worksheetId===w.id));
}
function removeSelected(s,gone){
  if(!gone.size)return [];
  const hashes=new Set();
  s.worksheets=s.worksheets.filter(w=>{
    if(!gone.has(w.id))return true;
    hashes.add(w.hash);return false;
  });
  // Only this sheet's own output reservations may be released. Never infer
  // ownership from a title, a question number or a shared PDF.
  if(s.outputLog)s.outputLog=s.outputLog.filter(e=>
    e.sheetIds?.length!==1||!gone.has(e.sheetIds[0])||e.originalSession||e.repeatSession);
  const kept=new Set(archiveHashes(s));
  return [...hashes].filter(h=>!kept.has(h));
}

// Run after merging attempts and sessions. Even a partial grade on another
// device takes precedence over a removal of the previously blank sheet.
export function reconcileTrainingRemovals(s,incoming={}){
  if(!s.removedTraining?.length&&!incoming.removedTraining?.length)return [];
  const removed=new Map([...(s.removedTraining||[]),...(incoming.removedTraining||[])].map(r=>[key(r),r]));
  s.removedTraining=[...removed.values()];
  const copies=new Map((incoming.worksheets||[]).map(w=>[w.id,w]));
  const gone=new Set();
  for(const w of s.worksheets||[]){
    if(!removed.has(key(w))||!canRemoveTraining(s,w))continue;
    const copy=copies.get(w.id);
    if(copy&&!removed.has(key(copy))){w.created=copy.created;continue}
    gone.add(w.id);
  }
  return removeSelected(s,gone);
}

export async function removeTraining(expected){
  const {exclusive,transaction}=await import('./db.js');
  return exclusive(()=>transaction(['meta','files'],'readwrite',({meta,files},read)=>{
    read(meta.get('bulk:active'),active=>{
      if(active)throw Error('자료 가져오기를 마친 후 다시 시도하세요.');
      read(meta.get('archive'),s=>{
        const live=s?.worksheets?.find(w=>w.id===expected.id);
        if(!canRemoveTraining(s,live)||key(live)!==key(expected))
          throw Error('훈련지가 바뀌었거나 채점 기록이 있어요. 삭제하지 않았어요.');
        const {id,hash,created}=live;
        const history=s.removedTraining??=[];
        if(!history.some(r=>key(r)===key(live)))history.push({id,hash,created});
        for(const h of removeSelected(s,new Set([id])))files.delete(h);
        meta.put(s,'archive');
      });
    });
  }));
}
