import {onPad} from './ipad-host.js';
import {paintOfflineFiles} from './offline-files.js';
import {get,exclusive} from './db.js';
import {spaceStats} from './library-ui.js';
import {cleanRestoreStage} from './backup.js';
import {action,esc,guard,notice} from './ui.js';
import {createAppUpdater,networkRelease} from './app-update.js';

const size=n=>n<1048576?Math.round(n/1024)+' KB':(n/1048576).toFixed(1)+' MB';
function updatePanel(){
  if(onPad)return '<section class="settings-update"><h2>iPad 앱</h2><p class="sub">서재와 필기는 이 기기에 저장돼요. 앱을 교체하거나 삭제하기 전에 전체 백업을 파일 앱에 보관하세요.</p></section>';
  return '<section class="settings-update update-tools" aria-label="앱 업데이트"><h2>앱 업데이트</h2><div class="row">'+
    action('check-update','최신 버전 확인')+action('apply-update','업데이트 적용')+
    '</div><p class="sub" id="offline-files" role="status" hidden></p><p class="sub" id="update-result" role="status" aria-live="polite" aria-atomic="true"></p></section>';
}
function paintUpdate({kind,message,busy}){
  const result=document.querySelector('#update-result');
  if(!result)return;
  result.dataset.state=kind;
  if(result.textContent!==message)result.textContent=message;
  const controls=result.parentElement.querySelector('.row');
  controls.setAttribute('aria-busy',String(busy));
  for(const button of controls.querySelectorAll('button'))button.disabled=busy;
}
let updater;
function attachUpdate(area){
  let container;
  try{container=navigator.serviceWorker}catch{/* The browser may disable service workers for this document. */}
  updater??=createAppUpdater({
    container,online:()=>navigator.onLine!==false,
    currentBuild:()=>document.querySelector('meta[name="yu-study-build"]')?.content,
    readRelease:networkRelease,show:paintUpdate,reload:()=>location.reload(),
    confirmRestart:()=>confirm('저장된 학습 자료를 유지하고 앱을 새 버전으로 다시 열까요?')
  });
  paintUpdate(updater.status);
  area.querySelector('#check-update').onclick=()=>updater.run('check');
  area.querySelector('#apply-update').onclick=()=>updater.run('apply');
}
export function storageTools(app,s){
  const area=document.createElement('div');app.append(area);
  area.innerHTML='<details class="box"><summary>저장 공간 관리</summary><p role="status">계산 중…</p>'+action('clean-temporary','임시 캐시 정리')+'</details>'+updatePanel();
  const details=area.querySelector('details');details.dataset.settingsPanel='storage';let measured=false;
  const status=details.querySelector('p');
  async function measure(){
    if(!details.open||measured)return;measured=true;
    try{await fillSpace();status.dataset.spaceReady=''}
    finally{status.style.removeProperty('min-height')}
  }
  async function fillSpace(){
    const {byHash,bySubject,bytes,keyBytes,unknown}=spaceStats(s);let total=bytes,answers=keyBytes,unavailable=0;
    if(unknown)for(const d of byHash.values())if(!Number.isFinite(d.size)){
      const blob=await get('files',d.hash);if(!blob){unavailable++;continue}
      total+=blob.size;bySubject.set(d.subject,(bySubject.get(d.subject)||0)+blob.size);if(d.type==='정답지')answers+=blob.size;
    }
    const estimate=await navigator.storage?.estimate?.().catch(()=>null);
    const pending=await get('meta','bulk:active');
    let staged=0;if(pending){
      const {jobRows}=await import('./bulk-import.js');for(const row of await jobRows(pending))if(row.status==='ready'&&!byHash.has(row.hash))staged+=row.size;
    }
    const {printCacheBytes}=await import('./workbook-source.js');
    const meta=new Blob([JSON.stringify(s)]).size+s.documents.reduce((n,d)=>n+(d.externalRegions?d.analysisBytes||0:0),0);
    status.innerHTML='등록 원본(휴지통 포함) '+byHash.size+'개 · '+size(total)+(unavailable?' · 크기 확인 불가 '+unavailable+'개':'')+'<br>'+[...bySubject].map(([sub,n])=>esc(sub)+' '+size(n)).join(' · ')+
      '<br>정답지 '+size(answers)+' · 오답·메타데이터 약 '+size(meta)+'<br>가져오기 임시 원본 '+size(staged)+' · 저장된 썸네일 0 KB · 메모리의 인쇄 좌표 약 '+size(printCacheBytes())+'<br>브라우저 추정 사용량 '+(estimate?size(estimate.usage):'확인 불가')+
      ' / 추정 한도 '+(estimate?.quota?size(estimate.quota):'확인 불가')+'<br>최근 백업 '+esc(s.lastBackup?.slice(0,10)||'아직 없음');
  }
  details.ontoggle=guard(measure);
  area.querySelector('#clean-temporary').onclick=guard(async()=>{
    const {clearPrintCache}=await import('./workbook-source.js');clearPrintCache();await exclusive(cleanRestoreStage);
    measured=false;await measure();
    notice('임시 계산 캐시를 정리했습니다. 진행 중인 가져오기와 오프라인 앱 파일은 유지됩니다.');
  });
  if(!onPad){paintOfflineFiles();attachUpdate(area)}
}
