import {get,transaction,recentKey} from './db.js';
import {databaseName} from './project-context.js';
import {recentState} from './recall-practice.js';
import {revisionKey} from './study-store.js';
import {newDeck,recallKey} from './recall-model.js';

export async function loadDeck(){return await get('meta',recallKey)||newDeck()}

// Other windows receive only an invalidation, never a deck or source text.
// A browser without BroadcastChannel rechecks on focus and before a write.
let peers;
export function recallChanges(){
  if(peers===undefined){
    try{peers=new BroadcastChannel(databaseName+':recall-changes')}
    catch{peers=null}
  }
  return peers;
}

// Keep grading a card independent of the large document archive. Changing the
// review and the resume point is a single transaction, guarded across tabs.
export async function saveDeck(previous,next){
  const saved={...next,revision:crypto.randomUUID()};
  await transaction(['meta'],'readwrite',({meta},read)=>{
    read(meta.get(recallKey),current=>{
      if((current?.revision||'')!==previous.revision){
        throw Error('다른 창에서 암기 기록이 바뀌었어요. 창을 닫고 암기를 다시 열어 주세요.');
      }
      meta.put(saved,recallKey);
      meta.put(crypto.randomUUID(),revisionKey);
    });
  });
  window.dispatchEvent(new CustomEvent('yu-recall',{detail:saved}));
  // A closed or unavailable channel must not report a committed save as failed.
  try{recallChanges()?.postMessage('changed')}catch{}
  return saved;
}

// WebKit may cancel a just-started IndexedDB write on immediate reload.
// Keep a short, per-tab journal until commit, never a duplicate deck. The
// persisted token lets a reload skip a commit whose callback did not run.
const journalKey=databaseName+':ox-pending:v1';
const pending=new Set();
function stage(){
  try{
    if(pending.size)sessionStorage.setItem(journalKey,JSON.stringify([...pending].slice(-8)));
    else sessionStorage.removeItem(journalKey);
  }catch{} // Private browsing may disable session storage.
}
function commitRecent(updates){
  return transaction(['meta'],'readwrite',({meta},read,done)=>{
    read(meta.get('recall:cleared:v1'),cleared=>read(meta.get(recentKey),value=>{
      const at=updates.findIndex(entry=>entry.token===value?.token);
      let result=value;
      for(const {event,time,token} of updates.slice(at+1)){
        if(!event||!Number.isSafeInteger(time)||time<=(cleared||0)||time<(value?.time||0)||time>Date.now()+1000)continue;
        result={...recentState(result,event,time),time,token};
      }
      if(result!==value)meta.put(result,recentKey);
      done(result);
    }));
  });
}
export async function loadRecent(){
  if(!pending.size){
    try{
      const raw=sessionStorage.getItem(journalKey),queued=raw&&JSON.parse(raw);
      if(Array.isArray(queued)&&queued.length&&queued.length<=8){
        const stored=await commitRecent(queued);
        if(sessionStorage.getItem(journalKey)===raw)sessionStorage.removeItem(journalKey);
        return recentState(stored);
      }
    }catch{} // Fall back to the last committed archive.
  }
  try{return recentState(await get('meta',recentKey))}
  catch{return {...recentState(null),unavailable:true}}
}
export function remember(ctx,event){
  const update={event,time:Date.now(),token:crypto.randomUUID()};
  ctx.recent=recentState(ctx.recent,event,update.time);
  pending.add(update);stage();
  // A full device must not block a reveal or affect any scheduled review.
  void commitRecent([update]).finally(()=>{pending.delete(update);stage()}).catch(()=>{});
}

let loading;
export function loadScheduler(){
  const url=new URL('vendor/ts-fsrs.mjs',document.baseURI).href;
  return loading??=import(/* @vite-ignore */ url).catch(()=>{
    loading=null;
    throw Error('복습 일정을 준비할 수 없어요. 인터넷에 연결한 뒤 앱을 한 번 열어 주세요.');
  });
}
