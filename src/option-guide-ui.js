import {pairedOption} from './choice-compare.js';
import {verifiedPages} from './choice-index.js';
import {esc} from './ui.js';
import {icon} from './interface.js';
import {pageLabel,topicName,topicNumber,topicTitle} from './guide-catalog.js';
import {openGuide} from './guide-ui.js';
import {priorities} from './guide-priorities.js';
import {bindOxMarks} from './ox-marks.js';

let serial=0;
const inkSources=new WeakMap();

function showPages(li,toggle,pages,s){
  const group=document.createElement('div'),details=li.closest('details'),partner=pairedOption(li);
  const expanded=pages.length?'aria-expanded':'aria-pressed';
  group.className='option-pages';group.id='option-pages-'+(++serial);
  group.setAttribute('role','group');
  group.setAttribute('aria-label',li.dataset.option+'번 선지 필기노트');
  // A single option can cite two leaves of the same theme. Keep the last
  // explicit choice only for this disclosure, never in the shared catalog.
  const selectedPages=new Map();
  for(const page of pages){
    const button=document.createElement('button');
    button.type='button';button.className='option-page';
    button.dataset.optionGuide=page.id;button.dataset.page=page.start;
    button.setAttribute('aria-label',topicName(page)+' · 필기노트 '+pageLabel(page)+' 열기');
    button.innerHTML='<span><mark><b>'+esc(topicNumber(page))+'</b> '+esc(topicTitle(page))+'</mark></span>'+
      '<span>'+icon('book',14)+pageLabel(page)+icon('chevron',13)+'</span>';
    button.onclick=e=>{
      e.stopPropagation();
      selectedPages.set(page.id,page);
      void openGuide(s,page,button,pages,'option');
    };
    group.append(button);
  }
  toggle.setAttribute(expanded,'true');
  partner?.setAttribute('aria-pressed','true');
  if(pages.length){
    toggle.setAttribute('aria-controls',group.id);
    li.append(group);
  }

  // Listen only while this single disclosure is visible. A new row, a closed
  // reader or a keyboard page turn can remove the entire old article.
  const controller=new AbortController(),{signal}=controller,dialog=li.closest('dialog');
  // Opening the same topic from the question header should honor the
  // selected option (and its specific page for a multi-page topic).
  const scope=li.closest('.review-page,#detail-reading');
  const padTop=scope?.querySelector(':scope > .pad-top');
  const related=new Set();
  for(const link of scope?.querySelectorAll('.guide-jump[data-guide]')||[]){
    const match=pages.find(p=>p.id===link.dataset.guide);
    if(!match)continue;
    related.add(link);
    link.addEventListener('click',e=>{
      e.preventDefault();e.stopImmediatePropagation();
      void openGuide(s,selectedPages.get(match.id)||match,link,pages,'option');
    },{capture:true,signal});
  }
  let fallback;
  function clear(){
    clearTimeout(fallback);controller.abort();observer.disconnect();group.remove();
    toggle.setAttribute(expanded,'false');
    partner?.setAttribute('aria-pressed','false');
    toggle.removeAttribute('aria-controls');
  }
  const observer=new MutationObserver(()=>{
    if(!li.isConnected||(pages.length&&!group.isConnected)||!details.open||li.closest('[hidden],[inert]'))clear();
  });
  observer.observe(dialog||document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open','hidden','inert']});
  dialog?.addEventListener('close',clear,{signal});
  // Collapse after the tap has a target. On iPad, removing height during
  // touchstart can put the following row under the finger before click.
  // Keep both menu disclosures open to selection. A pad badge synchronously
  // clicks the original link, which still clears an unrelated selection.
  const outside=target=>target instanceof Element&&!target.closest('.paper-layer')&&!partner?.contains(target)&&
    !padTop?.contains(target.closest('.pad-more,.pad-guide'))&&
    !scope?.contains(target.closest('.guide-links > details > summary'))&&
    !related.has(target.closest('.guide-jump'))&&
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
    if(padTop?.querySelector('.pad-more[aria-expanded=true]'))return;
    e.preventDefault();e.stopPropagation();clear();toggle.focus({preventScroll:true});
  },{capture:true,signal});
  function expose(){
    if(signal.aborted||!li.isConnected||document.querySelector('.paper-layer[open]'))return;
    const stack=li.closest('.review-page');
    if(partner&&getComputedStyle(stack).overflowY==='hidden'){
      const target=partner.closest('.scan-choices')?stack.querySelector('.review-problem .read-area'):
        partner.querySelector('.read-error')||partner;
      target?.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    li.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  requestAnimationFrame(expose);
  // Resolve the selected statement only. A late response from the previous
  // option must never appear under a new explanation or steal its scroll.
  const source=inkSources.get(li);
  if(source&&partner){
    // A local transcription can replace the placeholder while the optional
    // module loads. Only the latest request may decorate these text nodes.
    let attempt=0;
    const paint=async()=>{
      const token=++attempt;
      try{
        const {linkedInk,paintChoice,paintExamChoice}=await import('./choice-ink.js');
        if(signal.aborted||token!==attempt)return;
        const ink=source.item&&await linkedInk(source.item);
        if(signal.aborted||token!==attempt)return;
        const applied=ink&&(!source.context||ink.fix!==ink.reason)?paintChoice(li,partner,ink,signal):
          source.context&&await paintExamChoice(li,partner,source.context,signal,expose);
        if(applied&&token===attempt)requestAnimationFrame(expose);
      }catch{} // A missing optional index leaves the original pair alone.
    };
    if(partner.closest('.scan-choices'))partner.addEventListener('choice-ready',paint,{once:true,signal});
    void paint();
  }
  return clear;
}

function bindOption(li,pages,s){
  const text=li.querySelector('.option-content>p'),toggle=document.createElement('button');
  if(!text||text.querySelector('button'))return;
  const partner=pairedOption(li),expanded=pages.length?'aria-expanded':'aria-pressed';
  toggle.type='button';toggle.className=pages.length?'option-toggle':'pair-toggle';
  toggle.setAttribute(expanded,'false');
  toggle.title=li.dataset.option+(pages.length?'번 선지 필기노트':'번 선지 비교');
  if(partner&&!partner.hasAttribute('aria-pressed')){
    partner.setAttribute('aria-pressed','false');
    if(partner.tagName!=='BUTTON'){
      partner.setAttribute('role','button');partner.tabIndex=0;
      partner.onkeydown=e=>{
        if(e.key==='Enter'||e.key===' '){e.preventDefault();partner.click()}
      };
    }
    partner.onclick=()=>{
      if(li.closest('[data-part="choices"]')?.hidden)li.closest('.review-solution').querySelector('[data-lesson="choices"]')?.click();
      li.closest('details').open=true;
      toggle.click();
    };
  }
  const span=document.createElement('span');
  span.textContent=text.textContent;toggle.append(span);text.replaceChildren(toggle);
  let close;
  li.addEventListener('click',e=>{
    if(e.target.closest('.option-pages,.ox-bookmark,.recall-save'))return;
    if(toggle.getAttribute(expanded)==='true')close();
    else close=showPages(li,toggle,pages,s);
  });
}

export async function bindOptionGuides(root,s,row){
  if(!['행정법','행정학'].includes(row.doc?.subject)||row.doc.practicePaper||!row.notes?.length)return;
  const articles=[...root.querySelectorAll('article.reading-note')];
  if(!articles.some(a=>a.querySelector('.reading-options')))return;
  try{
    await Promise.all(articles.map(async(article,i)=>{
      const details=article.querySelector('.reading-options');
      if(!details||!root.contains(article))return;
      const pages=await verifiedPages(s,row,row.notes[i],priorities);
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
  const sources=bindOxMarks(root,s,row);
  for(const {li,item}of sources||[])inkSources.set(li,{item});
  const first=root.querySelector('article.reading-note');
  if(first&&row.notes?.length===1&&!row.warning&&!row.doc?.practicePaper&&!row.doc?.generatedItem&&
     ['행정법','행정학'].includes(row.doc?.subject)){
    const context={row,archive:s};
    for(const li of first.querySelectorAll('li[data-option]:has([data-verdict="X"])')){
      inkSources.set(li,{...inkSources.get(li),context});
    }
  }
  return bindOptionGuides(root,s,row).then(()=>{
    if(!first||!root.contains(first)||!root.closest('.review-page')||row.doc?.practicePaper)return;
    for(const li of root.querySelectorAll('.reading-options li[data-option]')){
      const partner=pairedOption(li);
      if(!partner||li.querySelector('.option-toggle,.pair-toggle'))continue;
      bindOption(li,[],s);
    }
  });
}
