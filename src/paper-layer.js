import {esc} from './ui.js';
import {icon} from './interface.js';
import {bindReadingKeys} from './reading-keys.js';
import {paint} from './pdf.js';
import {readerSession} from './reader-pdf.js';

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
    owner.abort();panel.remove();
    if(opener?.isConnected&&!opener.closest('[hidden],[inert]')){
      opener.focus?.({preventScroll:true});
      for(const {node,top,left} of offsets)if(node.isConnected)node.scrollTo(left,top);
    }
  },{once:true});
  let outside=false;
  panel.onpointerdown=e=>{outside=e.target===panel};
  panel.onclick=e=>{if(e.target===panel&&outside)close();outside=false};
  document.body.append(panel);panel.showModal();
  return {panel,main,controls:panel.querySelector('.paper-controls'),footer:panel.querySelector('.paper-footer'),close,signal};
}

export async function displayPaper(layer,blob,{start=1,total,offset=0,guide=false}={}){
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
  const release=()=>{if(canvas){canvas.width=canvas.height=0;canvas=null}};
  signal.addEventListener('abort',()=>{
    job?.abort();release();
  },{once:true});
  async function go(page){
    if(page<1||page>total||signal.aborted)return;
    job?.abort();job=new AbortController();current=page;
    const request=job.signal,target=document.createElement('canvas');
    label.textContent=page+' / '+total;
    prev.disabled=page===1;next.disabled=page===total;
    main.setAttribute('aria-busy','true');
    target.setAttribute('aria-label',page+'쪽');
    try{
      await paint(pdf,offset+page,target,1700,null,request,'display',4300000);
      if(request.aborted){target.width=target.height=0;return}
      release();canvas=target;main.replaceChildren(canvas);main.scrollTo(0,0);
    }catch(error){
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
