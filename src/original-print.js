import {printMarker} from './printed-ui.js';
import {printKey,originalKey,editionHint} from './printed-state.js';
import {esc,guard,modal} from './ui.js';
import {paperDisplayTitle} from './library-labels.js';
import {logOutput} from './output-log.js';
import {bindPdfPrint} from './pdf-print-actions.js';
import {lifetime} from './practice-dialog.js';

export async function printOriginal(doc,blob,signal,worksheet,originalSession,options={}){
  if(doc.practicePaper){
    const {roundPrintCopy}=await import('./round-header.js');
    blob=await roundPrintCopy(blob,[doc],signal);
    if(signal?.aborted||options.until?.aborted)return;
  }
  const title=options.title||paperDisplayTitle(doc);
  const filename=(title||'시험지').replace(/[\\/:*?"<>|]/g,'_').replace(/\.pdf$/i,'')+'.pdf';
  const file=new File([blob],filename,{type:'application/pdf'});
  const panel=modal('<h2>시험지 인쇄</h2><p>'+esc(title)+'</p><p role="status"></p><div class="row"><button class="primary" data-print-pages></button><button data-save-pdf>PDF 파일 저장</button><a class="btn" target="_blank" rel="noopener">원본 PDF 열기</a></div>');
  panel.classList.add('original-print');
  if(options.annotated)panel.querySelector('a').textContent='필기 PDF 열기';
  const url=URL.createObjectURL(file);
  panel.querySelector('a').href=url;
  const life=lifetime(panel,signal);
  life.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true});
  let linked=doc;
  const output=async method=>{
    const target=options.resolve?await options.resolve():doc;
    if(!target)throw Error('시험지 정보를 다시 확인해 주세요.');
    linked=target;
    const entry=await logOutput('문제지',target.count,worksheet?.subjects||[target.subject],
      worksheet?.refs.map(ref=>ref.doc+'#'+ref.number)||Array.from({length:target.count},(_,i)=>target.id+'#'+(i+1)),
      {method,title,originalSession:originalSession||target.session,sheetIds:worksheet?.id?[worksheet.id]:undefined});
    await options.onOutput?.(method);
    return entry;
  };
  const button=panel.querySelector('[data-print-pages]');
  const key=worksheet?printKey(worksheet):originalKey(doc);
  const record=key?printMarker(panel,{edition:options.edition??editionHint([doc],[doc]),signal:life,output,onChange:options.onPrintMark,
    parts:e=>[worksheet?{key,sheet:worksheet.id}:{key,doc:linked.id,attempt:e?.repeatSession||e?.originalSession}]}):output;
  const actions=bindPdfPrint(file,button,panel.querySelector('[role=status]'),record,{preview:panel.querySelector('a'),signal:life});
  // When sharing is unavailable the primary action already saves the PDF.
  panel.querySelector('[data-save-pdf]').hidden=!actions.shareable;
  button.onclick=guard(actions.start);
  panel.querySelector('[data-save-pdf]').onclick=guard(actions.savePdf);
  if(actions.shareable&&navigator.userActivation?.isActive)guard(actions.start)();
}
