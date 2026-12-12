import {change,state} from './db.js';
import {esc,guard} from './ui.js';
import {studyDay} from './study-events.js';
import {gradingQueue,setQueueHidden,useOriginal} from './grading-queue.js';

export function mountQueue(host,s,docs,{open,refresh,changed}){
  let records,expanded=false,restoring=false;
  function render(archive){
    records=gradingQueue(archive,docs);
    const active=[],hidden=[];
    for(const [i,row] of records.entries())(row.hidden?hidden:active).push(i);
    const row=i=>{
      const r=records[i],verb=r.partial?'이어서 채점':r.newRound?'새 회차 채점':'채점하기';
      const label=r.kind==='original'?'원본':r.daily?'복습지':'문제지';
      return '<div class="queue-row"><button data-queue-open="'+i+'"><span><strong>'+esc(r.title)+'</strong><small>'+
        label+' · '+r.count+'문항 · '+esc(studyDay(r.at))+'</small></span><b>'+verb+'</b></button>'+
        '<button data-queue-hide="'+i+'" aria-label="'+esc(r.title)+(r.hidden?' 채점 대기 복원':' 채점 대기에서 숨기기')+'">'+(r.hidden?'복원':'숨기기')+'</button></div>';
    };
    host.hidden=!records.length;
    host.innerHTML=(active.length?'<div class="queue-top"><h2>채점할 문제지 <span>'+active.length+'</span></h2>'+
      (active.length>2?'<button data-queue-more aria-expanded="'+expanded+'">'+(expanded?'접기':'전체 보기')+'</button>':'')+'</div>'+
      active.slice(0,expanded?undefined:2).map(row).join(''):'')+
      (hidden.length?'<details '+(restoring?'open':'')+'><summary>숨긴 문제지 '+hidden.length+'개</summary>'+
        '<p class="sub">숨겨도 기록은 남아요. 숨긴 복습지의 문항은 다시 뽑을 수 있어요.</p>'+hidden.map(row).join('')+'</details>':'');
    const more=host.querySelector('[data-queue-more]');
    if(more)more.onclick=()=>{expanded=!expanded;render(archive);host.querySelector('[data-queue-more]')?.focus({preventScroll:true})};
    const fold=host.querySelector('details');
    if(fold)fold.ontoggle=()=>{if(fold.isConnected)restoring=fold.open};
  }
  host.onclick=guard(async e=>{
    const b=e.target.closest('[data-queue-open],[data-queue-hide]');if(!b||b.disabled)return;
    const r=records[Number(b.dataset.queueOpen??b.dataset.queueHide)];
    b.disabled=true;
    try{
      if(b.hasAttribute('data-queue-hide')){
        await change(current=>{
          const item=(r.kind==='sheet'?current.worksheets:current.outputLog)?.find(item=>item.id===r.id);
          if(!item||item.queue?.revision!==r.version)throw Error('다른 창에서 대기 목록이 바뀌었어요. 홈을 다시 여세요.');
          setQueueHidden(item,!r.hidden);
        });
        const next=await state();if(host.isConnected){render(next);changed(next)}
      }else if(r.kind==='original'){
        if(r.newRound)await change(current=>{useOriginal(current,r)});
        if(host.isConnected)return open(r.doc,r.doc,undefined,undefined,r.attempt);
      }else{
        const {openSheet}=await import('./worksheet-ui.js');
        if(host.isConnected)await openSheet(r.id,refresh,undefined,()=>host.isConnected);
      }
    }finally{b.disabled=false}
  });
  render(s);return render;
}
