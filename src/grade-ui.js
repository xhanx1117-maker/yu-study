import {$,esc,options,modal,guard} from './ui.js';
import {reasonsFor} from './mark-details.js';
import {answerStates,errorReasons} from './paper-grading.js';

export function paperGradePrompt(total,wrong,flags,saved,editing){
  const unmarked=total-wrong-flags;
  const lines=[editing?'이번 회차의 점수를 종이 표시로 다시 계산할까요?':'전체 '+total+'문항을 다 풀었나요? 종이 시험지 표시로 채점해요.'];
  if(saved)lines.push('필기 답안 '+saved+'개는 따로 보존하고 이번 채점에는 쓰지 않아요. 이 회차의 필기 답안은 채점 후 수정할 수 없어요.');
  if(unmarked===total)lines.push('오답·△ 표시가 없어요. '+total+'문항 모두 정답으로 처리해요.');
  else if(unmarked>0)lines.push('표시하지 않은 '+unmarked+'문항은 정답으로 처리해요.');
  lines.push('정답 '+(total-wrong)+'개'+(flags?' (△ '+flags+'개 포함)':'')+' · 오답 '+wrong+'개');
  return lines.join('\n');
}

export function gradeModeButtons(){
  return '<div role="group" class="grade-modes" aria-label="번호를 눌러 표시할 항목">'+
    '<button type="button" data-grade-mode="wrong" aria-pressed="true">오답 <b>0</b></button>'+
    '<button type="button" data-grade-mode="uncertain" aria-pressed="false" title="맞혔지만 헷갈린 문항">△ 헷갈림 <b>0</b></button></div>';
}
export function updateGradeMode(container,mode,wrongCount,uncertainCount){
  for(const b of container.querySelectorAll('[data-grade-mode]')){
    const key=b.dataset.gradeMode;
    const value=String(key===mode),counter=$('b',b),count=String(key==='wrong'?wrongCount:uncertainCount);
    if(b.getAttribute('aria-pressed')!==value)b.setAttribute('aria-pressed',value);
    if(counter.textContent!==count)counter.textContent=count;
  }
}

// Observe the gesture without blocking native vertical scroll or tab swipes.
export function bindGradeHold(grid,open,signal){
  let hold,suppressUntil=0;
  function cancel(){if(hold)clearTimeout(hold.timer);hold=null}
  const listen=(host,event,fn)=>host.addEventListener(event,fn,{passive:true,capture:true,signal});
  listen(window,'pointerdown',e=>{
    cancel();suppressUntil=0;
    const target=e.target.closest?.('[data-n]');
    if(!e.isPrimary||e.button!==0||!target||!grid.contains(target))return;
    hold={x:e.clientX,y:e.clientY,timer:setTimeout(()=>{
      cancel();if(!target.isConnected||target.closest('[inert]'))return;
      suppressUntil=performance.now()+1200;open(Number(target.dataset.n));
    },500)};
  });
  listen(window,'pointermove',e=>{if(hold&&Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>9)cancel()});
  // Moving focus from another mark also fires a captured blur. Only blur of
  // the window itself should cancel this press.
  window.addEventListener('blur',cancel,{signal});
  for(const type of ['scroll','pointerup','pointercancel','pagehide','yu-dialog-open'])listen(window,type,cancel);
  signal.addEventListener('abort',cancel,{once:true});
  grid.addEventListener('contextmenu',e=>{if(e.target.closest('[data-n]'))e.preventDefault()},{signal});
  window.addEventListener('click',e=>{
    if(e.detail&&performance.now()<suppressUntil){suppressUntil=0;e.preventDefault();e.stopImmediatePropagation()}
  },{capture:true,signal});
}

const unsureLabel='△ 헷갈린 정답';
export function editMark(n,current,save,subject){
  const reasons=[...new Set([...reasonsFor(subject,true),...errorReasons])];
  const initial=current||{state:'미채점',reason:'',choice:0,note:''};
  const panel=modal('<h2>'+n+'번 채점 기록</h2><div class="filter-grid"><label>채점 상태<select id="mark-state">'+options([...answerStates,unsureLabel],initial.uncertain&&initial.state==='정답'?unsureLabel:initial.state)+
    '</select></label><label>내가 고른 선지<select id="mark-choice"><option value="0">기록 안 함</option>'+
    Array.from({length:5},(_,i)=>'<option value="'+(i+1)+'" '+(initial.choice===i+1?'selected':'')+'>'+(i+1)+'번</option>').join('')+
    '</select></label></div><label>오답 원인<select id="mark-reason"><option value="">기록 안 함</option>'+
    options(reasons,initial.reason)+'</select></label><label>메모<textarea maxlength="2000" id="mark-note">'+esc(initial.note)+
    '</textarea></label><button class="primary" id="mark-apply">이 문항 저장</button>',{protectEdits:true,swipeClose:true});
  const apply=$('#mark-apply',panel);
  apply.onclick=guard(async()=>{
    if(apply.disabled)return;
    const selected=$('#mark-state',panel).value;
    const value={state:selected,choice:Number($('#mark-choice',panel).value),reason:$('#mark-reason',panel).value,note:$('#mark-note',panel).value.trim()};
    if(selected===unsureLabel)Object.assign(value,{state:'정답',uncertain:true});
    apply.disabled=true;panel.setAttribute('aria-busy','true');
    try{if(await save(value)===false)return;if(panel.isConnected)$('#modal').close()}
    finally{apply.disabled=false;panel.removeAttribute('aria-busy')}
  });
}
