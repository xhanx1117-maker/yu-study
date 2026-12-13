// A service worker can be active even after its cache was evicted. Only the
// worker serving this build can confirm the complete set of offline files.
let message='';
export function paintOfflineFiles(){
  const target=document.getElementById('offline-files');
  if(target){target.hidden=!message;target.textContent=message}
}
function report(value){
  if(value===message)return;
  message=value;paintOfflineFiles();
}
export async function watchOfflineFiles(sw){
  const build=document.querySelector('meta[name="yu-study-build"]')?.content;
  const pending='오프라인 파일 확인 중…',retry='오프라인 준비가 끝나지 않았어요. 연결한 뒤 앱을 다시 열어 주세요.';
  let current;
  function check(){
    const active=sw.controller;
    if(!build||!active)return;
    if(active.state==='activating'){
      active.addEventListener('statechange',check,{once:true});
      return;
    }
    if(active.state!=='activated')return;
    current?.();
    const channel=new MessageChannel();
    const finish=label=>{
      clearTimeout(timer);channel.port1.close();channel.port2.close();
      current=null;
      if(label&&sw.controller===active)report(label);
    };
    const timer=setTimeout(()=>finish(retry),90000);
    current=finish;
    report(pending);
    channel.port1.onmessage=({data})=>finish(data?.ready?'오프라인 사용 준비 완료':retry);
    try{active.postMessage({type:'CHECK_SHELL',build},[channel.port2])}
    catch{finish(retry)}
  }
  if(build)report(pending);
  sw.addEventListener('controllerchange',check);
  window.addEventListener('online',check);
  try{
    const reg=await sw.register(new URL('sw.js',document.baseURI),{scope:'./'});
    if(!reg){if(build)report(retry);return}
    if(build&&!sw.controller){
      const first=reg.installing||reg.waiting;
      if(first?.state==='redundant')report(retry);
      first?.addEventListener('statechange',()=>{
        if(first.state==='redundant'&&!sw.controller)report(retry);
      });
    }
    check();
  }catch(error){
    if(sw.controller){check();return}
    if(build)report(retry);
    throw error;
  }
}
