import {paperBoard} from './ipad-host.js';
import {$,esc,guard} from './ui.js';
import {icon} from './interface.js';
import {dailyPlan,shortSet} from './daily-plan.js';
import {paperDrafts} from './grade-drafts.js';
import {materialKind} from './materials.js';
import {pdfPicker} from './import-pdf.js';
import {paperDisplayTitle} from './library-labels.js';

export function mountDaily(host,s,docs,today,{open,refresh,go,recent,queue}){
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
  let plan,pending,archive=s,day=today;
  function render(){
    const due=plan.due.filter(r=>!plan.held.has(r.id));
    const count=Math.min(10,due.length);
    const size=pending?.refs.length;
    const writing=paperBoard&&pending?.attempts.at(-1)?.board;
    // Use the printable set here when "다음 시험지 추천" is already in Home actions.
    const printFirst=!pending&&!resume&&!recent&&!count&&!plan.due.length&&docs.length&&plan.all.length;
    const title=writing?'복습 이어 풀기':pending?'복습지 채점하기':resume?'채점 이어서 하기':count?'오늘의 복습 '+count+'문항':
      printFirst?(plan.flags.length?'△ 헷갈린 정답 다시 풀기':'복습지 만들기'):recent?'이어서 보기':docs.length?'다음 시험지 고르기':'시험지 가져오기';
    const review=count&&!pending&&!resume?shortSet(due):[];
    const hint=pending?size+'문항 · '+pending.title:resume?(draft?'저장 전 · ':'')+paperDisplayTitle(paper):
      printFirst?(plan.flags.length?plan.flags.length+'문항 중 선택':'오답·△ 선택 인쇄'):
      recent?paperDisplayTitle(recent.doc):
      docs.length?'학습 기록 기반 추천':'PDF 또는 ZIP';
    const extra=!printFirst&&(pending||resume||!count)&&plan.all.length;
    const symbol=writing?'marker':pending||resume?'review':count||printFirst?paperBoard?'marker':'print':recent?'book':docs.length?'layers':'plus';
    const content=dailyIcon(symbol,review)+'<span class="daily-label"><strong>'+esc(title)+'</strong><small>'+
      (review.length?reviewLegend(review):esc(hint))+'</small></span>'+icon('arrow',20);
    if(!docs.length&&!pending){
      // Keep the native picker mounted across midnight so its change handler survives.
      if(!host.querySelector('#import'))host.innerHTML=pdfPicker(content);
      return;
    }
    host.innerHTML='<button id="'+(printFirst||count&&!pending&&!resume?'daily-open':'daily-primary')+'" class="daily-main">'+
      content+'</button>'+
      (extra?'<button class="daily-extra" id="daily-open">'+(count?'오늘의 복습 '+count+'문항':plan.flags.length?'△ '+plan.flags.length+'문항 다시 보기':'복습지 만들기')+'</button>':'');
    if(plan.intake.length||due.length>count){
      const summary=document.createElement('button');
      summary.className='daily-extra';summary.id='review-today';
      summary.textContent=[plan.intake.length?'오늘 오답 정리':'',due.length>count?'복습 대상 총 '+due.length+'문항':''].filter(Boolean).join(' · ');
      summary.onclick=guard(()=>go('오늘의 복습'));host.append(summary);
    }
    if(host.querySelectorAll('.daily-extra').length>1)host.classList.add('daily-pair');
    else host.classList.remove('daily-pair');
    const button=$('#daily-primary',host);
    if(button)button.onclick=guard(async()=>{
      if(writing){
        const {launchSheet}=await import('./workbook-ui.js');
        if(signal.aborted||!button.isConnected)return;
        return launchSheet(button,{id:pending.id,attemptId:pending.attempts.at(-1).id,leave:async result=>{
          const {openSheet}=await import('./worksheet-ui.js');
          if(result.action==='paper')await openSheet(result.sheet.id,refresh,result.attempt?.id);
          else await refresh();
        }});
      }
      if(pending){
        const {openSheet}=await import('./worksheet-ui.js');
        if(!signal.aborted)return openSheet(pending.id,refresh,undefined,()=>!signal.aborted);
      }else if(resume)return open(paper.id,paper.id,undefined,undefined,current.id);
      else if(recent)return open(recent.id,recent.anchor);
      else return go('다음 시험지 추천');
    });
    const pick=$('#daily-open',host);
    if(pick)pick.onclick=guard(async e=>{
      const restore=!e.isTrusted;
      const {choose}=await import('./daily-select.js');
      if(signal.aborted||!pick.isConnected||$('#modal').open)return;
      choose(plan,{open,refresh,signal,restore,onStored:()=>{
        if(signal.aborted)return;
        // The print dialog saves the worksheet after this view was mounted.
        import('./db.js').then(m=>m.state()).then(next=>{
          if(signal.aborted)return;
          archive=next;update(day);
          queue?.(next);
        }).catch(()=>{if(!signal.aborted)refresh()});
      }});
    });
  }
  function update(date){
    day=date;
    plan=dailyPlan(archive,docs,day);
    pending=plan.pending;
    render();
  }
  update(today);
  return {update,reload(next){archive=next;update(day)},stop:()=>life.abort()};
}

// The ring shows the mix in this review set, never an estimated accuracy.
function dailyIcon(symbol,rows){
  if(!rows.length)return '<span class="daily-icon">'+icon(symbol,24)+'</span>';
  const wrong=rows.filter(row=>row.kind!=='uncertain').length;
  return '<span aria-hidden="true" class="daily-icon daily-mix" style="--wrong-share:'+100*wrong/rows.length+'%">'+icon(symbol,24)+'</span>';
}

function reviewParts(rows){
  const n=rows.filter(x=>x.kind==='uncertain').length;
  return [rows.length>n?'오답 '+(rows.length-n):'',n?'△ 헷갈린 정답 '+n:''];
}

function reviewLegend(rows){
  return reviewParts(rows).map((text,i)=>text?'<span class="'+(i?'uncertain':'wrong')+'">'+text+'</span>':'').filter(Boolean).join(' ');
}

export function describe(rows){
  return reviewParts(rows).filter(Boolean).join(' · ');
}
