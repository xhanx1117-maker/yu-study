import {icon} from './interface.js';
import {mountStopwatchHistory} from './stopwatch-history.js';

const pad=n=>String(n).padStart(2,'0');
export function stopwatchText(ms){
  const hundredths=Math.floor(ms/10);
  return pad(Math.floor(hundredths/6000))+':'+pad(Math.floor(hundredths/100)%60)+'.'+pad(hundredths%100);
}

export function createStopwatch(){
  let start=null,elapsed=null;
  return {
    get state(){return start!==null?'running':elapsed!==null?'stopped':'idle'},
    read(now){return start===null?elapsed??0:Math.max(0,now-start)},
    press(now){
      if(start!==null){elapsed=this.read(now);start=null}
      else if(elapsed!==null)elapsed=null;
      else start=now;
    }
  };
}

// Only the current page session owns a time. Rebuilding Home must not erase it.
const watch=createStopwatch();
let folded=false;
const hints={idle:'시작',running:'정지',stopped:'초기화'};
const interactive='button,a[href],input,textarea,select,summary,[role="button"],[role="textbox"],[role="slider"],[role="checkbox"],[role="tab"],[inert]';

export function mountStopwatch(overview){
  const card=document.createElement('section');
  card.id='home-stopwatch';
  card.setAttribute('aria-label','스톱워치');
  card.innerHTML='<div class="watch-panel">'+
    '<div class="watch-tools"><span>'+icon('stopwatch',18)+'스톱워치</span>'+
    '<button type="button" id="stopwatch-expand" aria-pressed="false" aria-label="스톱워치 확대">'+icon('expand',19)+'</button>'+
    '<button type="button" id="stopwatch-fold" aria-controls="watch-face">'+icon('chevron',16)+'</button></div>'+
    '<div id="watch-face" tabindex="-1" aria-keyshortcuts="Space">'+
    '<div role="timer" aria-label="풀이 시간" data-stopwatch-time><span></span><span></span></div>'+
    '<div class="watch-hint"><kbd>Space</kbd><span aria-live="polite"></span></div></div></div>';
  overview.after(card);
  const get=q=>card.querySelector(q);
  const panel=get('.watch-panel'),face=get('#watch-face'),expand=get('#stopwatch-expand'),fold=get('#stopwatch-fold');
  const time=get('[data-stopwatch-time]'),hint=get('.watch-hint span');
  const focus=document.createElement('dialog');
  focus.id='stopwatch-focus';
  focus.setAttribute('aria-label','스톱워치 확대');
  const events=new AbortController(),options={signal:events.signal};
  const history=mountStopwatchHistory(panel,face,stopwatchText,options);
  const modal=document.querySelector('#modal');
  let timer,lock,requesting=false,visible=true,paused=modal?.open;

  function paint(){
    const value=stopwatchText(watch.read(performance.now()));
    const whole=value.slice(0,-3);
    if(time.firstChild.textContent!==whole){
      time.firstChild.textContent=whole;
      time.classList.toggle('long-time',whole.length>5);
    }
    time.lastChild.textContent=value.slice(-3);
  }
  function tick(){
    paint();
    // Refresh at 25 Hz. The key handler always paints the precise final value.
    timer=setTimeout(tick,40);
  }
  function active(){
    return !events.signal.aborted&&!paused&&!document.hidden&&!folded&&(visible||focus.open);
  }
  function runningHere(){
    return active()&&watch.state==='running';
  }
  async function keepAwake(){
    if(lock||requesting||!navigator.wakeLock)return;
    requesting=true;
    try{
      const next=await navigator.wakeLock.request('screen');
      if(!runningHere()){next.release().catch(()=>{});return}
      lock=next;
      next.addEventListener('release',()=>{if(lock===next)lock=null},{once:true});
    }catch{/* A denied wake lock must not affect timing. */}
    finally{requesting=false}
  }
  function sync(){
    clearTimeout(timer);
    if(runningHere()){tick();keepAwake()}
    else if(lock){
      const old=lock;lock=null;
      old.release().catch(()=>{});
    }
  }
  function render(){
    card.dataset.state=watch.state;
    hint.textContent=hints[watch.state];
    face.hidden=expand.hidden=folded;
    fold.setAttribute('aria-expanded',String(!folded));
    fold.setAttribute('aria-label',folded?'스톱워치 펼치기':'스톱워치 접기');
    if(watch.state!=='running')paint();
    sync();
  }
  function setFocusMode(on){
    if(on){
      card.style.minHeight=card.offsetHeight+'px';
      card.append(focus);
      focus.append(panel);
      history.open();
      focus.showModal();
    }else{
      history.close();
      focus.close();
      focus.replaceWith(panel);
      card.style.minHeight='';
    }
    expand.setAttribute('aria-pressed',String(on));
    expand.setAttribute('aria-label',on?'스톱워치 축소':'스톱워치 확대');
    expand.innerHTML=icon(on?'contract':'expand',19);
    face.focus({preventScroll:true});
    sync();
  }
  focus.addEventListener('cancel',e=>{e.preventDefault();setFocusMode(false)},options);
  expand.addEventListener('click',()=>setFocusMode(!focus.open),options);
  fold.addEventListener('click',()=>{
    folded=!folded;
    render();
    if(!folded)face.focus({preventScroll:true});
  },options);
  window.addEventListener('keydown',e=>{
    if(e.code!=='Space'&&e.key!==' '&&e.key!=='Spacebar')return;
    if(e.defaultPrevented||e.isComposing||e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    if(!active()||!card.isConnected||card.closest('[inert]')||document.querySelector('dialog[open]:not(#stopwatch-focus)'))return;
    const target=e.target;
    if(target?.isContentEditable||target?.closest?.(interactive))return;
    e.preventDefault();
    if(e.repeat)return;
    const now=performance.now();
    watch.press(now);
    if(watch.state==='stopped')history.record(watch.read(now));
    render();
  },options);

  document.addEventListener('visibilitychange',sync,options);
  window.addEventListener('pagehide',()=>{paused=true;sync()},options);
  window.addEventListener('pageshow',()=>{paused=modal?.open;sync()},options);
  window.addEventListener('yu-dialog-open',()=>{paused=true;sync()},options);
  modal?.addEventListener('close',()=>{paused=modal.open;sync()},options);
  const observer=new IntersectionObserver(entries=>{
    const entry=entries[entries.length-1];
    if(visible===entry.isIntersecting)return;
    visible=entry.isIntersecting;
    sync();
  });
  observer.observe(card);
  render();
  return ()=>{
    events.abort();
    observer.disconnect();
    if(focus.open)focus.close();
    sync();
  };
}
