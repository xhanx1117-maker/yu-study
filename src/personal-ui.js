import {esc,modal,guard} from './ui.js';
import {inspectPersonalPackage,applyPersonalPackage} from './personal-package.js';
import {history,downloadRecovery,undoLastReplacement,personalRecoveryFile} from './personal-recovery.js';
import {importExplanations} from './exchange-ui.js';

export async function openPersonalImport(){
  const panel=modal('<h2>해설 가져오기</h2><label>개인 해설 ZIP · JSON 또는 ChatGPT 응답 JSON<input type="file" id="personal-file" accept=".zip,.json"></label>'+
    '<p class="sub">이 기기의 원문·책형·정답과 대조합니다. 누락 보완 패키지는 이미 있는 해설을 보존합니다.</p>'+
    '<p id="personal-status" role="status">파일을 선택하세요.</p><div class="row"><button id="personal-apply" class="primary" disabled>확인한 해설 적용</button>'+
    '<button id="personal-stop" hidden>중단</button><button id="personal-retry" hidden>보류 문항만 다시 확인</button></div><details id="personal-issues" hidden><summary>보류 항목</summary><ul></ul></details>'+
    '<details id="personal-backup" hidden><summary>구해설 복구본</summary><p class="sub" data-history></p><div class="row"><button data-download>복구 ZIP 저장</button><button data-undo>최근 교체 복구</button></div></details>');
  const field=panel.querySelector('#personal-file'),apply=panel.querySelector('#personal-apply'),stop=panel.querySelector('#personal-stop');
  const status=panel.querySelector('#personal-status'),exceptions=panel.querySelector('#personal-issues'),backup=panel.querySelector('#personal-backup');
  const active=()=>panel.isConnected&&panel.closest('dialog')?.open;
  const retry=panel.querySelector('#personal-retry');
  let plan,controller,selectedFile,retryIds;
  async function refreshRecovery(){
    const rows=await history();if(!active())return;
    backup.hidden=!rows.length;backup.querySelector('[data-undo]').disabled=!rows.some(r=>!r.restoredAt);
    backup.querySelector('[data-history]').textContent='교체 기록 '+rows.length+'배치 · 복구 ZIP에는 원래 해설·연결과 정리된 PDF가 포함됩니다.';
  }
  function showIssues(issues){
    exceptions.hidden=!issues.length;exceptions.querySelector('ul').innerHTML=issues.slice(0,100).map(v=>'<li>'+esc(v)+'</li>').join('');
    exceptions.querySelector('summary').textContent='보류 '+issues.length+'건'+(issues.length>100?' · 처음 100건 표시':'');
  }
  function control(busy){
    field.disabled=busy;stop.hidden=!busy;apply.disabled=busy||!plan||!(plan.added+plan.changed);
    retry.hidden=busy||!retryIds?.size||!apply.disabled;
  }
  function progress(at,total,message){
    if(!active()){controller.abort();return}
    status.textContent=at+' / '+total+' 배치 · '+message;
  }
  async function inspect(file,ids){
    if(!file)return;
    selectedFile=file;retryIds=null;
    plan=undefined;controller=new AbortController();control(true);showIssues([]);
    try{
      if(/\.json$/i.test(file.name)&&file.size<=1500000){
        const legacy=JSON.parse(await file.text());if(legacy.format==='yu-study-response'){await importExplanations(file);return}
      }
      const recovery=await personalRecoveryFile(file);
      if(recovery){
        if(!active()||controller.signal.aborted)return;
        await recovery.install();await refreshRecovery();
        status.textContent='복구본 '+recovery.count+'배치를 확인했습니다. 구해설 복구본에서 최근 교체 복구를 선택하세요.';backup.open=true;return;
      }
      plan=await inspectPersonalPackage(file,{signal:controller.signal,retryIds:ids,progress:(at,total)=>progress(at,total,'원문·정답 대조 중')});
      retryIds=plan.retryable;
      if(!active())return;
      status.textContent='추가 '+plan.added+' · 교체 '+plan.changed+' · 이미 등록 '+plan.duplicate+' · 보류 '+plan.issues.length;showIssues(plan.issues);
    }catch(e){if(active())status.textContent=e.name==='AbortError'?'검토를 중단했습니다. 같은 파일로 다시 시작할 수 있습니다.':e.message}
    finally{field.value='';if(active())control(false)}
  }
  field.onchange=guard(()=>inspect(field.files[0]));
  retry.onclick=guard(()=>inspect(selectedFile,retryIds));
  stop.onclick=()=>controller?.abort();
  apply.onclick=guard(async()=>{
    if(!plan)return;controller=new AbortController();control(true);
    try{
      const result=await applyPersonalPackage(plan,{signal:controller.signal,progress:(at,total,r)=>progress(at,total,'문항 '+r.added+'개 저장')});
      if(active()){status.textContent='적용 '+result.added+' · 이미 등록 '+result.duplicate+' · 보류 '+result.held+
        ' · 구해설 '+(result.removedNotes+result.removedTexts)+'건·PDF '+result.removedDocuments+'개 정리 · 공유·범위 미완료 등 보존 PDF '+result.preservedDocuments+'개';showIssues(plan.issues)}
    }catch(e){if(active())status.textContent=(e.name==='AbortError'?'중단했습니다.':e.message)+' 완료한 배치는 저장됐습니다. 같은 파일을 선택하면 이어집니다.'}
    finally{plan=undefined;if(active()){control(false);await refreshRecovery()}window.dispatchEvent(new Event('yu-study-resources-changed'))}
  });
  backup.querySelector('[data-download]').onclick=guard(downloadRecovery);
  backup.querySelector('[data-undo]').onclick=guard(async()=>{
    await undoLastReplacement();if(active()){plan=undefined;control(false);status.textContent='최근 교체 배치의 기존 해설과 연결을 복구했습니다.';await refreshRecovery()}
    window.dispatchEvent(new Event('yu-study-resources-changed'));
  });
  await refreshRecovery();
}
