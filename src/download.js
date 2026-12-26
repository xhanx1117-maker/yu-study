import {onPad,sendFile} from './ipad-host.js';
export function download(blob,name){
  if(onPad)return sendFile(blob,name).catch(error=>{alert(error.message||'파일을 저장하지 못했어요.');return false});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
