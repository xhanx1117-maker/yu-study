import {icon} from './interface.js';
import {esc,guard} from './ui.js';

// iPadOS owns a <select>'s popup, including its gestures. Keep that control
// for browsers without popovers, and mirror its choices in a swipeable list.
export function roundPicker(select,remove,signal){
  if(!HTMLElement.prototype.showPopover)return ()=>{};
  const opener=document.createElement('button'),menu=document.createElement('div');
  opener.type='button';opener.id='round-trigger';
  opener.setAttribute('popovertarget','round-list');
  opener.setAttribute('aria-controls','round-list');
  opener.setAttribute('aria-expanded','false');
  opener.innerHTML='<span></span>'+icon('chevron',15);
  menu.id='round-list';menu.setAttribute('popover','auto');
  menu.setAttribute('role','group');menu.setAttribute('aria-label','풀이 회차');
  select.classList.add('visually-hidden');select.tabIndex=-1;select.setAttribute('aria-hidden','true');
  select.after(opener,menu);
  let openRow,drag,attempts=[];
  const visible=()=>menu.matches(':popover-open');
  const focus=button=>button?.focus({preventScroll:true});
  function reveal(row){
    if(openRow&&openRow!==row)openRow.removeAttribute('data-revealed');
    openRow=row;
    if(row)row.dataset.revealed='';
  }
  function position(){
    if(!visible())return;
    const box=opener.getBoundingClientRect(),gap=6,edge=10;
    const above=box.top-edge-gap,below=innerHeight-edge-gap-box.bottom;
    const up=below<Math.min(300,menu.scrollHeight+2)&&above>below;
    menu.style.width=Math.min(innerWidth-2*edge,Math.max(252,Math.min(380,opener.parentElement.clientWidth+8)))+'px';
    menu.style.maxHeight=Math.max(56,Math.min(328,up?above:below))+'px';
    menu.style.left=Math.max(edge,Math.min(box.left-4,innerWidth-edge-menu.offsetWidth))+'px';
    menu.style.top=Math.max(edge,up?box.top-gap-menu.offsetHeight:box.bottom+gap)+'px';
  }
  function render(){
    const text=select.selectedOptions[0]?.textContent||'회차 선택';
    opener.firstElementChild.textContent=text;
    opener.setAttribute('aria-label','풀이 회차 '+text);
    opener.disabled=!select.options.length;
    if(visible())menu.hidePopover();
  }
  menu.addEventListener('beforetoggle',e=>{
    drag=null;reveal(null);
    const open=e.newState==='open';
    opener.setAttribute('aria-expanded',String(open));
    if(!open)return;
    menu.innerHTML=Array.from(select.options,(o,i)=>
      '<div class="round-row" data-index="'+i+'"><div class="round-track">'+
      '<button type="button" class="round-pick" aria-pressed="'+o.selected+'" aria-keyshortcuts="ArrowLeft Delete">'+
      icon('check',17)+'<span>'+esc(o.textContent)+'</span></button>'+
      '<button type="button" class="round-remove" aria-label="'+(i+1)+'회 삭제">삭제</button></div></div>').join('');
    requestAnimationFrame(()=>{
      if(!visible())return;
      position();
      const current=menu.querySelector('[aria-pressed=true]');
      if(current){
        const row=current.closest('.round-row');
        menu.scrollTop=row.offsetTop-(menu.clientHeight-row.offsetHeight)/2;
        focus(current);
      }
    });
  });
  window.addEventListener('resize',position,{signal});
  window.addEventListener('scroll',()=>{if(visible())menu.hidePopover()},{passive:true,signal});
  signal.addEventListener('abort',()=>{if(visible())menu.hidePopover()},{once:true});
  menu.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0)return;
    const row=e.target.closest('.round-row');
    if(!row)return;
    if(row!==openRow)reveal(null);
    delete row.dataset.dragged;
    const btn=e.target.closest('button');
    if(!btn)return;
    const width=parseFloat(getComputedStyle(menu).getPropertyValue('--action-width'));
    drag={row,id:e.pointerId,x:e.clientX,y:e.clientY,width,start:row===openRow?width:0};
    if(e.pointerType==='mouse')btn.setPointerCapture(e.pointerId);
  });
  menu.addEventListener('pointermove',e=>{
    const g=drag;if(!g||g.id!==e.pointerId)return;
    const dx=g.x-e.clientX,dy=Math.abs(g.y-e.clientY);
    if(!g.locked){
      if(Math.max(Math.abs(dx),dy)<7)return;
      g.row.dataset.dragged='';
      if(Math.abs(dx)<dy*1.3){drag=null;return}
      g.locked=true;g.row.dataset.tracking='';
    }
    const distance=Math.max(0,Math.min(g.width,g.start+dx));
    g.row.style.setProperty('--shift',-distance+'px');
  });
  function end(e){
    const g=drag;if(!g||g.id!==e.pointerId)return;
    drag=null;
    if(!g.locked)return;
    const dx=g.x-e.clientX;
    if(e.type==='pointerup')reveal((g.start?dx>-24:dx>=28)?g.row:null);
    delete g.row.dataset.tracking;
    g.row.style.removeProperty('--shift');
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])menu.addEventListener(name,end);
  menu.addEventListener('focusin',e=>{
    const row=e.target.closest('.round-row');
    if(e.target.matches('.round-remove'))reveal(row);
    else if(row!==openRow)reveal(null);
  });
  menu.addEventListener('keydown',e=>{
    const row=e.target.closest('.round-row');if(!row)return;
    if(e.key==='ArrowLeft'||e.key==='Delete'||e.key==='Backspace'){
      e.preventDefault();reveal(row);focus(row.querySelector('.round-remove'));
    }else if(e.key==='ArrowRight'||e.key==='Escape'&&openRow){
      e.preventDefault();reveal(null);focus(row.querySelector('.round-pick'));
    }else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
      e.preventDefault();
      const target=e.key==='Home'?menu.firstElementChild:e.key==='End'?menu.lastElementChild:
        e.key==='ArrowDown'?row.nextElementSibling:row.previousElementSibling;
      target?.querySelector('.round-pick').focus();
    }
  });
  // Some touch engines suppress the first compatibility click after a
  // quick swipe. Only accept a separate tap ending *inside* the red button.
  menu.addEventListener('touchend',e=>{
    const button=e.target.closest('.round-remove'),point=e.changedTouches[0];
    if(!button||!point||!e.cancelable||e.touches.length||e.changedTouches.length!==1||
       !openRow?.contains(button)||openRow.hasAttribute('data-dragged')||
       document.elementFromPoint(point.clientX,point.clientY)!==button)return;
    e.preventDefault();button.click();
  },{passive:false});
  menu.addEventListener('click',guard(async e=>{
    const row=e.target.closest('.round-row'),btn=e.target.closest('button');
    if(!row||!btn||!visible()||e.detail&&row.hasAttribute('data-dragged'))return;
    const attempt=attempts[Number(row.dataset.index)];
    if(!attempt)return;
    if(btn.matches('.round-remove')){
      if(row!==openRow&&e.detail)return;
      menu.hidePopover();await remove(attempt);
    }else if(row===openRow)reveal(null);
    else{
      menu.hidePopover();
      if(select.value!==attempt.id){
        select.value=attempt.id;
        select.dispatchEvent(new Event('change',{bubbles:true}));
      }
    }
  }));
  return list=>{attempts=list;render()};
}
