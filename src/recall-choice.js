import {state} from './db.js';
import {oxKey} from './paper-study-model.js';
import {loadDeck,saveDeck} from './recall-store.js';
import {addCards,fingerprint,preferredSource,scanSources,scopeTopics} from './recall-source.js';

// Re-read the source with its actual number and file hash. A datalist row or a
// stale reader may refer to an older edition than the current archive.
export async function saveChoice(button,item,selected){
  const [s,deck,id]=await Promise.all([state(),loadDeck(),fingerprint(item)]);
  const sources=await scanSources(s,{only:[item.ref]});
  const entry=preferredSource(sources.get(id),item.ref);
  if(!button.isConnected)return;
  if(!entry||oxKey(entry.ref)!==oxKey(item.ref)||entry.verdict!==item.verdict||entry.reason!==item.reason)
    throw Error('현재 자료에서 원문과 판정을 확인할 수 없어 이 선지는 보류했어요.');
  if(selected){
    const {openRecall}=await import('./recall-ui.js');
    const topics=scopeTopics(entry);
    if(button.isConnected)await openRecall(button,{subject:item.subject,draft:{extra:selected,topic:topics.length===1?topics[0]:''}});
    return;
  }
  const {added,next}=addCards(deck,[entry]);
  if(!added){
    const old=deck.cards.find(c=>c.id===entry.id);
    if(old?.hold)throw Error('보류한 카드예요. 오늘의 암기에서 보류를 해제할 수 있어요.');
    return '이미 등록한 선지예요. 기존 일정은 그대로예요.';
  }
  await saveDeck(deck,next);
  return item.subject+' 암기 카드에 추가했어요.';
}
