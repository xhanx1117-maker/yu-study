import {paperBoard} from './ipad-host.js';
import {withStatus} from './workbook-ui.js';
import {$,esc,guard,modal} from './ui.js';
import {icon} from './interface.js';
import {reviewSelection} from './daily-plan.js';
import {currentProfile} from './project-context.js';
import {subjectPicker,updateTotal} from './subject-picker.js';
import {paperDisplayTitle} from './library-labels.js';
import {describe} from './daily-ui.js';

let lastChoice;
export function choose(plan,hooks){
  const scopes=[['due','오늘',plan.due],['flags','△ 정답',plan.flags],['final','시험 직전',plan.final],['all','전체',plan.all]];
  const titles={due:'오늘의 복습',flags:'헷갈린 정답',final:'시험 직전 복습',all:'전체 복습'};
  const help={due:'오늘까지 복습할 오답과 △ 정답을 모아요.',flags:'최근 채점에서 맞혔지만 헷갈린 문항이에요.',
    final:'다시 맞히지 못한 반복 오답과 남은 △를 모았어요.',all:'복습일이 오지 않은 오답과 △도 포함해요.'};
  let scope=scopes.find(([, ,rows])=>rows.length)?.[0]||'all',selected=[];
  const restore=hooks.restore&&lastChoice;lastChoice=null;
  if(restore&&scopes.some(([key,,rows])=>key===restore.scope&&rows.length))scope=restore.scope;
  const panel=modal('<div class="daily-panel"><h2 tabindex="-1" autofocus>복습지 만들기</h2><div class="daily-tabs" role="group" aria-label="복습 범위">'+
    scopes.map(([key,label,rows])=>'<button data-scope="'+key+'" '+(rows.length?'':'disabled')+'>'+label+'</button>').join('')+
    '</div><p id="daily-help"></p><div id="daily-sub"></div>'+
    '<div class="daily-select"><label>한 회 분량<select id="daily-limit">'+[5,10,20,25,30,50,0].map(n=>'<option value="'+n+'" '+(n===10?'selected':'')+'>'+(n?n+'문항':'전체')+'</option>').join('')+'</select></label>'+
    '<div class="daily-breakdown"><b id="daily-total"></b><small id="daily-distribution"></small></div></div>'+
    '<label class="tick" hidden><input type="checkbox" id="daily-batch"><span></span></label>'+
    '<label class="tick" hidden><input type="checkbox" id="daily-held"><span></span></label>'+
    (paperBoard?'<div class="daily-actions"><button class="primary" id="daily-pencil">'+icon('marker',17)+'<span>필기 풀이</span></button>'+
      '<button id="daily-print">'+icon('print',16)+'<span></span></button></div>':'<button class="primary" id="daily-print">'+icon('print',17)+'<span></span></button>')+
    '<p role="status" id="daily-status"></p><div id="daily-items"></div></div>',{swipeClose:true,opener:'daily-open'});
  const limit=$('#daily-limit',panel),print=$('#daily-print',panel),list=$('#daily-items',panel),status=$('#daily-status',panel);
  const batch=$('#daily-batch',panel),held=$('#daily-held',panel),write=$('#daily-pencil',panel);
  const subject=r=>r.doc.subject||'미분류';
  const names=[...new Set([...currentProfile().subjects,...plan.all.map(subject)])];
  let want=restore?.subjects||names,show=50,size=0;
  const picker=subjectPicker($('#daily-sub',panel),{subjects:names,selected:want,label:'복습 과목',shortcut:'전 과목',
    onChange:next=>{want=next;draw()}});
  if(restore){limit.value=restore.limit;batch.checked=restore.batch;held.checked=restore.held}
  function toggle(input,label,visible){
    input.parentElement.hidden=!visible;
    input.nextElementSibling.textContent=label;
  }
  function draw(reset=false){
    const rows=scopes.find(([key])=>key===scope)[2];
    if(reset){
      const available=[...new Set(rows.map(subject))];
      picker.configure({subjects:names,available,selected:want,shortcut:'전 과목'});
    }
    const subjects=picker.get(),per=Number(limit.value);
    const preview=reviewSelection(rows,{subjects,held:plan.held,limit:per});
    toggle(held,'채점 대기 중인 '+preview.held+'문항도 포함',preview.held>0);
    const free=preview.matching-(held.checked?0:preview.held);
    const split=per>0&&free>per;
    toggle(batch,'남은 문항까지 '+(split?Math.ceil(free/per):1)+'회분을 PDF 하나로 묶기',split);
    const result=reviewSelection(rows,{subjects,held:held.checked?undefined:plan.held,limit:per,batch:batch.checked&&split});
    const {rounds,remaining}=result;
    selected=result.items;size=rounds.length>1?per:0;show=50;
    for(const b of panel.querySelectorAll('[data-scope]'))b.setAttribute('aria-pressed',String(b.dataset.scope===scope));
    $('#daily-help',panel).textContent=help[scope];
    const counts=new Map();
    for(const r of selected)counts.set(subject(r),(counts.get(subject(r))||0)+1);
    updateTotal($('#daily-total',panel),'총 '+selected.length+'문항');
    $('#daily-distribution',panel).textContent=subjects.filter(s=>counts.has(s)).map(s=>s+' '+counts.get(s)).join(' · ');
    print.disabled=!selected.length;
    if(write){
      write.disabled=!selected.length;
      write.querySelector('span').textContent=size?'1회 필기 풀이':selected.length>300?'100문항 필기 풀이':'필기 풀이';
    }
    print.querySelector('span').textContent=write?(size?'PDF · '+rounds.length+'회분':'A4 PDF 만들기'):size?'A4 한 번에 만들기 · '+rounds.length+'회분':'A4 복습지 만들기 · '+selected.length+'문항';
    const detail=size?(rounds.length<=6?rounds.map(r=>r.length).join(' + ')+'문항':per+'문항씩 · 마지막 '+rounds.at(-1).length+'문항')+' · 회차별 채점':describe(selected);
    status.textContent=!subjects.length?(want.length?'이 범위에는 선택한 과목의 문항이 없어요. 다른 과목을 골라 주세요.':'복습할 과목을 선택하세요.'):
      !selected.length?'선택한 문항은 모두 채점을 기다리고 있어요.':
      [detail,remaining?'다음 '+remaining+'문항 남음':''].filter(Boolean).join('  /  ');
    renderItems();
  }
  function renderItems(){
    list.innerHTML=selected.slice(0,show).map(({doc,number,kind,count},i)=>
      (size&&i%size===0?'<h3>제'+(i/size+1)+'회 · '+Math.min(size,selected.length-i)+'문항</h3>':'')+
      '<button data-daily-row="'+i+'"><span>'+esc(paperDisplayTitle(doc))+
      ' <b>'+number+'번</b></span><small '+(kind==='uncertain'?'class="daily-flag"':'')+'>'+(kind==='uncertain'?'△ 정답':'오답 '+count+'회')+'</small></button>').join('')+
      (selected.length>show?'<button data-show-more>다음 '+Math.min(50,selected.length-show)+'문항 보기</button>':'');
  }
  for(const b of panel.querySelectorAll('[data-scope]'))b.onclick=()=>{scope=b.dataset.scope;draw(true)};
  limit.onchange=batch.onchange=held.onchange=()=>draw();draw(true);
  list.onclick=guard(e=>{
    if(e.target.closest('[data-show-more]')){show+=50;renderItems();return}
    const b=e.target.closest('[data-daily-row]');if(!b)return;
    const item=selected[+b.dataset.dailyRow];
    lastChoice={scope,limit:limit.value,subjects:want,batch:batch.checked,held:held.checked};
    $('#modal').close();return hooks.open(item.doc.id,null,item.number);
  });
  if(write)write.onclick=guard(()=>withStatus(write,async life=>{
    const wrap=$('.daily-panel',panel),dialog=$('#modal');
    const active=()=>life.valid()&&dialog.open&&panel.isConnected;
    const round=selected.slice(0,size||(selected.length>300?100:selected.length));
    const title=titles[scope]+(size?' · 제1회':'');
    wrap.inert=true;
    try{
      const {writeDaily}=await import('./daily-print.js');
      if(active())await writeDaily(round,{...life,valid:active,title,hooks,includeHeld:held.checked});
    }finally{wrap.inert=false}
  }));
  print.onclick=guard(async()=>{
    const task=new AbortController(),abort=()=>task.abort();
    const dialog=$('#modal');
    hooks.signal.addEventListener('abort',abort,{once:true});
    dialog.addEventListener('close',abort,{once:true});
    const wrap=$('.daily-panel',panel);
    wrap.inert=true;status.textContent='원본과 인쇄 영역을 확인하고 있어요…';
    try{
      const {openDailyPrint}=await import('./daily-print.js');
      if(!panel.isConnected||!dialog.open||task.signal.aborted)return;
      await openDailyPrint(selected,{...hooks,title:titles[scope],batchSize:size,includeHeld:held.checked,signal:task.signal,
        progress:t=>{if(panel.isConnected)status.textContent=t}});
    }finally{
      dialog.removeEventListener('close',abort);hooks.signal.removeEventListener('abort',abort);
      wrap.inert=false;if(panel.isConnected)draw(false);
    }
  });
}
