import {download} from './backup.js';

// The PDF must already exist when the user taps. Web Share consumes transient activation.
export function bindPdfPrint(file,button,status,onOutput){
  const payload={files:[file]};
  const saveHint='iPhone·iPad에서는 파일 앱에서 PDF를 열고 공유 → 프린트를 선택하세요. 컴퓨터에서는 PDF 뷰어의 인쇄 메뉴를 이용하세요.';
  let shareable=false;
  try{shareable=typeof navigator.share==='function' && navigator.canShare?.(payload)===true}catch{}
  status.textContent=shareable?'공유 메뉴에서 프린트를 선택하세요. 프린트가 보이지 않으면 PDF를 저장하세요.':saveHint;
  button.textContent=shareable?'공유하여 인쇄':'PDF 저장 후 인쇄';
  async function savePdf(){
    download(file,file.name);
    status.textContent=saveHint;
    await onOutput('pdf-export');
  }
  async function start(){
    if(!shareable)return savePdf();
    if(button.disabled)return;
    button.disabled=true;
    try{
      await navigator.share(payload);
    }catch(error){
      status.textContent=error?.name==='AbortError'?'공유가 취소되었습니다.':'공유 메뉴를 열 수 없습니다. '+saveHint;
      return;
    }finally{button.disabled=false}
    status.textContent='인쇄 여부는 선택한 앱 또는 프린터에서 확인하세요.';
    await onOutput('pdf-share');
  }
  return {start,savePdf,shareable};
}
