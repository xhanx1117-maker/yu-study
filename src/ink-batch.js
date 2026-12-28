import {validInkStack,draftStorageKey,removedInkKey,keyOf,verifyBrushPages,needsBrushCheck} from './ink-records.js';
import {usableStroke} from './ink-model.js';
import {transaction} from './db.js';
import {revisionKey} from './study-store.js';

const conflict=()=>Error('여러 쪽의 필기를 함께 저장하지 못했어요. 변경된 회차와 필기를 확인해 주세요.');
const invalid=()=>Error('여러 쪽의 필기 구성이나 크기를 확인해 주세요.');
// Order matters in arrays but not in dictionaries crossing WebKit.
export function same(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
}
const limit=16*1024*1024;
export function decodeBatch(raw){
  if(typeof raw!=='string')return raw;
  if(raw.length>limit||new TextEncoder().encode(raw).length>limit)throw invalid();
  return JSON.parse(raw);
}
function parse(s,data,wireChecked){
  const {sequence,members,pages}=data;
  if(data.inkBrush!==undefined||data.inkMask!==undefined||!Number.isSafeInteger(sequence)||sequence<1||!Array.isArray(members)||members.length<2||
     !Array.isArray(pages)||pages.length!==members.length||(!wireChecked&&new TextEncoder().encode(JSON.stringify(data)).length>limit))throw invalid();
  const byPage=new Map(pages.map(p=>[p.page,p]));
  return members.map((page,i)=>{
    const p=byPage.get(page);
    if(!p||!Number.isSafeInteger(page)||page<1||(i&&page<=members[i-1])||!s.writablePage(page))throw invalid();
    const {strokes,pencilKit,inkStack,inkBrush,inkMask}=p;
    if(inkBrush!==undefined&&p.projection!==undefined&&p.projection!==2)throw invalid();
    if(!Array.isArray(strokes)||strokes.length>30000||!strokes.every(usableStroke)||!validInkStack(inkStack,pencilKit)||
       typeof pencilKit!=='string'||!!strokes.length!==!!pencilKit||!/^[A-Za-z0-9+/]*={0,2}$/.test(pencilKit)||pencilKit.length%4)throw invalid();
    return {page,strokes,projection:2,...(pencilKit?{pencilKit}:{}),...(inkStack?{inkStack}:{}),
      ...(inkBrush!==undefined?{inkBrush}:{}),...(inkMask!==undefined?{inkMask}:{})};
  });
}

// The native FIFO retains the same sequence until it receives an acknowledgement.
export async function receiveBatch(s,data,wireChecked=false){
  const rows=parse(s,data,wireChecked),store=s.store,previous=s.lastBatch;
  const {scope,sequence}=data;
  const live=()=>s.valid()&&!s.closed&&s.store===store&&s.scope===scope;
  const replay=previous?.sequence===sequence;
  if(replay){
    if(previous.store!==store||!same(previous.rows,rows))throw conflict();
  }else{
    if((previous&&!previous.done)||sequence!==(previous?.sequence||0)+1)throw conflict();
    // Validate before reserving a sequence or retrying a failed prerequisite.
    const snapshot=structuredClone(rows);
    for(const row of snapshot)store.assertWritable(row.page,row);
    if(snapshot.some(needsBrushCheck))await verifyBrushPages(snapshot);
    if(!live())throw conflict();
    s.lastBatch={sequence,store,rows:snapshot,done:false};
  }
  const batch=s.lastBatch;
  if(store.error)await store.retry();
  if(s.retryDraft)await s.retryDraft();
  await s.prepareBatch?.();
  await s.flush();
  if(!live())throw conflict();
  batch.plan??=store.planBatch(batch.rows,s.initialAnswer?.());
  await store.commitBatch(batch.plan,live,s.batchDraft);
  await s.flush();
  batch.done=true;
}

// Whole-archive replacement can remove an attempt without a deletion key.
// Bind to its owning paper at open, not to the last selected round or grade.
export function roundOwner(archive,{attempt,hash}){
  const session=archive?.sessions?.find(a=>a.id===attempt);
  let owner;
  if(session){
    const doc=archive.documents.find(d=>d.id===session.doc);
    if(!doc||doc.deleted||doc.hash!==hash||session.kind==='worksheet')return;
    owner={paper:doc.id,date:session.date,subject:doc.subject,count:doc.count};
  }
  for(const w of archive?.worksheets||[]){
    const a=w.attempts?.find(a=>a.id===attempt);
    if(!a||(!w.inkPaper&&!a.board))continue;
    if(owner||(w.inkPaper?.hash||w.hash)!==hash)return;
    owner={sheet:w.id,created:a.created,subject:a.gradedSubject,refs:w.refs.map(r=>[r.doc,r.number,r.occurrence])};
  }
  return owner;
}

// Compare ownership, all before-images and all targets under one IDB write lock.
export function writeBatch({entries:plan,applied},live,draft,owner){
  const {attempt,hash,number}=plan[0].target;
  return transaction(['meta'],'readwrite',({meta},read)=>{
    read(meta.get('archive'),archive=>{
      const owned=number?archive?.worksheets?.some(w=>w.practiceRunId===attempt):
        owner&&same(owner,roundOwner(archive,plan[0].target));
      if(!owned){
        if(!number||draft?.token!==attempt)throw conflict();
        read(meta.get(draftStorageKey(draft)),current=>{
          if(current?.token!==attempt||current.revision!==draft.revision)throw conflict();
          compare();
        });
      }else compare();
    });
    function compare(){
      read(meta.getKey(removedInkKey(attempt,hash)),removed=>{
        if(removed!==undefined)throw conflict();
        const records=[];
        for(const {target} of plan)read(meta.get(keyOf(target)),row=>{
          records.push(row);
          if(records.length!==plan.length)return;
          if(!live())throw conflict();
          if(plan.every((p,i)=>same(p.target,records[i])))return;
          if(applied||!plan.every((p,i)=>same(p.base,records[i])))throw conflict();
          for(const p of plan)meta.put(p.target,keyOf(p.target));
          meta.put(crypto.randomUUID(),revisionKey);
        });
      });
    }
  });
}
