import {inventory,checkInventory,transferPackage,download} from './backup.js';
import {projectId} from './project-context.js';
import {driveApi,validClientId,loadIdentity,requestToken} from './drive-api.js';
import {syncDrive} from './drive-sync.js';
import {get} from './db.js';
import {action,esc,guard,modal,pick} from './ui.js';
const configKey='yu-study:drive:'+projectId;
const config=()=>JSON.parse(localStorage.getItem(configKey)||'{}');
const configure=diff=>localStorage.setItem(configKey,JSON.stringify({...config(),...diff}));
let connection,api,account,ready=false,running=false,autoStarted=false,message='';
const status=value=>{message=value;const node=document.getElementById('drive-status');if(node)node.textContent=value};
function description(v){
  if('value' in v)return typeof v.value==='string'?v.value:JSON.stringify(v.value??'비움',null,2);
  if(Array.isArray(v.wrong))return (v.confirmed?'전체 채점':'부분 채점')+' · 오답 '+(v.wrong.join(', ')||'없음')+(v.details?'\n'+JSON.stringify(v.details,null,2):'');
  return [v.title,v.body,v.concept,v.theme,v.difficulty].filter(Boolean).join('\n')||JSON.stringify(v,(k,n)=>['revision','parents'].includes(k)?undefined:n,2);
}
async function chooseConflict(c){
  const section=modal('<h2>두 기기에서 수정한 항목</h2><p>'+esc(c.label)+'</p><h3>이 기기</h3><pre class="merge-value">'+esc(description(c.local))+'</pre><h3>받은 기록</h3><pre class="merge-value">'+esc(description(c.remote))+'</pre><div class="row">'+action('merge-local','이 기기 내용 적용')+action('merge-incoming','받은 내용 적용')+'</div>');
  const dialog=section.closest('dialog');
  return new Promise(resolve=>{
    let result=null;
    dialog.addEventListener('close',()=>resolve(result),{once:true});
    for(const side of ['local','incoming'])section.querySelector('#merge-'+side).onclick=()=>{result=side;dialog.close()};
  });
}
export async function resolveMerges(operation){
  const choices=new Map();
  for(;;){
    try{return await operation(choices)}
    catch(e){
      if(!e.conflict)throw e;
      const choice=await chooseConflict(e.conflict);if(!choice)throw Error('병합을 중단했습니다. 선택하지 않은 변경 사항은 적용되지 않았습니다.');
      choices.set(e.conflict.key,choice);
    }
  }
}
async function synchronize(interactive){
  if(running)return;
  if(!navigator.onLine){status('오프라인 · 이 기기에 저장 중');return}
  if(!connection||Date.now()>=connection.expires){status('Google 계정 연결이 필요합니다.');return}
  running=true;
  try{
    status('Drive 변경 사항 확인 중…');
    const run=choices=>syncDrive(api,account.permissionId,status,choices);
    const result=interactive?await resolveMerges(run):await run(null);
    status('동기화 완료 · 받은 원본 '+result.downloaded+'개 · 보낸 원본 '+result.uploaded+'개 · 병합한 기록 묶음 '+result.merged+'개');
  }catch(e){status(e.conflict?'같은 항목을 두 기기에서 수정했습니다. ‘지금 동기화’에서 내용을 선택하세요.':e.message)}
  finally{running=false}
}
function startAuto(){
  if(autoStarted)return;autoStarted=true;
  const tick=()=>{if(document.visibilityState==='visible'&&config().auto&&connection&&!running)synchronize(false)};
  window.addEventListener('online',tick);document.addEventListener('visibilitychange',tick);setInterval(tick,5*60*1000);
}
function offerFile(blob,name,detail){
  const f=new File([blob],name,{type:blob.type||'application/octet-stream'}),canShare=navigator.canShare?.({files:[f]});
  const panel=modal('<h2>다른 기기로 보내기</h2><p>'+esc(detail)+'</p><div class="row">'+action('sync-save','파일에 저장','primary')+(canShare?action('sync-share','공유 · AirDrop'):'')+'</div>');
  panel.querySelector('#sync-save').onclick=()=>download(f,name);
  const share=panel.querySelector('#sync-share');if(share)share.onclick=guard(async()=>{try{await navigator.share({files:[f]})}catch(e){if(e.name!=='AbortError')throw e}});
}
export const readSyncStatus=()=>get('meta','drive:sync-state');
export function syncTools(app,mergeFile,last){
  const el=document.createElement('section');el.className='settings-group settings-sync';app.append(el);
  const pref=config();
  el.innerHTML='<h2>아이폰·아이패드 동기화</h2><details class="box" data-settings-panel="file-sync"><summary>파일 앱 · AirDrop</summary><ol><li>받는 기기에서 파일 목록을 저장해 보냅니다.</li><li>보내는 기기에서 그 목록을 선택해 변경분 ZIP을 만듭니다.</li><li>받는 기기에서 ZIP을 병합합니다.</li></ol><div class="row">'+action('sync-list','이 기기 파일 목록')+action('sync-delta','변경분 ZIP 만들기')+action('sync-records','기록만 내보내기')+action('sync-merge','받은 ZIP 병합')+'</div><p class="sub">두 기기의 원본이 같으면 학습 기록만 옮길 수 있어요.</p></details>'+
    '<details class="box" data-settings-panel="drive"><summary>Google Drive 동기화</summary><p>연결한 계정의 앱 전용 공간에 이 프로젝트의 PDF와 학습 기록을 저장합니다.</p>'+
    '<details data-settings-panel="drive-help"><summary>처음 연결하는 방법</summary><ol><li>Google Cloud에서 프로젝트를 선택하고 Google Drive API를 사용 설정합니다.</li><li>Google Auth Platform에서 동의 화면을 설정하고 테스트 중이면 내 Google 계정을 테스트 사용자에 추가합니다.</li><li>클라이언트 유형은 웹 애플리케이션, 승인된 JavaScript 원본은 <code>'+esc(location.origin)+'</code>을 입력합니다.</li><li>두 기기에 같은 공개 클라이언트 ID를 입력하고 같은 계정으로 연결합니다.</li></ol><a href="https://console.cloud.google.com/apis/library/drive.googleapis.com" target="_blank" rel="noopener noreferrer">Drive API 설정</a> · <a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noopener noreferrer">OAuth 클라이언트 설정</a></details>'+
    '<label>공개 웹 클라이언트 ID<input id="drive-client" type="text" autocapitalize="none" spellcheck="false" placeholder="…apps.googleusercontent.com" value="'+esc(pref.client||'')+'"></label><div class="row">'+action('drive-connect',ready?'Google 계정 연결':'Google 연결 준비')+action('drive-now','지금 동기화')+action('drive-disconnect','연결 해제')+'</div>'+
    '<label><input type="checkbox" id="drive-auto" '+(pref.auto?'checked':'')+'> 앱이 열려 있을 때 자동 동기화</label><p class="sub">다시 온라인이 되거나 앱으로 돌아오면 확인합니다. 연결이 만료되면 다시 로그인하세요.</p><p role="status" id="drive-status"></p></details>';
  const find=id=>el.querySelector('#'+id);
  status(message||(last?.last?'마지막 동기화 · '+new Date(last.last).toLocaleString('ko-KR'):'연결 전'));
  find('sync-list').onclick=guard(async()=>{
    const info=await inventory();offerFile(new Blob([JSON.stringify(info)],{type:'application/json'}),'Yu-study-inventory.json','원본 '+info.hashes.length+'개의 체크섬 목록입니다.');
  });
  const pack=async recordsOnly=>{
    let known=null;
    if(!recordsOnly){const [f]=await pick('.json');if(!f)return;known=checkInventory(JSON.parse(await f.text()))}
    const p=modal('<h2>변경분 ZIP 준비 중</h2><p role="status">원본과 학습 기록을 확인하고 있습니다.</p>');
    p.setAttribute('aria-busy','true');
    try{
      const output=await transferPackage({known,recordsOnly});
      offerFile(output.blob,'Yu-study-'+(recordsOnly?'records':'delta')+'-'+output.manifest.created.slice(0,10)+'.zip','학습 기록과 새 원본 '+output.included+'개를 담았습니다.');
    }catch(e){p.closest('dialog')?.close();throw e}
  };
  find('sync-records').onclick=guard(()=>pack(true));find('sync-delta').onclick=guard(()=>pack(false));find('sync-merge').onclick=guard(mergeFile);
  find('drive-connect').onclick=guard(async()=>{
    const client=find('drive-client').value.trim();if(!validClientId(client))throw Error('공개 웹 클라이언트 ID를 먼저 입력하세요.');
    if(running)return;
    if(!ready){await loadIdentity();ready=true;find('drive-connect').textContent='Google 계정 연결';status('Google 계정 연결을 눌러 계정을 선택하세요.');return}
    const next=await requestToken(client),service=driveApi(next,projectId),user=await service.identity();
    if(config().account&&config().account!==user.permissionId&&!confirm('다른 Google 계정입니다. 이 프로젝트의 동기화 계정을 바꿀까요?'))return;
    connection=next;api=service;account=user;
    configure({client,account:user.permissionId,auto:config().account===user.permissionId&&Boolean(config().auto)});
    find('drive-auto').checked=Boolean(config().auto);startAuto();status((user.displayName||'Google 계정')+' 연결됨 · 지금 동기화를 눌러 시작하세요.');
  });
  find('drive-now').onclick=guard(()=>synchronize(true));
  find('drive-disconnect').onclick=()=>{if(running){status('현재 동기화가 끝난 뒤 연결을 해제하세요.');return}
    configure({auto:false,account:null});connection=null;api=null;account=null;find('drive-auto').checked=false;status('이 기기의 Google 연결을 해제했습니다.')};
  find('drive-auto').onchange=guard(async e=>{
    const auto=e.target.checked;
    if(auto&&(!connection||Date.now()>=connection.expires)){e.target.checked=false;throw Error('먼저 Google 계정을 연결하세요.')}
    configure({auto});if(auto){startAuto();await synchronize(true)}
  });
}
