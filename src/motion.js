const controls='button,summary,label.btn';
export function bindPress(){
  let active;
  const passive={passive:true};
  function mode(kind){
    if(document.documentElement.dataset.pointer!==kind)document.documentElement.dataset.pointer=kind;
  }
  function clear(){
    if(!active)return;
    active.element.removeAttribute('data-pressed');
    active=null;
    document.removeEventListener('pointermove',move);
  }
  function move(e){
    if(active&&e.pointerId===active.id&&Math.hypot(e.clientX-active.x,e.clientY-active.y)>7)clear();
  }
  // No pointer capture or synthetic clicks. Native scrolling, pinching and PDF
  // selection retain their defaults; only a currently pressed control tracks movement.
  document.addEventListener('pointerover',e=>{if(e.pointerType==='mouse')mode('mouse')},passive);
  document.addEventListener('pointerdown',e=>{
    clear();mode(e.pointerType==='mouse'?'mouse':'touch');
    if(e.pointerType==='mouse'||!e.isPrimary||e.button!==0)return;
    const element=e.target.closest?.(controls);
    if(!element||element.matches(':disabled,[aria-disabled=true]')||element.querySelector('input:disabled'))return;
    active={element,id:e.pointerId,x:e.clientX,y:e.clientY};
    element.dataset.pressed='';
    document.addEventListener('pointermove',move,passive);
  },passive);
  document.addEventListener('pointerup',clear,passive);
  document.addEventListener('pointercancel',clear,passive);
  window.addEventListener('blur',clear);
  document.addEventListener('click',foldDisclosure);
  document.addEventListener('click',trackSelection,true);
  document.addEventListener('animationend',clearChoice);
  document.addEventListener('animationcancel',clearChoice);
  media.addEventListener('change',()=>{
    if(!media.matches)return;
    viewAnimation?.cancel();
    for(const [node] of folds)finishFold(node);
    const dialog=document.querySelector('#modal[data-present]');if(dialog)moveDialog(dialog,dialog.open);
  });
}
const media=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const folds=new Map();
const canRevealClosed=globalThis.CSS?.supports('selector(details::details-content)');
let viewAnimation;
function timingFor(node,token){
  const css=getComputedStyle(node);
  // CSS optimizers may serialize the same duration as 240ms or .24s.
  // Web Animations expects a number of milliseconds in both cases.
  const time=css.getPropertyValue(token).trim();
  const duration=parseFloat(time)*(time.endsWith('ms')?1:1000);
  return {duration,easing:css.getPropertyValue('--ease-settle').trim()};
}
function visible(el){
  const rect=el.getBoundingClientRect();
  return rect.bottom>0&&rect.top<document.documentElement.clientHeight;
}
export function enterView(main,direction='forward'){
  viewAnimation?.cancel();
  main.style.removeProperty('transform');
  if(media.matches||!main.animate)return;
  const tab=typeof direction==='number';
  const delta=tab?'translateX('+(-8*direction)+'px)':direction==='back'?'translateY(-5px)':'translateY(7px)';
  viewAnimation=main.animate([{opacity:tab ? .94 : .82,transform:delta},{opacity:1,transform:'none'}],
    timingFor(main,'--time-route'));
}
export function dragView(main,offset){
  viewAnimation?.cancel();viewAnimation=undefined;
  if(offset&&!media.matches)main.style.transform='translateX('+offset+'px)';
  else main.style.removeProperty('transform');
}
export function releaseView(main,offset,settle){
  main.style.removeProperty('transform');viewAnimation?.cancel();
  if(settle&&!media.matches&&main.animate){
    viewAnimation=main.animate([{transform:'translateX('+offset+'px)'},{transform:'none'}],timingFor(main,'--time-choice'));
  }
}
export function departTab(main,direction,offset){
  const start=viewAnimation?.playState==='running'?getComputedStyle(main).transform:main.style.transform||'none';
  releaseView(main,0,false);
  if(media.matches||!main.animate)return;
  const end=(Math.max(6,Math.abs(offset)+4)*direction);
  viewAnimation=main.animate([{transform:start},{transform:'translateX('+end+'px)'}],
    {...timingFor(main,'--time-route'),fill:'forwards'});
}
export function pendingView(main){
  // Keep content readable while a slow read runs. Fast navigation never shows this state.
  main.toggleAttribute('data-waiting',true);
}
const dialogFlights=new WeakMap();
export function moveDialog(dialog,open){
  const panel=dialog.querySelector('.modal-panel'),shade=dialog.querySelector('.modal-backdrop');
  const prior=dialogFlights.get(dialog);
  const panelStyle=prior?getComputedStyle(panel):null;
  const folded='translateY(10px) scale(.985)';
  const start=prior?{opacity:panelStyle.opacity,transform:panelStyle.transform}:
    open?{opacity:0,transform:folded}:{opacity:1,transform:'none'};
  const shadeStart=prior?getComputedStyle(shade).opacity:start.opacity;
  if(prior){
    cancelAnimationFrame(prior.frame);prior.surface.cancel();prior.veil.cancel();dialogFlights.delete(dialog);
  }
  dialog.dataset.visual=open?'open':'closing';
  function settle(){
    if(!dialog.open){dialog.removeAttribute('data-present');dialog.removeAttribute('data-visual')}
  }
  if(media.matches||!panel.animate){settle();return}
  // Opening a native top-layer element can skip CSS starting styles in WebKit.
  // Explicit endpoints also let a reopen start at the current painted position.
  const timing=timingFor(dialog,'--time-dialog');
  const end=open?{opacity:1,transform:'none'}:{opacity:0,transform:folded};
  const surface=panel.animate([start,end],timing);
  const veil=shade.animate([{opacity:shadeStart},{opacity:end.opacity}],timing);
  const flight={surface,veil,frame:0};
  dialogFlights.set(dialog,flight);
  if(open&&!prior){
    // The first native-dialog paint can include platform control initialization.
    // Start the visual clock after that paint. Focus, history and actions are already live.
    surface.pause();veil.pause();surface.currentTime=0;veil.currentTime=0;
    flight.frame=requestAnimationFrame(()=>{
      flight.frame=requestAnimationFrame(()=>{
        if(dialogFlights.get(dialog)===flight){surface.play();veil.play()}
      });
    });
  }
  surface.onfinish=()=>{if(dialogFlights.get(dialog)===flight){dialogFlights.delete(dialog);settle()}};
}
function finishFold(node){
  const state=folds.get(node);if(!state)return;
  folds.delete(node);state.animation.cancel();node.removeAttribute('data-fold');
  if(!canRevealClosed&&node.open!==state.open)node.open=state.open;
}
function foldDisclosure(event){
  const summary=event.target.closest?.('summary'),node=summary?.parentElement;
  if(!node?.matches('details')||event.defaultPrevented||event.target.closest('button,input,label,select,a,textarea'))return;
  event.preventDefault();
  setDisclosure(node,!(folds.get(node)?.open??node.open));
}
export function setDisclosure(node,open){
  const prior=folds.get(node);
  if((prior?.open??node.open)===open)return;
  const summary=node.querySelector(':scope>summary');
  if(media.matches||!node.animate||!visible(summary)){
    finishFold(node);node.open=open;
    if(open)node.dispatchEvent(new Event('yu-unfold'));
    return;
  }
  const start=node.getBoundingClientRect().height;
  if(prior){folds.delete(node);prior.animation.cancel();node.removeAttribute('data-fold')}
  node.open=open;
  if(open)node.dispatchEvent(new Event('yu-unfold'));
  const end=node.getBoundingClientRect().height;
  if(Math.abs(start-end)<1)return;
  // Native open/close remains synchronous. Keep closing content paintable for
  // one short clip; older engines need the open flag until the clip finishes.
  node.dataset.fold=open?'opening':'closing';
  if(!open&&!canRevealClosed)node.open=true;
  const animation=node.animate([{height:start+'px'},{height:end+'px'}],timingFor(node,'--time-fold'));
  folds.set(node,{open,animation});
  animation.onfinish=()=>{if(folds.get(node)?.animation===animation)finishFold(node)};
}
export function retireMotion(root){
  for(const [node] of folds)if(!node.isConnected||root.contains(node))finishFold(node);
}
const segments='.subject-tabs,.diag-subjects,.collection-modes,.resource-tabs,.workspace-tabs,.period-strip';
function trackSelection(event){
  if(media.matches)return;
  const button=event.target.closest?.('button'),group=button?.parentElement;
  if(!group?.matches(segments)||button.disabled)return;
  const current=group.querySelector(':scope > [aria-current],:scope > [aria-pressed="true"],:scope > .on');
  if(!current||current===button)return;
  const origin=current.getBoundingClientRect().left;
  requestAnimationFrame(()=>{
    if(!button.isConnected||!button.matches('[aria-current],[aria-pressed="true"],.on'))return;
    const offset=Math.max(-9,Math.min(9,origin-button.getBoundingClientRect().left));
    button.style.setProperty('--pick-from',offset+'px');
    button.classList.add('arriving-choice');
  });
}
function clearChoice(event){
  if(event.animationName==='yu-choice')event.target.classList.remove('arriving-choice');
}
