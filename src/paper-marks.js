import {icon} from './interface.js';

// Only this dialog owns the highlight. Keep the PDF canvas, print output,
// original bytes and study records untouched, including on iPad.
export function paperMarks({main,controls,footer,signal},focus){
  if(!focus)return;
  let sheet,observer,frame,active,rects,stage=0,visible=true;
  const toggle=document.createElement('button');
  toggle.type='button';toggle.hidden=true;toggle.className='paper-marker';
  toggle.innerHTML=icon('marker',17);
  controls.append(toggle);
  const next=document.createElement('button');
  next.type='button';next.className='paper-next-mark';next.hidden=true;
  controls.before(next);
  let at=0;
  next.onclick=()=>{at++;center()};

  let manual;
  if(focus.choices){
    manual=document.createElement('div');
    manual.className='paper-stages';manual.hidden=true;
    manual.setAttribute('role','group');manual.setAttribute('aria-label','이 유형의 풀이 순서');
    manual.innerHTML='<b>풀이 순서</b>'+focus.choices.map((_,i)=>
      '<button type="button" aria-label="풀이법 '+(i+1)+'단계" aria-pressed="false">'+(i+1)+'</button>').join('');
    footer.append(manual);
    manual.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{
      if(!sheet||manual.hidden)return;
      visible=stage!==i+1||!visible;
      stage=i+1;rects=focus.choices[i];draw();
    });
  }

  function center(){
    cancelAnimationFrame(frame);
    if(!visible||!active)return;
    frame=requestAnimationFrame(()=>{
      if(!active?.isConnected||signal.aborted||!visible)return;
      const box=main.getBoundingClientRect();
      // A rule and its example may be in opposite columns or at opposite
      // ends of the page. Keep adjacent lines together at the current zoom.
      const groups=[];
      // On a recall card, keep the key rule near the middle and offer a
      // second stop for a distant exception instead of straddling the screen.
      const limit=main.closest?.('.rc-guide-viewer')?main.clientHeight*.62:main.clientHeight-8;
      for(const mark of active.children){
        const rect=mark.getBoundingClientRect(),last=groups.at(-1);
        const union=last&&{
          left:Math.min(last.left,rect.left),right:Math.max(last.right,rect.right),
          top:Math.min(last.top,rect.top),bottom:Math.max(last.bottom,rect.bottom)
        };
        if(union&&union.right-union.left<main.clientWidth-8&&union.bottom-union.top<limit)
          groups[groups.length-1]=union;
        else groups.push(rect);
      }
      if(!groups.length)return;
      at%=groups.length;
      next.hidden=groups.length<2;
      if(!next.hidden)next.textContent=(at===groups.length-1?'첫 근거로':'다음 근거')+' · '+(at+1)+' / '+groups.length;
      const {left,right,top,bottom}=groups[at];
      // At 148% zoom a right-column passage can be entirely off screen.
      const x=right-left<=main.clientWidth?(left+right-main.clientWidth)/2:left-14;
      const y=bottom-top<=main.clientHeight?(top+bottom-main.clientHeight)/2:top-32;
      main.scrollTo(main.scrollLeft+x-box.left,main.scrollTop+y-box.top);
    });
  }
  function draw(){
    active?.remove();active=null;
    next.hidden=true;at=0;
    const on=visible&&!!rects;
    toggle.hidden=!!manual||!rects;
    toggle.setAttribute('aria-pressed',String(on));
    toggle.title=on?'형광펜 숨기기':'형광펜 다시 보기';
    toggle.setAttribute('aria-label',toggle.title);
    manual?.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(on&&stage===i+1)));
    if(!on)return;
    active=document.createElement('div');active.className='paper-ink';
    active.setAttribute('aria-hidden','true');
    for(const [x,y,r,b] of rects){
      const mark=document.createElement('i');
      Object.assign(mark.style,{left:x/100+'%',top:y/100+'%',width:(r-x)/100+'%',height:(b-y)/100+'%'});
      active.append(mark);
    }
    sheet.append(active);
    center();
  }
  toggle.onclick=()=>{visible=!visible;draw()};
  // A completed tap hides ink. A drag, pinch or scrolling gesture must not.
  let down;
  main.addEventListener('pointerdown',e=>{
    down=e.isPrimary&&e.button===0?[e.clientX,e.clientY]:null;
  },{signal,passive:true});
  main.addEventListener('pointercancel',()=>{down=null},{signal,passive:true});
  main.addEventListener('click',e=>{
    if(active&&sheet?.contains(e.target)&&down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])<8){
      visible=false;draw();
    }
    down=null;
  },{signal});
  function clear(){
    cancelAnimationFrame(frame);observer?.disconnect();
    active?.remove();
    sheet=active=rects=down=null;
    next.hidden=toggle.hidden=true;
    if(manual)manual.hidden=true;
  }
  signal.addEventListener('abort',clear,{once:true});
  return {clear,show(canvas,page){
    const choosing=manual&&page===focus.page;
    rects=choosing?focus.choices[stage-1]:focus.pages?.get(page);
    if(!rects&&!choosing)return;
    if(manual)manual.hidden=false;
    sheet=document.createElement('div');sheet.className='paper-sheet';
    sheet.append(canvas);main.replaceChildren(sheet);
    draw();
    if(typeof ResizeObserver==='function'){
      observer=new ResizeObserver(center);
      observer.observe(sheet);observer.observe(main);
    }
  }};
}
