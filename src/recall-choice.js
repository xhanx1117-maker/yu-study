import {state} from './db.js';
import {oxKey} from './paper-study-model.js';
import {loadDeck,saveDeck} from './recall-store.js';
import {unregisterChoice} from './recall-model.js';
import {syncChoices} from './recall-status.js';
import {addCards,fingerprint,preferredSource,scanSources,scopeTopics} from './recall-source.js';

// Serialize taps on different choices without allowing a stale icon in
// another window to turn an intended add into a removal or vice versa.
let pending=Promise.resolve();
export function saveChoice(button,item,selected,registered){
  const task=pending.then(()=>applyChoice(button,item,selected,registered));
  pending=task.catch(()=>{});
  return task;
}

// Re-read the source with its actual number and file hash. A datalist row or a
// stale reader may refer to an older edition than the current archive.
async function applyChoice(button,item,selected,registered){
  const [s,deck,id]=await Promise.all([state(),loadDeck(),fingerprint(item)]);
  const sources=await scanSources(s,{only:[item.ref]});
  const entry=preferredSource(sources.get(id),item.ref);
  if(!entry||oxKey(entry.ref)!==oxKey(item.ref)||
     ['subject','verdict','answer','statement','heading','context','reason'].some(k=>entry[k]!==item[k]))
    throw Error('현재 자료에서 원문과 판정을 확인할 수 없어 이 선지는 보류했어요.');
  if(selected){
    const {openRecall}=await import('./recall-ui.js');
    const topics=scopeTopics(entry);
    if(button.isConnected)await openRecall(button,{subject:item.subject,draft:{extra:selected,topic:topics.length===1?topics[0]:''}});
    return;
  }
  const old=deck.cards.find(c=>c.id===id);
  if(old&&!old.removed&&(old.subject!==entry.subject||old.verdict!==entry.verdict))
    throw Error('이전 암기 기록과 판정이 달라요. 오늘의 암기에서 보류한 카드를 확인해 주세요.');
  if(registered!==Boolean(old&&!old.removed)){
    syncChoices(deck);
    return registered?'이미 등록 해제된 선지예요.':'이미 등록한 선지예요. 기존 일정은 그대로예요.';
  }
  const next=registered?unregisterChoice(deck,id):addCards(deck,[entry]).next;
  try{await saveDeck(deck,next)}
  catch(error){
    await loadDeck().then(syncChoices).catch(()=>{});
    throw error;
  }
  if(registered)return old.log.length?'등록을 해제했어요. 복습 이력은 남겨뒀어요.':'암기 카드 등록을 해제했어요.';
  if(old?.hold)return '다시 등록했어요. 복습 보류는 유지돼요.';
  if(old?.savedReview)return '다시 등록했어요. 이전 복습 일정을 이어가요.';
  return item.subject+' 암기 카드에 추가했어요.';
}
