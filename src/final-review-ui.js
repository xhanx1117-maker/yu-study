import {studyDay} from './study-events.js';
import {finalItems,finalLevels,finalWindows,finalSelection,upcoming} from './final-review.js';
import {formats,makeSummary} from './final-review-pdf.js';
import {bindPdfPrint} from './pdf-print-actions.js';
import {esc,guard} from './ui.js';

export function show(body,{index,s,hooks,subject,signal}){
  const today=studyDay(new Date()),goal=upcoming(s.targetExam,today);
  const all=finalItems(s,index,subject,today);
  if(!all.length){body.innerHTML='<p class="loop-note">이 과목에 정리할 오답이나 아직 해소되지 않은 △가 없어요.</p>';return}
  const goalText=goal.next?goal.next.name+' · '+(goal.days?'D−'+goal.days:'시험 당일')+' · ':'';
  body.innerHTML='<p class="loop-note">'+esc(goalText+(subject||'전체 과목'))+' · 위의 조회 기간과 관계없이 오늘까지 누적한 오답과 △를 추려요.</p>'+
    '<div class="loop-controls"><label>복습 시점<select data-final-window>'+
    [30,14,7,1].map(n=>'<option '+(goal.window===n?'selected ':'')+'value="'+n+'">'+(n===1?'전날':n+'일 전')+' · 최대 '+finalWindows[n]+'문항</option>').join('')+
    '</select></label><label>압축 노트 용지<select data-final-format>'+
    Object.entries(formats).map(([k,f])=>'<option value="'+k+'">'+f.label+'</option>').join('')+'</select></label></div>'+
    '<div class="final-checks">'+finalLevels.map((level,i)=>'<label><input type="checkbox" checked data-final-level="'+i+'">'+level+' '+all.filter(q=>q.level===level).length+'</label>').join('')+
    '<label><input type="checkbox" data-final-notes>내 메모 우선</label></div>'+
    '<p class="loop-note">최우선은 반복 오답과 재풀이 실패, 중요는 아직 다시 맞히지 못한 오답, 주의는 △, 유지는 다시 맞혔거나 숙지한 문항이에요. 같은 순위에선 과목을 번갈아 담아요.</p>'+
    '<div class="final-count"></div><p class="loop-note" data-final-info></p>'+
    '<div class="row"><button class="primary" data-final-build>압축 PDF 만들기</button><button data-final-print>원문으로 다시 풀기</button></div>'+
    '<div class="row" data-final-file hidden><button class="primary" data-final-share></button><button data-final-save>PDF 저장</button></div>'+
    '<p class="loop-note" role="status"></p><details class="pace-list"><summary>선정 문항과 복습 단서</summary><div class="final-list"></div></details>';
  const el=q=>body.querySelector(q);
  const build=el('[data-final-build]'),original=el('[data-final-print]'),status=el('[role=status]'),file=el('[data-final-file]');
  const save=el('[data-final-save]'),share=el('[data-final-share]');
  let selected,opts,task,actions;
  function render(){
    task?.abort();task=new AbortController();
    const window=Number(el('[data-final-window]').value),format=el('[data-final-format]').value;
    const notes=el('[data-final-notes]').checked,levels=Array.from(body.querySelectorAll('[data-final-level]:checked'),b=>finalLevels[+b.dataset.finalLevel]);
    opts={format,window,notes,today,subject,signal:task.signal};
    selected=finalSelection(all,window,levels);
    file.hidden=true;share.onclick=save.onclick=null;status.textContent='';
    build.disabled=original.disabled=!selected.length;
    el('.final-count').textContent=selected.length+'문항 · 압축 노트 '+Math.ceil(selected.length/formats[format].per)+'쪽';
    el('[data-final-info]').textContent=(format==='ruled'?'줄과 머리말 칸이 인쇄된 182 × 257 mm 용지에 정방향으로 인쇄해요. 배율은 100%로 맞추세요. 기기별 급지 보정은 없어요. ':'')+
      (notes?'메모는 첫 한 줄 분량만 담아요. 메모에 적은 정답도 보일 수 있어요.':'원문과 정답을 가리고 유형·문항 번호와 복습 단서만 담아요.');
    el('.final-list').innerHTML=selected.map((q,i)=>'<button data-final-show="'+i+'" '+(!q.doc.hash?'disabled':'')+'><span><b>'+
      esc(q.subject+' · '+q.topic)+'</b><small>'+esc(q.title+' · '+q.number+'번')+'</small><small>'+esc(notes&&q.note||q.cue)+'</small></span>'+
      '<span>'+q.level+'<small>'+esc(q.stage)+'</small></span></button>').join('');
  }
  body.onchange=render;
  el('.final-list').onclick=guard(e=>{
    const b=e.target.closest('[data-final-show]');if(!b)return;
    const q=selected[+b.dataset.finalShow];return hooks.openReader(q.doc.id,null,q.number);
  });
  signal.addEventListener('abort',()=>{task?.abort();body.onchange=null},{once:true});
  build.onclick=guard(async()=>{
    actions?.cancel();
    const job=task.signal;build.disabled=true;file.hidden=true;status.textContent='압축 PDF를 만들고 있어요.';
    try{
      const pdf=await makeSummary(selected,opts);
      if(job.aborted)return;
      actions=bindPdfPrint(pdf,share,status,async()=>{},{signal:job});
      share.onclick=guard(actions.start);save.onclick=guard(actions.savePdf);
      share.disabled=false;save.hidden=!actions.shareable;file.hidden=false;
    }catch(e){if(!job.aborted)status.textContent=e.message}finally{if(!job.aborted)build.disabled=false}
  });
  original.onclick=guard(async()=>{
    const job=task.signal;original.disabled=true;
    try{
      const {openDailyPrint}=await import('./daily-print.js');
      await openDailyPrint(selected,{title:'시험 직전 복습',open:hooks.openReader,refresh:hooks.refresh,
        signal:job,progress:text=>{if(!job.aborted)status.textContent=text}});
    }catch(e){if(!job.aborted)status.textContent=e.message}finally{if(!job.aborted)original.disabled=false}
  });
  render();
}
