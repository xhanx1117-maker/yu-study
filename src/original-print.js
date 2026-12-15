import {esc,guard,modal} from './ui.js';
import {paperDisplayTitle} from './library-labels.js';
import {logOutput} from './output-log.js';
import {bindPdfPrint} from './pdf-print-actions.js';

export async function printOriginal(doc,blob,signal,worksheet,originalSession){
  if(doc.practiceLessons?.header){
    const {roundPrintCopy}=await import('./round-header.js');
    blob=await roundPrintCopy(blob,[doc],signal);
    if(signal?.aborted)return;
  }
  const title=paperDisplayTitle(doc);
  const filename=(title||'시험지').replace(/[\\/:*?"<>|]/g,'_').replace(/\.pdf$/i,'')+'.pdf';
  const file=new File([blob],filename,{type:'application/pdf'});
  const panel=modal('<h2>시험지 인쇄</h2><p>'+esc(title)+'</p><p role="status"></p><div class="row"><button class="primary" data-print-pages></button><button data-save-pdf>PDF 파일 저장</button><a class="btn" target="_blank" rel="noopener">원본 PDF 열기</a></div>');
  panel.classList.add('original-print');
  const url=URL.createObjectURL(file);
  panel.querySelector('a').href=url;
  const dialog=panel.closest('dialog');
  const observer=new MutationObserver(()=>{if(!panel.isConnected)clean()});
  function clean(){
    observer.disconnect();
    dialog.removeEventListener('close',clean);
    signal?.removeEventListener('abort',clean);
    URL.revokeObjectURL(url);
  }
  observer.observe(panel.parentNode,{childList:true});
  dialog.addEventListener('close',clean,{once:true});
  signal?.addEventListener('abort',clean,{once:true});
  const output=method=>logOutput('문제지',doc.count,worksheet?.subjects||[doc.subject],
    worksheet?.refs.map(ref=>ref.doc+'#'+ref.number)||Array.from({length:doc.count},(_,i)=>doc.id+'#'+(i+1)),
    {method,title,originalSession,sheetIds:worksheet?.id?[worksheet.id]:undefined});
  const button=panel.querySelector('[data-print-pages]');
  const actions=bindPdfPrint(file,button,panel.querySelector('[role=status]'),output);
  // When sharing is unavailable the primary action already saves the PDF.
  panel.querySelector('[data-save-pdf]').hidden=!actions.shareable;
  button.onclick=guard(actions.start);
  panel.querySelector('[data-save-pdf]').onclick=guard(actions.savePdf);
  if(actions.shareable && navigator.userActivation?.isActive)return actions.start();
}
