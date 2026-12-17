import {openPdf} from './pdf.js';
import {guard} from './ui.js';

// Printing a PDF iframe on mobile WebKit can lose pages. Put decoded pages
// in the top document for the lifetime of the selected print preview. No reader,
// grading UI, or other part of the screen belongs on the printed sheet.
const printCSS=landscape=>'@media print {'+
  '@page{size:A4 '+(landscape?'landscape':'portrait')+';margin:0}'+
  'html:root,html:root body{display:block!important;background:white!important;color-scheme:light!important;'+
    'width:100%!important;height:auto!important;min-height:0!important;max-width:none!important;'+
    'overflow:visible!important;position:static!important;margin:0!important;padding:0!important;scrollbar-gutter:auto!important}'+
  'html:root body> :not(#yu-print-pages),dialog::backdrop,html:root body::before,html:root body::after{display:none!important}'+
  '#yu-print-pages{display:block!important;width:100%;margin:0;padding:0}'+
  '#yu-print-pages img{display:block!important;margin:0 auto;width:100%;height:99.6vh;max-height:'+(landscape?209:296)+'mm;'+
    'object-fit:contain;break-inside:avoid;page-break-inside:avoid;print-color-adjust:exact;-webkit-print-color-adjust:exact}'+
  '#yu-print-pages img+img{break-before:page;page-break-before:always}'+
'}';

async function rasterize(file,signal,update){
  const pdf=await openPdf(file,undefined,signal);
  const urls=[],pages=document.createElement('div'),style=document.createElement('style');
  pages.id='yu-print-pages';
  pages.style.display='none';
  pages.setAttribute('aria-hidden','true');
  const dispose=()=>{style.remove();pages.remove();for(const url of urls)URL.revokeObjectURL(url)};
  try{
    // A single reusable canvas and a bound on decoded image memory on iPad.
    // For very large packets keep the original PDF available instead of
    // reducing resolution until the fine print is unreadable.
    const pixels=Math.min(6200000,36000000/pdf.numPages);
    if(pixels<1650000)throw Error('large packet');
    const canvas=document.createElement('canvas');
    for(let i=1;i<=pdf.numPages;i++){
      signal.throwIfAborted();
      update(i,pdf.numPages);
      const page=await pdf.getPage(i);
      try{
        const original=page.getViewport({scale:1});
        const scale=Math.min(Math.sqrt(pixels/(original.width*original.height)),4900/Math.max(original.width,original.height));
        const viewport=page.getViewport({scale});
        canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
        signal.throwIfAborted();
        const job=page.render({canvasContext:canvas.getContext('2d'),viewport,intent:'print',background:'white'});
        const stop=()=>job.cancel();
        signal.addEventListener('abort',stop,{once:true});
        try{await job.promise}finally{signal.removeEventListener('abort',stop)}
        signal.throwIfAborted();
        const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
        if(!png)throw Error('image');
        const img=new Image();
        img.alt='';
        img.src=URL.createObjectURL(png);urls.push(img.src);
        await img.decode();
        signal.throwIfAborted();
        pages.append(img);
      }finally{canvas.width=canvas.height=1;page.cleanup()}
    }
    const first=pages.firstElementChild;
    style.textContent=printCSS(first.naturalWidth>first.naturalHeight);
    return {pages,style,dispose};
  }catch(e){dispose();throw e}
  finally{await pdf.destroy().catch(()=>{})}
}

export function addPaperPrint(file,share,status,log,signal){
  if(typeof window.print!=='function'||signal?.aborted)return;
  const direct=document.createElement('button'),confirm=document.createElement('button');
  direct.type=confirm.type='button';
  direct.dataset.paperPrint='';direct.textContent='인쇄';direct.className='primary';
  share.classList.remove('primary');
  confirm.textContent='인쇄 기록 남기기';confirm.dataset.printRecord='';
  share.before(direct);
  const help=()=>share.hidden||share.textContent==='PDF 저장 후 인쇄'?'PDF를 저장해 인쇄해 주세요.':'‘'+share.textContent+'’에서 프린트를 선택해 주세요.';
  status.textContent='인쇄를 누르면 프린터 옵션이 열려요.';
  let job,cache;
  function reset(){
    job?.abort();job=null;cache?.dispose();cache=null;confirm.remove();
    direct.disabled=false;direct.removeAttribute('aria-busy');
  }
  signal?.addEventListener('abort',reset,{once:true});
  share.parentElement.addEventListener('click',e=>{
    if(e.target.closest('button,a')&&e.target!==direct&&e.target!==confirm)reset();
  },{signal,capture:true});
  confirm.onclick=guard(async()=>{
    if(confirm.disabled||!confirm.isConnected||signal?.aborted)return;
    confirm.disabled=true;
    try{
      await log('print-request');
      reset();status.textContent='인쇄 기록을 저장했어요.';
    }finally{confirm.disabled=false}
  });
  async function start(){
    if(direct.disabled||signal?.aborted||!direct.isConnected)return;
    job?.abort();confirm.remove();
    const controller=job=new AbortController(),current=controller.signal;
    direct.disabled=true;direct.setAttribute('aria-busy','true');
    status.textContent='시험지를 준비하는 중…';
    try{
      // A retry with prepared pages must call print synchronously within
      // the tap, including when a web app silently ignored the first call.
      const result=cache||await rasterize(file,current,(i,n)=>{status.textContent='인쇄 준비 중 · '+i+' / '+n+'쪽'});
      if(current.aborted||!direct.isConnected){result.dispose();return}
      cache=result;
      // Permission may arrive minutes later. Some native print views also
      // take another snapshot after afterprint. Keep the exact pages, URLs
      // and rules together until the preview closes/changes or the user
      // explicitly chooses another output. A retry reuses this single copy.
      if(!result.style.isConnected)document.head.append(result.style);
      if(!result.pages.isConnected)document.body.append(result.pages);
      let seen=false,timer;
      const began=()=>{seen=true};
      function retryReady(){
        direct.disabled=false;direct.removeAttribute('aria-busy');
        direct.textContent='다시 인쇄';
      }
      function finish(){
        if(current.aborted)return;
        controller.abort();
        retryReady();
        status.textContent=log?'실제로 출력했다면 인쇄 기록을 남길 수 있어요.':'인쇄 옵션을 닫았어요.';
        if(log)direct.after(confirm);
      }
      current.addEventListener('abort',()=>clearTimeout(timer),{once:true});
      window.addEventListener('beforeprint',began,{signal:current});
      window.addEventListener('afterprint',finish,{signal:current});
      const media=matchMedia('print');
      media.addEventListener('change',e=>{if(e.matches)began();else if(seen)finish()},{signal:current});
      status.textContent='인쇄 옵션을 여는 중…';
      window.print();
      if(!current.aborted)timer=setTimeout(()=>{
        // A slow permission dialog and a silently ignored request look
        // identical here. Restore controls only, including late event handling.
        retryReady();
        status.textContent='허용 창이 뜨면 ‘허용’을 눌러 주세요. 인쇄창이 안 보이면 다시 인쇄를 누르거나 '+help();
      },1800);
    }catch(error){
      if(current.aborted)return;
      reset();
      status.textContent=(error?.message==='large packet'?'쪽수가 많은 시험지예요. ':'인쇄 옵션을 열 수 없어요. ')+help();
    }
  }
  direct.onclick=guard(start);
  return start;
}
