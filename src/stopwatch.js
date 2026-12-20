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

// On iPad a system gesture can cancel the pointer stream. Follow the touch
// sequence itself, and let a native Back close the same dialog via navigation.
function bindSwipeBack(dialog,back,options){
  let start,blockClickUntil=0;
  const capture={...options,capture:true};
  const touch={...capture,passive:false};
  function begin(p,target){
    start=null;
    if(window.visualViewport?.scale>1.01)return;
    if(p.clientX>28&&target.closest('li:has(.watch-entry[aria-expanded="true"])'))return;
    start={x:p.clientX,y:p.clientY,id:p.identifier??p.pointerId};
  }
  function track(p){
    if(!start||start.id!==(p.identifier??p.pointerId))return false;
    const x=p.clientX-start.x,y=Math.abs(p.clientY-start.y);
    if(x < -10||y>Math.max(14,x*.65)){start=null;return false}
    return x>12;
  }
  function end(e,p){
    const swipe=p&&track(p)&&p.clientX-start.x>=Math.max(68,2*Math.abs(p.clientY-start.y));
    start=null;
    if(!swipe||!dialog.open)return;
    if(e.cancelable)e.preventDefault();
    blockClickUntil=performance.now()+550;
    // Leave the touch target in place until the gesture has finished.
    requestAnimationFrame(()=>{
      if(!options.signal.aborted&&dialog.open)back();
    });
  }
  // Suppress only a compatibility click left over from this swipe. The next
  // deliberate tap or keyboard activation must work immediately.
  window.addEventListener('pointerdown',()=>{blockClickUntil=0},capture);
  window.addEventListener('click',e=>{
    if(!e.detail||performance.now()>=blockClickUntil)return;
    e.preventDefault();e.stopImmediatePropagation();
  },capture);
  dialog.addEventListener('touchstart',e=>{
    start=null;
    if(e.touches.length!==1)return;
    begin(e.touches[0],e.target);
    if(start&&start.x<16&&e.cancelable)e.preventDefault();
  },touch);
  dialog.addEventListener('touchmove',e=>{
    if(e.touches.length!==1){start=null;return}
    if(track(e.touches[0])&&e.cancelable)e.preventDefault();
  },touch);
  dialog.addEventListener('touchend',e=>end(e,e.touches.length?null:e.changedTouches[0]),touch);
  dialog.addEventListener('touchcancel',()=>{start=null},capture);
  window.addEventListener('blur',()=>{start=null;blockClickUntil=0},options);
  dialog.addEventListener('close',()=>{start=null},options);
  dialog.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='touch'&&e.isPrimary&&e.button===0)begin(e,e.target);
  },capture);
  dialog.addEventListener('pointermove',e=>{if(e.pointerType!=='touch')track(e)},capture);
  dialog.addEventListener('pointercancel',e=>{if(e.pointerType!=='touch')start=null},capture);
  dialog.addEventListener('pointerup',e=>{if(e.pointerType!=='touch')end(e,e)},capture);
}

export function mountStopwatch(overview,router){
  const card=document.createElement('section');
  card.id='home-stopwatch';
  card.setAttribute('aria-label','스톱워치');
  card.innerHTML='<div class="watch-panel">'+
    '<button type="button" id="stopwatch-expand" aria-haspopup="dialog" aria-label="스톱워치 확대"></button>'+
    '<div class="watch-tools"><span>'+icon('stopwatch',18)+'스톱워치</span>'+
    '<button type="button" id="stopwatch-shrink" aria-label="스톱워치 축소">'+icon('contract',19)+'</button>'+
    '<button type="button" id="stopwatch-fold" aria-controls="watch-face">'+icon('chevron',16)+'</button></div>'+
    '<div id="watch-face" tabindex="-1" aria-keyshortcuts="Space">'+
    '<button type="button" id="watch-time"><span role="timer" aria-label="풀이 시간" data-stopwatch-time><span></span><span></span></span></button>'+
    '<button type="button" class="watch-hint"><kbd>Space</kbd><span aria-live="polite"></span></button></div></div>';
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
    if(time.lastChild.textContent!==value.slice(-3))time.lastChild.textContent=value.slice(-3);
  }
  function tick(){
    paint();
    // Refresh at 25 Hz. The key handler always paints the precise final value.
    if(runningHere())timer=setTimeout(tick,40);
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
    get('#watch-time').setAttribute('aria-label','스톱워치 '+hints[watch.state]);
    face.hidden=folded;
    fold.setAttribute('aria-expanded',String(!folded));
    fold.setAttribute('aria-label',folded?'스톱워치 펼치기':'스톱워치 접기');
    if(watch.state!=='running')paint();
    sync();
  }
  let leaveWatch,zoom;
  function setFocusMode(on){
    if(on===focus.open)return;
    if(on){
      if(folded){folded=false;render()}
      leaveWatch=router.openStopwatch(()=>setFocusMode(false));
      card.style.minHeight=card.offsetHeight+'px';
      card.append(focus);
      focus.append(panel);
      history.open();
      focus.showModal();
    }else{
      focus.close();
      history.close();
      focus.replaceWith(panel);
      card.style.minHeight='';
      leaveWatch?.();leaveWatch=null;
    }
    face.focus({preventScroll:true});
    sync();
    // Native close, routing and focus are immediate, even during a rapid edge swipe.
    zoom?.cancel();
    if(face.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      zoom=face.animate([
        {transform:on?'translateY(5px) scale(.965)':'translateY(-2px) scale(1.025)',opacity:.72},
        {transform:'none',opacity:1}
      ],{duration:on?225:170,easing:'cubic-bezier(.22,.78,.24,1)'});
    }
  }
  focus.addEventListener('cancel',e=>{e.preventDefault();setFocusMode(false)},options);
  expand.addEventListener('click',()=>setFocusMode(true),options);
  get('#stopwatch-shrink').addEventListener('click',()=>setFocusMode(false),options);
  bindSwipeBack(focus,()=>setFocusMode(false),options);
  fold.addEventListener('click',()=>{
    folded=!folded;
    render();
    if(!folded)face.focus({preventScroll:true});
  },options);
  function press(){
    const now=performance.now();
    watch.press(now);
    if(watch.state==='stopped')history.record(watch.read(now));
    render();
  }
  for(const button of face.querySelectorAll('button'))button.addEventListener('click',press,options);
  const isSpace=e=>e.code==='Space'||e.key===' '||e.key==='Spacebar';
  // Some browsers still synthesize a click on keyup after a focused button's
  // keydown was handled. Keep Space on keydown and native Enter on the button.
  face.addEventListener('keyup',e=>{if(isSpace(e))e.preventDefault()},options);
  window.addEventListener('keydown',e=>{
    if(!isSpace(e))return;
    if(e.defaultPrevented||e.isComposing||e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    if(!active()||!card.isConnected||card.closest('[inert]')||document.querySelector('dialog[open]:not(#stopwatch-focus)'))return;
    const target=e.target;
    if(target?.isContentEditable||(!face.contains(target)&&target?.closest?.(interactive)))return;
    e.preventDefault();
    if(!e.repeat)press();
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
    events.abort();zoom?.cancel();
    observer.disconnect();
    if(focus.open){focus.close();leaveWatch?.()}
    sync();
  };
}
