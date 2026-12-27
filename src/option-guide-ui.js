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

function linkPages(li,toggle,pages,s,signal){
  const group=document.createElement('div');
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
  toggle.setAttribute('aria-controls',group.id);
  li.append(group);

  // Opening the same topic from the question header should honor the
  // selected option (and its specific page for a multi-page topic).
  const scope=li.closest('.review-page,#detail-reading');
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
  return {group,related};
}

function showPages(li,toggle,pages,s,pending){
  const details=li.closest('details'),partner=pairedOption(li);
  const scope=li.closest('.review-page,#detail-reading');
  const padTop=scope?.querySelector(':scope > .pad-top');
  const controller=new AbortController(),{signal}=controller,dialog=li.closest('dialog');
  let fallback,links,slot;
  // Attaching a late index must not replay the tap, focus or scroll.
  function attach(list){
    if(signal.aborted||links)return;
    // A missing, wrapped or multi-page link may differ from the reserved
    // line. Measure only the shift above the current reading position.
    const solution=slot&&li.closest('.review-solution');
    const pane=solution?.scrollTop?solution:scope;
    const above=slot&&pane?.scrollTop&&li.isConnected&&details.open&&(!dialog||dialog.open)&&
      !li.closest('[hidden],[inert]')&&
      li.getBoundingClientRect().bottom<=pane.getBoundingClientRect().top;
    const bottom=above&&details.getBoundingClientRect().bottom;
    slot?.remove();
    if(list.length)links=linkPages(li,toggle,list,s,signal);
    if(above){
      const shift=details.getBoundingClientRect().bottom-bottom;
      if(shift)pane.scrollTop+=shift;
    }
  }
  if(!pages.length&&pending&&!pending.aborted){
    // Reserve one .option-page row only for this pending selection.
    slot=document.createElement('div');
    slot.className='option-pages';slot.style.minHeight='40px';
    slot.setAttribute('aria-hidden','true');
    li.append(slot);
    pending.addEventListener('abort',()=>attach([]),{once:true,signal});
  }else{
    attach(pages);
  }
  toggle.setAttribute(links?'aria-expanded':'aria-pressed','true');
  partner?.setAttribute('aria-pressed','true');
  function clear(){
    clearTimeout(fallback);controller.abort();observer.disconnect();links?.group.remove();slot?.remove();
    toggle.setAttribute(links?'aria-expanded':'aria-pressed','false');
    partner?.setAttribute('aria-pressed','false');
    toggle.removeAttribute('aria-controls');
  }
  const observer=new MutationObserver(()=>{
    if(!li.isConnected||(links&&!links.group.isConnected)||!details.open||li.closest('[hidden],[inert]'))clear();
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
    !links?.related.has(target.closest('.guide-jump'))&&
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
  const source=inkSources.get(li);
  let revealed;
  function expose(){
    if(signal.aborted||!li.isConnected||document.querySelector('.paper-layer[open]'))return;
    // A delayed highlight can still be painted after the reader has moved.
    // In that case keep both panes (or the single scrolling page) in place.
    if(revealed?.some(([node,top])=>node.scrollTop!==top))return;
    const stack=li.closest('.review-page');
    if(partner&&getComputedStyle(stack).overflowY==='hidden'){
      const target=partner.closest('.scan-choices')?stack.querySelector('.review-problem .read-area'):
        partner.querySelector('.read-error')||partner;
      target?.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    li.scrollIntoView({block:'nearest',inline:'nearest'});
    if(source&&partner)revealed=[stack,partner.closest('.review-problem'),li.closest('.review-solution')]
      .filter(Boolean).map(node=>[node,node.scrollTop]);
  }
  requestAnimationFrame(expose);
  // Resolve the selected statement only. A late response from the previous
  // option must never appear under a new explanation or steal its scroll.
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
  return {clear,attach};
}

function bindOption(li,initialPages,s,pending){
  const text=li.querySelector('.option-content>p'),toggle=document.createElement('button');
  if(!text||text.querySelector('button'))return;
  const partner=pairedOption(li);
  let current,pages,expanded='aria-pressed';
  function setPages(list){
    const selected=toggle.getAttribute(expanded)==='true';
    pages=list;
    toggle.removeAttribute(expanded);
    expanded=pages.length?'aria-expanded':'aria-pressed';
    toggle.className=pages.length?'option-toggle':'pair-toggle';
    toggle.setAttribute(expanded,String(selected));
    toggle.title=li.dataset.option+(pages.length?'번 선지 필기노트':'번 선지 비교');
    if(selected)current.attach(pages);
  }
  toggle.type='button';
  setPages(initialPages);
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
  li.addEventListener('click',e=>{
    if(e.target.closest('.option-pages,.ox-bookmark,.recall-save'))return;
    if(toggle.getAttribute(expanded)==='true')current.clear();
    else current=showPages(li,toggle,pages,s,pending);
  });
  return setPages;
}

export async function bindOptionGuides(root,s,row,pairs){
  if(!['행정법','행정학'].includes(row.doc?.subject)||row.doc.practicePaper||!row.notes?.length)return;
  const articles=[...root.querySelectorAll('article.reading-note')];
  if(!articles.some(a=>a.querySelector('.reading-options')))return;
  try{
    await Promise.all(articles.map(async(article,i)=>{
      const details=article.querySelector('.reading-options');
      if(!details||!root.contains(article))return;
      const pages=await verifiedPages(s,row,row.notes[i],priorities);
      if(!root.contains(article)||(pairs?.size&&!article.isConnected))return;
      const items=details.querySelectorAll('li[data-option]');
      if(!pages.some(list=>list.length)||items.length!==pages.length||
         details.querySelector('.option-toggle'))return;
      items.forEach((li,j)=>{
        if(!pages[j].length||+li.dataset.option!==j+1)return;
        const attach=pairs?.get(li);
        if(attach)attach(pages[j]);
        else bindOption(li,pages[j],s);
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
  // Both halves are already visible. Selection is independent of the
  // optional notebook index and belongs only to this rendering of the row.
  const pairs=new Map();
  const pending=!row.warning&&['행정법','행정학'].includes(row.doc?.subject)?new AbortController():null;
  if(first&&root.closest('.review-page')&&!row.doc?.practicePaper){
    for(const li of root.querySelectorAll('.reading-options li[data-option]')){
      if(!pairedOption(li)||li.querySelector('.option-toggle,.pair-toggle'))continue;
      pairs.set(li,bindOption(li,[],s,pending?.signal));
    }
  }
  return bindOptionGuides(root,s,row,pairs).finally(()=>pending?.abort());
}
