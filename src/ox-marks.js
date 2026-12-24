import {change} from './db.js';
import {icon} from './interface.js';
import {guard,notice} from './ui.js';
import {oxOptions} from './ox-model.js';
import {recallEligible} from './recall-eligibility.js';
import {watchChoice} from './recall-status.js';
import {oxKey,oxSubject,changeBookmark} from './paper-study-model.js';

const indexes=new WeakMap(),owners=new WeakMap();
function markIndex(s){
  if(!indexes.has(s))indexes.set(s,new Map((s.oxMarks||[]).map(m=>[oxKey(m),m])));
  return indexes.get(s);
}
function display(button,ref,keep){
  button.setAttribute('aria-pressed',String(keep));
  button.title=ref.number+'번 '+ref.option+'번 선지 · '+(keep?'OX 책갈피 해제':'OX 복습에 담기');
  button.setAttribute('aria-label',button.title);
}
export function bindOxMarks(root,s,row){
  if(!oxSubject(row.doc?.subject)||!root.querySelector('.reading-options'))return;
  const {items}=oxOptions(row),eligible=[];
  if(!items.length)return;
  const articles=root.querySelectorAll('article.reading-note'),index=markIndex(s);
  for(const item of items){
    const {ref,noteIndex}=item;
    const li=articles[noteIndex]?.querySelector('.reading-options li[data-option="'+ref.option+'"]');
    if(!li||li.querySelector('.ox-bookmark'))continue;
    const button=document.createElement('button'),key=oxKey(ref);
    button.type='button';button.className='ox-bookmark';button.dataset.oxRef=key;
    owners.set(button,s);
    button.innerHTML=icon('bookmark',16);display(button,ref,!!index.get(key)?.keep);
    button.onclick=guard(async e=>{
      e.preventDefault();e.stopPropagation();
      const current=index.get(key),keep=!current?.keep;
      let saved;
      button.disabled=true;
      try{
        await change(v=>{saved=changeBookmark(v,ref,keep,current?.revision)});
        // A nested reader can have its own state snapshot. Keep its revision
        // and the original reader's revision in step with the visible icon.
        const snapshots=new Set([s]);
        for(const b of document.querySelectorAll('[data-ox-ref]')){
          if(b.dataset.oxRef!==key)continue;
          display(b,ref,keep);
          if(owners.has(b))snapshots.add(owners.get(b));
        }
        for(const snapshot of snapshots){
          const marks=markIndex(snapshot);marks.set(key,saved);
          snapshot.oxMarks=[...marks.values()];
        }
      }finally{button.disabled=false}
    });
    li.append(button);
    if(!recallEligible(item,row.notes[noteIndex]))continue;
    if(item.verdict==='X')eligible.push({li,item});
    const cards=document.createElement('button');
    cards.type='button';cards.className='recall-save';cards.innerHTML=icon('cards',16);
    cards.title=ref.option+'번 선지 · 암기 카드 등록';
    cards.setAttribute('aria-label',cards.title);
    cards.onclick=guard(async event=>{
      event.preventDefault();event.stopPropagation();
      if(cards.disabled)return;
      const registered=cards.getAttribute('aria-pressed')==='true';
      cards.disabled=true;
      try{
        const selection=document.getSelection();
        const selected=selection&&li.contains(selection.anchorNode)&&li.contains(selection.focusNode)?
          selection.toString().trim().slice(0,750):'';
        const {saveChoice}=await import('./recall-choice.js');
        const result=await saveChoice(cards,item,selected,registered);
        if(result&&cards.isConnected)notice(result);
      }finally{cards.disabled=false}
    });
    li.append(cards);
    void watchChoice(cards,item,s).catch(()=>{});
  }
  return eligible;
}
