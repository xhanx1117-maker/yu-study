import {esc} from './ui.js';
import {icon} from './interface.js';
import {bindReadingKeys} from './reading-keys.js';
import {paint} from './pdf.js';
import {readerSession} from './reader-pdf.js';
import {paperMarks} from './paper-marks.js';

// A review can jump between many pages of both guides. Keep one PDF.js
// worker warm across those taps. Each layer's abort signal still disposes
// its document immediately, and no PDF bytes or canvases are cached here.
let guideReader,expiry;
function retireGuides(){
  clearTimeout(expiry);
  window.removeEventListener('pagehide',retireGuides);
  guideReader?.retire();
  guideReader=undefined;
}
function guideSession(signal){
  if(!guideReader){
    guideReader=readerSession();
    window.addEventListener('pagehide',retireGuides);
  }
  clearTimeout(expiry);
  const current=guideReader;
  signal.addEventListener('abort',()=>{
    if(current!==guideReader)return;
    clearTimeout(expiry);
    expiry=setTimeout(retireGuides,120000);
  },{once:true});
  return current;
}

// Keep the reader beneath this native dialog alive. Rebuilding #modal loses
// the selected question, open explanations, pending edits and both scroll panes.
export function paperLayer(title,opener=document.activeElement){
  const reader=opener?.closest('.practice-dialog');
  const offsets=Array.from(reader?.querySelectorAll('.review-page,.review-problem,.review-solution')||[],
    node=>({node,top:node.scrollTop,left:node.scrollLeft}));
  const panel=document.createElement('dialog'),owner=new AbortController();
  panel.className='paper-layer';panel.setAttribute('aria-label',title);
  panel.innerHTML='<header><h2>'+esc(title)+'</h2><div class="paper-controls"></div>'+
    '<button class="paper-close" autofocus aria-label="닫기">×</button></header>'+
    '<div class="paper-content"></div><div class="paper-footer"></div>';
  const close=()=>panel.close(),signal=owner.signal,main=panel.querySelector('.paper-content');
  panel.querySelector('.paper-close').onclick=close;
  panel.addEventListener('close',()=>{
    owner.abort();
    const message=panel.querySelector('#notice');
    if(message)(document.querySelector('#modal[open]')||document.body).append(message);
    panel.remove();
    if(opener?.isConnected&&!opener.closest('[hidden],[inert]')){
      opener.focus?.({preventScroll:true});
      // Keep the return anchor visible without holding the PDF or blocking keyboard input.
      if(opener.matches?.('button.option-page,button.guide-jump,button[data-guide-topic],button[data-step-guide]')&&
        opener.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
        opener.animate([{backgroundColor:'var(--study-tint)'},{backgroundColor:'transparent'}],{duration:320,easing:'ease-out'});
      }
      for(const {node,top,left} of offsets)if(node.isConnected)node.scrollTo(left,top);
    }
  },{once:true});
  let outside=false;
  panel.onpointerdown=e=>{outside=e.target===panel};
  panel.onclick=e=>{if(e.target===panel&&outside)close();outside=false};
  document.body.append(panel);panel.showModal();
  return {panel,main,controls:panel.querySelector('.paper-controls'),footer:panel.querySelector('.paper-footer'),close,signal};
}

// The usual page arrows still turn one physical page. Use the lower pair
// only for a jump between the specific pages in this review or option.
function pageTrail({panel,footer,signal},stops,total,go){
  const pages=[...new Map(stops.filter(s=>Number.isInteger(s.page)&&s.page>0&&s.page<=total).map(t=>[t.page,t])).values()]
    .sort((a,b)=>a.page-b.page);
  if(pages.length<2)return;
  const title=panel.querySelector('h2');
  const route=document.createElement('div');
  route.setAttribute('role','group');
  route.className='guide-trail';route.setAttribute('aria-label','복습 쪽 이동');
  route.innerHTML='<button type="button" aria-keyshortcuts="Shift+ArrowLeft"></button>'+
    '<div class="guide-position" aria-live="polite"></div><button type="button" aria-keyshortcuts="Shift+ArrowRight"></button>';
  footer.append(route);
  const [back,next]=route.querySelectorAll('button'),progress=route.querySelector('.guide-position');
  function target(button,dest,prev){
    button.disabled=!dest;
    const text=(prev?'이전':'다음')+(dest?' '+dest.page+'쪽':'');
    button.innerHTML=prev?icon('back',15)+text:text+icon('chevron',15);
    button.setAttribute('aria-label',(prev?'이전':'다음')+' 복습 쪽'+(dest?' · '+dest.page+'쪽':''));
    button.onclick=dest?()=>go(dest.page):null;
  }
  window.addEventListener('keydown',e=>{
    if(!panel.open||document.hidden||e.isComposing||e.defaultPrevented||!e.shiftKey||e.metaKey||e.altKey||e.ctrlKey||
      [...document.querySelectorAll('.paper-layer[open]')].at(-1)!==panel)return;
    if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
    e.preventDefault();(e.key==='ArrowLeft'?back:next).click();
  },{signal});
  return number=>{
    const at=pages.findIndex(t=>t.page===number);
    const name=pages[at]?.title||'필기노트';
    title.textContent=name;panel.setAttribute('aria-label',name);
    progress.textContent=at>=0?'복습 '+(at+1)+' / '+pages.length:'복습 범위 밖';
    target(back,pages.findLast(t=>t.page<number),true);
    target(next,pages.find(t=>t.page>number),false);
  };
}

export async function displayPaper(layer,blob,{start=1,total,offset=0,guide=false,stops=[],focus,onRecall,onPage,onPractice}={}){
  const {main,controls,signal}=layer;
  if(signal.aborted)return;
  main.classList.add('paper-page');main.textContent='PDF를 여는 중…';
  const session=guide?guideSession(signal):readerSession();
  let pdf;
  try{
    const file=await session.open(blob,signal,guide);
    if(signal.aborted)return;
    pdf=file.pdf;
    total??=pdf.numPages;
    if(start<1||start>total||total+offset>pdf.numPages){
      await file.close();throw Error('연결한 PDF의 쪽수를 확인해 주세요.');
    }
  }catch(error){
    if(!signal.aborted&&session===guideReader)retireGuides();
    if(!signal.aborted)main.textContent='PDF를 열 수 없어요. '+error.message;
    return;
  }
  controls.innerHTML='<button aria-label="이전 쪽">'+icon('back',17)+'</button>'+
    '<output aria-live="polite"></output><button aria-label="다음 쪽">'+icon('chevron',17)+'</button>'+
    '<button aria-label="글자 확대" aria-pressed="false">'+icon('expand',16)+'</button>';
  const [prev,next,zoom]=controls.querySelectorAll('button'),label=controls.querySelector('output');
  let current=start,job,canvas;
  let cards,practice;
  if(onPractice){
    practice=document.createElement('button');practice.type='button';
    practice.className='paper-practice';practice.textContent='기출';
    practice.setAttribute('aria-label','이 쪽의 기출과 오답');
    practice.onclick=()=>onPractice(current,practice);controls.append(practice);
  }
  if(onRecall){
    cards=document.createElement('button');cards.type='button';
    cards.className='paper-recall';cards.innerHTML=icon('cards',18);
    cards.title='이 쪽의 테마별 암기';cards.setAttribute('aria-label',cards.title);
    cards.onclick=()=>onRecall(current,cards);controls.append(cards);
  }
  const trail=guide&&stops.length?pageTrail(layer,stops,total,go):null;
  const marks=guide?paperMarks(layer,focus):null;
  const release=()=>{if(canvas){canvas.width=canvas.height=0;canvas=null}};
  signal.addEventListener('abort',()=>{
    job?.abort();release();
  },{once:true});
  async function go(page){
    if(page<1||page>total||signal.aborted)return;
    job?.abort();marks?.clear();job=new AbortController();current=page;
    const request=job.signal,target=document.createElement('canvas');
    label.textContent=page+' / '+total;trail?.(page);
    prev.disabled=page===1;next.disabled=page===total;
    main.setAttribute('aria-busy','true');
    if(cards)cards.disabled=true;
    if(practice)practice.disabled=true;
    target.setAttribute('aria-label',page+'쪽');
    try{
      await paint(pdf,offset+page,target,1700,null,request,'display',4300000);
      if(request.aborted){target.width=target.height=0;return}
      release();canvas=target;main.replaceChildren(canvas);main.scrollTo(0,0);
      if(cards)cards.disabled=false;
      if(practice)practice.disabled=false;
      marks?.show(canvas,page);
      onPage?.(canvas,page);
    }catch(error){
      target.width=target.height=0;
      if(!request.aborted){release();main.textContent='이 쪽을 표시할 수 없어요. '+error.message}
    }finally{if(!request.aborted)main.removeAttribute('aria-busy')}
  }
  prev.onclick=()=>go(current-1);next.onclick=()=>go(current+1);
  zoom.onclick=()=>{
    const large=main.classList.toggle('paper-zoom');
    zoom.setAttribute('aria-pressed',String(large));zoom.setAttribute('aria-label',large?'원래 크기':'글자 확대');
    zoom.innerHTML=icon(large?'contract':'expand',16);
  };
  bindReadingKeys(main,signal,dir=>go(current+dir));
  await go(start);
}
