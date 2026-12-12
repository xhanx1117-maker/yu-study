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
  const exams=[target,target?.secondary].filter(exam=>targetCountdown(exam));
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
    if(!reduced.matches)animation=slide.animate([{opacity:.35,transform:'translateX('+step*7+'px)'},{opacity:1,transform:'none'}],{duration:210,easing:'ease-out'});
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
export function targetFields(value){
  const inputs=(secondary,target)=>{const id=secondary?'target-second':'target';
    return '<div class="bank-filters"><label>시험 이름<input id="'+id+'-name" maxlength="80" value="'+esc(target?.name||'')+'" placeholder="예: 2027 국가직 9급"></label><label>시험일<input id="'+id+'-day" type="date" value="'+esc(target?.day||'')+'"></label></div>'};
  return '<h3>대표 시험</h3>'+inputs(false,value)+'<details '+(value?.secondary?'open':'')+'><summary>두 번째 시험</summary>'+inputs(true,value?.secondary)+
    '<label class="tick"><input type="checkbox" id="target-swap">두 번째 시험을 대표로 표시</label></details><button id="target-save" class="primary">목표 시험 저장</button>';
}
export function bindTargetFields(area,save){
  area.querySelector('#target-save').onclick=guard(async()=>{
    function read(id){const name=area.querySelector('#'+id+'-name').value.trim(),day=area.querySelector('#'+id+'-day').value;
      if(!day&&!name)return null;
      if(!name||!validDay(day))throw Error('등록할 시험의 이름과 날짜를 모두 입력하세요.');
      return {name,day};
    }
    let main=read('target'),other=read('target-second');
    if(other&&(!main||area.querySelector('#target-swap').checked))[main,other]=[other,main];
    if(main&&other)main.secondary=other;
    await save(main);notice('목표 시험을 저장했습니다.');
  });
}
export function editTarget(target,save){
  const area=modal('<h2>목표시험 날짜 설정</h2>'+targetFields(target),{protectEdits:true});
  bindTargetFields(area,async value=>{await save(value);markModalSaved();document.querySelector('#modal').close()});
}
