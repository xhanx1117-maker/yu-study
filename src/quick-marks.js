import {reasonsFor,emptyAnnotation} from './mark-details.js';
import {topicLabel} from './b5-types.js';
import {guidePage,pageLabel} from './guide-catalog.js';
import {esc} from './ui.js';

// One compact editor for the whole paper. Nothing opens on a regular mark.
export function quickMarks(parent,{marked,describe,get,set}){
  const root=document.createElement('details');
  root.className='quick-marks';
  root.innerHTML='<summary>원인·내 선지 <span></span></summary><div class="quick-inner"></div>';
  parent.before(root);
  const body=root.lastElementChild;
  let current;
  function draw(preferred){
    const {wrong,doubts}=marked();
    const list=[...wrong,...doubts].sort((a,b)=>a-b);
    root.hidden=!list.length;
    const count=list.filter(n=>get(n)?.reason||get(n)?.choice).length;
    root.querySelector('summary span').textContent=count?count+' / '+list.length:'선택';
    if(!list.length){body.replaceChildren();current=null;return}
    current=list.includes(preferred)?preferred:list.includes(current)?current:list[0];
    if(!root.open)return;
    const info=describe(current),doubt=doubts.has(current),value=get(current)||emptyAnnotation();
    const page=!info.topic?.guide&&guidePage(info.topic);
    const reasons=reasonsFor(info.subject,doubt);
    if(value.reason&&!reasons.includes(value.reason)&&value.reason!=='추측 정답')reasons.push(value.reason);
    const button=(attr,id,text,pressed)=>'<button type="button" data-'+attr+'="'+esc(id)+'" aria-pressed="'+pressed+'">'+esc(text)+'</button>';
    const opts=Array.from({length:Math.max(info.count||4,value.choice||0)},(_,i)=>button('picked',i+1,(i+1)+'번',value.choice===i+1));
    body.innerHTML='<div class="quick-numbers" role="group" aria-label="기록할 문항">'+list.map(n=>{
      const m=get(n);
      return button('quick',n,(doubts.has(n)?'△ ':'× ')+describe(n).label+(m?.reason||m?.choice?' ✓':''),n===current);
    }).join('')+'</div><p class="quick-title">'+esc((info.topic?topicLabel(info.topic)+(page?' · '+pageLabel(page):''):info.subject)||'')+'</p>'+
      '<div class="quick-options" role="group" aria-label="선택한 이유">'+reasons.map(r=>button('cause',r,r,r===value.reason)).join('')+'</div>'+
      '<div class="quick-choice" role="group" aria-label="내 선지"><small>내 선지</small>'+opts.join('')+'</div>';
  }
  root.ontoggle=()=>draw();
  body.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    const {quick,cause,picked}=b.dataset;
    if(quick){draw(+quick);body.querySelector('[data-quick="'+quick+'"]')?.focus({preventScroll:true});return}
    const v=get(current)||emptyAnnotation(),next={reason:v.reason||'',choice:v.choice||0};
    if(cause)next.reason=next.reason===cause?'':cause;
    if(picked)next.choice=next.choice===+picked?0:+picked;
    if(next.reason==='추측 정답'&&!marked().doubts.has(current))next.reason='';
    set(current,next);
    draw();
    const focus=[...body.querySelectorAll('button')].find(el=>cause?el.dataset.cause===cause:el.dataset.picked===picked);
    focus?.focus({preventScroll:true});
  };
  draw();
  return draw;
}
