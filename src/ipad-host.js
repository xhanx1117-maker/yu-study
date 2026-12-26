const handler=globalThis.webkit?.messageHandlers?.yuPad;
export const onPad=!!(globalThis.yuDevice?.platform==='iPad'&&handler?.postMessage);
export const paperBoard=onPad&&Number(globalThis.yuDevice?.build)>=9;
export const sendPad=(action,values={})=>handler.postMessage({action,...values});
export function attachPad(){
  if(!onPad)return;
  const root=document.documentElement;
  root.dataset.yuDevice='ipad';
  const system=matchMedia('(prefers-color-scheme: dark)');
  const paint=()=>{
    const mode=root.dataset.appearance;
    sendPad('theme',{dark:mode==='system'?system.matches:mode==='dark'}).catch(()=>{});
  };
  paint();system.addEventListener('change',paint);
  new MutationObserver(paint).observe(root,{attributes:true,attributeFilter:['data-appearance']});
}
export function readyPad(){
  if(onPad)return sendPad('ready').catch(()=>{});
}
export function encoded(blob){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.slice(reader.result.indexOf(',')+1));
    reader.onerror=()=>reject(Error('기기에서 파일을 읽지 못했어요.'));
    reader.readAsDataURL(blob);
  });
}
let exporting=false;
export async function sendFile(blob,name,share=false,onProgress){
  if(exporting)throw Error('다른 파일의 저장을 마친 뒤 다시 시도해 주세요.');
  exporting=true;
  try{
    name=String(name||'Yu-study.pdf').replace(/[\\/:*\u0000-\u001f]/g,'_').replace(/^\.+/,'');
    if([...name].length>75)name=[...name].slice(0,65).join('')+'…'+[...name].slice(-9).join('');
    await sendPad('export',{name,size:blob.size});
    const chunk=768*1024;
    for(let offset=0;offset<blob.size;offset+=chunk){
      const data=await encoded(blob.slice(offset,offset+chunk));
      await sendPad('chunk',{offset,data});
      onProgress?.(Math.min(1,(offset+chunk)/blob.size));
    }
    return await sendPad('save',{share});
  }catch(error){
    await sendPad('abort').catch(()=>{});
    throw error;
  }finally{exporting=false}
}
