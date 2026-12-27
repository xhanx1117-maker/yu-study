import {same} from './ink-batch.js';
import {usableStroke} from './ink-model.js';
import {validInkStack} from './ink-records.js';

const stopped=()=>Error('이전 회차의 마지막 필기를 확인하지 못했어요. 화면에서 필기를 보관해 주세요.');

// Only a locked paper can start a retake. Keep its existing committed
// store, never reacquire a caller-specified attempt from the database.
export function beginHandoff(s,data){
  if(!s.scope||s.scope!==data.scope||!s.store||s.store.pending||s.store.error||s.batchDraft)throw stopped();
  if(typeof data.retakeID!=='string'||data.retakeID.length!==36)throw stopped();
  const info=s.packet();
  if(!info.locked||info.topic||!Number.isSafeInteger(info.sourceCount)||info.sourceCount<1)throw stopped();
  return {scope:s.scope,hash:info.hash,count:info.sourceCount,store:s.store,request:data.retakeID};
}
export function finishHandoff(s,prior){
  if(!s.scope||prior.scope===s.scope||prior.store===s.store||prior.hash!==s.packet().hash)throw stopped();
  const permit=crypto.randomUUID();
  s.inkHandoff={...prior,permit,target:s.scope,destination:s.store};
  return permit;
}

// InkStack.assembled stably sorts by layer. One untagged stroke goes
// immediately before the entire front run. Native tags index PK strokes:
// do not guess an insertion point from a split or missing portable segment.
function insertedBeforeFront(before,row){
  const lines=before.strokes,tags=before.inkStack,next=row.inkStack;
  if(before.projection!==2||!lines?.length||row.strokes.length!==lines.length+1||
     !tags?.length||!validInkStack(tags,before.pencilKit)||next?.length!==tags.length)return false;
  const first=tags.findIndex(t=>t[2]===1);
  if(first<0)return false;
  const cut=tags[first][0];
  // A canonical stack tags every front stroke, including the very last.
  // Require agreement on the count and reject ambiguous identical neighbours.
  if(cut+tags.length-first!==lines.length||same(row.strokes[cut],lines[cut])||
     (cut>0&&same(row.strokes[cut],lines[cut-1])))return false;
  for(let i=0;i<tags.length;i++){
    const [index,group,layer]=tags[i];
    if((i>0&&tags[i-1][2]>layer)||(layer===-1&&index!==i)||(layer===0&&group===0)||
       (i>=first&&index!==cut+i-first))return false;
    if(!same(next[i],[index+(i>=first?1:0),group,layer]))return false;
  }
  return lines.every((line,i)=>same(line,row.strokes[i+(i>=cut?1:0)]));
}

// Exactly one final page, append only. Use the normal atomic comparator
// (including archive ownership, deletion and the complete before-image).
// A lost reply may re-acknowledge only this same frozen plan.
export async function carryInk(s,op,data,active){
  const h=s.inkHandoff;
  if(!h&&op==='releaseTail'&&s.releasedInk&&data.permit===s.releasedInk&&data.scope===s.scope)return 'ok';
  const live=()=>active()&&s.inkHandoff===h&&s.scope===h.target&&s.store===h.destination;
  if(!h||!live()||data.permit!==h.permit||data.scope!==(op==='releaseTail'?h.target:h.scope))throw stopped();
  // The native sheet has confirmed dropping only the unsaved old tail.
  // The destination must still close normally, without discarding its data.
  if(op==='declineTail'){
    if(data.discard!==true||data.action!=='close')throw stopped();
    h.declined=true;
    return 'ok';
  }
  h.declined=false;
  if(op==='releaseTail'){
    if(!h.verified)throw stopped();
    s.releasedInk=h.permit;
    s.inkHandoff=undefined;
    return 'ok';
  }
  if(op==='flushTail'){
    h.verified=false;
    if(h.plan&&!h.plan.applied)throw stopped();
    await h.store.flush();
    if(h.plan)await h.store.commitBatch(h.plan,live);
    if(!live())throw stopped();
    h.verified=true;
    return 'ok';
  }
  const {page,strokes,pencilKit,inkStack}=data;
  if(op!=='inkTail'||!Number.isSafeInteger(page)||page<1||page>h.count||!s.writablePage(page)||
     typeof pencilKit!=='string'||!pencilKit||pencilKit.length>48*1024*1024||!/^[A-Za-z0-9+/]+={0,2}$/.test(pencilKit)||
     !Array.isArray(strokes)||!strokes.length||strokes.length>30000||!strokes.every(usableStroke)||
     !validInkStack(inkStack,pencilKit))throw stopped();
  const row={page,strokes,pencilKit,projection:2,...(inkStack?{inkStack}:{})};
  if(h.plan){
    if(!same(row,h.row))throw stopped();
  }else{
    h.store.assertWritable(page);
    const before=h.store.get(page),lines=before.strokes||[];
    if(before.attempt!==h.scope||before.hash!==h.hash||before.number!==0||
       strokes.length<=lines.length||pencilKit===before.pencilKit)throw stopped();
    const appended=same(before.inkStack||[],inkStack||[])&&lines.every((line,i)=>same(line,strokes[i]));
    if(!appended&&!insertedBeforeFront(before,row))throw stopped();
    h.row=structuredClone(row);
    h.plan=h.store.planBatch([h.row]);
  }
  h.verified=false;
  await h.store.commitBatch(h.plan,live);
  if(!live())throw stopped();
  return 'ok';
}
