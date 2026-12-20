import {themes} from './model.js';
import {resourcesFor} from './resource-store.js';
import {esc} from './ui.js';
import {icon} from './interface.js';
import {pageLabel,topicName} from './guide-catalog.js';
import {openGuide} from './guide-ui.js';
import {optionGuides} from './option-guides.js';
import {bindOxMarks} from './ox-marks.js';

const catalogs=new WeakMap();
let serial=0;

function showPages(li,toggle,pages,s){
  const group=document.createElement('div'),details=li.closest('details');
  group.className='option-pages';group.id='option-pages-'+(++serial);
  group.setAttribute('role','group');
  group.setAttribute('aria-label',li.dataset.option+'번 선지 필기노트');
  for(const page of pages){
    const button=document.createElement('button');
    button.type='button';button.className='option-page';
    button.dataset.optionGuide=page.id;button.dataset.page=page.start;
    button.setAttribute('aria-label',topicName(page)+' · 필기노트 '+pageLabel(page)+' 열기');
    button.innerHTML='<span><mark><b>'+esc(page.number)+'</b> '+esc(page.title)+'</mark></span>'+
      '<span>'+icon('book',14)+pageLabel(page)+icon('chevron',13)+'</span>';
    button.onclick=e=>{e.stopPropagation();void openGuide(s,page,button)};
    group.append(button);
  }
  toggle.setAttribute('aria-expanded','true');
  toggle.setAttribute('aria-controls',group.id);
  li.append(group);

  // Listen only while this single disclosure is visible. A new row, a closed
  // reader or a keyboard page turn can remove the entire old article.
  const controller=new AbortController(),{signal}=controller,dialog=li.closest('dialog');
  let fallback;
  function clear(){
    clearTimeout(fallback);controller.abort();observer.disconnect();group.remove();
    toggle.setAttribute('aria-expanded','false');
    toggle.removeAttribute('aria-controls');
  }
  const observer=new MutationObserver(()=>{
    if(!group.isConnected||!details.open||li.closest('[hidden],[inert]'))clear();
  });
  observer.observe(dialog||document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open','hidden','inert']});
  dialog?.addEventListener('close',clear,{signal});
  // Collapse after the tap has a target. On iPad, removing height during
  // touchstart can put the following row under the finger before click.
  const outside=target=>target instanceof Element&&!target.closest('.paper-layer')&&
    (!li.contains(target)||!!target.closest('.ox-bookmark'));
  document.addEventListener('click',e=>{
    clearTimeout(fallback);
    if(outside(e.target))clear();
  },{capture:true,signal});
  // Some touch browsers skip click on empty parts of a dialog. Only a
  // completed tap needs a fallback. Scrolling cancels the pointer instead.
  document.addEventListener('pointerup',e=>{
    if(e.pointerType!=='touch'||!e.isPrimary||!outside(e.target))return;
    clearTimeout(fallback);
    fallback=setTimeout(clear,360);
  },{capture:true,passive:true,signal});
  window.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||document.querySelector('.paper-layer[open]'))return;
    e.preventDefault();e.stopPropagation();clear();toggle.focus({preventScroll:true});
  },{capture:true,signal});
  requestAnimationFrame(()=>{
    if(!signal.aborted&&group.isConnected)group.scrollIntoView({block:'nearest',inline:'nearest'});
  });
  return clear;
}

function bindOption(li,pages,s){
  const text=li.querySelector('.option-content>p'),toggle=document.createElement('button');
  if(!text||text.querySelector('button'))return;
  toggle.type='button';toggle.className='option-toggle';
  toggle.setAttribute('aria-expanded','false');
  toggle.title=li.dataset.option+'번 선지 필기노트';
  const span=document.createElement('span');
  span.textContent=text.textContent;toggle.append(span);text.replaceChildren(toggle);
  let close;
  li.addEventListener('click',e=>{
    if(e.target.closest('.option-pages,.ox-bookmark'))return;
    if(toggle.getAttribute('aria-expanded')==='true')close();
    else close=showPages(li,toggle,pages,s);
  });
}

export async function bindOptionGuides(root,s,row){
  if(!['행정법','행정학'].includes(row.doc?.subject)||row.doc.practicePaper||!row.notes?.length)return;
  const articles=[...root.querySelectorAll('article.reading-note')];
  if(!articles.some(a=>a.querySelector('.reading-options')))return;
  try{
    if(!catalogs.has(s)){
      const topics=themes({schemaVersion:1,books:s.books});
      catalogs.set(s,new Map(topics.map(t=>[t.id,t])));
    }
    const resources=await resourcesFor(s);
    await Promise.all(articles.map(async(article,i)=>{
      const details=article.querySelector('.reading-options');
      if(!details||!root.contains(article))return;
      const pages=await optionGuides(row,row.notes[i],resources,catalogs.get(s));
      const items=details.querySelectorAll('li[data-option]');
      if(!root.contains(article)||!pages.some(list=>list.length)||items.length!==pages.length||
         details.querySelector('.option-toggle'))return;
      items.forEach((li,j)=>{
        if(pages[j].length&&+li.dataset.option===j+1)bindOption(li,pages[j],s);
      });
      const hint=document.createElement('span');
      hint.className='option-hint';
      const linked=pages.flatMap((list,j)=>list.length?[j+1]:[]);
      hint.innerHTML=icon('book',13)+(linked.length===pages.length?'선지를 눌러 쪽수 보기':
        linked.join('·')+'번을 눌러 쪽수 보기');
      details.querySelector('summary').append(hint);
    }));
  }catch{
    // The saved explanations and OX controls remain usable without the optional index.
  }
}

export function bindReadingTools(root,s,row){
  bindOxMarks(root,s,row);
  void bindOptionGuides(root,s,row);
}
