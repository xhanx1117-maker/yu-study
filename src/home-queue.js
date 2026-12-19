import {change,state} from './db.js';
import {esc,guard} from './ui.js';
import {studyDay} from './study-events.js';
import {gradingQueue,changeQueueVisibility,useOriginal} from './grading-queue.js';
import {homeSources} from './home-recent.js';

export function mountQueue(host,s,docs,{open,refresh,changed}){
  let records,expanded=false,busy=false,undo=[],undoTimer;
  function render(archive,selecting=false){
    // Keep the versioned removal marker for backups and undo. Never render removed rows.
    const queue=gradingQueue(archive,archive===s?docs:homeSources(archive).docs);
    records=queue.filter(r=>!r.hidden);
    if(undo.length){
      const removed=new Set(queue.filter(r=>r.hidden).map(r=>r.version));
      undo=undo.filter(r=>removed.has(r.version));
    }
    host.hidden=!records.length&&!undo.length;
    host.classList.toggle('queue-quiet',!records.length);
    const row=(r,i)=>{
      const verb=r.partial?'이어서 채점':r.newRound?'새 회차 채점':'채점하기';
      const label=r.kind==='original'?'원본':r.daily?'복습지':'문제지';
      const info='<span><strong>'+esc(r.title)+'</strong><small>'+
        label+' · '+r.count+'문항 · '+esc(studyDay(r.at))+'</small></span>';
      if(selecting)return '<label class="queue-row"><input type="checkbox" data-queue-pick="'+i+'">'+info+'</label>';
      return '<div class="queue-row"><button data-queue-open="'+i+'">'+info+'<b>'+verb+'</b></button>'+
        '<button type="button" data-queue-remove="'+i+'" aria-label="'+esc(r.title)+' 채점 목록에서 삭제">삭제</button></div>';
    };
    const actions=selecting?
      '<button type="button" data-queue-all>전체 선택</button>'+
      '<button type="button" data-queue-delete disabled aria-live="polite">선택 삭제 (0)</button>'+
      '<button type="button" data-queue-select>취소</button>':
      (records.length>2?'<button data-queue-more aria-expanded="'+expanded+'">'+(expanded?'접기':'전체 보기')+'</button>':'')+
      '<button type="button" data-queue-select>선택</button>'+
      '<button type="button" data-queue-clear aria-label="채점할 문제지 목록 전체 삭제" title="원본과 채점 기록은 유지하고 목록만 비워요">전체 삭제</button>';
    host.innerHTML=(records.length?'<div class="queue-top"><h2>채점할 문제지 <span>'+records.length+'</span></h2>'+
      '<div class="queue-actions">'+actions+'</div></div>'+
      (selecting?'<p class="queue-hint">목록에서만 삭제돼요. 원본과 채점 기록은 남아요.</p>':'')+
      records.slice(0,selecting||expanded?undefined:2).map(row).join(''):'')+
      (!selecting&&undo.length?'<div class="queue-undo"><span role="status">목록에서만 '+undo.length+'개 지웠어요</span>'+
        '<button type="button" data-queue-undo>실행 취소</button></div>':'');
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
  }
  host.onclick=guard(async e=>{
    const b=e.target.closest('[data-queue-open],[data-queue-remove],[data-queue-clear],[data-queue-delete],[data-queue-undo]');
    if(!b||b.disabled||busy)return;
    const r=records[Number(b.dataset.queueOpen??b.dataset.queueRemove)];
    busy=true;b.disabled=true;
    try{
      if(!b.hasAttribute('data-queue-open')){
        const selected=b.hasAttribute('data-queue-delete');
        const revert=b.hasAttribute('data-queue-undo');
        const targets=selected?Array.from(host.querySelectorAll('[data-queue-pick]:checked'),p=>records[p.dataset.queuePick]):
          b.hasAttribute('data-queue-clear')?records:revert?undo:[r];
        if(!targets.length)return;
        let edited;
        await change(current=>{
          edited=changeQueueVisibility(current,homeSources(current).docs,targets,!revert);
        });
        clearTimeout(undoTimer);
        undo=revert?[]:edited;
        if(!b.hasAttribute('data-queue-remove'))expanded=false;
        const next=await state();
        if(host.isConnected){
          render(next);changed(next);
          host.querySelector(revert?'[data-queue-open]':'[data-queue-undo]')?.focus({preventScroll:true});
          if(undo.length)undoTimer=setTimeout(()=>{
            undo=[];
            if(!host.isConnected)return;
            host.querySelector('.queue-undo')?.remove();
            host.hidden=!records.length;
          },10000);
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
