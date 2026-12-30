import {icon} from './interface.js';
import {esc,guard,modal} from './ui.js';
import {studyDay,validDay} from './study-events.js';

// Only instants with an explicit offset have a known day in Seoul. Never
// interpret a legacy local time via the browser's current time zone.
export function roundDate(value){
  if(typeof value!=='string'||!value.trim())return '날짜 미상';
  if(validDay(value))return value.replaceAll('-','.');
  if(validDay(value.slice(0,10))&&/T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)$/i.test(value)){
    const day=studyDay(value);
    if(day)return day.replaceAll('-','.');
  }
  return value;
}

export function confirmRoundRemoval(title,label,last,signal){
  if(signal.aborted||document.querySelector('#modal[open]'))return false;
  const panel=modal('<h2>'+esc(label)+' 기록을 삭제할까요?</h2>'+
    '<p>'+esc(title)+'</p><p>이 회차의 필기, 답안, 채점 결과와 연결된 오답·복습·학습 기록이 영구 삭제돼요. 되돌릴 수 없어요.</p>'+
    '<p class="sub">'+(last?'원본 PDF와 문항 메모는 유지하고 빈 1회를 새로 만들어요.':'원본 PDF, 문항 메모와 다른 회차는 그대로 남아요.')+'</p>'+
    '<div class="row"><button data-cancel-round autofocus>취소</button><button class="danger" data-delete-round>영구 삭제</button></div>');
  const dialog=panel.closest('dialog');
  return new Promise(resolve=>{
    let accepted=false;
    const cancel=()=>{if(panel.isConnected)dialog.close()};
    signal.addEventListener('abort',cancel,{once:true});
    dialog.addEventListener('close',()=>{
      signal.removeEventListener('abort',cancel);
      resolve(accepted&&!signal.aborted);
    },{once:true});
    panel.querySelector('[data-cancel-round]').onclick=cancel;
    panel.querySelector('[data-delete-round]').onclick=()=>{accepted=true;dialog.close()};
  });
}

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
  let openRow,drag,touch,retiredAction,attempts=[];
  // The action is already exposed. Allow a little fingertip movement within
  // it, independently of the much shorter threshold for starting a swipe.
  const tapSlop=12;
  const inside=(button,p)=>button.contains(document.elementFromPoint(p.clientX,p.clientY));
  const distance=(start,p)=>Math.hypot(start.x-p.clientX,start.y-p.clientY);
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
    const viewport=window.visualViewport,left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0;
    const width=viewport?.width||innerWidth,height=viewport?.height||innerHeight;
    const above=box.top-top-edge-gap,below=top+height-edge-gap-box.bottom;
    const up=below<Math.min(300,menu.scrollHeight+2)&&above>below;
    menu.style.width=Math.min(width-2*edge,Math.max(252,Math.min(380,opener.parentElement.clientWidth+8)))+'px';
    menu.style.maxHeight=Math.max(56,Math.min(328,up?above:below))+'px';
    menu.style.left=Math.max(left+edge,Math.min(box.left-4,left+width-edge-menu.offsetWidth))+'px';
    menu.style.top=Math.max(top+edge,Math.min(up?box.top-gap-menu.offsetHeight:box.bottom+gap,top+height-edge-menu.offsetHeight))+'px';
  }
  function render(){
    const text=select.selectedOptions[0]?.textContent||'회차 선택';
    if(opener.firstElementChild.textContent!==text||!opener.hasAttribute('aria-label')){
      opener.firstElementChild.textContent=text;
      opener.setAttribute('aria-label','풀이 회차 '+text);
    }
    opener.disabled=!select.options.length;
    if(visible())menu.hidePopover();
  }
  menu.addEventListener('beforetoggle',e=>{
    drag=null;touch=null;reveal(null);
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
  for(const event of ['resize','scroll'])window.visualViewport?.addEventListener(event,position,{signal});
  window.addEventListener('scroll',()=>{if(visible())menu.hidePopover()},{passive:true,signal});
  signal.addEventListener('abort',()=>{if(visible())menu.hidePopover()},{once:true});
  // A quick second tap where Delete just vanished would toggle a mark on
  // the next round underneath it. Leave other controls and keys available.
  select.closest('#grading')?.addEventListener('click',e=>{
    if(!retiredAction||!e.detail||menu.contains(e.target))return;
    const {box,until}=retiredAction;retiredAction=null;
    if(performance.now()<until&&e.clientX>=box.left&&e.clientX<=box.right&&e.clientY>=box.top&&e.clientY<=box.bottom){
      e.preventDefault();e.stopImmediatePropagation();
    }
  },{capture:true,signal});
  menu.addEventListener('pointerdown',e=>{
    if(!e.isPrimary){
      if(drag)drag.row.dataset.dragged='';
      touch=null;return;
    }
    if(e.button!==0)return;
    const row=e.target.closest('.round-row');
    if(!row)return;
    if(row!==openRow)reveal(null);
    delete row.dataset.dragged;
    const btn=e.target.closest('button');
    if(!btn)return;
    const width=parseFloat(getComputedStyle(menu).getPropertyValue('--action-width'));
    const remove=row===openRow&&btn.matches('.round-remove')?btn:null;
    drag={row,id:e.pointerId,x:e.clientX,y:e.clientY,width,start:row===openRow?width:0,remove};
    if(e.pointerType==='mouse')btn.setPointerCapture(e.pointerId);
  });
  menu.addEventListener('pointermove',e=>{
    const g=drag;if(!g||g.id!==e.pointerId)return;
    const dx=g.x-e.clientX,dy=Math.abs(g.y-e.clientY);
    if(!g.locked){
      if(g.remove?Math.hypot(dx,dy)<=tapSlop:Math.max(Math.abs(dx),dy)<7)return;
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
    if(!g.locked){
      if(!g.remove)return;
      if(e.type!=='pointerup'||distance(g,e)>tapSlop||!inside(g.remove,e))g.row.dataset.dragged='';
      // A Pencil tap need not generate a mouse click. Touch Events, when
      // present, consume their compatibility click in touchend below.
      else if(!touch&&e.pointerType!=='mouse'&&!g.row.hasAttribute('data-dragged'))g.remove.click();
      return;
    }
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
  // A swipe must never become a deletion, even if its end lands on the
  // moving action. Track a fresh, single contact on the revealed button.
  menu.addEventListener('touchstart',e=>{
    touch=null;
    const button=e.target.closest('.round-remove'),p=e.changedTouches[0];
    if(!button||!openRow?.contains(button)||e.touches.length!==1||!p)return;
    delete openRow.dataset.dragged;
    touch={button,row:openRow,id:p.identifier,x:p.clientX,y:p.clientY};
  },{passive:true});
  menu.addEventListener('touchmove',e=>{
    if(touch&&(e.touches.length!==1||distance(touch,e.touches[0])>tapSlop)){
      touch.row.dataset.dragged='';touch=null;
    }
  },{passive:true});
  menu.addEventListener('touchcancel',()=>{
    if(touch)touch.row.dataset.dragged='';
    touch=null;
  },{passive:true});
  menu.addEventListener('touchend',e=>{
    const t=touch,p=e.changedTouches[0];touch=null;
    if(!t||!p||e.touches.length||e.changedTouches.length!==1||p.identifier!==t.id||
       !openRow?.contains(t.button)||openRow.hasAttribute('data-dragged')||
       distance(t,p)>tapSlop||!inside(t.button,p))return;
    if(e.cancelable)e.preventDefault();
    t.button.click();
  },{passive:false});
  menu.addEventListener('click',guard(async e=>{
    const row=e.target.closest('.round-row'),btn=e.target.closest('button');
    if(!row||!btn||!visible()||e.detail&&row.hasAttribute('data-dragged'))return;
    const i=Number(row.dataset.index),attempt=attempts[i];
    if(!attempt||select.options[i]?.value!==attempt.id)return;
    if(btn.matches('.round-remove')){
      if(row!==openRow)return;
      retiredAction={box:btn.getBoundingClientRect(),until:performance.now()+400};
      menu.hidePopover();await remove(attempt,select.options[i].textContent,i);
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
