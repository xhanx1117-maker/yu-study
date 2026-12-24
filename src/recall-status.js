import {icon} from './interface.js';
import {fingerprint} from './ox-fingerprint.js';
import {loadDeck,recallChanges} from './recall-store.js';

// Do not keep the reader, its source text, or the study log alive after
// navigation. All currently mounted readers share one small membership map.
const buttons=new WeakMap(),archives=new WeakSet();
let active,reading,watching=false;
function paint(button){
  const info=buttons.get(button);
  if(!info||!active)return;
  const on=active.get(info.id)===info.verdict;
  if(button.getAttribute('aria-pressed')===String(on))return;
  button.innerHTML=icon(on?'check':'cards',16);
  button.setAttribute('aria-pressed',String(on));
  button.title=info.option+'번 선지 · 암기 카드 '+(on?'등록 해제':'등록');
  button.setAttribute('aria-label',button.title);
}
export function syncChoices(deck){
  reading=null;
  const mounted=document.querySelectorAll('.recall-save');
  active=new Map();
  for(const c of deck.cards)if(c.kind==='ox'&&!c.removed)active.set(c.id,c.verdict);
  for(const b of mounted)paint(b);
}
function reload(){
  if(reading)return reading;
  const task=loadDeck().then(deck=>{if(task===reading)syncChoices(deck)})
    .catch(()=>{if(task===reading)reading=null});
  reading=task;
  return task;
}
function refresh(){
  active=null;reading=null;
  if(!document.hidden&&document.querySelector('.recall-save'))void reload();
}
export async function watchChoice(button,item,archive){
  if(!watching){
    watching=true;
    window.addEventListener('yu-recall',event=>{
      if(reading||document.querySelector('.recall-save'))syncChoices(event.detail);
      else active=null;
    });
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    recallChanges()?.addEventListener('message',refresh);
  }
  const fresh=!archives.has(archive);
  archives.add(archive);
  const [id]=await Promise.all([fingerprint(item),fresh||!active?reload():reading]);
  buttons.set(button,{id,verdict:item.verdict,option:item.ref.option});
  paint(button);
}
