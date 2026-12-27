import {tapDecision,eraseInk,toPage,inkPath,inkTools} from './ink-model.js';
import {hitTarget,pageFrame} from './ink-targets.js';
import {inkLayer,inkPainter,markShapes,paintStroke,paintMarks,svgPart} from './ink-art.js';

// One layer per source page or crop. Coordinates never depend on scroll
// offsets or the resolution at which PDF.js happened to render the page.
export function inkSurface(host,{signal,frame=pageFrame,fullAspect,controls,gesture,read,canWrite,write,
    hit,targets=[],marks,graded,history,page,locked=()=>false}){
  const aspect=fullAspect||(host.querySelector('canvas').height/host.querySelector('canvas').width)*frame.w/frame.h;
  const {svg,ink,live,answers}=inkLayer(host,aspect,frame);
  const paint=inkPainter(ink,aspect);
  let pointer=null,animation=0,timer;
  const localTargets=targets.map(t=>({...t,x:(t.x-frame.x)/frame.w,y:(t.y-frame.y)/frame.h,w:t.w/frame.w,h:t.h/frame.h}));
  function refresh(inkOnly=false){
    svg.classList.toggle('ink-hidden',!controls.visible);
    svg.classList.toggle('is-eraser',controls.tool==='eraser');
    paint(read());
    if(!inkOnly)paintMarks(answers,markShapes(targets,marks(),aspect,{frame,graded:graded()}));
  }
  function commit(before,after){
    if(before===after||!canWrite())return;
    history.push(page,before,after,write);
    write(after);
  }
  function clear(){if(read().length)commit(read(),[])}
  function target(r,x,y){
    if(!controls.snap||!controls.visible)return;
    return hitTarget(localTargets,(x-r.left)/r.width,(y-r.top)/r.height,r.width,r.height);
  }
  function addSample(cur,e,force=false){
    const r=cur.rect;
    if(!cur.moved&&Math.hypot(e.clientX-cur.x,e.clientY-cur.y)>3.5){
      cur.moved=true;clearTimeout(timer);
    }
    // Only a number tap needs a movement dead zone. On blank paper,
    // paint even very small handwriting from the first available sample.
    if(cur.start&&!cur.moved&&!force)return;
    const [x,y]=toPage((e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height,frame);
    const p=cur.stroke.points;
    if(p.length>=99998)return;
    if(p.length&&Math.abs(x-p.at(-2))+Math.abs(y-p.at(-1))<2)return;
    p.push(x,y);
  }
  function preview(){
    cancelAnimationFrame(animation);animation=0;
    if(!pointer||pointer.held)return;
    const {stroke}=pointer;
    if(stroke.tool==='eraser'){
      const p=stroke.points;
      for(let i=pointer.edge;i<p.length;i+=2){
        const to=[p[i],p[i+1]],from=i?[p[i-2],p[i-1]]:to;
        pointer.out=eraseInk(pointer.out,from,to,aspect,stroke.width,controls.part);
      }
      pointer.edge=p.length;
      paint(pointer.out);
      pointer.cursor??=svgPart(live,'circle',{fill:'white','fill-opacity':.45,stroke:'#64696f','stroke-width':.8,r:stroke.width/2});
      pointer.cursor.setAttribute('cx',p.at(-2)/10);pointer.cursor.setAttribute('cy',p.at(-1)*aspect/10);
    }else if(!pointer.start||pointer.moved){
      if(!pointer.path)pointer.path=paintStroke(live,stroke,aspect);
      else pointer.path.setAttribute('d',inkPath(stroke.points,aspect));
    }
  }
  function down(e){
    if(e.pointerType==='touch'||pointer||locked()||e.button!==0&&e.button!==5)return;
    e.preventDefault();e.stopPropagation();
    if(!controls.visible){controls.show();return}
    const r=svg.getBoundingClientRect();
    if(!r.width||!r.height)return;
    const tool=e.button===5?'eraser':controls.tool;
    if(!inkTools[tool])return;
    const start=target(r,e.clientX,e.clientY);
    const before=read();
    const cur=pointer={id:e.pointerId,stamp:e.timeStamp,start,rect:r,x:e.clientX,y:e.clientY,edge:0,
      stroke:{tool,width:controls.sizes[tool],points:[]},moved:false,held:false,before,out:before};
    controls.dismiss();
    gesture.writing(true);
    try{svg.setPointerCapture(e.pointerId)}catch{}
    addSample(cur,e,true);
    if(!start)timer=setTimeout(()=>{
      if(pointer!==cur||cur.moved||cur.out!==cur.before)return;
      cur.held=true;live.replaceChildren();controls.near(cur.x,cur.y);
    },415);
    animation=requestAnimationFrame(preview);
  }
  function move(e){
    if(!pointer||e.pointerId!==pointer.id||pointer.held)return;
    e.preventDefault();
    const samples=e.getCoalescedEvents?.();
    if(samples?.length)for(const sample of samples)addSample(pointer,sample);
    addSample(pointer,e);
    if(!animation)animation=requestAnimationFrame(preview);
  }
  function end(e){
    if(!pointer||e&&e.pointerId!==pointer.id)return;
    const cur=pointer,complete=e?.type==='pointerup';
    const cancelled=!complete||locked();
    if(complete)addSample(cur,e);
    clearTimeout(timer);
    const result=cancelled?'none':tapDecision({moved:cur.moved,held:cur.held,tool:cur.stroke.tool,
      start:cur.start,end:target(cur.rect,e.clientX,e.clientY),duration:e.timeStamp-cur.stamp});
    if(result==='erase')preview();
    cancelAnimationFrame(animation);animation=0;
    live.replaceChildren();pointer=null;
    gesture.writing(false);
    if(result==='answer')hit(cur.start);
    else if(result==='draw')commit(cur.before,[...cur.before,cur.stroke]);
    else if(result==='erase')commit(cur.before,cur.out);
    else if(cur.out!==cur.before)paint(cur.before);
  }
  const opts={signal,passive:false};
  svg.addEventListener('pointerdown',down,opts);
  svg.addEventListener('pointermove',move,opts);
  for(const name of ['pointerup','pointercancel','lostpointercapture'])svg.addEventListener(name,end,opts);
  svg.addEventListener('contextmenu',e=>e.preventDefault(),opts);
  window.addEventListener('blur',()=>end(),{signal});
  signal.addEventListener('abort',()=>{end();svg.remove()},{once:true});
  refresh();
  return {refresh,clear,cancel:()=>end(),get busy(){return !!pointer}};
}
