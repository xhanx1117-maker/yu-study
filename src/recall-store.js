import {get,transaction} from './db.js';
import {revisionKey} from './study-store.js';
import {newDeck,recallKey} from './recall-model.js';

export async function loadDeck(){return await get('meta',recallKey)||newDeck()}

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
  return saved;
}

let loading;
export function loadScheduler(){
  const url=new URL('vendor/ts-fsrs.mjs',document.baseURI).href;
  return loading??=import(/* @vite-ignore */ url).catch(()=>{
    loading=null;
    throw Error('복습 일정을 준비할 수 없어요. 인터넷에 연결한 뒤 앱을 한 번 열어 주세요.');
  });
}
