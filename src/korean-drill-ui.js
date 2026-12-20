import {$,guard} from './ui.js';
import {lifetime} from './practice-dialog.js';
import {bindPdfPrint} from './pdf-print-actions.js';
import {logOutput} from './output-log.js';
import {printKey} from './printed-state.js';
import {printMarker} from './printed-ui.js';

export function isDrillPack(training,targets){
  return ['국어','영어'].includes(training)&&targets.length>0&&targets.every(({doc,question})=>
    doc?.subject===training&&doc.generatedItem?.drill&&doc.generatedItem.prompt?.trim()&&
    doc.generatedItem.choices?.length===4&&question.number===1);
}

// Rebuild only the export, from the recorded order and the question snapshots.
// The stored PDF, worksheet ID, attempts and any edits in progress stay intact.
export function offerKoreanDrillCopy(panel,sheet,docs){
  if(!['국어','영어'].includes(sheet.training))return;
  const targets=sheet.refs.map(question=>({doc:docs.get(question.doc),question}));
  if(!isDrillPack(sheet.training,targets))return;
  const signal=lifetime(panel),row=$('.sheet-files',panel),button=document.createElement('button');
  button.id='sheet-korean-drill';button.textContent='동형 서식 PDF';
  $('#sheet-pdf',panel).after(button);
  const box=document.createElement('div');
  box.hidden=true;box.id='sheet-drill-actions';
  box.innerHTML='<div class="row" hidden><button id="sheet-drill-share" class="primary"></button>'+
    '<button id="sheet-drill-save">PDF 파일 저장</button><a id="sheet-drill-preview" class="btn" target="_blank" rel="noopener">PDF 크게 열기</a></div>'+
    '<p role="status" class="sub"></p>';
  row.after(box);
  const actions=$('.row',box),status=$('[role="status"]',box);
  button.setAttribute('aria-controls',box.id);
  function show(visible){
    box.hidden=!visible;button.setAttribute('aria-expanded',String(visible));
  }
  show(false);
  button.onclick=guard(async()=>{
    if(!actions.hidden){show(box.hidden);return}
    button.disabled=true;show(true);
    status.textContent='동형 서식 PDF를 준비하고 있어요.';
    try{
      const {koreanDrillBook}=await import('./korean-drill-print.js');
      signal.throwIfAborted();
      const progress=(label,n,total)=>{status.textContent=label+' · '+n+' / '+total};
      const {file,questionOrder}=await koreanDrillBook({targets,title:sheet.title,signal,progress});
      signal.throwIfAborted();
      if(questionOrder.length!==sheet.refs.length||questionOrder.some((r,i)=>
        r.doc!==sheet.refs[i].doc||r.number!==sheet.refs[i].number))throw Error('보관한 문항 순서와 조판 결과가 일치하지 않습니다.');
      const preview=$('#sheet-drill-preview',box),share=$('#sheet-drill-share',box),save=$('#sheet-drill-save',box);
      const url=URL.createObjectURL(file);
      preview.href=url;
      signal.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true});
      const log=method=>logOutput('문제지',sheet.refs.length,[sheet.training],undefined,{method,title:sheet.title,sheetIds:[sheet.id]});
      const key=printKey(sheet);
      const record=printMarker(box,{parts:()=>[{key,sheet:sheet.id}],signal,output:log});
      const print=bindPdfPrint(file,share,status,record,{preview,signal});
      share.hidden=!print.shareable;save.classList.toggle('primary',!print.shareable);
      share.onclick=guard(print.start);save.onclick=guard(print.savePdf);
      actions.hidden=false;
    }catch(error){
      if(!signal.aborted)status.textContent=error.message||'동형 서식 PDF를 만들지 못했어요. 문제지 PDF에서 보관본을 열 수 있어요.';
    }finally{button.disabled=false}
  });
}
