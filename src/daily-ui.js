import {$,esc,guard,modal} from './ui.js';
import {icon} from './interface.js';
import {dailyPlan,shortSet} from './daily-plan.js';
import {paperDrafts} from './grade-drafts.js';
import {materialKind} from './materials.js';
import {pdfPicker} from './import-pdf.js';
import {paperDisplayTitle} from './library-labels.js';

export function mountDaily(host,s,docs,today,{open,refresh,go,recent}){
  const life=new AbortController(),signal=life.signal;
  // Only the last visible paper is eligible. Older or hidden rounds stay in history.
  const paper=recent?.doc;
  const eligible=paper?.hash&&materialKind(paper)==='문제지';
  const draft=eligible&&paperDrafts.latest(paper,s.sessions);
  const current=draft||eligible&&paper.session&&
    s.sessions.find(a=>a.id===paper.session&&a.doc===paper.id&&a.kind!=='worksheet');
  const partial=current?.grading;
  const resume=current&&(draft||
    partial&&!partial.confirmed&&(partial.wrong.length||Object.keys(partial.details||{}).length));
  let plan,pending;
  function render(){
    const count=Math.min(10,plan.due.length);
    const size=pending?.refs.length;
    const title=pending?'복습지 채점하기':resume?'채점 이어서 하기':count?'오늘의 복습 '+count+'문항':
      recent?'이어서 보기':docs.length?'다음 시험지 고르기':'시험지 가져오기';
    const hint=pending?size+'문항 · '+pending.title:resume?(draft?'저장 전 · ':'')+paperDisplayTitle(paper):
      count?describe(shortSet(plan.due)):recent?paperDisplayTitle(recent.doc):
      docs.length?'내 기록에 맞춰 추천받기':'PDF 또는 ZIP 파일 선택';
    const extra=(pending||resume||!count)&&plan.all.length;
    const content='<span class="daily-icon">'+icon(pending||resume?'review':count?'print':recent?'book':'layers',24)+'</span>'+
      '<span><strong>'+esc(title)+'</strong><small>'+esc(hint)+'</small></span>'+icon('arrow',19);
    if(!docs.length&&!pending){
      // Keep the native picker mounted across midnight so its change handler survives.
      if(!host.querySelector('#import'))host.innerHTML=pdfPicker(content);
      return;
    }
    host.innerHTML='<button id="'+(count&&!pending&&!resume?'daily-open':'daily-primary')+'" class="daily-main">'+
      content+'</button>'+
      (extra?'<button class="daily-extra" id="daily-open">'+(count?'오늘의 복습 '+count+'문항':plan.flags.length?'△ '+plan.flags.length+'문항 다시 보기':'복습지 만들기')+'</button>':'');
    const button=$('#daily-primary',host);
    if(button)button.onclick=guard(async()=>{
      if(pending){
        const {openSheet}=await import('./worksheet-ui.js');
        if(!signal.aborted)return openSheet(pending.id,refresh,undefined,()=>!signal.aborted);
      }else if(resume)return open(paper.id,paper.id,undefined,undefined,current.id);
      else if(recent)return open(recent.id,recent.anchor);
      else return go('다음 시험지 추천');
    });
    const pick=$('#daily-open',host);
    if(pick)pick.onclick=e=>choose(plan,{open,refresh,signal,restore:!e.isTrusted,onStored:(id)=>{
      if(signal.aborted)return;
      // The print dialog saves the worksheet after this view was mounted.
      import('./db.js').then(m=>m.state()).then(archive=>{
        if(signal.aborted)return;
        const saved=archive.worksheets?.find(w=>w.id===id);
        if(saved&&!saved.attempts.at(-1)?.confirmed){pending=saved;render()}
      }).catch(()=>{if(!signal.aborted)refresh()});
    }});
  }
  function update(day){
    plan=dailyPlan(s,docs,day);
    pending=pending||plan.pending;
    render();
  }
  update(today);
  return {update,stop:()=>life.abort()};
}

function describe(rows){
  const n=rows.filter(x=>x.kind==='uncertain').length;
  return [rows.length>n?'오답 '+(rows.length-n):'',n?'△ 헷갈린 정답 '+n:''].filter(Boolean).join(' · ');
}
let lastChoice;
function choose(plan,hooks){
  const scopes=[['due','오늘',plan.due],['flags','△ 정답',plan.flags],['final','시험 직전',plan.final],['all','전체',plan.all]];
  const titles={due:'오늘의 복습',flags:'헷갈린 정답',final:'시험 직전 복습',all:'전체 복습'};
  const help={due:'복습일이 된 오답과 △를 과목별로 섞어요.',flags:'최근 채점에서 맞혔지만 헷갈린 문항이에요.',
    final:'다시 맞히지 못한 반복 오답과 남은 △를 모았어요.',all:'복습일이 오지 않은 오답과 △도 포함해요.'};
  let scope=scopes.find(([, ,rows])=>rows.length)?.[0]||'all',selected=[];
  const restore=hooks.restore&&lastChoice;lastChoice=null;
  if(restore&&scopes.some(([key,,rows])=>key===restore.scope&&rows.length))scope=restore.scope;
  const panel=modal('<div class="daily-panel"><h2>복습지 만들기</h2><div class="daily-tabs" role="group" aria-label="복습 범위">'+
    scopes.map(([key,label,rows])=>'<button data-scope="'+key+'" '+(rows.length?'':'disabled')+'>'+label+'</button>').join('')+
    '</div><p id="daily-help"></p><div class="daily-select"><label>과목<select id="daily-sub"><option value="">전체 과목</option></select></label>'+
    '<label>문항 수<select id="daily-limit">'+[5,10,20,25].map(n=>'<option value="'+n+'" '+(n===10?'selected':'')+'>'+n+'문항</option>').join('')+'</select></label></div>'+
    '<button class="primary" id="daily-print">'+icon('print',17)+'<span></span></button>'+
    '<p role="status" id="daily-status"></p><div id="daily-items"></div></div>',{swipeClose:true,opener:'daily-open'});
  const sub=$('#daily-sub',panel),limit=$('#daily-limit',panel),print=$('#daily-print',panel),list=$('#daily-items',panel),status=$('#daily-status',panel);
  function draw(reset){
    const rows=scopes.find(([key])=>key===scope)[2];
    if(reset){
      const keep=sub.value;
      sub.length=1;
      for(const name of new Set(rows.map(r=>r.doc.subject).filter(Boolean)))sub.add(new Option(name,name));
      if([...sub.options].some(o=>o.value===keep))sub.value=keep;
    }
    const matching=rows.filter(r=>!sub.value||r.doc.subject===sub.value);
    selected=shortSet(matching,Number(limit.value));
    for(const b of panel.querySelectorAll('[data-scope]'))b.setAttribute('aria-pressed',String(b.dataset.scope===scope));
    $('#daily-help',panel).textContent=help[scope];
    print.disabled=!selected.length;print.querySelector('span').textContent='A4 복습지 만들기 · '+selected.length+'문항';
    status.textContent=matching.length+'문항 중 '+selected.length+'문항'+(selected.length?'  /  '+describe(selected):'');
    list.innerHTML=selected.map(({doc,number,kind,count},i)=>'<button data-daily-row="'+i+'"><span>'+esc(paperDisplayTitle(doc))+
      ' <b>'+number+'번</b></span><small '+(kind==='uncertain'?'class="daily-flag"':'')+'>'+(kind==='uncertain'?'△ 정답':'오답 '+count+'회')+'</small></button>').join('');
  }
  for(const b of panel.querySelectorAll('[data-scope]'))b.onclick=()=>{scope=b.dataset.scope;draw(true)};
  sub.onchange=limit.onchange=()=>draw(false);draw(true);
  if(restore){
    limit.value=restore.limit;
    if([...sub.options].some(o=>o.value===restore.subject))sub.value=restore.subject;
    draw(false);
  }
  list.onclick=guard(e=>{
    const b=e.target.closest('[data-daily-row]');if(!b)return;
    const item=selected[+b.dataset.dailyRow];
    lastChoice={scope,limit:limit.value,subject:sub.value};
    $('#modal').close();return hooks.open(item.doc.id,null,item.number);
  });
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
      await openDailyPrint(selected,{...hooks,title:titles[scope],signal:task.signal,
        progress:t=>{if(panel.isConnected)status.textContent=t}});
    }finally{
      dialog.removeEventListener('close',abort);hooks.signal.removeEventListener('abort',abort);
      wrap.inert=false;if(panel.isConnected)draw(false);
    }
  });
}
