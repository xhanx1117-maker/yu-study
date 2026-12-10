import {paint} from './pdf.js';
import {esc,guard,modal} from './ui.js';
import {paperDisplayTitle} from './library-labels.js';
import {logOutput} from './output-log.js';

// Mobile browsers do not all expose a printable PDF plug-in. Print every
// original page in a separate document so the reader controls stay off paper.
export async function printOriginal(doc,blob,pdf,signal,worksheet){
  const title=paperDisplayTitle(doc);
  const panel=modal('<h2>시험지 인쇄</h2><p>'+esc(title)+'</p><p role="status"></p><div class="row"><button class="primary" data-print-pages disabled>인쇄</button><a class="btn" target="_blank" rel="noopener">원본 PDF 열기</a></div>');
  const status=panel.querySelector('[role=status]'),button=panel.querySelector('button');
  const frame=document.createElement('iframe');
  frame.title='인쇄용 원본 페이지';frame.tabIndex=-1;frame.setAttribute('aria-hidden','true');
  frame.style.cssText='position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0;pointer-events:none';
  panel.append(frame);
  const preview=frame.contentDocument;
  preview.title=title;
  const style=preview.createElement('style');
  style.textContent='@page{size:A4;margin:0}@page portrait{size:A4 portrait;margin:0}@page landscape{size:A4 landscape;margin:0}'+
    'html,body{margin:0;padding:0}section{width:210mm;height:296mm;page:portrait;break-inside:avoid}section.wide{width:297mm;height:209mm;page:landscape}'+
    'section+section{break-before:page}img{display:block;width:100%;height:100%;object-fit:contain}';
  preview.head.append(style);
  const urls=[URL.createObjectURL(blob)];
  panel.querySelector('a').href=urls[0];
  const dialog=panel.closest('dialog'),controller=new AbortController();
  const observer=new MutationObserver(()=>{if(!panel.isConnected)clean()});
  function clean(){
    if(controller.signal.aborted)return;
    controller.abort();observer.disconnect();signal?.removeEventListener('abort',clean);
    dialog.removeEventListener('close',clean);frame.remove();
    urls.forEach(url=>URL.revokeObjectURL(url));
  }
  observer.observe(panel.parentNode,{childList:true});
  signal?.addEventListener('abort',clean,{once:true});
  dialog.addEventListener('close',clean,{once:true});
  const canvas=document.createElement('canvas');
  try{
    for(let n=1;n<=pdf.numPages;n++){
      status.textContent='원본 페이지 준비 중 · '+n+' / '+pdf.numPages;
      const page=await pdf.getPage(n),size=page.getViewport({scale:1});
      const width=Math.min(size.width*3,2200,2200*size.width/size.height);
      await paint(pdf,n,canvas,width,null,controller.signal,'print');
      const image=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      controller.signal.throwIfAborted();
      if(!image)throw Error(n+'쪽을 인쇄용으로 준비하지 못했습니다.');
      const url=URL.createObjectURL(image);urls.push(url);
      const sheet=preview.createElement('section'),img=preview.createElement('img');
      if(size.width>size.height)sheet.className='wide';
      img.alt=n+'쪽';img.src=url;sheet.append(img);preview.body.append(sheet);
      await img.decode();
    }
    controller.signal.throwIfAborted();
    status.textContent='전체 '+pdf.numPages+'쪽';button.disabled=false;
    button.onclick=guard(async()=>{
      frame.contentWindow.focus();frame.contentWindow.print();
      status.textContent='인쇄를 요청했습니다.';
      await logOutput('문제지',doc.count,worksheet?.subjects||[doc.subject],
        worksheet?.refs.map(ref=>ref.doc+'#'+ref.number)||Array.from({length:doc.count},(_,i)=>doc.id+'#'+(i+1)),{method:'print-request',title});
    });
  }catch(error){
    if(!controller.signal.aborted)status.textContent='인쇄 준비 실패 · '+error.message+' 원본 PDF를 열어 인쇄할 수 있습니다.';
  }finally{canvas.width=canvas.height=1}
}
