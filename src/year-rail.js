// Keep the applied filter stable until the active finger lifts.
export function bindYearRail(rail,selectYear){
  const scroller=rail.querySelector('.library-year-scroll');
  const buttons=[...scroller.querySelectorAll('[data-lib-year]')];
  const label=document.createElement('span');
  label.className='year-drag-label';
  label.setAttribute('aria-hidden','true');
  rail.append(label);
  let drag=null,frame=0,suppressClick=false;

  function preview(){
    const box=scroller.getBoundingClientRect();
    const y=Math.max(box.top,Math.min(box.bottom-1,drag.y));
    const local=y-box.top+scroller.scrollTop;
    const button=buttons.find(b=>local<b.offsetTop+b.offsetHeight)||buttons.at(-1);
    if(!button)return;
    drag.button=button;
    const center=Math.max(12,Math.min(box.height-12,button.offsetTop+button.offsetHeight/2-scroller.scrollTop));
    rail.style.setProperty('--year-center',center+'px');
    label.textContent=button.getAttribute('aria-label');
    if(drag.mark!==button){
      drag.mark?.classList.remove('year-preview');
      button.classList.add('year-preview');drag.mark=button;
    }
  }
  function scrollEdge(time){
    frame=0;
    if(!drag||!rail.isConnected){reset();return}
    const box=scroller.getBoundingClientRect();
    const edge=Math.min(24,box.height/4);
    const upper=drag.y-box.top,lower=box.bottom-drag.y;
    const speed=upper<edge?-Math.min(1,1-upper/edge):lower<edge?Math.min(1,1-lower/edge):0;
    if(!speed)return;
    const before=scroller.scrollTop;
    scroller.scrollTop+=speed*Math.min(32,time-drag.time)*0.45;
    drag.time=time;
    preview();
    if((speed<0&&before>0)||(speed>0&&before+scroller.clientHeight<scroller.scrollHeight))
      frame=requestAnimationFrame(scrollEdge);
  }
  function reset(){
    cancelAnimationFrame(frame);frame=0;
    if(!drag)return;
    const {id,mark}=drag;drag=null;
    mark?.classList.remove('year-preview');
    rail.classList.remove('year-dragging');
    window.removeEventListener('blur',reset);
    if(rail.hasPointerCapture(id))rail.releasePointerCapture(id);
  }
  rail.onpointerdown=e=>{
    if(drag||!e.isPrimary)return;
    suppressClick=false;
    if(e.button!==0)return;
    rail.setPointerCapture(e.pointerId);
    if(e.pointerType!=='mouse')e.preventDefault();
    suppressClick=true;
    drag={id:e.pointerId,startY:e.clientY,y:e.clientY,time:performance.now()};
    preview();rail.classList.add('year-dragging');
    window.addEventListener('blur',reset);
  };
  rail.onpointermove=e=>{
    if(e.pointerId!==drag?.id)return;
    drag.y=e.clientY;preview();
    if(!frame&&Math.abs(drag.y-drag.startY)>4){
      drag.time=performance.now();frame=requestAnimationFrame(scrollEdge);
    }
  };
  rail.onpointerup=e=>{
    if(e.pointerId!==drag?.id)return;
    drag.y=e.clientY;preview();
    const year=drag.button.dataset.libYear;
    reset();selectYear(year);
  };
  rail.onpointercancel=rail.onlostpointercapture=e=>{if(e.pointerId===drag?.id)reset()};
  rail.onclick=e=>{
    if(e.detail&&suppressClick){suppressClick=false;return}
    const button=e.target.closest('[data-lib-year]');
    if(button)selectYear(button.dataset.libYear);
  };
}
