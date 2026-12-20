import {icon} from './interface.js';

const storageKey='yu-study:stopwatch-history',limit=30;
export function readStopwatchHistory(){
  try{
    const saved=JSON.parse(localStorage.getItem(storageKey));
    return Array.isArray(saved)?saved.filter(row=>
      Number.isSafeInteger(row?.n)&&row.n>0&&row.n<1e9&&
      Number.isSafeInteger(row.ms)&&row.ms>=0
    ).slice(0,limit):[];
  }catch{return []}
}

// Store durations only. Timing and the current session still work without storage.
let records=readStopwatchHistory(),collapsed=false;
function save(next){
  records=next;
  try{
    if(next.length)localStorage.setItem(storageKey,JSON.stringify(next));
    else localStorage.removeItem(storageKey);
  }catch{/* Keep the in-memory list. */}
}
export function addStopwatchRecord(ms){
  save([{n:(records[0]?.n||0)+1,ms:Math.floor(ms)},...records].slice(0,limit));
}

export function mountStopwatchHistory(panel,face,format,options){
  const region=document.createElement('div'),toggle=document.createElement('button');
  toggle.type='button';
  toggle.id='watch-history-toggle';
  toggle.setAttribute('aria-controls','watch-history');
  toggle.innerHTML=icon('panel',19);
  region.id='watch-history';
  region.setAttribute('role','region');
  region.setAttribute('aria-label','최근 풀이 기록');
  region.innerHTML='<div class="watch-list-head">풀이 기록<span></span>'+
    '<button type="button" id="watch-clear">전체 삭제</button></div>'+
    '<ol aria-label="최근 기록부터 표시"></ol>'+
    '<div class="watch-note" role="status"><span></span><button type="button">실행 취소</button></div>';
  const count=region.querySelector('.watch-list-head span'),clear=region.querySelector('#watch-clear');
  const list=region.querySelector('ol'),note=region.querySelector('.watch-note span'),undo=region.querySelector('.watch-note button');
  let previous=null,gesture=null,revealed=null;
  const focusFace=()=>face.focus({preventScroll:true});
  function closeRow(){
    if(!revealed)return;
    revealed.firstChild.setAttribute('aria-expanded','false');
    revealed.lastChild.inert=true;
    revealed=null;
  }
  function showRow(row){
    if(row===revealed)return;
    closeRow();
    revealed=row;
    row.firstChild.setAttribute('aria-expanded','true');
    row.lastChild.inert=false;
  }
  function draw(){
    gesture=null;
    closeRow();
    list.innerHTML=records.map(({n,ms})=>{
      const time=format(ms);
      return '<li data-record="'+n+'"><button type="button" class="watch-entry" aria-expanded="false" aria-label="'+n+'번 '+time+' 삭제 메뉴">'+
        '<span>'+String(n).padStart(2,'0')+'</span><span>'+time.slice(0,-3)+'<span>'+time.slice(-3)+'</span></span></button>'+
        '<button type="button" class="watch-delete" aria-label="'+n+'번 기록 삭제" inert>삭제</button></li>';
    }).join('');
    updateSummary();
  }
  function updateSummary(){
    count.textContent=records.length+' / '+limit;
    clear.disabled=!records.length;
    undo.hidden=!previous;
    note.textContent=previous?(records.length?'기록 1개 삭제됨':'기록 삭제됨'):
      records.length?'누르거나 왼쪽으로 밀어 삭제':'정지하면 기록이 남아요';
  }
  function remove(row){
    if(row.inert)return;
    previous=records;
    save(records.filter(item=>item.n!==Number(row.dataset.record)));
    if(revealed===row)revealed=null;
    row.inert=true;
    updateSummary();
    focusFace();
    // Commit now. Only the departing row moves, so the scroll position and
    // other gestures survive, including a second deletion before this finishes.
    if(!row.animate||matchMedia('(prefers-reduced-motion: reduce)').matches){
      row.remove();return;
    }
    const height=row.getBoundingClientRect().height+'px';
    // Let the touched line follow the finger before the space closes. Avoid a
    // frame with the text snapped back to its resting position on a long swipe.
    const exit=row.animate([
      {height,transform:'translate3d(0,0,0)',opacity:1,easing:'ease-out'},
      {height,transform:'translate3d(-10%,0,0)',opacity:.32,offset:.22,easing:'cubic-bezier(.22,.78,.24,1)'},
      {height:'0px',transform:'translate3d(-22%,0,0)',opacity:0}
    ],{duration:252,fill:'forwards'});
    exit.onfinish=exit.oncancel=()=>row.remove();
  }
  clear.addEventListener('click',()=>{
    previous=records;
    save([]);
    draw();focusFace();
  });
  undo.addEventListener('click',()=>{
    save(previous);previous=null;
    draw();focusFace();
  });
  list.addEventListener('click',e=>{
    const row=e.target.closest('li');
    if(!row||row.inert)return;
    if(e.target.closest('.watch-delete'))return remove(row);
    if(e.detail&&row.dataset.dragged)return;
    if(row===revealed)closeRow();
    else showRow(row);
    if(e.detail)focusFace();
  });
  panel.addEventListener('pointerdown',e=>{
    if(!revealed?.contains(e.target))closeRow();
  });
  panel.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&revealed){
      e.preventDefault();closeRow();focusFace();
    }
  });
  // Let the browser handle vertical scrolling. A short swipe reveals the
  // same action available by tapping the row. A deliberate long swipe removes it.
  list.addEventListener('pointerdown',e=>{
    const button=e.target.closest('.watch-entry');
    if(!button||!e.isPrimary||e.button!==0)return;
    const row=button.parentNode;
    delete row.dataset.dragged;
    gesture={id:e.pointerId,button,row,x:e.clientX,y:e.clientY,open:row===revealed};
    button.setPointerCapture(e.pointerId);
  });
  list.addEventListener('pointermove',e=>{
    const g=gesture;
    if(!g||g.id!==e.pointerId)return;
    const dx=g.x-e.clientX,dy=Math.abs(g.y-e.clientY);
    if(!g.dragging){
      if(Math.max(Math.abs(dx),dy)<9)return;
      g.row.dataset.dragged='true';
      if(Math.abs(dx)<1.4*dy){gesture=null;focusFace();return}
      if(dx<0&&!g.open){gesture=null;return}
      g.dragging=true;
      g.row.classList.add('dragging');
      g.threshold=Math.min(130,g.row.clientWidth*.48);
      showRow(g.row);
    }
    g.distance=Math.max(0,dx+(g.open?64:0));
    const travel=Math.min(g.distance,g.threshold)+Math.max(0,g.distance-g.threshold)*.32;
    g.button.style.transform='translate3d(-'+travel+'px,0,0)';
  });
  function endGesture(e){
    const g=gesture;
    if(!g||g.id!==e.pointerId)return;
    gesture=null;
    if(!g.dragging)return;
    if(e.type==='pointerup'&&g.distance>=g.threshold)return remove(g.row);
    g.row.classList.remove('dragging');
    g.button.style.transform='';
    if(e.type==='pointerup'?g.distance<30:!g.open)closeRow();
    focusFace();
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])list.addEventListener(type,endGesture);
  function cancelGesture(){
    if(gesture)endGesture({pointerId:gesture.id,type:'pointercancel'});
    closeRow();
  }
  window.addEventListener('blur',cancelGesture,options);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelGesture()},options);
  function layout(){
    region.hidden=collapsed;
    panel.classList.toggle('with-records',!collapsed);
    toggle.setAttribute('aria-expanded',String(!collapsed));
    toggle.setAttribute('aria-label',collapsed?'풀이 기록 펼치기':'풀이 기록 접기');
  }
  toggle.addEventListener('click',()=>{collapsed=!collapsed;layout();focusFace()});
  window.addEventListener('storage',e=>{
    if(e.key!==storageKey&&e.key!==null)return;
    records=readStopwatchHistory();previous=null;
    if(region.isConnected)draw();
  },options);
  return {
    open(){
      panel.prepend(toggle,region);layout();draw();
    },
    close(){
      cancelGesture();
      toggle.remove();region.remove();panel.classList.remove('with-records');
    },
    record(ms){
      addStopwatchRecord(ms);previous=null;
      if(region.isConnected){draw();list.scrollTop=0}
    }
  };
}
