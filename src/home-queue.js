import {icon} from './interface.js';
import {printQueue,clearQueueMark,stampPrints,queueReceipts,printKey,originalKey,setPrinted,editionHint} from './printed-state.js';
import {latestPractice} from './practice-versions.js';
import {change,state} from './db.js';
import {esc,guard} from './ui.js';
import {studyDay} from './study-events.js';
import {gradingQueue,changeQueueVisibility,useOriginal} from './grading-queue.js';
import {homeSources} from './home-recent.js';

export function mountQueue(host,s,docs,{open,refresh,changed}){
  let records,expanded=false,busy=false,undo=[],undoTimer;
  function render(archive,selecting=false){
    // Keep the versioned removal marker for backups and undo. Never render removed rows.
    const receipts=queueReceipts(archive);
    const queue=gradingQueue(archive,archive===s?docs:homeSources(archive).docs,receipts);
    records=printQueue(queue.filter(r=>!r.hidden),receipts);
    const sheets=new Map((archive.worksheets||[]).map(w=>[w.id,w]));
    const sources=new Map(archive.documents.map(d=>[d.id,d])),latest=latestPractice(archive.documents);
    if(undo.length){
      const removed=new Set(queue.filter(r=>r.hidden).map(r=>r.version));
      undo=undo.filter(r=>removed.has(r.version));
    }
    host.hidden=!records.length&&!undo.length;
    host.classList.toggle('queue-quiet',!records.length);
    const row=(r,i)=>{
      const verb=r.partial?'이어서 채점':r.newRound?'새 회차 채점':'채점하기';
      const label=r.kind==='original'?'원본':r.daily?'복습지':'문제지';
      const ids=r.doc?[r.doc]:new Set(sheets.get(r.id)?.refs.map(ref=>ref.doc));
      const edition=editionHint(archive.documents,Array.from(ids,id=>sources.get(id)),latest);
      const info='<span><strong>'+esc(r.title)+'</strong><small>'+
        (r.printed?'출력함':label)+' · '+r.count+'문항 · '+esc(studyDay(r.printed?.at||r.at))+(edition?' · '+esc(edition):'')+'</small></span>';
      if(selecting)return '<label class="queue-row"><input type="checkbox" data-queue-pick="'+i+'">'+info+'</label>';
      const mark=r.printed?'출력 표시 취소':'출력 완료 표시';
      return '<div class="queue-row"><button type="button" data-queue-print="'+i+'" aria-label="'+esc(r.title)+' '+mark+'" title="'+mark+
        '" aria-pressed="'+Boolean(r.printed)+'">'+(r.printed?icon('check',15):'<span>출력 표시</span>')+'</button>'+
        '<button data-queue-open="'+i+'">'+info+'<b>'+verb+'</b></button>'+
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
    const b=e.target.closest('[data-queue-print],[data-queue-open],[data-queue-remove],[data-queue-clear],[data-queue-delete],[data-queue-undo]');
    if(!b||b.disabled||busy)return;
    const r=records[Number(b.dataset.queuePrint??b.dataset.queueOpen??b.dataset.queueRemove)];
    busy=true;b.disabled=true;
    try{
      if(b.hasAttribute('data-queue-print')){
        const archive=await state();
        if(!host.isConnected)return;
        const receipts=queueReceipts(archive);
        const rows=printQueue(gradingQueue(archive,homeSources(archive).docs,receipts),receipts);
        const live=rows.find(q=>!q.hidden&&q.kind===r.kind&&q.id===r.id&&q.attempt===r.attempt);
        if(!live||live.printed?.id!==r.printed?.id)return render(archive);
        const key=r.doc?originalKey(archive.documents.find(d=>d.id===r.doc)):printKey(archive.worksheets.find(w=>w.id===r.id));
        if(r.printed)clearQueueMark(r.printed);
        else{
          // Only a single-sheet export can receive the mark of a single queue row.
          const target=r.doc?{key,doc:r.doc,attempt:r.attempt,output:r.id}:{key,sheet:r.id};
          if(!r.doc){
            const last=archive.worksheets.find(w=>w.id===r.id).attempts.findLast(a=>a.confirmed);
            target.output=archive.outputLog?.findLast(e=>e.type==='문제지'&&e.sheetIds?.length===1&&e.sheetIds[0]===r.id&&
              (!last||e.at>(last.confirmedAt||last.updated)))?.id;
          }
          setPrinted(stampPrints(archive,[target]));
        }
        render(archive);
        return;
      }
      if(!b.hasAttribute('data-queue-open')){
        const selected=b.hasAttribute('data-queue-delete');
        const revert=b.hasAttribute('data-queue-undo');
        const targets=selected?Array.from(host.querySelectorAll('[data-queue-pick]:checked'),p=>records[p.dataset.queuePick]):
          b.hasAttribute('data-queue-clear')?records:revert?undo:[r];
        if(!targets.length)return;
        let edited;
        await change(current=>{
          edited=changeQueueVisibility(current,homeSources(current).docs,targets,!revert,queueReceipts(current));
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
        if(host.isConnected)await openSheet(r.id,refresh,r.newRound?'new':undefined,()=>host.isConnected);
      }
    }finally{busy=false;b.disabled=false}
  });
  render(s);return render;
}
