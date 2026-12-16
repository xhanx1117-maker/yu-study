import {esc,guard,pick,notice} from './ui.js';
import {change} from './db.js';
import {drillBatches,mergeDrills,readDrillPack,toggleDrill} from './drill-pack.js';
import {download} from './download.js';

// Keep imported answers out of the preparation screen and regular mock shelf.
export function renderSupply(host,s,subject,signal,onChange,request){
  if(!host)return;
  const groups=drillBatches(s,subject);
  host.innerHTML='<details class="training-files"><summary>새 문항 파일'+(groups.length?' · '+groups.length+'묶음':' 가져오기')+'</summary>'+
    '<p class="loop-note">유스터디 약점 훈련용 JSON을 이 기기에 보관해요. 새 문제 요청서에는 과목·유형·문항 수만 들어가요.</p>'+
    '<div class="row"><button data-drill-import>문항 파일 추가</button>'+
    (request?'<button data-drill-request>새 문제 요청서 저장</button>':'')+'</div>'+
    '<p class="loop-note" data-drill-message aria-live="polite"></p>'+
    groups.map((g,i)=>'<div class="training-file"><span>'+esc(g.subject+' · '+g.title)+' · '+g.count+'문항</span>'+
      '<button data-drill-index="'+i+'">'+(g.active?'사용 중지':'다시 사용')+'</button></div>').join('')+
    (groups.length?'<p class="loop-note">사용을 중지해도 이미 만든 문제지와 성적은 유지돼요.</p>':'')+'</details>';
  host.firstElementChild.open=!request;
  const status=host.querySelector('[data-drill-message]');
  host.onclick=guard(async e=>{
    const button=e.target.closest('button');if(!button||button.disabled||signal.aborted)return;
    button.disabled=true;
    try{
      if(button.hasAttribute('data-drill-request')){
        const {name,text}=request();
        download(new Blob([text],{type:'text/plain;charset=utf-8'}),name);
        status.textContent='요청서를 저장했어요. 필요할 때 대화에 첨부해 새 문제 파일을 받아 주세요.';return;
      }
      let notes,subjectName,store;
      if(button.hasAttribute('data-drill-import')){
        const [file]=await pick('.json,application/json');
        if(!file||signal.aborted)return;
        if(file.size>4500000)throw Error('4.5MB 이하의 훈련 파일을 선택하세요.');
        const items=await readDrillPack(await file.text());
        if(signal.aborted)return;
        subjectName=items[0].subjects[0];
        if(subject&&subjectName!==subject)throw Error('이 파일은 '+subjectName+' 자료예요. 상단 과목 선택을 바꿔 주세요.');
        const n=mergeDrills({studyNotes:[...s.studyNotes||[]]},items);
        if(!n){status.textContent='이미 보관한 문항이에요. 기존 풀이 기록을 유지했어요.';return}
        if(!confirm(subjectName+' · '+items[0].drill.title+'\n새 문항 '+n+'개를 약점 훈련에 추가할까요?\n파일의 유형, 네 선지와 해설 형식을 확인했어요. 정답의 정확성은 출제 자료를 따릅니다.'))return;
        store=archive=>{const count=mergeDrills(archive,items);return '훈련용 새 문항 '+count+'개를 추가했어요.'};
      }else{
        const batch=groups[+button.dataset.drillIndex];if(!batch)return;
        subjectName=batch.subject;
        store=archive=>{toggleDrill(archive,batch.id,!batch.active);return batch.active?'문항 묶음 사용을 중지했어요.':'문항 묶음을 다시 사용해요.'};
      }
      let message;
      await change(archive=>{signal.throwIfAborted();message=store(archive);notes=archive.studyNotes});
      if(signal.aborted)return;
      s.studyNotes=notes;onChange(subjectName);notice(message);
    }catch(error){if(!signal.aborted)status.textContent=error.message||'훈련 자료를 확인하세요.'}
    finally{button.disabled=false}
  });
}
