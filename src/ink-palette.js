import {penOptions,inkTools,clamp} from './ink-model.js';
import {projectId} from './project-context.js';
import {icon} from './interface.js';

const settingsKey='yu:pencil:1:'+projectId;
const paths={
  eraser:'m3 13 9-10a2.2 2.2 0 0 1 3 0l6 5a2 2 0 0 1 0 3l-8 9H8l-5-4a2 2 0 0 1 0-3zM8 8l9 8m-6 4h10',
  undo:'M9 5 3 11l6 6M3 11h11c4 0 6 2.5 6 6v1',
  redo:'m15 5 6 6-6 6m6-6H10c-4 0-6 2.5-6 6v1',
  fold:'M6 10l6 6 6-6',width:'M4 6h16M4 12h16M4 18h16'
};
const symbol=(name,size=20)=>'<svg width="'+size+'" height="'+size+'" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
const label=(name,text,inner)=>'<button type="button" data-pen="'+name+'" title="'+text+'" aria-label="'+text+'">'+inner+'</button>';
function load(){
  try{return penOptions(JSON.parse(localStorage.getItem(settingsKey)))}catch{return penOptions()}
}
function swatch(name){
  return name==='eraser'?symbol('eraser'):name==='yellow'?
    '<span class="ink-yellow">'+icon('marker',19)+'</span>':'<i class="ink-color" style="--pigment:'+inkTools[name].color+'"></i>';
}
export function inkPalette(view,signal,actions){
  const opt=load(),host=view.parentElement;
  let snap=true,visible=true,temp,drag,frame=0,zoom=1,minimum=1;
  const bar=document.createElement('div'),dock=document.createElement('div');
  const pages=host.querySelector('.reader-pages'),launch=host.querySelector('.ink-launch');
  dock.className='ink-dock';dock.hidden=true;host.insertBefore(dock,view);
  host.classList.add('ink-holder');
  bar.className='ink-tools';bar.setAttribute('role','toolbar');bar.setAttribute('aria-label','필기 도구');
  bar.innerHTML=label('drag','팔레트 이동','<i></i>')+
    label('open','필기 도구 펼치기','')+
    Object.entries(inkTools).map(([k,v])=>label(k,v.name,swatch(k))).join('')+
    label('width','굵기 및 필기 설정','<span class="ink-width-icon"><i></i></span>')+
    '<em></em>'+label('undo','실행 취소',symbol('undo'))+label('redo','다시 실행',symbol('redo'))+
    label('fold','필기 도구 접기',symbol('fold',17))+
    '<div class="ink-fly" hidden><div class="ink-size"><b></b><input type="range" aria-label="굵기"><output></output></div>'+
    '<div class="ink-eraser-mode">'+label('whole','획 지우기','획 지우기')+label('part','부분 지우기','부분 지우기')+'</div>'+
    '<div class="ink-more">'+label('snap','선지번호 인식','번호 인식')+label('see','필기 보기','필기 보기')+label('wipe','현재 쪽 필기 지우기','필기 지우기')+'</div>'+
    '<div class="ink-adjust">'+label('minus','축소','−')+label('fit','폭 맞춤','폭 맞춤')+label('plus','확대','+')+'</div>'+
    label('dock','위로 고정','위로 고정')+'<small>여백을 길게 눌러 팔레트 불러오기<br>두 손가락 탭으로 취소 · 세 손가락 탭으로 다시 실행</small></div>';
  host.append(bar);
  const b=k=>bar.querySelector('[data-pen="'+k+'"]');
  const fly=bar.querySelector('.ink-fly'),slider=bar.querySelector('input'),tip=bar.querySelector('.ink-width-icon i');
  function save(){
    try{localStorage.setItem(settingsKey,JSON.stringify(opt))}catch{}
  }
  function bounds(){
    const r=view.getBoundingClientRect(),s=host.getBoundingClientRect();
    const left=r.left-s.left+6,top=r.top-s.top+6;
    return {left,top,width:Math.max(0,r.width-bar.offsetWidth-12),height:Math.max(0,r.height-bar.offsetHeight-12),r};
  }
  function place(){
    cancelAnimationFrame(frame);frame=0;
    const pos=temp||opt.position;
    const start=pages?.getBoundingClientRect(),end=launch?.getBoundingClientRect();
    const gap=start&&end&&end.left-start.right>=bar.offsetWidth+12;
    dock.hidden=!!(pos||gap);
    b('dock').hidden=!pos;
    const {left,top,width,height,r}=bounds();
    let x,y;
    if(!pos){
      const s=host.getBoundingClientRect(),slot=gap?start:dock.getBoundingClientRect();
      x=gap?(start.right+end.left-bar.offsetWidth)/2-s.left:left+width/2;
      y=slot.top-s.top+(slot.height-bar.offsetHeight)/2;
    }else{
      x=left+width*pos.x;y=top+height*pos.y;
    }
    bar.classList.toggle('docked',!pos);
    bar.style.setProperty('--pen-x',Math.round(x)+'px');
    bar.style.setProperty('--pen-y',Math.round(y)+'px');
    if(fly.hidden)return;
    const maxWidth=Math.min(308,r.width-12);
    fly.style.width=maxWidth+'px';
    fly.style.left=clamp((bar.offsetWidth-maxWidth)/2,left-x,left-x+Math.max(0,r.width-maxWidth-12))+'px';
    const above=y-top,below=height-above;
    fly.classList.toggle('under',below>above);
    fly.style.maxHeight=Math.max(84,Math.max(above,below)-8)+'px';
  }
  function queue(){if(!frame)frame=requestAnimationFrame(place)}
  function updateHistory(){
    b('undo').disabled=!actions.canUndo();b('redo').disabled=!actions.canRedo();
    b('wipe').disabled=!actions.hasInk();
  }
  function setZoom(z,min=minimum){
    zoom=z;minimum=min;
    b('minus').disabled=z<=min+.0001;b('plus').disabled=z>=3.5;
    const action=min<.995&&z>=1?'문항 맞춤':'폭 맞춤';
    b('fit').textContent=z===1?action:Math.round(z*100)+'% · '+action;
    b('fit').setAttribute('aria-label',action);
  }
  function size(){
    const width=opt.sizes[opt.tool];
    bar.querySelector('output').textContent=Number(width.toFixed(2));
    const d=Math.min(20,Math.max(2,width*1.5));
    tip.style.cssText='width:'+d+'px;height:'+d+'px;background:'+(inkTools[opt.tool].color||'transparent');
  }
  function paint(){
    bar.classList.toggle('folded',opt.collapsed);
    bar.classList.toggle('quiet',!visible);
    b('open').innerHTML=swatch(opt.tool);
    for(const k in inkTools)b(k).setAttribute('aria-pressed',k===opt.tool);
    for(const [k,value]of Object.entries({whole:!opt.part,part:opt.part,see:visible,snap}))b(k).setAttribute('aria-pressed',value);
    b('width').setAttribute('aria-expanded',!fly.hidden);
    b('width').title=inkTools[opt.tool].name+' · 굵기 및 필기 설정';
    bar.querySelector('.ink-eraser-mode').hidden=opt.tool!=='eraser';
    bar.querySelector('b').textContent=opt.tool==='eraser'?'지우개':'굵기';
    const {min,max,step}=inkTools[opt.tool];
    Object.assign(slider,{min,max,step,value:opt.sizes[opt.tool]});
    size();updateHistory();setZoom(zoom);place();
  }
  function dismiss(){fly.hidden=true;b('width').setAttribute('aria-expanded','false')}
  function show(){visible=true;dismiss();paint();actions.refresh()}
  function near(x,y){
    dismiss();opt.collapsed=false;
    bar.classList.remove('folded');
    const {r,width,height}=bounds();
    temp={x:clamp((x-r.left-6-bar.offsetWidth/2)/(width||1),0,1),
      y:clamp((y-r.top-6-(y-r.top>96?bar.offsetHeight+26:-24))/(height||1),0,1)};
    paint();
  }
  function act(name){
    if(inkTools[name]){
      fly.hidden=opt.tool!==name||!fly.hidden;opt.tool=name;visible=true;
      if(fly.hidden)temp=null;
    }else if(name==='dock'){
      temp=null;opt.position=null;dismiss();
    }else if(name==='open'||name==='fold'){
      opt.collapsed=name==='fold';dismiss();
    }else if(name==='width')fly.hidden=!fly.hidden;
    else if(name==='part'||name==='whole')opt.part=name==='part';
    else if(name==='see'){visible=!visible;dismiss()}
    else if(name==='snap')snap=!snap;
    else if(name==='wipe'){actions.clear();dismiss()}
    else if(name==='minus'||name==='plus')actions.zoom(name==='plus'?.25:-.25);
    else if(name==='fit')actions.fit();
    else if(name==='undo'||name==='redo'){dismiss();visible=true;actions[name]()}
    save();paint();actions.refresh();
  }
  bar.addEventListener('click',e=>{
    const btn=e.target.closest('[data-pen]');
    if(btn&&!btn.disabled&&!drag?.moved)act(btn.dataset.pen);
  },{signal});
  slider.addEventListener('input',()=>{opt.sizes[opt.tool]=+slider.value;size();save()},{signal});
  bar.addEventListener('pointerdown',e=>{
    const btn=e.target.closest('[data-pen]');
    if(!btn||!['drag','open'].includes(btn.dataset.pen))return;
    const rect=bar.getBoundingClientRect();
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,rect};
    try{btn.setPointerCapture(e.pointerId)}catch{}
    dismiss();
  },{signal});
  bar.addEventListener('pointermove',e=>{
    if(drag?.id!==e.pointerId)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!drag.moved&&Math.hypot(dx,dy)<4)return;
    drag.moved=true;
    dock.hidden=true;
    const {r,width,height}=bounds();
    opt.position={x:clamp((drag.rect.left+dx-r.left-6)/(width||1),0,1),y:clamp((drag.rect.top+dy-r.top-6)/(height||1),0,1)};
    temp=null;queue();
  },{signal});
  for(const type of ['pointerup','pointercancel','lostpointercapture'])bar.addEventListener(type,e=>{
    if(drag?.id!==e.pointerId)return;
    const prev=drag;prev.id=null;save();
    setTimeout(()=>{if(drag===prev)drag=null},0);
  },{signal});
  bar.addEventListener('contextmenu',e=>e.preventDefault(),{signal});
  document.addEventListener('pointerdown',e=>{if(!bar.contains(e.target))dismiss()},{signal,capture:true});
  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented||!bar.isConnected||bar.closest('[inert]')||!bar.getClientRects().length)return;
    if(Array.from(document.querySelectorAll('dialog[open]')).some(d=>!d.contains(bar)))return;
    if(e.key==='Escape'&&!fly.hidden){e.preventDefault();e.stopPropagation();dismiss();return}
    if(e.target.matches?.('input,select,textarea,[contenteditable]')||!(e.metaKey||e.ctrlKey))return;
    if(e.code==='KeyZ'||e.code==='KeyY'){
      e.preventDefault();e.stopPropagation();
      act(e.shiftKey||e.code==='KeyY'?'redo':'undo');
    }
  },{signal,capture:true});
  const resize=new ResizeObserver(queue);resize.observe(view);resize.observe(bar);resize.observe(host);if(launch)resize.observe(launch);
  signal.addEventListener('abort',()=>{
    host.classList.remove('ink-holder');cancelAnimationFrame(frame);resize.disconnect();bar.remove();dock.remove();
  },{once:true});
  paint();
  return {get tool(){return opt.tool},get part(){return opt.part},get sizes(){return opt.sizes},
    get visible(){return visible},get snap(){return snap},updateHistory,setZoom,dismiss,show,near,
    home(){temp=null;place()}};
}
