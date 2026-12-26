// Original papers own their attempts, but not the question catalogue, notes
// or worksheet attempts. Keep just an identifier and the PDF fingerprint so
// merging an older backup cannot bring a removed attempt back to life.
export function checkRemovedRounds(s){
  if(s.removedPaperRounds===undefined)return;
  const rows=s.removedPaperRounds,live=new Set(s.sessions.map(a=>a.id));
  if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.id!=='string'||!r.id||r.id.length>1024||
    !/^[a-f0-9]{64}$/.test(r.hash)||live.has(r.id))||new Set(rows.map(r=>r.id)).size!==rows.length)
    throw Error('삭제된 풀이 회차 정보를 확인하세요.');
}

export const paperRounds=(s,id)=>s.sessions.filter(a=>a.doc===id&&a.kind!=='worksheet');

export function reconcileRemovedRounds(s,incoming=[]){
  if(!incoming.length&&!s.removedPaperRounds?.length)return;
  const removed=new Map(),legacyReviews=new Set(),docs=new Map(s.documents.map(d=>[d.id,d])),affected=new Set();
  const conflict=()=>Error('다른 시험지의 회차와 겹쳐 삭제하지 않았어요.');
  for(const {id,hash} of [...(s.removedPaperRounds||[]),...incoming]){
    if(removed.has(id)&&removed.get(id)!==hash)throw conflict();
    removed.set(id,hash);
  }
  s.removedPaperRounds=Array.from(removed,([id,hash])=>({id,hash}));
  s.sessions=s.sessions.filter(a=>{
    if(!removed.has(a.id))return true;
    if(a.kind==='worksheet'||docs.get(a.doc)?.hash!==removed.get(a.id))throw conflict();
    if(a.kind==='review'){
      // Older single-question reviews did not yet store their session ID.
      const mark=s.events.find(e=>e.session===a.id);
      if(mark){
        const matches=s.reviews.filter(r=>!r.session&&!r.worksheetAttempt&&r.outcome==='오답'&&r.date===a.date&&r.q===mark.q);
        if(matches.length===1)legacyReviews.add(matches[0].id);
      }
    }
    affected.add(a.doc);return false;
  });
  const keep=row=>!removed.has(row.session);
  s.events=s.events.filter(keep);
  s.reviews=s.reviews.filter(r=>keep(r)&&!legacyReviews.has(r.id));
  if(s.mistakeChanges)for(const key of Object.keys(s.mistakeChanges)){
    const [event]=JSON.parse(key);
    if(removed.has(event.slice(0,event.lastIndexOf('#'))))delete s.mistakeChanges[key];
  }
  if(s.removedMistakes)s.removedMistakes=s.removedMistakes.map(b=>({...b,events:b.events.filter(keep)})).filter(b=>b.events.length);
  if(s.studyModes)s.studyModes=s.studyModes.filter(r=>!r.id.startsWith('paper:')||!removed.has(r.id.slice(6)));
  // Print receipts remain true, but cannot reopen a deleted round. Keep a
  // live reprint independently reachable when its original has been deleted.
  for(const item of s.outputLog||[]){
    if(removed.has(item.repeatSession))delete item.repeatSession;
    if(!removed.has(item.originalSession))continue;
    if(item.repeatSession&&s.sessions.some(a=>a.id===item.repeatSession))item.originalSession=item.repeatSession;
    else delete item.originalSession;
    delete item.repeatSession;
  }
  for(const d of docs.values()){
    if(!affected.has(d.id)&&!removed.has(d.session))continue;
    const rounds=paperRounds(s,d.id);
    if(!rounds.length){
      const fresh={id:crypto.randomUUID(),doc:d.id,date:new Date().toISOString()};
      s.sessions.push(fresh);rounds.push(fresh);
    }
    if(!rounds.some(a=>a.id===d.session))d.session=rounds.at(-1).id;
    if(d.studyState==='풀이 완료'&&!s.sessions.some(a=>a.doc===d.id&&a.solvedAt))delete d.studyState;
  }
}

export function removePaperRound(s,doc,target,selected){
  const d=s.documents.find(x=>x.id===doc.id&&!x.deleted&&x.hash===doc.hash);
  const list=paperRounds(s,doc.id),index=list.findIndex(a=>a.id===target.id),live=list[index];
  if(!d||!live||target.doc!==d.id||target.kind!==live.kind||live.date!==target.date||live.grading?.revision!==target.grading?.revision||live.solvedAt!==target.solvedAt)
    throw Error('회차가 변경됐어요. 시험지를 다시 열어 주세요.');
  const keep=list.find(a=>a.id===selected&&a!==live)||list[index-1]||list[index+1];
  if(keep)d.session=keep.id;
  reconcileRemovedRounds(s,[{id:live.id,hash:d.hash}]);
  return d.session;
}
