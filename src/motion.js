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
  prepareTabSurface();
  window.addEventListener('yu-dialog-open',stopTab);
  window.addEventListener('resize',stopTab);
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
    stopTab();viewAnimation?.cancel();
    for(const [node] of folds)finishFold(node);
    const dialog=document.querySelector('#modal[data-present]');if(dialog)moveDialog(dialog,dialog.open);
  });
}
const media=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const folds=new Map();
const canRevealClosed=globalThis.CSS?.supports('selector(details::details-content)');
let viewAnimation,tabSurface,tabFlight;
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
  if(direction==='material'){
    // Linked documents share the same controls. Keep them stationary and tappable.
    const page=main.querySelector('.paper canvas');
    if(page)viewAnimation=page.animate([{opacity:.90},{opacity:1}],timingFor(main,'--time-choice'));
    return;
  }
  const tab=typeof direction==='number';
  const delta=tab?'translateX('+(-8*direction)+'px)':direction==='back'?'translateY(-5px)':'translateY(7px)';
  viewAnimation=main.animate([{opacity:tab ? .94 : .82,transform:delta},{opacity:1,transform:'none'}],
    timingFor(main,'--time-route'));
}
export function dragView(main,offset){
  stopTab();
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
  const start=offset?'translateX('+offset+'px)':
    viewAnimation?.playState==='running'?getComputedStyle(main).transform:'none';
  releaseView(main,0,false);
  if(media.matches||!main.animate)return;
  const end=offset+6*direction;
  viewAnimation=main.animate([{transform:start},{transform:'translateX('+end+'px)'}],
    {...timingFor(main,'--time-choice'),fill:'forwards'});
}
// One short-lived outgoing tree, isolated from document selectors, form
// controls and accessibility. The same nodes move here; nothing is cloned.
// Reader routes never use this surface. Stylesheets are shared HTTP resources.
function prepareTabSurface(){
  const host=document.createElement('div');
  host.className='tab-outgoing';host.hidden=true;host.inert=true;
  host.setAttribute('aria-hidden','true');
  const shadow=host.attachShadow({mode:'closed'});
  const pane=document.createElement('main');pane.id='app';
  pane.style.cssText='position:absolute;max-width:none;margin:0';
  const sheets=[...document.querySelectorAll('head link[rel=stylesheet],head style')];
  const ready=Promise.all(sheets.map(source=>{
    const copy=source.cloneNode(true);
    const loaded=copy.tagName==='LINK'?new Promise(resolve=>{
      copy.onload=()=>resolve(true);copy.onerror=()=>resolve(false);
    }):Promise.resolve(true);
    shadow.append(copy);return loaded;
  }));
  shadow.append(pane);document.body.append(host);
  tabSurface={host,pane,ready:false};
  ready.then(results=>{tabSurface.ready=results.every(Boolean)});
}
function keepVisibleRows(main){
  const list=main.querySelector('#library-results,.notebook-list');
  if(!list||list.childElementCount<8)return;
  const box=list.getBoundingClientRect(),height=document.documentElement.clientHeight;
  const visible=[];
  for(const row of list.children){
    const rect=row.getBoundingClientRect();
    if(rect.top>height+12)break;
    if(rect.bottom>=-12)visible.push({row,rect});
  }
  // Preserve the exact former positions even when leaving a deeply scrolled
  // page. Only the visible cards need a second style calculation on exit.
  list.style.position='relative';list.style.height=box.height+'px';
  list.replaceChildren(...visible.map(item=>item.row));
  for(const {row,rect} of visible){
    row.style.position='absolute';row.style.margin='0';
    row.style.left=(rect.left-box.left)+'px';row.style.top=(rect.top-box.top)+'px';row.style.width=rect.width+'px';
  }
}
export function stopTab(){
  if(!tabFlight)return;
  tabFlight.exit?.cancel();tabFlight=null;
  tabSurface.host.hidden=true;tabSurface.pane.replaceChildren();
  delete document.documentElement.dataset.tabDirection;
}
export async function switchTab(main,direction,commit,active){
  if(media.matches||!main.animate||!tabSurface?.ready||document.visibilityState!=='visible'){
    await commit();
    if(active())enterView(main,direction);
    return;
  }
  const {host,pane}=tabSurface,rect=main.getBoundingClientRect();
  const timing=timingFor(main,'--time-route');
  // Read the old geometry once, before the destination changes width/height
  // or restores scroll. Keep the old paint pinned in viewport coordinates.
  pane.style.left=rect.left+'px';pane.style.top=rect.top+'px';pane.style.width=rect.width+'px';
  pane.dataset.section=main.dataset.section;pane.dataset.layout=main.dataset.layout;
  keepVisibleRows(main);
  pane.replaceChildren(...main.childNodes);
  host.hidden=false;releaseView(main,0,false);
  document.documentElement.dataset.tabDirection=direction>0?'next':'previous';
  const flight={};tabFlight=flight;
  try{
    await commit();
    if(!active()||tabFlight!==flight)return;
    viewAnimation=main.animate([{opacity:.94,transform:'translateX('+(-9*direction)+'px)'},{opacity:1,transform:'none'}],timing);
    // Let the new tab settle after the outgoing text has cleared.
    flight.exit=host.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translateX('+(9*direction)+'px)'}],
      {...timing,duration:timing.duration*.68});
    const finish=()=>{if(tabFlight===flight)stopTab()};
    flight.exit.finished.then(finish,finish);
  }catch(error){
    if(tabFlight===flight)stopTab();
    throw error;
  }
}
export function pendingView(main){
  // Keep content readable while a slow read runs. Fast navigation never shows this state.
  main.toggleAttribute('data-waiting',true);
}
const dialogFlights=new WeakMap();
function stopDialogFlight(dialog){
  const flight=dialogFlights.get(dialog);
  if(!flight)return;
  cancelAnimationFrame(flight.frame);
  flight.surface.cancel();flight.veil.cancel();dialogFlights.delete(dialog);
}

// Bind once to the shared dialog. Only a downward, single-touch start on
// a reading surface can take over from native scrolling.
export function bindSheetPull(dialog,enabled,dismiss){
  const panel=dialog.querySelector('.modal-panel'),shade=dialog.querySelector('.modal-backdrop');
  const grip=panel.querySelector('.sheet-grip');
  let drag;
  function reset(){
    drag=null;
    dialog.removeEventListener('touchmove',move);
  }
  function cancel(){
    const restore=drag?.locked&&dialog.open;
    reset();
    if(restore)moveDialog(dialog,true);
  }
  function start(e){
    if(drag)cancel();
    const onGrip=e.target===grip;
    if(!enabled()||e.touches.length!==1||!panel.contains(e.target)||window.visualViewport?.scale>1.01||
      e.target.closest('button,input,select,textarea,a,summary,label,[contenteditable],.sheet,.paper,[role=slider]')||
      (!onGrip&&String(getSelection()||'')))return;
    const finger=e.touches[0];
    const header=onGrip||!!e.target.closest('.modal-panel > section > h2:first-child');
    if(!header&&panel.scrollTop>1)return;
    for(let el=e.target;el&&el!==panel;el=el.parentElement){
      if(el.scrollHeight>el.clientHeight+1&&/auto|scroll/.test(getComputedStyle(el).overflowY))return;
    }
    drag={id:finger.identifier,x:finger.clientX,y:finger.clientY,section:panel.querySelector(':scope > section'),
      time:e.timeStamp,last:0,speed:0,onGrip,header,locked:false};
    if(!onGrip)dialog.addEventListener('touchmove',move,{passive:false});
  }
  function valid(){
    return dialog.open&&enabled()&&drag.section.isConnected&&!(window.visualViewport?.scale>1.01);
  }
  function move(e){
    const t=e.touches[0];
    if(!drag||!valid()||(!drag.onGrip&&!e.cancelable)||e.touches.length!==1||t.identifier!==drag.id){cancel();return}
    track(t,e);
  }
  function track(t,e){
    const dx=Math.abs(t.clientX-drag.x),dy=t.clientY-drag.y;
    if(!drag.locked){
      if(Math.max(dx,Math.abs(dy))<6)return;
      // Allow a little initial sideways drift on the grip or title.
      const downward=dy>dx*(drag.header?1:1.25);
      if(drag.header&&!downward&&dx<14&&dy>-14)return;
      if(!downward||(!drag.header&&panel.scrollTop>1)||(!drag.onGrip&&String(getSelection()||''))){cancel();return}
      stopDialogFlight(dialog);
      drag.locked=true;
      drag.distance=drag.header?40:Math.min(88,Math.max(64,panel.offsetHeight*.12));
      drag.travel=dialog.clientHeight-panel.offsetTop;
    }
    if(e.cancelable)e.preventDefault();
    const offset=Math.max(0,dy),elapsed=e.timeStamp-drag.time;
    if(elapsed>0){
      const speed=(offset-drag.last)/elapsed;
      drag.speed=elapsed>90||!drag.last?speed:.6*speed+.4*drag.speed;
    }
    drag.last=offset;drag.time=e.timeStamp;
    panel.style.setProperty('transform','translate3d(0,'+offset+'px,0)','important');
    shade.style.opacity=String(Math.max(0,1-offset/drag.travel));
  }
  function end(e){
    if(!drag)return;
    const t=e.changedTouches[0];
    if(!valid()||e.touches.length||t?.identifier!==drag.id){cancel();return}
    // A short flick may finish between move samples. Include the release
    // position, but don't turn a native scroll into a pull on touchend.
    if((drag.onGrip||drag.locked)&&t.clientY-drag.y!==drag.last)track(t,e);
    if(!drag?.locked){cancel();return}
    if(e.cancelable)e.preventDefault();
    const flick=drag.last>=(drag.header?32:36)&&drag.speed>.5&&e.timeStamp-drag.time<100;
    const close=drag.last>=drag.distance||flick;
    reset();
    if(close)dismiss();
    // A rejected unsaved-edit prompt follows the same path as a short pull.
    if(dialog.open)moveDialog(dialog,true);
  }
  // Install before first contact so a scroll in progress cannot take the grip.
  grip?.addEventListener('touchmove',move,{passive:false});
  dialog.addEventListener('touchstart',start,{passive:true});
  dialog.addEventListener('touchend',end,{passive:false});
  dialog.addEventListener('touchcancel',cancel,{passive:true});
  dialog.addEventListener('close',reset);
  window.addEventListener('blur',cancel);
  window.addEventListener('resize',cancel);
  return cancel;
}
export function moveDialog(dialog,open){
  const panel=dialog.querySelector('.modal-panel'),shade=dialog.querySelector('.modal-backdrop');
  const prior=dialogFlights.get(dialog);
  const panelStyle=prior?getComputedStyle(panel):null;
  const pulled=panel.style.transform;
  const sheet=dialog.dataset.presentation==='sheet'&&matchMedia('(max-width:620px)').matches;
  const folded=pulled?'translateY('+(dialog.clientHeight-panel.offsetTop+2)+'px)':sheet?'translateY(24px)':'translateY(8px) scale(.988)';
  const start=pulled?{opacity:1,transform:pulled}:prior?{opacity:panelStyle.opacity,transform:panelStyle.transform}:
    open?{opacity:0,transform:folded}:{opacity:1,transform:'none'};
  const shadeStart=pulled?shade.style.opacity:prior?getComputedStyle(shade).opacity:start.opacity;
  if(pulled){panel.style.removeProperty('transform');shade.style.removeProperty('opacity')}
  stopDialogFlight(dialog);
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
  if(open&&!prior&&!pulled){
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
// Animate an explicit mark only. Reopening a saved round must never replay it.
const marks=new WeakMap();
export function markFeedback(button){
  if(media.matches||!button.animate)return;
  marks.get(button)?.cancel();
  const animation=button.animate([{scale:'.94'},{scale:'1'}],{duration:155,easing:'cubic-bezier(.18,.78,.3,1)'});
  marks.set(button,animation);
}

const segments='.daily-tabs,.subject-tabs,.diag-subjects,.collection-modes,.resource-tabs,.workspace-tabs,.period-strip,.th-levels,.search-view-switch';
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
