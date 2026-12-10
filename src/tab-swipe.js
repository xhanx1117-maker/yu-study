// Only listen for non-passive movement during a possible one-finger tab drag.
// Horizontally scrollable shelves and both system edge gestures keep ownership.
const interactive='.library-years,input,select,textarea,button,a,label,summary,[contenteditable]:not([contenteditable="false"]),[role=slider],canvas,svg,.sheet,.paper,[draggable=true]';

function scrollsAcross(target,main){
  for(let node=target;node&&node!==main;node=node.parentElement){
    if(node.scrollWidth>node.clientWidth+2&&/auto|scroll/.test(getComputedStyle(node).overflowX))return true;
  }
  return false;
}

export function bindTabSwipe(main,{index,count,go,move,release}){
  let drag=null;
  function cancel(settle=true){
    if(!drag)return;
    const {offset,locked}=drag;
    drag=null;
    document.removeEventListener('touchmove',track);
    if(locked)release(offset,Boolean(offset)&&settle===true);
  }
  function start(e){
    if(drag)cancel();
    const finger=e.touches[0],target=e.target;
    if(e.touches.length!==1||!main.contains(target)||!main.firstElementChild||
      !target.closest||target.closest(interactive)||window.visualViewport?.scale>1.01||
      finger.clientX<30||finger.clientX>document.documentElement.clientWidth-30||
      document.activeElement?.matches('textarea,input:not([type=checkbox]):not([type=radio]),[contenteditable=true]')||
      main.querySelector('.paper.edit,#library-batch:not([hidden]),.bulk-bar:not([hidden])')||
      String(getSelection()||''))return;
    const at=index();if(at<0)return;
    drag={target,id:finger.identifier,x:finger.clientX,y:finger.clientY,at,offset:0,
      lastX:finger.clientX,lastTime:e.timeStamp,velocity:0,locked:false};
    document.addEventListener('touchmove',track,{passive:false});
  }
  function track(e){
    if(!drag)return;
    const finger=e.touches[0];
    if(e.touches.length!==1||finger.identifier!==drag.id||index()!==drag.at||!e.cancelable){cancel();return}
    const dx=finger.clientX-drag.x,dy=finger.clientY-drag.y;
    if(!drag.locked){
      if(Math.max(Math.abs(dx),Math.abs(dy))<8)return;
      if(Math.abs(dy)*1.45>=Math.abs(dx)||String(getSelection()||'')||scrollsAcross(drag.target,main)){cancel();return}
      drag.locked=true;
    }
    const direction=Math.sign(dx),next=drag.at+direction;
    // A reversal may move away from a boundary without starting another gesture.
    const distance=next<0||next>=count?0:42*Math.tanh(Math.abs(dx)/80)*direction;
    e.preventDefault();
    const dt=e.timeStamp-drag.lastTime;
    if(dt>=1)drag.velocity=(finger.clientX-drag.lastX)/dt;
    drag.lastX=finger.clientX;drag.lastTime=e.timeStamp;
    drag.offset=distance;move(distance);
  }
  function end(e){
    if(!drag)return;
    const finger=Array.from(e.changedTouches).find(t=>t.identifier===drag.id);
    if(!finger||e.touches.length){cancel();return}
    const dx=finger.clientX-drag.x,sign=Math.sign(dx),next=drag.at+sign;
    const threshold=Math.min(96,Math.max(58,main.clientWidth*.16));
    const flick=e.timeStamp-drag.lastTime<100&&drag.velocity*sign>.48&&Math.abs(dx)>=32;
    if(!drag.locked||index()!==drag.at||next<0||next>=count||Math.abs(dx)<threshold&&!flick){cancel();return}
    const offset=drag.offset;drag=null;document.removeEventListener('touchmove',track);
    go(next,offset);
  }
  document.addEventListener('touchstart',start,{passive:true});
  document.addEventListener('touchend',end,{passive:true});
  document.addEventListener('touchcancel',()=>cancel(),{passive:true});
  window.addEventListener('resize',()=>cancel(false));
  window.addEventListener('pagehide',()=>cancel(false));
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',()=>cancel(false));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel(false)});
  window.addEventListener('yu-dialog-open',()=>cancel(false));
  return ()=>cancel(false);
}
