// Browser-owned registration promises cannot be cancelled. Ignore late results after a deadline.
function untilSettled(promise,signal){
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(signal.reason);
    if(signal.aborted){abort();return}
    signal.addEventListener('abort',abort,{once:true});
    Promise.resolve(promise).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
  });
}

function installed(worker,signal){
  return new Promise((resolve,reject)=>{
    const finish=error=>{
      worker.removeEventListener('statechange',change);
      signal.removeEventListener('abort',abort);
      error?reject(error):resolve();
    };
    const abort=()=>finish(signal.reason);
    function change(){
      if(worker.state==='redundant')finish(Error('새 오프라인 파일을 받지 못했습니다. 연결을 확인하고 다시 시도하세요.'));
      else if(['installed','activating','activated'].includes(worker.state))finish();
    }
    worker.addEventListener('statechange',change);
    signal.addEventListener('abort',abort,{once:true});
    if(signal.aborted)abort();else change();
  });
}

function activate(worker,container,signal){
  const channel=new MessageChannel();
  return new Promise((resolve,reject)=>{
    const finish=error=>{
      worker.removeEventListener('statechange',change);
      container.removeEventListener('controllerchange',change);
      signal.removeEventListener('abort',abort);
      channel.port1.close();channel.port2.close();
      error?reject(error):resolve();
    };
    const abort=()=>finish(signal.reason);
    function change(){
      if(worker.state==='redundant')finish(Error('준비된 버전이 바뀌었습니다. 최신 버전을 다시 확인해 주세요.'));
      else if(worker.state==='activated'&&container.controller===worker)finish();
    }
    channel.port1.onmessage=({data})=>{
      if(data?.applied===false)finish(Error('다른 Yu: study 창을 닫고 이 창에서 다시 적용하세요.'));
      else change();
    };
    worker.addEventListener('statechange',change);
    container.addEventListener('controllerchange',change);
    signal.addEventListener('abort',abort,{once:true});
    if(signal.aborted){abort();return}
    try{worker.postMessage({type:'APPLY_UPDATE'},[channel.port2]);change()}catch(error){finish(error)}
  });
}

// An already-activated worker can control a document loaded from an older shell.
// Older workers do not answer this query, so the unknown state stays explicit.
function shellBuild(worker){
  if(!worker)return;
  const channel=new MessageChannel();
  return new Promise(resolve=>{
    const finish=build=>{clearTimeout(timer);channel.port1.close();channel.port2.close();resolve(build)};
    const timer=setTimeout(()=>finish(null),800);
    channel.port1.onmessage=({data})=>finish(data?.build);
    try{worker.postMessage({type:'SHELL_BUILD'},[channel.port2])}catch{finish(null)}
  });
}

// version.json is deliberately outside the offline shell. A cached page alone
// cannot establish which release is currently available from the server.
export async function networkRelease(signal){
  let response;
  try{response=await fetch(new URL('version.json',document.baseURI),{cache:'no-store',signal})}
  catch(error){
    if(signal.aborted)throw signal.reason;
    throw new DOMException('네트워크 오류로 배포 정보를 받지 못했습니다. 연결 후 다시 확인하세요.','NetworkError');
  }
  if(!response.ok)throw Error('배포 서버에 연결할 수 없습니다 (HTTP '+response.status+'). 잠시 후 다시 확인하세요.');
  const release=await response.json().catch(()=>null);
  if(!release||typeof release.version!=='string'||!/^[a-f0-9]{16}$/.test(release.build))
    throw Error('배포 버전 정보를 읽을 수 없습니다. 잠시 후 다시 확인하세요.');
  return release;
}

export function createAppUpdater({container,currentBuild,online,readRelease,confirmRestart,reload,show,
  checkTimeout=12000,installTimeout=60000,applyTimeout=15000}){
  let busy=false,status={kind:'idle',message:'',busy:false};
  function report(kind,message){
    status={kind,message,busy};show(status);
  }
  function ready(){report('ready','새 업데이트가 준비되었습니다. 업데이트 적용을 눌러 주세요.')}
  async function check(signal,beginInstall){
    if(!container)throw Error('이 환경에서는 오프라인 앱 업데이트를 지원하지 않습니다.');
    let reg=await untilSettled(container.getRegistration(),signal);
    if(reg?.waiting){ready();return {waiting:reg.waiting}}
    if(!online()){
      report('offline','오프라인입니다. 연결 후 최신 버전을 확인하세요.');return;
    }
    if(!reg){
      report('checking','오프라인 앱을 준비하고 있습니다…');
      reg=await untilSettled(container.ready,signal);
    }
    const release=await untilSettled(readRelease(signal),signal);
    await untilSettled(reg.update(),signal);
    if(reg.installing){
      beginInstall();
      report('installing','새 오프라인 파일을 설치하고 있습니다…');
      await installed(reg.installing,signal);
    }
    if(reg.waiting){ready();return {waiting:reg.waiting}}
    if(release.build===currentBuild()){
      report('current','현재 최신 버전(v'+release.version+')을 사용 중입니다.');return;
    }
    const active=container.controller;
    if(active&&active===reg.active&&await untilSettled(shellBuild(active),signal)===release.build&&active===container.controller){
      report('ready','v'+release.version+'이 이 기기에 준비됐습니다. 업데이트 적용을 눌러 새 버전으로 다시 여세요.');
      return {active};
    }
    report('pending','서버에 v'+release.version+'이 배포됐지만 이 창에는 아직 준비되지 않았습니다. 잠시 후 다시 확인하세요.');
  }
  // WebKit can leave the first registration or manifest read unresolved on
  // resume. Give only a timed-out check a fresh deadline. Never retry an
  // installation timeout, failed validation, confirmation or activation.
  async function checked(){
    for(let attempt=0;attempt<2;attempt++){
      const owner=new AbortController();
      const timeout=Error('업데이트 확인 시간이 초과됐습니다. 연결 후 다시 시도하세요.');
      let timer=setTimeout(()=>owner.abort(timeout),checkTimeout);
      try{
        return await check(owner.signal,()=>{
          clearTimeout(timer);
          timer=setTimeout(()=>owner.abort(Error('오프라인 파일 설치가 아직 끝나지 않았습니다. 잠시 후 다시 확인하세요.')),installTimeout);
        });
      }catch(error){
        if(attempt||error!==timeout||!online())throw error;
        report('checking','응답이 늦어 한 번 더 확인하고 있습니다…');
      }finally{clearTimeout(timer)}
    }
  }
  async function run(action){
    if(busy)return;
    busy=true;report('checking',action==='apply'?'적용할 업데이트를 확인하고 있습니다…':'최신 버전을 확인하고 있습니다…');
    let applying=false,timer;
    try{
      const target=await checked();
      if(action!=='apply'||!target||!confirmRestart())return;
      applying=true;report('applying','업데이트를 적용하고 있습니다. 완료되면 앱을 다시 엽니다…');
      const operation=new AbortController();
      timer=setTimeout(()=>operation.abort(Error('다른 Yu: study 창을 모두 닫고 이 창에서 다시 적용하세요.')),applyTimeout);
      if(target.waiting)await activate(target.waiting,container,operation.signal);
      else if(container.controller!==target.active)throw Error('창을 제어하는 버전이 바뀌었습니다. 최신 버전을 다시 확인하세요.');
      report('restarting','새 버전으로 다시 여는 중입니다…');reload();
    }catch(error){
      if(!applying&&!online())report('offline','오프라인입니다. 연결 후 최신 버전을 확인하세요.');
      else if(!applying&&error.name==='NetworkError')report('network-error','네트워크 오류로 업데이트를 확인하지 못했습니다. 연결 후 다시 시도하세요.');
      else report(applying?'apply-error':'check-error',(applying?'업데이트 적용 실패 · ':'업데이트 확인 실패 · ')+error.message);
    }finally{
      clearTimeout(timer);busy=false;report(status.kind,status.message);
    }
  }
  return {run,get status(){return status}};
}
