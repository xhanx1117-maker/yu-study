import {roundOwner,same,writeBatch} from './ink-batch.js';
import {transaction,entries,get} from './db.js';
import {revisionKey} from './study-store.js';
import {notice} from './ui.js';
import {scopeOf,prefixOf,keyOf,validRecord,inkPrefix,removedInkKey,verifyBrushPages,requireBrush,isResidue,blindDraftKey} from './ink-records.js';

export const pencilSaved=(attempt,hash,number=0)=>entries(prefixOf(scopeOf(attempt,hash,number)));
export const pencilPage=(attempt,hash,number,page)=>get('meta',keyOf({attempt,hash,number,page}));
export function prunePencil(meta,attempt){
  meta.delete(blindDraftKey(attempt));
  const prefix=inkPrefix+encodeURIComponent(attempt)+':';
  meta.delete(IDBKeyRange.bound(prefix,prefix+'\uffff'));
}

const changed=()=>Error('다른 창에서 이 회차의 필기가 바뀌었어요. 다시 열어 최신 기록을 확인해 주세요.');
// Older backups may contain an opaque drawing omitted from both editors.
// A matching revision alone cannot show that the editor saw that drawing.
const nativeOnly=r=>r?.page&&r.pencilKit&&!r.strokes?.length;
// Explicitly distinguish a single board command from web edits, batches and late tails.
export const singleInk=Symbol('singleInk');
function assertWritable(record,next,route){
  if(isResidue(record)||isResidue(next)){
    if(route!==singleInk)throw Error('이 쪽에는 웹에서 표시할 수 없는 필기가 있어요. iPad 필기 화면에서 편집해 주세요.');
    if(isResidue(record))requireBrush(record);
  }
  if(nativeOnly(record)&&!isResidue(record))throw Error(record.page+'쪽에 기존 필기 원본이 있지만 표시할 선이 없어요. 원본을 보호하기 위해 변경을 저장하지 않았어요.');
  if(!record?.inkBrush)return;
  const clear=next?.projection===2&&!next.pencilKit&&next.strokes?.length===0&&!next.inkBrush;
  if(!clear&&!next?.inkBrush)throw Error('이 쪽의 펜 정보를 보존하려면 iPad 필기 화면에서 편집해 주세요.');
  if(record.pencilKit===next.pencilKit&&
     (record.inkBrush.sha256!==next.inkBrush?.sha256||record.inkMask!==next.inkMask))throw changed();
}
function update(record,data,route){
  assertWritable(record,data,route);
  const previous=record.revision;
  const next={...data,attempt:record.attempt,hash:record.hash,number:record.number,page:record.page,
    revision:crypto.randomUUID(),updated:new Date().toISOString(),
    parents:previous?[...(record.parents||[]),previous].slice(-128):[]};
  if((nativeOnly(next)&&!isResidue(next))||!validRecord(next))throw Error('저장할 필기나 답안의 범위를 확인해 주세요.');
  requireBrush(next);
  return isResidue(next)?Object.freeze(next):next;
}

// Capture the owner and its pages in one snapshot. Question crops follow
// a draft token instead and can receive ink before the draft's first save.
export async function openInk(attempt,hash,number=0,onError=()=>{}){
  const scope=scopeOf(attempt,hash,number);
  let owner;
  const rows=number?await pencilSaved(attempt,hash,number):await transaction(['meta'],'readonly',({meta},read,done)=>{
    const prefix=prefixOf(scope);
    read(meta.get('archive'),archive=>{owner=roundOwner(archive,scope)});
    read(meta.getAll(IDBKeyRange.bound(prefix,prefix+'\uffff')),done);
  });
  await verifyBrushPages(rows);
  const store=new Map(rows.map(r=>[r.page,r]));
  const committed=new Map(store),waiting=new Map();
  let batching=false,saving=Promise.resolve(),failure,pending=0;
  const row=page=>store.get(page)||{...scope,page};
  // Native page packets use rows(). The web canvas reads one page at a
  // time via get(), and would otherwise paint a residue as a blank sheet.
  let notified=false;
  function visibleRow(page){
    const r=row(page);
    if(!notified&&isResidue(r)&&globalThis.document?.getElementById?.('notice')){
      notified=true;
      notice('웹에서 표시할 수 없는 필기가 있어요. iPad 필기 화면에서 확인해 주세요.');
    }
    return r;
  }
  function checkOwner(meta,read){
    read(meta.get('archive'),archive=>{
      if(!owner||!same(owner,roundOwner(archive,scope)))throw changed();
    });
    read(meta.getKey(removedInkKey(attempt,hash)),removed=>{if(removed!==undefined)throw changed()});
  }
  function set(page,data,route){
    if(batching)throw changed();
    if(failure)return;
    // Before the queued transaction reads its precondition, newer strokes
    // on the same page can share it. The latest cumulative state subsumes
    // the others. No timer, background task or gap on pagehide is needed.
    const queued=waiting.get(page);
    if(queued)assertWritable(row(page),data,route);
    const old=queued?.before||row(page),next=update(old,data,route);
    store.set(page,next);
    if(queued){queued.next=next;queued.route=route;return}
    const batch={before:old,next,route};
    waiting.set(page,batch);pending++;
    // Enqueue on this turn. IDB serializes readwrite transactions on the
    // same store. Deferring creation until the previous oncomplete can lose
    // a rapid redo if Safari suspends/unloads the page in between.
    const writing=transaction(['meta'],'readwrite',({meta},read)=>{
      const key=keyOf(next);
      if(!number)checkOwner(meta,read);
      read(meta.get(key),live=>{
        if(waiting.get(page)===batch)waiting.delete(page);
        if(!same(live,old.revision?old:undefined))throw changed();
        // live is a structured clone. Only the identical verified snapshot
        // carries the binding, after comparing the entire live before-image.
        assertWritable(old,batch.next,batch.route);
        requireBrush(batch.next);
        meta.put(batch.next,key);
        meta.put(crypto.randomUUID(),revisionKey);
      });
    }).then(()=>{committed.set(page,batch.next)}).catch(error=>{
      if(waiting.get(page)===batch)waiting.delete(page);
      if(!failure){failure=error;onError(error)}
    }).finally(()=>pending--);
    saving=Promise.all([saving,writing]).then(()=>{});
  }
  return {
    assertWritable:(page,next,route)=>assertWritable(row(page),next,route),
    planBatch(rows,initialAnswer){
      if(pending||failure)throw changed();
      const entries=rows.map(data=>({base:committed.get(data.page),target:update(row(data.page),data)}));
      // The bridge never supplies page zero. Initialize it only if absent
      // in this snapshot; the transaction also checks the live absence.
      if(initialAnswer&&!committed.has(0)){
        entries.push({base:undefined,target:update(row(0),structuredClone(initialAnswer))});
      }
      return {entries,applied:false};
    },
    async commitBatch(plan,live,draft){
      if(pending||failure||plan.entries.some(({base,target})=>{
        const current=committed.get(target.page);
        return isResidue(current)||isResidue(target)||current!==(plan.applied?target:base);
      }))throw changed();
      batching=true;pending++;
      const action=writeBatch(plan,live,draft,owner).then(()=>{
        for(const entry of plan.entries){
          const {target}=entry;
          store.set(target.page,target);
          committed.set(target.page,target);
          entry.base=undefined; // A committed replay may only acknowledge the target.
        }
        plan.applied=true;
      }).finally(()=>{batching=false;pending--});
      saving=action;
      try{await action}finally{if(saving===action)saving=Promise.resolve()}
    },
    get:visibleRow,set,rows:()=>[...store.values()],
    get error(){return failure},get pending(){return pending},
    async flush(){await saving;if(failure)throw failure},
    // The native queue retains the failed command. Rebase only on commits
    // acknowledged by THIS writer. A foreign revision still blocks retry.
    async retry(){
      await saving;
      if(!failure)return;
      failure=undefined;
      for(const [page,latest] of store){
        const base=committed.get(page);
        if(base===latest)continue;
        store.set(page,base||{...scope,page});
        set(page,latest,isResidue(base)||isResidue(latest)?singleInk:undefined);
      }
      await saving;
      if(failure)throw failure;
    },
    // Commit the key snapshot in the very same transaction as saveGrade().
    confirm(data){
      const old=row(0),next=update(old,data);
      return {save(meta,read){
        const key=keyOf(next);
        // migrateDraft creates a new workbook and its first answer together.
        // Its attempt is not in the pre-commit archive seen by change().
        if(owner)checkOwner(meta,read);
        read(meta.get(key),live=>{
          if(!same(live,old.revision?old:undefined))throw changed();
          if(!owner)read(meta.get('archive'),archive=>{
            if(old.revision||!roundOwner(archive,scope)?.sheet)throw changed();
          });
          meta.put(next,key);meta.put(crypto.randomUUID(),revisionKey);
          if(next.grade)meta.delete(blindDraftKey(next.attempt));
        });
      },accept(){store.set(0,next);committed.set(0,next)}};
    }
  };
}
