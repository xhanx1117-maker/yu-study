import {paperBoard} from './ipad-host.js';
import {$,esc,guard} from './ui.js';
import {icon} from './interface.js';
import {dailyPlan,shortSet} from './daily-plan.js';
import {paperDrafts} from './grade-drafts.js';
import {materialKind} from './materials.js';
import {pdfPicker} from './import-pdf.js';
import {paperDisplayTitle} from './library-labels.js';
import {homeMetrics,recentHomeWrong} from './study-dashboard.js';
import {homeSources} from './home-recent.js';
import {queryStudy} from './study-query.js';
import {state} from './db.js';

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
  let plan,pending,archive=s,day=today,reading=0;
  // A discarded paper round has no save of its own. Read the committed
  // worksheet, never the temporary marks or the pre-grading queue.
  async function onStored(_id,returning){
    if(signal.aborted)return;
    const request=++reading,date=day;
    const active=()=>!signal.aborted&&request===reading&&(!returning||
      (returning()&&host.closest('#app:not([inert])')));
    try{
      const [next,log]=await Promise.all([state(),returning&&queryStudy(date,date)]);
      if(!active())return;
      archive=next;update(day);
      if(!returning||!$('#home-queue [data-queue-pick],#home-queue button:disabled'))queue?.(next);
      if(returning){
        // Midnight refreshes the metrics separately. The saved paper still
        // belongs in the current day's plan, queue and recent mistakes.
        if(date===day)$('#app .today-metrics').innerHTML=homeMetrics(log,date);
        updateRecentWrong(recentHomeWrong(next,homeSources(next).docs),open);
      }
      return true;
    }catch(error){
      if(!active())return;
      if(returning)throw error;
      return refresh();
    }
  }
  function render(){
    const due=plan.due.filter(r=>!plan.held.has(r.id));
    const count=Math.min(10,due.length);
    const size=pending?.refs.length;
    const writing=paperBoard&&pending?.attempts.at(-1)?.board;
    // Use the printable set here when "다음 시험지 추천" is already in Home actions.
    const printFirst=!pending&&!resume&&!recent&&!count&&!plan.due.length&&docs.length&&plan.all.length;
    const title=writing?'복습 이어 풀기':pending?'복습지 채점하기':resume?'채점 이어서 하기':count?'오늘의 복습 '+count+'문항':
      printFirst?(plan.flags.length?'△ 헷갈린 정답 다시 풀기':'복습지 만들기'):recent?'이어서 보기':docs.length?'시험지 고르기':'시험지 가져오기';
    const review=count&&!pending&&!resume?shortSet(due):[];
    const hint=pending?size+'문항 · '+pending.title:resume?(draft?'저장 전 · ':'')+paperDisplayTitle(paper):
      printFirst?(plan.flags.length?plan.flags.length+'문항 중 선택':'오답·△ 선택 인쇄'):
      recent?paperDisplayTitle(recent.doc):
      docs.length?'과목별 기출과 복습':'PDF 또는 ZIP';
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
          if(result.action==='paper'){
            const {openDailyResult}=await import('./daily-print.js');
            await openDailyResult(result,{signal,refresh,onStored},()=>button.isConnected&&!$('#modal').open);
          }else await refresh();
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
      choose(plan,{open,refresh,signal,restore,onStored});
    });
  }
  function update(date){
    day=date;
    plan=dailyPlan(archive,docs,day);
    pending=plan.pending;
    render();
  }
  update(today);
  return {update,reload(next){reading++;archive=next;update(day)},stop:()=>life.abort()};
}

// Keep the same grouping, labels and source links as Home without replacing
// its stopwatch, navigation or other in-progress controls.
function updateRecentWrong(rows,open){
  let list=$('#app .recent-wrong');
  if(!rows.length){list?.parentElement.remove();return}
  if(!list){
    let history=$('#app .home-lower:not(.home-papers)');
    if(!history){
      history=document.createElement('div');history.className='home-lower';
      $('#home-daily-log').before(history);
    }
    history.insertAdjacentHTML('beforeend','<div><h2>최근 오답</h2><div class="recent-wrong"></div></div>');
    list=$('.recent-wrong',history);
  }
  const groups=new Map();
  rows.forEach(({doc},i)=>{
    if(!groups.has(doc.id))groups.set(doc.id,[]);
    groups.get(doc.id).push(i);
  });
  list.innerHTML=[...groups.values()].map(([first,...rest])=>{
    const {doc,question}=rows[first],title=esc(paperDisplayTitle(doc));
    const label=icon('bookmark',17)+'<span>'+title+'</span>';
    if(!rest.length)return '<button data-home-wrong="'+first+'">'+label+'<strong>'+question.number+'번</strong></button>';
    return '<div class="recent-set"><button class="recent-title" data-home-wrong="'+first+'" aria-label="'+title+' 최근 오답 '+question.number+'번 열기">'+
      label+'</button><div class="row">'+[first,...rest].map(i=>
      '<button data-home-wrong="'+i+'" aria-label="'+title+' '+rows[i].question.number+'번 열기">'+rows[i].question.number+'번</button>').join('')+'</div></div>';
  }).join('');
  for(const button of list.querySelectorAll('[data-home-wrong]')){
    const {doc,question}=rows[button.dataset.homeWrong];
    button.onclick=guard(()=>open(doc.id,null,question.number));
  }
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
