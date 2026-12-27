import {showRow} from './reading-page.js';
import {latestPractice} from './practice-versions.js';
import {sendPad} from './ipad-host.js';
import {showPadChange} from './answer-review-ui.js';

// Use the existing reader, guide, practice and card handlers in the SAME
// web view and IndexedDB session as the library. The native paper remains
// interactive. Only the currently requested question is mounted.
export function createPadReview(ticket){
  let dialog,lifetime,watch,renderId=0,expanded=false,large=false,tab,english=true,prefs;
  const already=new Set(document.querySelectorAll('dialog[open]'));
  function expandedGuide(){
    return [...document.querySelectorAll('.paper-layer[open]')].filter(d=>!already.has(d));
  }
  function sync(){
    const value=!!expandedGuide().length;
    if(value!==expanded){
      expanded=value;
      sendPad('guide',{ticket,expanded}).catch(()=>{});
    }
  }
  function release(){
    if(!dialog)return;
    watch?.disconnect();
    for(const layer of expandedGuide().reverse())layer.close();
    sync();
    if(prefs)english=prefs.english;
    lifetime.abort();
    for(const c of dialog.querySelectorAll('canvas'))c.width=c.height=1;
    if(dialog.open)dialog.close();
    dialog.remove();dialog=null;
  }
  function hide(){renderId++;release()}
  function back(){
    const top=expandedGuide().at(-1);
    if(top){top.close();return true}
    return false;
  }
  async function open(n,source,scope){
    const serial=++renderId;
    release();
    const info=await source(n);
    if(serial!==renderId)return false;
    const {archive,row,mark,manual}=info;
    if(!row?.doc?.id||!Number.isInteger(row.number))throw Error('해당 문항의 원본을 확인해 주세요.');
    const item={serial:n,label:n+'번',mark:mark.wrong?'오답':mark.doubt?'△':'',gradedMark:manual?undefined:mark};
    dialog=document.createElement('dialog');
    dialog.className='pad-reading';
    dialog.dataset.serial=n;
    dialog.setAttribute('aria-label',n+'번 문항 해설');
    dialog.innerHTML='<div class="mock-reading practice-dialog"><div class="review-page">'+
      '<div class="pad-top"><button type="button" data-passage aria-expanded="false">원문 보기</button>'+
      '<div class="pad-links"></div><button type="button" data-larger aria-label="글자 확대">가</button></div>'+
      '<div class="review-problem" role="region" aria-label="문제 원문"></div>'+
      '<div class="review-solution" role="region" aria-label="정답과 해설"></div></div></div>';
    lifetime=new AbortController();
    const {signal}=lifetime;
    const $=s=>dialog.querySelector(s);
    const problem=$('.review-problem'), solution=$('.review-solution'), card=$('.mock-reading');
    const text=$('[data-passage]'),bigger=$('[data-larger]'),container=$('.review-page');
    dialog.oncancel=e=>e.preventDefault();
    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector('[data-passage]').blur();
    watch=new MutationObserver(sync);
    watch.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open'],childList:true});
    function size(v){
      large=v;
      card.classList.toggle('larger',large);
      bigger.setAttribute('aria-pressed',String(v));
      bigger.setAttribute('aria-label',v?'기본 글자':'글자 확대');
    }
    function passage(open){
      text.setAttribute('aria-expanded',String(open));
      text.textContent=open?'원문 접기':'원문 보기';
      container.classList.toggle('has-passage',open);
    }
    text.onclick=()=>passage(text.getAttribute('aria-expanded')!=='true');
    bigger.onclick=()=>size(!large);
    size(large);
    // Expand before the lesson reader measures its marked span. Keep the
    // source in the DOM for paired choices, steps and guide links.
    solution.addEventListener('click',e=>{
      const step=e.target.closest('[data-step],[data-proof],[data-compare]');
      if(step&&step.getAttribute('aria-pressed')!=='true')passage(true);
    },{capture:true,signal});
    prefs={signal,english,tab,onTab:t=>{tab=t;prefs.tab=t}};
    try{
      if(manual&&mark.keys?.length)row.answer={answer:mark.keys.join(','),status:'직접 확인'};
      const ready=showRow(problem,solution,row,latestPractice(archive.documents),item,null,prefs,archive,mark.choice||undefined);
      showPadChange(solution,n,info,scope);
      const links=problem.querySelector('.read-guide');
      // Retain the original guide nodes and their listeners. The top bar
      // forwards a tap without changing the active option's exact page.
      const all=[...(links?.querySelectorAll('button')||[])];
      const related=document.createElement('div');
      related.className='pad-related';
      related.hidden=true;
      let toggle;
      function showRelated(value){
        related.hidden=!value;
        toggle?.setAttribute('aria-expanded',String(value));
      }
      for(const [index,link] of all.entries()){
        const badge=document.createElement('button');
        badge.type='button';badge.className='pad-guide';
        for(const child of link.childNodes)badge.append(child.cloneNode(true));
        badge.setAttribute('aria-label',link.getAttribute('aria-label')||link.textContent.trim());
        badge.onclick=()=>{showRelated(false);link.click()};
        (index ? related : $('.pad-links')).append(badge);
      }
      if(all.length>1){
        toggle=document.createElement('button');
        toggle.type='button';
        toggle.className='pad-more';
        toggle.textContent='+'+(all.length-1);
        toggle.setAttribute('aria-label','관련 필기노트 '+(all.length-1)+'개');
        toggle.setAttribute('aria-expanded','false');
        toggle.onclick=()=>showRelated(related.hidden);
        $('.pad-top').insertBefore(toggle,bigger);
        $('.pad-top').append(related);
        dialog.addEventListener('pointerdown',e=>{
          if(!related.hidden&&!related.contains(e.target)&&e.target!==toggle)showRelated(false);
        },{signal,capture:true});
        dialog.addEventListener('keydown',e=>{
          if(e.key==='Escape'&&!related.hidden){e.stopPropagation();showRelated(false);toggle.focus()}
        },{signal});
      }
      if(!$('.pad-links').childElementCount&&links)$('.pad-links').textContent=links.textContent.trim();
      const selection=new MutationObserver(()=>{
        const node=problem.querySelector('[data-pair][aria-pressed=true],[data-analyze][aria-pressed=true]');
        if(!node||node===selection.last)return;
        selection.last=node;
        // An option proof already scrolled to the exact quotation, which can
        // be far above the selected option in a shared passage.
        if(solution.querySelector('[data-proof][aria-pressed=true]'))return;
        if(container.classList.contains('has-passage'))node.scrollIntoView({block:'nearest'});
      });
      selection.observe(problem,{attributes:true,subtree:true,attributeFilter:['aria-pressed']});
      signal.addEventListener('abort',()=>selection.disconnect(),{once:true});
      await ready;
      return serial===renderId;
    }catch(e){
      if(serial===renderId)release();
      throw e;
    }
  }
  return {open,hide,back};
}
