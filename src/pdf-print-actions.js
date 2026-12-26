import {onPad,sendFile} from './ipad-host.js';
import {download} from './download.js';

// A native sheet can stay open for minutes, or never settle. Offer a way out
// without claiming failure or discarding a genuine late completion.
const recoveryDelay=3000;
export function bindPdfPrint(file,button,status,onOutput,{preview,signal}={}){
  const payload={files:[file]};
  const saveHint='저장한 PDF를 열어 인쇄하세요. iPhone·iPad에서는 공유 → 프린트를 선택하면 돼요.';
  let shareable=false;
  try{shareable=typeof navigator.share==='function' && navigator.canShare?.(payload)===true}catch{}
  if(onPad)shareable=true;
  let request=0,timer;
  function ready(recovery=false){
    clearTimeout(timer);timer=undefined;
    button.removeAttribute('aria-busy');
    button.textContent=shareable?'인쇄':'PDF 저장 후 인쇄';
    if(preview){
      preview.classList.toggle('primary',recovery);
      button.classList.toggle('primary',!recovery);
    }
  }
  function recover(reason){
    ready(true);
    status.textContent=reason+' '+(preview?'‘'+preview.textContent+'’를 누른 뒤 공유 → 프린트를 선택하세요.':'PDF를 저장한 뒤 파일 앱에서 인쇄하세요.');
  }
  function cancel(){
    request++;
    clearTimeout(timer);
    signal?.removeEventListener('abort',cancel);
  }
  signal?.addEventListener('abort',cancel,{once:true});
  preview?.addEventListener('click',()=>{
    request++;ready();
    status.textContent='열린 PDF에서 공유 → 프린트를 선택하세요. 열리지 않으면 PDF를 저장해 주세요.';
  },{signal});
  ready();
  status.textContent=shareable?'공유 메뉴에서 프린트를 선택하세요.':saveHint;
  async function savePdf(){
    if(signal?.aborted)return;
    request++;ready();
    download(file,file.name);
    status.textContent=saveHint;
    await onOutput('pdf-export');
  }
  async function start(){
    if(signal?.aborted||button.disabled||timer!==undefined)return;
    if(!shareable)return savePdf();
    const id=++request;
    try{
      // Start in the tap itself, before changing the tapped control or awaiting any work.
      const sharing=onPad?sendFile(file,file.name,true).then(ok=>{if(!ok)throw new DOMException('취소','AbortError')}):navigator.share(payload);
      button.setAttribute('aria-busy','true');
      button.textContent='공유 메뉴 여는 중…';
      status.textContent='공유 메뉴가 열리면 프린트를 선택하세요.';
      timer=onPad?0:setTimeout(()=>{
        if(id===request)recover('공유 메뉴가 안 보이나요?');
      },recoveryDelay);
      await sharing;
    }catch(error){
      if(id!==request)return;
      if(error?.name==='AbortError'){
        ready();status.textContent='공유가 취소되었습니다.';
      }else recover('공유 메뉴를 열 수 없습니다.');
      return;
    }
    if(id!==request)return;
    ready();
    status.textContent='인쇄 여부는 선택한 앱 또는 프린터에서 확인하세요.';
    await onOutput('pdf-share');
  }
  return {start,savePdf,shareable,cancel};
}
