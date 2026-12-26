import {esc,guard,notice} from './ui.js';
import {icon} from './interface.js';
import {progressReport} from './study-coverage-ui.js';
import {studyActions} from './study-actions.js';
import {practiceAdvice} from './learning-plan.js';
import {guidePage,pageLabel} from './guide-catalog.js';
import {openGuide} from './guide-ui.js';
import {secondsText} from './pace-model.js';
import {resumeDrills,startDrill} from './study-drill.js';

export const budgets=[0,10,15,30,45,60,90,120,240,360];

function explanation(a){
  if(a.kind==='gap')return '최근 기출 '+a.frequency+'회에 나왔지만 풀이 기록이 없어요.';
  if(a.kind==='due')return a.late?'복습 예정일이 '+a.late+'일 지났어요.':'오늘 다시 확인할 문항이에요.';
  if(a.kind==='check'){
    const reason=a.assisted?'해설을 보고 맞힌':a.doubt?'△로 맞힌':'평소보다 오래 걸린';
    return reason+' 문제예요. '+(a.transfer?'새 문제로 확인해 보세요.':'도움 없이 다시 풀어 보세요.');
  }
  if(a.sameChoice)return '다시 풀 때도 같은 오답을 골랐어요. 그 선지의 근거부터 확인해 보세요.';
  if(a.relapse)return '전에 맞힌 문제를 다시 틀렸어요. 바뀐 판단 근거를 찾아보세요.';
  if(a.rows.every(r=>r.weight<.75))return a.fresh?'심화·연습에서 놓친 주제예요. 9급 새 문제로 확인해 보세요.':'심화·연습에서 놓친 문제예요.';
  if(a.repeat&&a.multi)return '서로 다른 '+a.rows.length+'문항을 틀렸고, 그중 '+a.repeat+'문항은 다시 틀렸어요.';
  if(a.repeat)return '같은 문제를 다시 틀렸어요. '+(a.reason||'정답 근거')+'부터 확인해 보세요.';
  if(a.multi)return a.supplement?'같은 주제에서 실전·일반 '+a.coreCount+'문항, 심화·연습 '+a.supplement+'문항을 틀렸어요.':
    '같은 주제에서 서로 다른 '+a.rows.length+'문항을 틀렸어요.';
  if(a.marked)return '△로 표시한 문항을 틀렸어요. 헷갈린 두 선지의 차이부터 확인하세요.';
  if(a.fast&&!a.reason)return '평소보다 빠르게 답한 오답이에요. 놓친 조건이 있는지 확인해 보세요.';
  if(a.reason)return '최근 오답 원인은 ‘'+a.reason+'’이에요.';
  return a.rows.length>1?'서로 다른 오답 '+a.rows.length+'문항을 다시 확인해 보세요.':'최근 틀린 문제예요. 답을 가리고 다시 풀어 보세요.';
}
function badge(a){
  if(a.kind==='gap')return '미학습';
  if(a.kind==='due')return '복습일';
  if(a.kind==='check')return a.doubt?'△ 정답':a.assisted?'해설 확인':'시간 점검';
  if(!a.theme&&!a.concept)return a.repeat?'반복 오답':'최근 오답';
  if(a.rows.every(r=>r.weight<.75))return '보충 연습';
  if(a.relapse)return '다시 틀림';
  if(a.repeat)return '반복 오답';
  if(a.multi)return '같은 개념';
  return a.group.fresh?'새 오답':'오답 복습';
}
function numbers(a){
  return [a.original&&(a.kind==='check'?'재확인 ':a.kind==='due'?'복습 ':'오답 ')+a.original,
    a.fresh&&'새 문제 '+a.fresh].filter(Boolean).join(' + ')+'문항';
}
function advice(a){
  if(a.kind==='check'&&a.slow&&!a.doubt&&!a.assisted)return '문제당 '+secondsText(a.seconds)+' 안에 근거를 찾는 연습을 해 보세요.';
  return practiceAdvice({subject:a.subject,reason:a.reason?[a.reason]:null,repeated:a.repeat,concept:a.concept,group:a.group});
}

function detail(a,i,guide){
  const ev=a.evidence;
  const basis=ev?.attempts?ev.status+' · 첫 풀이 '+ev.first+' / '+ev.attempts+'문항 통과 · '+ev.days+'일 기록'+
    (ev.timed>=3?' · 중앙값 '+secondsText(ev.seconds):''):'서로 다른 문제의 첫 풀이가 더 필요해요.';
  const evidence=[a.risk&&a.kind==='review'&&'위험도 '+a.risk,a.marked&&'△ 오답 '+a.marked,a.slow&&'느린 풀이 '+a.slow,
    a.fast&&'빠른 오답 '+a.fast,a.sameChoice&&'같은 선지 오답 '+a.sameChoice].filter(Boolean).join(' · ');
  const step=a.theme||a.concept?'<button data-proof="'+i+'">문항 근거</button>':'';
  const recommendation=a.kind==='review'&&(a.theme||a.concept)?'<button data-find-paper="'+i+'">이 약점으로 시험지 찾기</button>':'';
  return '<details class="action-proof"><summary>선정 근거와 풀이법</summary>'+(evidence?'<p>'+esc(evidence)+'</p>':'')+'<p>'+esc(basis)+'</p><p>'+esc(advice(a))+'</p>'+
    '<div class="action-buttons">'+(i&&guide?guide:'')+step+recommendation+'</div></details>';
}

function performance(rows,report){
  if(!rows.some(r=>r.fresh.n||r.retry.n||r.exam.n||r.active||r.checks))return '';
  const visible=rows.filter(r=>r.fresh.n||r.retry.n||r.exam.n||r.active||r.checks);
  const change=r=>r.change===null?'':(r.change>0?'↑ ':r.change<0?'↓ ':'')+Math.abs(r.change)+'%p';
  const fraction=r=>r.n?r.correct+' / '+r.n:'—';
  return '<section class="action-performance"><h3>과목별 첫 풀이</h3><div class="action-scores">'+visible.map(r=>{
    const measured=r.fresh.n>=10;
    return '<button data-action-subject="'+esc(r.subject)+'"><span>'+esc(r.subject)+'</span>'+
      '<b>'+(measured?r.rate+'%':fraction(r.fresh))+'</b><span class="accuracy-track"><i style="width:'+(measured?r.rate:0)+'%"></i></span>'+
      '<small>'+(measured?fraction(r.fresh):r.fresh.n?'기록 수집 중':'첫 풀이 필요')+
      (change(r)?' · '+change(r):r.active?' · 오답 '+r.active:'')+'</small></button>';
  }).join('')+'</div><details class="score-context"><summary>재풀이 · 실전 점수 · 실력 변화</summary>'+
    '<table><thead><tr><th>과목</th><th>첫 풀이</th><th>재풀이</th><th>실전</th><th>문항당</th></tr></thead><tbody>'+
    visible.map(r=>'<tr><th>'+esc(r.subject)+'</th><td>'+fraction(r.fresh)+'</td><td>'+fraction(r.retry)+'</td><td>'+fraction(r.exam)+'</td><td>'+
      (r.pace?.measured?secondsText(r.pace.seconds):'—')+'</td></tr>').join('')+'</tbody></table>'+
    '<p>정답 / 채점 문항 수예요. 첫 풀이와 재풀이는 일반·실전의 9급 중심 기록에서 해설을 먼저 본 문항을 빼고 계산해요. 실전은 직접 실전으로 설정한 회차 전체예요.</p>'+
    '<p>등락은 종료일 기준 최근 7일과 직전 7일에 첫 풀이가 각각 10문항 이상일 때 표시해요. 문항당 시간은 확인 가능한 첫 풀이 8개 이상부터 최근 최대 100개의 중앙값이에요.</p>'+report+'</details></section>';
}

export function drawActions(host,{archive,notebook,result,all,pool,hooks,range,budget,today,includeOverdue,setBudget,focusGroup,chooseSubject}){
  const info=studyActions({archive,notebook,result,all,pool,budget,today,includeOverdue});
  const {actions,scheduled,limit}=info;
  const guides=actions.map(a=>guidePage(notebook.themeMap.get(a.theme)));
  const guide=(g,i)=>g?'<button data-open-guide="'+i+'">'+icon('book',16)+(g.guide?'풀이법 ':'필기노트 ')+pageLabel(g)+'</button>':'';
  const options=budgets.map(n=>'<option value="'+n+'" '+(n===budget?'selected':'')+'>'+(n?n%60===0?n/60+'시간':n+'분':'자동 · '+limit+'분')+'</option>').join('');
  const top=actions[0];
  const later=scheduled?'<div class="action-later">당일에 다시 맞힌 '+scheduled+'문항은 '+(info.at===today?'내일':info.later)+' 한 번 더 확인해요.</div>':'';
  const progress=info.progress;
  const planNote=[progress.count&&'오늘 완료 '+progress.count+'문항 · 약 '+progress.minutes+'분',
    info.near&&(info.examIn?'D−'+info.examIn:'시험 당일')+' · 복습 중심'].filter(Boolean).join('　');
  const intro='<div class="action-intro"><div><h2>'+(info.at===today?'오늘 할 공부':esc(info.at)+' 기준')+'</h2>'+
    (top?'<span>'+info.count+'문항 · 약 '+info.minutes+'분</span>':'')+'</div>'+
    '<label><span>공부 시간</span><select aria-label="공부 시간" data-budget>'+options+'</select></label></div>';
  const finished=progress.count>0&&(!info.remaining||!actions.length);
  const unavailable=!finished&&[...result.plan.active.values()].some(q=>!pool.safe(q.id))&&!actions.some(a=>a.kind==='review'||a.kind==='due');
  const empty='<div class="action-empty"><h3>'+(finished?'오늘 계획을 마쳤어요':unavailable?'원문을 확인해 주세요':scheduled?'오늘 복습을 마쳤어요':
    result.total.tested?'지금 밀린 복습이 없어요':'먼저 한 회를 풀어 보세요')+'</h3><p>'+
    (finished?(progress.missed?'오늘 틀린 문항은 내일 다시 확인해요.':'공부 시간을 늘리거나 다음 시험지를 확인해 보세요.'):unavailable?'저장된 오답의 원본이나 검토 표시를 확인해 주세요.':result.total.tested?'새 문제로 지금 실력을 확인해 보세요.':'풀이 기록이 쌓이면 복습할 순서와 분량을 정해 드려요.')+'</p>'+
    '<button class="primary" data-next-all>다음 시험지 추천</button>'+(unavailable?'<button data-legacy>오답 근거 보기</button>':'')+'</div>';
  const hero=top?'<article class="action-first"><div class="action-label"><span>먼저</span><span>'+esc(top.subject)+' · '+badge(top)+'</span></div>'+
    '<h2>'+esc(top.label)+'</h2><div class="action-size">'+esc(numbers(top))+'<span>약 '+top.minutes+'분</span></div>'+
    '<p>'+esc(explanation(top))+'</p><div class="action-buttons"><button data-start-drill="0" class="primary">'+top.count+'문항 바로 풀기 '+icon('chevron',16)+'</button>'+
    guide(guides[0],0)+'</div>'+detail(top,0,'')+'</article>':empty;
  const steps=actions.slice(1).map((a,k)=>{
    const i=k+1;
    return '<div class="action-step"><button data-start-drill="'+i+'" aria-label="'+esc(a.subject+' '+a.label+' '+a.count+'문항 풀기')+'">'+
      '<span class="action-order">'+(i+1)+'</span><span class="step-topic"><small>'+esc(a.subject)+' · '+badge(a)+'</small><b>'+esc(a.label)+'</b></span>'+
      '<span class="step-size">'+a.count+'문항<small>약 '+a.minutes+'분</small></span>'+icon('chevron',15)+'</button>'+
      '<details class="action-proof"><summary>'+esc(numbers(a))+'</summary><p>'+esc(explanation(a))+'</p><p>'+esc(advice(a))+'</p>'+
      '<div class="action-buttons">'+guide(guides[i],i)+'<button data-proof="'+i+'">문항 근거</button></div></details></div>';
  });
  const rest=steps.length?'<section class="action-then"><h3>이어서</h3>'+steps.slice(0,3).join('')+
    (steps.length>3?'<details><summary>남은 순서 '+(steps.length-3)+'개</summary>'+steps.slice(3).join('')+'</details>':'')+'</section>':'';
  host.innerHTML=intro+(planNote?'<div class="plan-note">'+esc(planNote)+'</div>':'')+'<div data-drill-drafts></div><div class="action-layout'+(rest?' has-list':'')+'">'+hero+rest+'</div>'+later+
    '<div role="status" class="action-progress"></div>'+performance(info.subjectStats,progressReport(result,all,pool.history,actions));
  const active=()=>hooks.active()&&host.isConnected;
  const refresh=async next=>{
    if(!active())return;
    const app=host.closest('#app');
    await hooks.refresh();
    if(next===true&&app?.isConnected)app.querySelector('.action-first [data-start-drill]')?.click();
  };
  const drafts=host.querySelector('[data-drill-drafts]');
  void resumeDrills(drafts,{subject:result.subject,archive,refresh,openReader:hooks.openReader}).catch(()=>{});
  host.onchange=e=>{if(e.target.matches('[data-budget]'))setBudget(+e.target.value)};
  const run=guard(async e=>{
    const b=e.target.closest('button');if(!b||b.disabled||!active())return;
    const k=b.dataset;
    if('actionSubject'in k)return chooseSubject(k.actionSubject);
    if('openGuide'in k)return openGuide(archive,guides[+k.openGuide],b);
    if('nextAll'in k)return hooks.recommend(result.subject,{range});
    if('legacy'in k&&result.plan.focus)return focusGroup(result.plan.focus.group);
    if('proof'in k)return focusGroup(actions[+k.proof].group);
    if('findPaper'in k){
      const a=actions[+k.findPaper];return hooks.recommend(a.subject,{range,topic:{key:a.group.unit.key,label:a.label}});
    }
    if(!('startDrill'in k))return;
    const a=actions[+k.startDrill],progress=host.querySelector('.action-progress');
    b.disabled=true;progress.textContent='원본 문항과 정답표 확인 중…';
    try{
      await startDrill({refs:a.refs,archive,opener:b,title:a.subject+' · '+a.label,origin:'diagnosis',refresh,offerNext:actions.length>1,openReader:hooks.openReader,
        onUnavailable:()=>{
          const ref=a.refs[0],i=ref.lastIndexOf('#');
          if(!b.isConnected)return;
          notice('확정 정답이 없어 원문에서 확인할게요.');
          if(a.original)return hooks.openReader(ref.slice(0,i),undefined,+ref.slice(i+1));
          return hooks.recommend(a.subject,{range});
        }});
    }finally{progress.textContent='';b.disabled=false}
  });
  host.onclick=run;
}
