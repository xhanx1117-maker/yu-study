import {studyDay,validDay} from './study-events.js';
import {esc,guard,modal,notice,markModalSaved} from './ui.js';

export function targetCountdown(target,now=new Date()){
  if(!target?.name||!validDay(target.day))return null;
  const today=studyDay(now),days=(Date.parse(target.day+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000;
  return {name:target.name,day:target.day,days,label:days===0?'D-day':days>0?'D−'+days:'D+'+Math.abs(days),state:days===0?'시험 당일':days<0?'시험 경과':'목표시험'};
}
export function targetBanner(target,now=new Date()){
  const main=targetCountdown(target,now),other=targetCountdown(target?.secondary,now);
  if(!main)return '<span class="exam-banner-name">목표시험</span><strong class="exam-banner-empty">날짜 설정</strong><span class="sr-only">목표시험 날짜 설정</span>';
  return '<span class="exam-banner-name">'+esc(main.name)+'</span><span class="exam-banner-count"><strong>'+main.label+'</strong><small>'+esc(main.days>0?main.day.slice(5).replace('-','.'):main.state)+'</small></span>'+
    (other?'<span class="exam-secondary">'+esc(other.name)+' · '+other.label+'</span>':'');
}
export function observeTarget(button,target,onEdit){
  const clock=new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Seoul'});
  let timer;
  function render(){
    if(!button.isConnected)return;
    const now=new Date();button.innerHTML=targetBanner(target,now);
    const main=targetCountdown(target,now);button.setAttribute('aria-label',main?main.name+' '+main.label+' · 목표시험 수정':'목표시험 날짜 설정');
    const date=button.parentElement.querySelector('[data-home-date]');if(date)date.textContent=clock.format(now);
    clearTimeout(timer);
    timer=setTimeout(render,Math.max(100,Date.parse(studyDay(now)+'T00:00:00+09:00')+86400000-now.getTime()+50));
  }
  const resume=()=>{if(!document.hidden)render()};
  button.onclick=guard(onEdit);render();
  document.addEventListener('visibilitychange',resume);window.addEventListener('pageshow',render);window.addEventListener('focus',render);
  return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',resume);window.removeEventListener('pageshow',render);window.removeEventListener('focus',render)};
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
