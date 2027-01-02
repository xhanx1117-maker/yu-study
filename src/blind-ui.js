import {startReview} from './blind-session.js';
import {practiceOriginal} from './reading-page.js';
import {notice} from './ui.js';

// Called only after the native board has completed the ordinary close/flush.
// The same ticket stays occupied until the user leaves this modal.
export async function runBlind(board,minutes){
  let review;
  try{review=await startReview(board,minutes)}
  catch(error){if(board.valid())notice(error.message,'error');return false}
  const {signal}=review;
  const dialog=document.createElement('dialog');
  dialog.className='blind-review';
  dialog.setAttribute('aria-label','채점 전 다시 풀기');
  dialog.innerHTML='<header><strong>채점 전 다시 풀기</strong><small></small><button type="button" data-close>나가기</button></header>'+
    '<div class="blind-scroll"><article></article></div>'+
    '<footer><span role="status"></span><div data-choices></div><div data-actions>'+
    '<button type="button" data-prev>이전</button><button type="button" data-next>다음</button>'+
    '<button type="button" data-grade>실전 답으로 채점</button></div></footer>';
  const find=q=>dialog.querySelector(q);
  const choices=find('[data-choices]'),back=find('[data-prev]'),next=find('[data-next]'),
    submit=find('[data-grade]'),exit=find('[data-close]'),info=find('small'),hint=find('[role=status]');
  let index=0,busy=false,graded=false,controller,reset=review.needsReset;
  const normal='재풀이 답은 이 기기에 따로 저장돼요. 채점에는 실전에서 고른 답만 써요.';
  const erase='이전 재풀이와 실전 답이 달라졌어요. 다시 시작하면 이전 재풀이 답만 지워져요.';
  const close=()=>{if(!busy)dialog.close()};
  const abort=()=>{if(dialog.open)dialog.close()};
  const finished=new Promise(resolve=>{dialog.onclose=resolve});
  dialog.oncancel=e=>{e.preventDefault();close()};
  exit.onclick=close;
  const select=()=>{
    const current=review.front()[index];
    for(const el of dialog.querySelectorAll('[data-pick]')){
      el.setAttribute('aria-pressed',String(+el.dataset.pick===current.choice));
    }
  };
  const attempt=async work=>{
    if(busy||!dialog.open||signal.aborted||graded)return;
    busy=true;
    dialog.setAttribute('aria-busy','true');
    try{await work()}
    catch(error){
      hint.textContent=error.name==='QuotaExceededError'?'저장 공간이 부족해요. 재풀이 답은 반영되지 않았어요.':
        error.message||'저장하지 못했어요. 실전 답을 확인해 주세요.';
    }finally{busy=false;dialog.removeAttribute('aria-busy')}
  };
  dialog.onclick=e=>{
    const button=e.target.closest('[data-pick]');
    if(!button||reset)return;
    void attempt(async()=>{
      const {local,choice}=review.front()[index],value=+button.dataset.pick;
      await review.pick(local,choice===value?0:value);
      select();hint.textContent=normal;
    });
  };
  function show(){
    const list=review.front(),item=list[index];
    controller?.abort();
    controller=new AbortController();
    const draw=controller.signal;
    const panel=document.createElement('article');
    find('article').replaceWith(panel);
    find('.blind-scroll').scrollTop=0;
    choices.replaceChildren();
    back.hidden=next.hidden=reset;
    if(reset){
      hint.textContent=erase;submit.textContent='다시 시작';
      return;
    }
    hint.textContent=normal;
    info.textContent=review.label(item.serial)+' · '+(index+1)+' / '+list.length;
    back.disabled=index===0;next.disabled=index===list.length-1;
    submit.textContent='실전 답으로 채점';
    for(let i=1;i<=item.size;i++){
      const option=document.createElement('button');
      option.type='button';option.dataset.pick=i;option.textContent=i;
      option.setAttribute('aria-label',i+'번 선택');
      choices.append(option);
    }
    select();
    const unavailable=()=>{
      if(draw.aborted)return;
      const text=panel.querySelector('.source-plain')?.textContent;
      const numbers=text?.match(/[①②③④⑤]/gu)?.join('');
      if(numbers==='①②③④⑤'.slice(0,item.size))return;
      hint.textContent='원문을 확인하기 어렵다면 이 문항은 건너뛰세요.';
    };
    practiceOriginal(panel,review.rows[item.local-1],draw,unavailable).then(()=>{
      if(!draw.aborted)select();
    }).catch(unavailable);
  }
  back.onclick=()=>{if(!busy&&!graded&&index>0){index--;show()}};
  next.onclick=()=>{if(!busy&&!graded&&index+1<review.front().length){index++;show()}};
  submit.onclick=()=>attempt(async()=>{
    if(reset){await review.restart();reset=false;show();return}
    const {total,wrong,comparisons}=await review.submit();
    graded=true;
    controller?.abort();
    find('strong').textContent='실전 채점 완료';
    info.textContent='정답 '+(total-wrong)+' / '+total;
    exit.textContent='완료';
    find('footer').hidden=true;
    const panel=document.createElement('article');
    find('article').replaceWith(panel);find('.blind-scroll').scrollTop=0;
    const title=document.createElement('h3');
    title.textContent=comparisons.length?'실전 답 → 재풀이 답':'비교할 재풀이 답이 없어요.';
    panel.append(title);
    for(const row of comparisons){
      const line=document.createElement('p');
      const label=(pick,correct)=>pick?pick+'번 '+(correct?'정답':'오답'):'미응답';
      line.className='blind-result';
      line.textContent=review.label(row.serial)+'　 '+label(row.original,row.correct)+' → '+label(row.retry,row.retryCorrect);
      panel.append(line);
    }
    exit.focus();
  });
  if(signal.aborted||!board.valid())return false;
  document.body.append(dialog);
  signal.addEventListener('abort',abort,{once:true});
  try{
    find('strong').tabIndex=-1;find('strong').autofocus=true;
    dialog.showModal();show();await finished;return graded;
  }finally{
    controller?.abort();signal.removeEventListener('abort',abort);dialog.remove();
  }
}
