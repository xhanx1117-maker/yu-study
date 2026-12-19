import {change,state} from './db.js';
import {esc,guard} from './ui.js';
import {studyDay} from './study-events.js';
import {gradingQueue,changeQueueVisibility,useOriginal} from './grading-queue.js';
import {homeSources} from './home-recent.js';

export function mountQueue(host,s,docs,{open,refresh,changed}){
  let records,expanded=false,restoring=false,busy=false,undo=[];
  function render(archive,selecting=false){
    records=gradingQueue(archive,archive===s?docs:homeSources(archive).docs);
    const active=[],hidden=[];
    for(const [i,row] of records.entries())(row.hidden?hidden:active).push(i);
    const row=i=>{
      const r=records[i],verb=r.partial?'이어서 채점':r.newRound?'새 회차 채점':'채점하기';
      const label=r.kind==='original'?'원본':r.daily?'복습지':'문제지';
      const info='<span><strong>'+esc(r.title)+'</strong><small>'+
        label+' · '+r.count+'문항 · '+esc(studyDay(r.at))+'</small></span>';
      if(selecting)return '<label class="queue-row"><input type="checkbox" data-queue-pick="'+i+'">'+info+'</label>';
      return '<div class="queue-row"><button data-queue-open="'+i+'">'+info+'<b>'+verb+'</b></button>'+
        '<button data-queue-hide="'+i+'" aria-label="'+esc(r.title)+(r.hidden?' 채점 대기 복원':' 채점 대기에서 숨기기')+'">'+(r.hidden?'복원':'숨기기')+'</button></div>';
    };
    const hiddenVersions=new Set(hidden.map(i=>records[i].version));
    undo=undo.filter(r=>hiddenVersions.has(r.version));
    host.hidden=!records.length;
    host.classList.toggle('queue-quiet',!active.length);
    host.classList.toggle('queue-folded',!active.length&&!undo.length);
    const actions=selecting?
      '<button type="button" data-queue-all>전체 선택</button>'+
      '<button type="button" data-queue-delete disabled aria-live="polite">선택 삭제 (0)</button>'+
      '<button type="button" data-queue-select>취소</button>':
      (active.length>2?'<button data-queue-more aria-expanded="'+expanded+'">'+(expanded?'접기':'전체 보기')+'</button>':'')+
      '<button type="button" data-queue-select>선택</button>'+
      '<button type="button" data-queue-clear aria-label="채점할 문제지 목록 전체 삭제" title="원본과 채점 기록은 유지하고 목록만 비워요">전체 삭제</button>';
    host.innerHTML=(active.length?'<div class="queue-top"><h2>채점할 문제지 <span>'+active.length+'</span></h2>'+
      '<div class="queue-actions">'+actions+'</div></div>'+
      (selecting?'<p class="queue-hint">목록에서만 삭제돼요. 원본과 채점 기록은 남아요.</p>':'')+
      active.slice(0,selecting||expanded?undefined:2).map(row).join(''):'')+
      (!selecting&&undo.length?'<div class="queue-undo"><span role="status">목록에서만 '+undo.length+'개 지웠어요</span>'+
        '<button type="button" data-queue-undo>실행 취소</button></div>':'')+
      (!selecting&&hidden.length?'<details '+(restoring?'open':'')+'><summary>숨긴 문제지 '+hidden.length+'개</summary>'+
        '<p class="sub">원본과 채점 기록은 그대로예요. 숨긴 복습지의 문항은 다시 뽑을 수 있어요.</p>'+
        '<div data-hidden-rows>'+(restoring?hidden.map(row).join(''):'')+'</div></details>':'');
    const more=host.querySelector('[data-queue-more]');
    if(more)more.onclick=()=>{expanded=!expanded;render(archive);host.querySelector('[data-queue-more]')?.focus({preventScroll:true})};
    const select=host.querySelector('[data-queue-select]');
    if(select)select.onclick=()=>{
      if(busy)return;
      render(archive,!selecting);
      host.querySelector(selecting?'[data-queue-select]':'[data-queue-pick]')?.focus({preventScroll:true});
    };
    if(selecting){
      const picks=host.querySelectorAll('[data-queue-pick]'),all=host.querySelector('[data-queue-all]');
      const remove=host.querySelector('[data-queue-delete]');
      function updateSelection(){
        const count=host.querySelectorAll('[data-queue-pick]:checked').length;
        all.textContent=count===picks.length?'전체 해제':'전체 선택';
        remove.disabled=!count||busy;
        remove.textContent='선택 삭제 ('+count+')';
      }
      for(const pick of picks)pick.onchange=updateSelection;
      all.onclick=()=>{
        if(busy)return;
        const checked=Boolean(host.querySelector('[data-queue-pick]:not(:checked)'));
        for(const pick of picks)pick.checked=checked;
        updateSelection();
      };
    }
    const fold=host.querySelector('details');
    if(fold)fold.ontoggle=()=>{
      if(!fold.isConnected)return;
      restoring=fold.open;
      const rows=fold.querySelector('[data-hidden-rows]');
      if(restoring&&!rows.firstChild)rows.innerHTML=hidden.map(row).join('');
    };
  }
  host.onclick=guard(async e=>{
    const b=e.target.closest('[data-queue-open],[data-queue-hide],[data-queue-clear],[data-queue-delete],[data-queue-undo]');
    if(!b||b.disabled||busy)return;
    const r=records[Number(b.dataset.queueOpen??b.dataset.queueHide)];
    busy=true;b.disabled=true;
    try{
      if(!b.hasAttribute('data-queue-open')){
        const selected=b.hasAttribute('data-queue-delete');
        const clear=selected||b.hasAttribute('data-queue-clear'),revert=b.hasAttribute('data-queue-undo');
        const targets=selected?Array.from(host.querySelectorAll('[data-queue-pick]:checked'),p=>records[p.dataset.queuePick]):
          clear?records.filter(row=>!row.hidden):revert?undo:[r];
        if(!targets.length)return;
        let edited;
        await change(current=>{
          edited=changeQueueVisibility(current,homeSources(current).docs,targets,!targets[0].hidden);
        });
        if(clear||revert){undo=clear?edited:[];restoring=false;expanded=false}
        const next=await state();
        if(host.isConnected){
          render(next);changed(next);
          if(clear||revert)host.querySelector(clear?'[data-queue-undo]':'[data-queue-open]')?.focus({preventScroll:true});
        }
      }else if(r.kind==='original'){
        if(r.newRound)await change(current=>{useOriginal(current,r)});
        if(host.isConnected)return open(r.doc,r.doc,undefined,undefined,r.attempt);
      }else{
        const {openSheet}=await import('./worksheet-ui.js');
        if(host.isConnected)await openSheet(r.id,refresh,undefined,()=>host.isConnected);
      }
    }finally{busy=false;b.disabled=false}
  });
  render(s);return render;
}
