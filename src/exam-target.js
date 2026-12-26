import {examList,examLimit,packExams} from './exam-list.js';
import {icon} from './interface.js';
import {studyDay,validDay} from './study-events.js';
import {esc,guard,modal,notice,markModalSaved} from './ui.js';

export function targetCountdown(target,now=new Date()){
  if(!target?.name||!validDay(target.day))return null;
  const today=studyDay(now),days=(Date.parse(target.day+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000;
  return {name:target.name,day:target.day,days,label:days===0?'D-day':days>0?'D−'+days:'D+'+Math.abs(days),state:days===0?'시험 당일':days<0?'시험 경과':'목표시험'};
}
export function targetBanner(target,now=new Date()){
  const main=targetCountdown(target,now);
  if(!main)return '<span class="exam-banner-name">목표시험</span><strong class="exam-banner-empty">날짜 설정</strong><span class="sr-only">목표시험 날짜 설정</span>';
  return '<span class="exam-banner-name">'+esc(main.name)+'</span><span class="exam-banner-count"><strong>'+main.label+'</strong><time datetime="'+main.day+'">'+main.day.replaceAll('-','.')+'</time></span>';
}
export function observeTarget(button,target,onEdit,onDay){
  const clock=new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Seoul'});
  const exams=examList(target).filter(exam=>targetCountdown(exam));
  const slide=document.createElement('span'),date=button.parentElement.querySelector('[data-home-date]');
  const dialog=document.getElementById('modal'),reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const events=new AbortController(),options={signal:events.signal};
  slide.className='exam-banner-slide';button.replaceChildren(slide);
  let index=0,visible=true,midnight,rotation,animation,drag,skipClick=false;
  const active=()=>visible&&!document.hidden&&!dialog?.open&&button.isConnected;
  function render(){
    const now=new Date(),exam=exams[index],main=targetCountdown(exam,now);
    slide.innerHTML=targetBanner(exam,now);
    button.setAttribute('aria-label',main?main.name+' '+main.label+' '+main.day+' · 목표시험 수정':'목표시험 날짜 설정');
    if(date)date.textContent=clock.format(now);
  }
  function scheduleRotation(){
    clearTimeout(rotation);
    if(exams.length>1&&active()&&!drag)rotation=setTimeout(()=>advance(1),3000);
  }
  function advance(step){
    if(!active()||exams.length<2)return;
    index=(index+step+exams.length)%exams.length;
    animation?.cancel();render();
    if(!reduced.matches)animation=slide.animate([{opacity:.22,transform:'translateX('+(-step*16)+'px)'},{opacity:1,transform:'none'}],{duration:265,easing:'cubic-bezier(.2,.7,.25,1)'});
    scheduleRotation();
  }
  function pause(){
    clearTimeout(midnight);clearTimeout(rotation);animation?.cancel();drag=null;
  }
  function refresh(){
    pause();
    if(!active())return;
    render();scheduleRotation();
    const now=new Date(),day=studyDay(now),nextDay=Date.parse(day+'T00:00:00+09:00')+86400000;
    onDay?.(day);
    midnight=setTimeout(refresh,Math.max(100,nextDay-now.getTime()+30));
  }
  button.addEventListener('pointerdown',e=>{
    skipClick=false;
    if(exams.length<2||!e.isPrimary||e.button!==0)return;
    clearTimeout(rotation);drag={id:e.pointerId,x:e.clientX,y:e.clientY};
    button.setPointerCapture(e.pointerId);
  },options);
  button.addEventListener('pointerup',e=>{
    if(drag?.id!==e.pointerId)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag=null;
    skipClick=Math.max(Math.abs(dx),Math.abs(dy))>=12;
    if(Math.abs(dx)>=28&&Math.abs(dx)>1.4*Math.abs(dy))advance(dx<0?1:-1);
    else scheduleRotation();
  },options);
  button.addEventListener('lostpointercapture',()=>{if(drag){drag=null;scheduleRotation()}},options);
  button.onclick=guard(e=>{if(!skipClick||e.detail===0)return onEdit()});
  const observer=new IntersectionObserver(([entry])=>{if(visible!==entry.isIntersecting){visible=entry.isIntersecting;refresh()}});
  observer.observe(button);
  document.addEventListener('visibilitychange',refresh,options);
  window.addEventListener('pagehide',pause,options);window.addEventListener('pageshow',refresh,options);
  window.addEventListener('yu-dialog-open',pause,options);dialog?.addEventListener('close',refresh,options);
  refresh();
  return ()=>{pause();events.abort();observer.disconnect();button.onclick=null};
}
function targetRow(target,i,open=false){
  const id=i===0?'target':i===1?'target-second':'target-'+i;
  const count=targetCountdown(target);
  return '<div class="goal-row"><button type="button" class="goal-grip" aria-label="시험 순서 변경" aria-keyshortcuts="ArrowUp ArrowDown Home End">'+
    '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3 6.5h12M3 11.5h12"/></svg></button>'+
    '<details'+(open?' open':'')+'><summary><span data-goal-badge'+(i?' hidden':'')+'>대표</span>'+
    '<b>'+esc(target?.name||'새 시험')+'</b><small>'+esc(count?.label||'')+'</small></summary>'+
    '<div class="goal-inputs"><label>시험 이름<input data-goal-name id="'+id+'-name" maxlength="80" value="'+esc(target?.name||'')+'" placeholder="2027 국가직 9급"></label>'+
    '<label>시험일<input data-goal-day id="'+id+'-day" type="date" value="'+esc(target?.day||'')+'"></label></div>'+
    '<div class="goal-options"><button type="button" data-goal-first>대표로 표시</button>'+
    '<button type="button" data-goal-remove>삭제</button></div></details></div>';
}
export function targetFields(value){
  const exams=examList(value);
  return '<div class="goal-editor"><div class="goal-rows">'+(exams.length?exams:[null]).map((v,i)=>targetRow(v,i,!i)).join('')+
    '</div><div class="goal-footer"><button type="button" id="target-add" aria-label="목표 시험 추가">'+icon('plus',16)+
    '시험 추가</button><small data-goal-count></small><button type="button" id="target-save" class="primary">저장</button></div></div>';
}
// Capture on the stationary list, not the moving handle. A finger outside
// the handle can still scroll a long list normally. Cancel restores order.
function sortable(list,sync){
  const rows=()=>[...list.children],handle=e=>e.target.closest('.goal-grip');
  let drag,frame;
  function move(){
    const {row,y,start}=drag;
    const others=rows().filter(r=>r!==row);
    const before=others.find(r=>{
      const box=r.getBoundingClientRect();
      return y<box.top+box.height/2;
    });
    if((row.nextElementSibling||undefined)!==before)list.insertBefore(row,before||null);
    row.style.transform='';
    const box=row.getBoundingClientRect(),rect=list.getBoundingClientRect();
    const top=Math.max(rect.top,Math.min(y-start,rect.bottom-box.height));
    row.style.transform='translateY('+(top-box.top)+'px)';
  }
  function scroll(){
    if(!drag?.active||!list.isConnected)return;
    const scroller=list.closest('.modal-panel')||document.scrollingElement;
    const {top,bottom}=scroller===document.scrollingElement?{top:0,bottom:innerHeight}:scroller.getBoundingClientRect();
    const delta=drag.y<top+42?-7:drag.y>bottom-42?7:0;
    if(delta){scroller.scrollTop+=delta;move()}
    frame=requestAnimationFrame(scroll);
  }
  function end(e){
    if(!drag||drag.id!==e.pointerId)return;
    cancelAnimationFrame(frame);
    const {active,row,after}=drag;drag=null;
    if(!active)return;
    if(e.type!=='pointerup')list.insertBefore(row,after);
    row.style.transform='';row.classList.remove('moving');sync();
  }
  list.addEventListener('pointerdown',e=>{
    const b=handle(e);
    if(!b||e.button!==0||!e.isPrimary||drag)return;
    const row=b.closest('.goal-row');
    drag={row,id:e.pointerId,y:e.clientY,at:e.clientY,after:row.nextElementSibling,start:e.clientY-row.getBoundingClientRect().top};
    list.setPointerCapture(e.pointerId);
  });
  list.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    drag.y=e.clientY;
    if(!drag.active){
      if(Math.abs(drag.at-drag.y)<5)return;
      drag.active=true;drag.row.classList.add('moving');scroll();
    }
    move();
  });
  for(const t of ['pointerup','pointercancel','lostpointercapture'])list.addEventListener(t,end);
  list.addEventListener('keydown',e=>{
    const b=handle(e);
    if(!b||drag||!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
    e.preventDefault();
    const row=b.closest('.goal-row');
    if(e.key==='Home')list.prepend(row);
    if(e.key==='End')list.append(row);
    if(e.key==='ArrowUp')row.previousElementSibling?.before(row);
    if(e.key==='ArrowDown')row.nextElementSibling?.after(row);
    sync();b.focus();
  });
}
export function bindTargetFields(area,save){
  const editor=area.querySelector('.goal-editor'),list=editor.querySelector('.goal-rows');
  const add=editor.querySelector('#target-add'),submit=editor.querySelector('#target-save');
  const rows=()=>[...list.children],details=r=>r.querySelector('details');
  const name=r=>r.querySelector('[data-goal-name]'),day=r=>r.querySelector('[data-goal-day]');
  const read=r=>({name:name(r).value.trim(),day:day(r).value});
  let next=rows().length;
  function sync(){
    const all=rows();
    add.disabled=all.length>=examLimit;
    editor.querySelector('[data-goal-count]').textContent=all.length+' / '+examLimit;
    for(const [i,r] of all.entries()){
      const v=read(r),label=v.name||'새 시험';
      r.querySelector('summary b').textContent=label;
      r.querySelector('summary small').textContent=targetCountdown(v)?.label||'';
      r.querySelector('[data-goal-badge]').hidden=i!==0;
      r.querySelector('[data-goal-first]').hidden=i===0;
      r.querySelector('[data-goal-remove]').setAttribute('aria-label',label+' 삭제');
      r.querySelector('.goal-grip').setAttribute('aria-label',label+' 순서 변경 · '+(i+1)+'번째');
    }
  }
  function focus(r,input){
    for(const row of rows())details(row).open=row===r;
    input.focus();
    r.scrollIntoView({block:'nearest'});
  }
  add.onclick=()=>{
    if(rows().length>=examLimit)return;
    const empty=rows().find(r=>!read(r).name&&!read(r).day);
    if(empty){focus(empty,name(empty));return}
    list.insertAdjacentHTML('beforeend',targetRow(null,next++,true));
    sync();focus(list.lastElementChild,name(list.lastElementChild));
  };
  list.addEventListener('input',sync);
  list.addEventListener('change',sync);
  list.addEventListener('toggle',e=>{
    if(e.target.open&&e.target.parentElement?.parentElement===list)
      for(const r of rows())if(details(r)!==e.target&&details(r).open)details(r).open=false;
  },true);
  list.addEventListener('click',e=>{
    const button=e.target.closest('[data-goal-remove],[data-goal-first]');
    if(!button)return;
    const row=button.closest('.goal-row'),near=row.nextElementSibling||row.previousElementSibling;
    if(button.hasAttribute('data-goal-first')){
      list.prepend(row);sync();row.querySelector('summary').focus();return;
    }
    row.remove();sync();
    (near?.querySelector('summary')||add).focus();
  });
  sortable(list,sync);
  submit.onclick=guard(async()=>{
    if(submit.disabled)return;
    const all=rows();
    for(const r of all){
      const v=read(r);
      if(!v.name&&!v.day&&!day(r).validity.badInput)continue;
      if(!v.name||!validDay(v.day)){
        focus(r,!v.name?name(r):day(r));throw Error('시험 이름과 날짜를 모두 입력해 주세요.');
      }
    }
    const target=packExams(all.map(read));
    submit.disabled=true;
    try{await save(target);notice('목표 시험을 저장했어요.')}
    finally{submit.disabled=false}
  });
  sync();
}
export function editTarget(target,save){
  const area=modal('<h2>목표시험 날짜 설정</h2>'+targetFields(target),{protectEdits:true});
  const dialog=area.closest('dialog');
  // The dialog remains mounted during its closing animation. Release the old
  // fields afterwards so Settings owns the only set of editable exam inputs.
  dialog.addEventListener('close',async()=>{
    await Promise.allSettled(area.parentElement?.getAnimations().map(a=>a.finished)||[]);
    if(!dialog.open)area.querySelector('.goal-editor')?.remove();
  },{once:true});
  bindTargetFields(area,async value=>{await save(value);markModalSaved();dialog.close()});
}
