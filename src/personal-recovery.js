import {archiveHashes,bankHashes} from './official-model.js';
import {materialIndex} from './materials.js';
import {makeZip,openZip} from './archive-zip.js';
import {transaction,get,entries,hash} from './db.js';
import {captureEdits,markEdits} from './replica.js';
import {download} from './backup.js';
import {validate} from './model.js';
import {checkNotes} from './study-exchange.js';
import {retirement} from './personal-sync.js';

const prefix='personal-recovery:1:',summary='personal-history:1:';
const fileKey=key=>'personal-file:1:'+key;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// A confirmed resource type does not establish that its pages contain commentary alone.
export function dedicatedSolution(d){
  if(d?.type!=='해설지'||d.combined)return false;
  const mixed=/혼합|문제.{0,3}(?:정답|해설)|정답.{0,3}해설/;
  if(mixed.test([d.filename,d.title].join(' ')))return false;
  const only=/해설\s*(?:전용|만)(?:\s|$|[·(])/;
  return Boolean(d.linkEvidence?.length&&d.linkEvidence.every(e=>
    e.kind==='해설지'&&e.allow&&!e.blocked&&only.test(e.role||'')&&!mixed.test(e.role)));
}

export function cleanDocuments(s,index,covered,newKeys,canonical,journal,answerProofs,bulkPending=false){
  const documents=[...s.documents,...index.virtual],active=new Set(covered);
  const owners=new Map(),info=materialIndex(documents);
  const byOfficial=new Map((s.officialPapers||[]).map(p=>[p.id,p]));
  const protectedHashes=new Set([...(s.officialPapers||[]).flatMap(bankHashes),...(s.worksheets||[]).flatMap(w=>[w.hash,w.inkPaper?.hash].filter(Boolean))]);
  const held=new Set(),remove=new Set();
  for(const g of info.groups.values())for(const d of g.solutions){
    const links=owners.get(d.id)||[];links.push(g.paper);owners.set(d.id,links);
  }
  for(const [id,parents] of owners){
    const d=info.byId.get(id);
    // A file can contain questions/answer sheets even when a companion link calls it an explanation.
    const clearRole=dedicatedSolution(d);
    const distinct=[...new Map(parents.map(p=>[index.paperFor(p)?.id||p.id,p])).values()];
    const parent=distinct[0],bank=parent&&(index.paperFor(parent)||byOfficial.get(parent.id));
    const key=n=>bank?bank.id+'-Q'+n:parent.id+'#'+n;
    if(!parent||!Array.from({length:parent.count},(_,i)=>key(i+1)).some(k=>newKeys.has(k)))continue;
    const sessions=s.sessions.filter(a=>a.doc===id);
    const emptyImportSession=a=>a.id===d.session&&Object.keys(a).every(k=>['id','doc','date'].includes(k))&&
      !s.events.some(e=>e.session===a.id)&&!(s.removedMistakes||[]).some(b=>b.events.some(e=>e.session===a.id));
    if(bulkPending||!clearRole||distinct.length!==1||info.groups.get(parent.id)?.status?.solutions?.state!=='연결 완료'||
        protectedHashes.has(d.hash)||s.documents.some(x=>x.id!==id&&x.hash===d.hash)||
        !bank||!answerProofs.get(bank.answerHash)||bank.available!==bank.count||!Array.from({length:bank.count},(_,i)=>key(i+1)).every(k=>active.has(k))||
        d.fileMissing||d.externalRegions||d.deleted||
        s.questions.some(q=>q.doc===id||q.solution?.doc===id&&!active.has(canonical(q.id)))||
        !sessions.every(emptyImportSession)||(s.worksheets||[]).some(w=>w.refs.some(r=>r.doc===id))||
        (s.collectionPlans||[]).some(w=>w.refs.some(r=>r.doc===id))||
        (s.outputLog||[]).some(row=>row.doc===id)||s.documents.some(x=>x.answerId===id||x.answerIds?.includes(id)||
          x.solutionIds?.includes(id)&&!parents.includes(x))||
        (d.linkEvidence||[]).some(e=>!parents.some(p=>p.hash===e.paper))){
      held.add(id);continue;
    }
    journal.documents.push(d);(journal.owners??={})[d.id]=bank.id;journal.emptySessions.push(...sessions);remove.add(id);
  }
  if(!remove.size)return held;
  s.documents=s.documents.filter(d=>!remove.has(d.id));
  s.sessions=s.sessions.filter(a=>!remove.has(a.doc));
  for(const p of s.documents)if(p.solutionIds?.some(id=>remove.has(id))){
    const before=p.solutionIds,after=before.filter(id=>!remove.has(id));journal.links.push({id:p.id,before,after});p.solutionIds=after;
  }
  for(const q of s.questions)if(q.solution&&remove.has(q.solution.doc)){
    const old=journal.questions.find(e=>e.id===q.id),before=old?old.before:q.solution;
    const after={...q.solution};delete after.doc;delete after.page;
    if(old)old.after=after;else journal.questions.push({id:q.id,before,after});
    q.solution=after;
  }
  return held;
}

// All metadata, old bytes and new rows commit in one IndexedDB transaction per batch.
export function persistJournal(stores,read,s,journal){
  const {meta,files}=stores;
  const before=journal.notes.length+journal.questions.length+journal.links.length+journal.documents.length;
  if(!before)return;
  (s.personalRetirements??=[]).push(retirement(journal));
  const kept=new Set(archiveHashes(s));
  for(const doc of journal.documents){
    if(kept.has(doc.hash))throw Error('공유 파일이므로 정리할 수 없습니다.');
    read(files.get(doc.hash),blob=>{
      if(!blob)throw Error('복구용 원본을 확보할 수 없어 이 배치를 중단했습니다.');
      meta.put(blob,fileKey(doc.hash));files.delete(doc.hash);
    });
    meta.delete('reader:'+doc.id);meta.delete('auto-regions:'+doc.id+':'+doc.hash);
  }
  if(journal.documents.length){
    const gone=new Set(journal.documents.map(d=>d.id));
    read(meta.get('library:recent'),rows=>{
      if(rows)meta.put(rows.filter(r=>!gone.has(r.id)).map(r=>gone.has(r.anchor)?{...r,anchor:r.id}:r),'library:recent');
    });
  }
  meta.put(journal,prefix+journal.id);
  meta.put({id:journal.id,at:journal.at,added:journal.added.length,notes:journal.notes.length,questions:journal.questions.length,documents:journal.documents.length},summary+journal.id);
}
export const history=()=>entries(summary);
const summaryRow=j=>({id:j.id,at:j.at,added:j.added.length,notes:j.notes.length,questions:j.questions.length,documents:j.documents.length,...(j.restoredAt?{restoredAt:j.restoredAt}:{})});
function verifyJournal(j){
  const validId=v=>typeof v==='string'&&v.length>0&&v.length<250;
  const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
  if(!j||!/^[-a-f0-9]{36}$/.test(j.id)||!Number.isFinite(Date.parse(j.at))||
    !['added','notes','documents','links','questions','emptySessions'].every(k=>Array.isArray(j[k])))throw Error('복구 배치 형식을 확인하세요.');
  checkNotes(j.notes);
  const removed=new Set(j.documents.map(d=>d.id));
  if(!j.added.length||j.added.some(n=>!digest(n.id)||n.revision!==n.id)||j.notes.some(n=>n.kind!=='explanation')||
    j.documents.some(d=>!validId(d.id)||!digest(d.hash)||d.type!=='해설지'||d.combined)||
    j.emptySessions.some(a=>!removed.has(a.doc)||!validId(a.id)||Object.keys(a).some(k=>!['id','doc','date'].includes(k)))||
    j.links.some(t=>!validId(t.id)||!Array.isArray(t.before)||!Array.isArray(t.after)||!same(t.before.filter(id=>!removed.has(id)),t.after))||
    j.questions.some(t=>{
      if(!validId(t.id)||!t.before||!t.after)return true;
      const restored={...t.before};
      if(t.after.text===undefined)delete restored.text;
      if((removed.has(restored.doc)||t.detachedHash&&digest(t.detachedHash))&&t.after.doc===undefined){delete restored.doc;delete restored.page}
      return !same(restored,t.after);
    }))throw Error('해설 이외의 변경이 있는 복구 파일입니다.');
}
export async function personalRecoveryFile(file){
  if(!/\.zip$/i.test(file.name))return null;
  const archive=await openZip(file),entry=archive.find(e=>e.path==='recovery.json');
  if(!entry)return null;
  if(entry.size>80*1024*1024)throw Error('복구 기록 크기 한도를 초과했습니다.');
  const data=JSON.parse(await (await entry.blob('application/json')).text());
  if(data?.format!=='yu-study-personal-recovery'||data.version!==1||!Array.isArray(data.journals)||data.journals.length>4000||
    new Set(data.journals.map(j=>j?.id)).size!==data.journals.length)throw Error('개인 해설 복구 ZIP의 기록을 확인하세요.');
  const files=new Map(archive.map(e=>[e.path,e])),jids=new Set(),needed=new Set();
  if(files.size!==archive.length)throw Error('복구 ZIP 안에 같은 경로가 두 번 있습니다.');
  for(const j of data.journals){verifyJournal(j);jids.add(j.id);for(const d of j.documents)needed.add(d.hash)}
  const blobs=new Map();
  for(const key of needed){
    const pdf=files.get('files/'+key);if(!pdf)throw Error('복구용 PDF가 누락되었습니다.');
    const blob=await pdf.blob();if(await hash(blob)!==key)throw Error('복구 PDF 바이트가 원본과 다릅니다.');blobs.set(key,blob);
  }
  return {count:jids.size,install:()=>transaction(['meta'],'readwrite',({meta},read)=>{
    for(const j of data.journals)read(meta.get(prefix+j.id),prior=>{
      if(prior){
        const base=t=>{const {restoredAt,...rest}=t;return rest};
        if(!same(base(prior),base(j)))throw Error('같은 복구 배치 ID에 다른 내용이 있습니다.');
        return;
      }
      meta.put(j,prefix+j.id);meta.put(summaryRow(j),summary+j.id);
    });
    for(const [key,blob] of blobs)meta.put(blob,fileKey(key));
  })};
}
export async function recoveryZip(){
  const rows=await history();
  if(!rows.length)throw Error('교체된 기존 해설이 없습니다.');
  const journals=[],keys=new Set();
  for(const row of rows){
    const journal=await get('meta',prefix+row.id);
    if(!journal)throw Error('복구 기록 일부를 읽지 못했습니다.');
    journals.push(journal);for(const d of journal.documents)keys.add(d.hash);
  }
  async function* members(){
    yield {path:'recovery.json',blob:new Blob([JSON.stringify({format:'yu-study-personal-recovery',version:1,journals})],{type:'application/json'})};
    for(const key of keys){
      const blob=await get('meta',fileKey(key));if(!blob||await hash(blob)!==key)throw Error('복구 PDF의 무결성을 확인하세요.');
      yield {path:'files/'+key,blob};
    }
  }
  return makeZip(members());
}
export async function downloadRecovery(){download(await recoveryZip(),'Yu-study-개인해설-교체복구.zip')}
export async function undoLastReplacement(){
  const records=(await history()).filter(r=>!r.restoredAt).sort((a,b)=>b.at.localeCompare(a.at));
  const record=records[0];if(!record)throw Error('복구할 교체 기록이 없습니다.');
  return transaction(['meta','files'],'readwrite',({meta,files},read)=>read(meta.get(prefix+record.id),j=>{
    if(!j||j.restoredAt)throw Error('복구 기록이 변경되었습니다.');
    read(meta.get('archive'),s=>{
      const before=captureEdits(s),notes=new Map(s.studyNotes.map(n=>[n.id,n])),qs=new Map(s.questions.map(q=>[q.id,q])),docs=new Map(s.documents.map(d=>[d.id,d]));
      if(j.added.some(n=>!notes.get(n.id)?.personalExplanation||notes.get(n.id).revision!==n.revision)||j.notes.some(n=>notes.has(n.id))||
        j.documents.some(d=>docs.has(d.id))||(j.emptySessions||[]).some(a=>s.sessions.some(v=>v.id===a.id))||
        j.questions.some(t=>!qs.has(t.id)||!same(qs.get(t.id).solution,t.after)||t.detachedHash&&
          !j.documents.some(d=>d.id===t.before.doc&&d.hash===t.detachedHash)&&docs.get(t.before.doc)?.hash!==t.detachedHash)||
        j.links.some(t=>!docs.has(t.id)||!same(docs.get(t.id).solutionIds,t.after)))throw Error('교체 후 편집된 항목이 있어 복구를 보류합니다. 복구 ZIP으로 원본을 확인하세요.');
      const added=new Set(j.added.map(n=>n.id));
      s.studyNotes=[...s.studyNotes.filter(n=>!added.has(n.id)),...j.notes];
      for(const t of j.questions)qs.get(t.id).solution=t.before;
      for(const t of j.links)docs.get(t.id).solutionIds=t.before;
      for(const d of j.documents){
        read(meta.get(fileKey(d.hash)),blob=>{if(!blob)throw Error('복구용 PDF를 찾지 못했습니다.');files.put(blob,d.hash)});
        s.documents.push(d);
      }
      s.sessions.push(...(j.emptySessions||[]));
      markEdits(s,before);j.restoredAt=new Date().toISOString();
      s.personalRetirements=[...(s.personalRetirements||[]).filter(row=>row.id!==j.id),retirement(j)];
      validate(s);meta.put(j,prefix+j.id);meta.put({...record,restoredAt:j.restoredAt},summary+j.id);meta.put(s,'archive');
    });
  }));
}
