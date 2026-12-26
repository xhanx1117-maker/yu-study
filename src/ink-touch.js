import {clamp} from './ink-model.js';

// A single scroll/zoom space for the original canvas and its vector layer.
// WebKit otherwise tends to cancel the Pencil stream when a stroke crosses
// a scrollable edge. Fingers always navigate; no one-finger answer handler.
export function paperTouch(view,content,signal,{undo,redo,resize}={}){
  const fingers=new Map(),oldWidth=content.style.width;
  const crop=content.classList.contains('tp-ink-paper');
  let autoFit=crop,minimum=1;
  let zoom=1,pen=false,ignoreUntil=0,gesture,raf=0,pinchFrame=0,vx=0,vy=0;
  const slots=()=>[...fingers.values()];
  const active=()=>fingers.size>0||!!raf;
  function stop(){
    cancelAnimationFrame(raf);raf=0;
    cancelAnimationFrame(pinchFrame);pinchFrame=0;
  }
  function focus(){
    const [a,b]=slots();
    return b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(18,Math.hypot(b.x-a.x,b.y-a.y))}:{x:a.x,y:a.y};
  }
  function anchor({x,y,d}){
    const tile=crop&&Array.from(content.children).find(el=>{
      const r=el.getBoundingClientRect();
      return y>=r.top&&y<=r.bottom;
    });
    const node=tile||content,r=node.getBoundingClientRect();
    if(r.width&&r.height)return {x:(x-r.left)/r.width,y:(y-r.top)/r.height,d,zoom,node};
  }
  function scale(next,x,y,pivot=anchor({x,y})){
    if(!pivot)return;
    const previous=zoom;
    autoFit=false;
    zoom=clamp(next,minimum,3.5);
    if(zoom!==previous)content.style.width=(zoom*100).toFixed(3)+'%';
    const after=pivot.node.getBoundingClientRect();
    view.scrollLeft+=after.left+pivot.x*after.width-x;
    view.scrollTop+=after.top+pivot.y*after.height-y;
    if(zoom!==previous)resize?.(zoom,minimum);
  }
  // Anchor the same spot even when the engine rounds scroll offsets.
  // Batch coordinates from both fingers into one layout per frame.
  function pinch(){
    cancelAnimationFrame(pinchFrame);pinchFrame=0;
    const start=gesture?.pivot;
    if(!start||fingers.size!==2)return;
    const point=focus(),next=start.zoom*point.d/start.d;
    scale(next,point.x,point.y,start);
    if(zoom!==next)gesture.pivot=anchor(point);
  }
  // An enlarged one-column clipping can push its last choice below the
  // fold. Fit one question when possible, with a readable width floor.
  function measure(){
    if(!crop||!view.clientWidth||!content.children.length)return;
    const style=getComputedStyle(content),padX=parseFloat(style.paddingLeft)*2,padY=parseFloat(style.paddingTop)*2;
    const aspect=Array.from(content.children).reduce((v,el)=>v+el.getBoundingClientRect().height,0)/
      Math.max(1,content.getBoundingClientRect().width-padX);
    const H=view.clientHeight-padY-8*(content.children.length-1)-2;
    minimum=clamp((Math.max(0,H)/aspect+padX)/view.clientWidth,Math.min(1,Math.max(.69,545/view.clientWidth)),1);
    if(autoFit||zoom<minimum){
      zoom=minimum;
      content.style.width=(zoom*100).toFixed(3)+'%';
      if(autoFit)view.scrollTo(0,0);
    }
    resize?.(zoom,minimum);
  }
  function fit(){
    stop();const r=view.getBoundingClientRect();
    if(crop&&zoom>=1&&minimum<.995){autoFit=true;measure();return}
    scale(1,r.left+r.width/2,r.top+r.height/2);
  }
  // On narrow screens the grading panel lives below the paper. Hand a
  // vertical gesture at the edge back to the page instead of trapping it.
  function pan(dx,dy){
    const t=view.scrollTop;
    view.scrollBy(dx,dy);
    if(innerWidth<760&&gesture?.max===1&&Math.abs(dy)>Math.abs(dx)&&
       (dy<0&&t<=0||dy>0&&t+view.clientHeight>=view.scrollHeight-1))
      window.scrollBy(0,dy);
  }
  function settle(){
    let time=performance.now();
    function frame(now){
      const dt=Math.min(28,Math.max(1,now-time));time=now;
      const l=view.scrollLeft,t=view.scrollTop;
      view.scrollBy(vx*dt,vy*dt);
      const drag=Math.exp(-dt/212);
      vx=view.scrollLeft===l?0:vx*drag;vy=view.scrollTop===t?0:vy*drag;
      raf=Math.hypot(vx,vy)>.045?requestAnimationFrame(frame):0;
    }
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)raf=requestAnimationFrame(frame);
  }
  function down(e){
    if(e.pointerType!=='touch')return;
    e.preventDefault();
    if(pen||performance.now()<ignoreUntil||e.width>60||e.height>60)return;
    if(pinchFrame)pinch();
    stop();vx=vy=0;
    const start={x:e.clientX,y:e.clientY};
    fingers.set(e.pointerId,{...start,start});
    try{view.setPointerCapture(e.pointerId)}catch{}
    const first=!gesture,now=performance.now();
    if(first)gesture={since:now,tap:true};
    Object.assign(gesture,{max:Math.max(gesture.max||0,fingers.size),last:focus(),at:now});
    if(fingers.size===2)gesture.pivot=anchor(gesture.last);
  }
  function move(e){
    const finger=fingers.get(e.pointerId);
    if(!finger||pen||!gesture)return;
    e.preventDefault();
    finger.x=e.clientX;finger.y=e.clientY;
    const now=performance.now(),last=gesture.last,next=focus();
    const d=Math.hypot(finger.x-finger.start.x,finger.y-finger.start.y);
    if(d>6)gesture.tap=false;
    if(fingers.size===2){
      if(!gesture.tap&&!pinchFrame)pinchFrame=requestAnimationFrame(pinch);
    }else if(fingers.size===1&&(!gesture.tap||d>2)){
      const dx=last.x-next.x,dy=last.y-next.y,dt=Math.max(6,now-gesture.at);
      pan(dx,dy);
      vx=.45*vx+.55*clamp(dx/dt,-2.8,2.8);
      vy=.45*vy+.55*clamp(dy/dt,-2.8,2.8);
    }
    gesture.at=now;gesture.last=next;
  }
  function up(e){
    if(!fingers.has(e.pointerId)||!gesture)return;
    if(pinchFrame)pinch();
    fingers.delete(e.pointerId);
    if(e.type!=='pointerup')gesture.tap=false;
    if(fingers.size){
      gesture.last=focus();
      if(fingers.size===2)gesture.pivot=anchor(gesture.last);
      return;
    }
    const end=gesture;gesture=null;
    if(e.type!=='pointerup'||pen)return;
    if(end.tap&&performance.now()-end.since<260){
      if(end.max===2)undo?.();
      if(end.max===3)redo?.();
    }else if(end.max===1&&performance.now()-end.at<70)settle();
  }
  function cancel(){stop();gesture=null;fingers.clear()}
  function writing(value){
    cancel();pen=value;
    if(!value)ignoreUntil=performance.now()+100;
  }
  const options={signal,passive:false};
  view.classList.add('ink-viewport');content.classList.add('ink-content');
  view.addEventListener('pointerdown',down,options);
  view.addEventListener('pointermove',move,options);
  for(const name of ['pointerup','pointercancel','lostpointercapture'])view.addEventListener(name,up,options);
  view.addEventListener('wheel',e=>{
    stop();
    if(e.ctrlKey||e.metaKey){
      e.preventDefault();scale(zoom*Math.exp(-.008*e.deltaY),e.clientX,e.clientY);
    }
  },options);
  view.addEventListener('gesturestart',e=>e.preventDefault(),options);
  window.addEventListener('blur',cancel,{signal});
  if(crop){
    const observer=new ResizeObserver(measure);
    observer.observe(view);measure();
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
  }
  signal.addEventListener('abort',()=>{
    cancel();view.classList.remove('ink-viewport');content.classList.remove('ink-content');
    if(zoom!==1){const top=view.scrollTop/zoom;content.style.width=oldWidth;view.scrollTop=top}
  },{once:true});
  return {fit,cancel,writing,active,get zoom(){return zoom},zoomBy(delta){
    const r=view.getBoundingClientRect();
    scale(zoom+delta,r.left+r.width/2,r.top+r.height/2);
  }};
}
