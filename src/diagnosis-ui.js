import {analysisArchive} from './analysis-policy.js';
import {analysisControls} from './analysis-controls.js';
import {transaction} from './db.js';
import {notebookIndex} from './notebook-model.js';
import {exercisePool} from './study-pool.js';
import {loadCoverage} from './study-coverage-ui.js';
import {budgets,drawActions} from './study-actions-ui.js';
import {dueCoachTasks} from './study-coach.js';
import {coverageSummary,levels,subjectChanges,studyBrief} from './study-insights.js';
import {reviewPanel} from './practice-panel.js';
import {icon} from './interface.js';
import {esc,guard} from './ui.js';
import {subjects} from './model.js';
import {diagnosisIndex,periods,rangeFor,rankedGroups} from './diagnosis-model.js';
import {resourcesFor} from './resource-store.js';
import {studyDay} from './study-events.js';

const views=[['priority','복습 우선순위'],['top','오답 횟수 순'],['repeat','반복 오답'],['fresh','새로 틀린 개념'],['long','장기 취약'],['stale','오래 안 본 개념'],['under','출제 대비 학습 부족'],['unseen','검증 부족']];
const explanations={priority:'최근 오답과 반복 실수, 과목별 정답률을 반영해 다시 풀 주제를 골랐어요.',top:'기록한 오답 횟수 순',repeat:'이전에도 틀린 고유 문항 수',fresh:'종료일 기준 최근 7일에 첫 오답이 생긴 개념',long:'첫 오답과 후속 오답이 30일 이상 떨어진 개념',stale:'종료일 기준 30일 이상 학습 기록이 없는 개념',under:'분류한 기출 시험 수가 많고 기간 내 전체 채점 문항은 3개 미만인 개념',unseen:'기간 내 전체 채점을 확인한 고유 문항이 3개 미만인 개념'};
const fmt=(correct,total)=>total?Math.round(100*correct/total)+'%':'—';
export function rangeControls(prefix,period){
  return '<div class="period-strip" aria-label="분석 기간">'+periods.slice(0,4).map(p=>'<button type="button" data-period="'+p+'" aria-pressed="'+(p===period)+'">'+p+'</button>').join('')+
    '<label class="period-other"><span class="sr-only">다른 기간</span><select id="'+prefix+'-more-period"><option value="" disabled>다른 기간</option>'+periods.slice(4).map(p=>'<option>'+p+'</option>').join('')+'</select></label></div>'+
    '<div class="custom-range" id="'+prefix+'-dates" hidden><label>시작일<input type="date"></label><label>종료일<input type="date"></label><button type="button">적용</button></div>';
}
export function bindRange(root,prefix,initial,onChange,customRange){
  const custom=root.querySelector('#'+prefix+'-dates'),more=root.querySelector('#'+prefix+'-more-period'),dates=[...custom.querySelectorAll('input')],buttons=[...root.querySelectorAll('[data-period]')];
  const today=studyDay(new Date());const fallback=rangeFor(initial,today,customRange);
  dates[0].value=fallback[0]||today;dates[1].value=fallback[1]||today;
  let appliedCustom=dates.map(input=>input.value);
  custom.hidden=initial!=='직접 지정';more.value=periods.slice(4).includes(initial)?initial:'';
  function pick(period){
    if(!period)return;
    const range=rangeFor(period,today,dates.map(i=>i.value));
    if(period==='직접 지정')appliedCustom=range;
    custom.hidden=period!=='직접 지정';
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.period===period)));
    more.value=periods.slice(4).includes(period)?period:'';
    onChange(period,range);
  }
  buttons.forEach(b=>b.onclick=()=>pick(b.dataset.period));
  more.onchange=guard(()=>{
    if(more.value==='직접 지정')dates.forEach((input,i)=>{input.value=appliedCustom[i]});
    pick(more.value);
  });
  custom.querySelector('button').onclick=guard(()=>pick('직접 지정'));
}
function subjectReport(result,changes){
  if(!changes.some(r=>r.current.tested||r.before?.tested))return '';
  const prior=result.prior,rows=new Map(changes.map(v=>[v.subject,v]));
  const subjectsShown=(result.subject?[result.subject]:subjects).filter(sub=>rows.get(sub)?.current.tested||prior?.subjects.get(sub)?.tested);
  const score=g=>g?.tested?fmt(g.correct,g.tested)+'<small>'+g.correct+' / '+g.tested+'</small>':'—';
  return '<div class="period-report"><table><caption>'+(prior?'직전 기간 '+prior.from+' ~ '+prior.to:'과목별 전체 채점')+'</caption>'+
    '<thead><tr><th scope="col">과목</th>'+(prior?'<th scope="col">직전 기간</th>':'')+'<th scope="col">선택 기간</th>'+(prior?'<th scope="col">변화</th>':'')+'</tr></thead><tbody>'+
    subjectsShown.map(sub=>{
      const r=rows.get(sub),d=r?.delta,prev=prior?.subjects.get(sub);
      const delta=d==null?'—':d===0?'유지':'<b class="'+(d>0?'gain':'drop')+'">'+(d>0?'+':'')+d+'%p</b>';
      return '<tr><th scope="row">'+esc(sub)+'</th>'+(prior?'<td>'+score(prev)+'</td>':'')+'<td>'+score(r?.current)+'</td>'+(prior?'<td>'+delta+'</td>':'')+'</tr>';
    }).join('')+'</tbody></table>'+
    '<p>비율 아래에 맞힌 문항 수와 전체 문항 수를 표시해요.'+(prior?' 두 기간 모두 서로 다른 20문항 이상을 채점한 과목만 변화를 표시해요.':'')+'</p></div>';
}
const metric=(value,label)=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>';
function rowValue(g,mode){
  if(mode==='repeat')return [g.repeated.size,'문항'];
  if(mode==='stale')return [g.lastKnown,'최근 학습'];
  if(mode==='under')return [g.unit.editions.size,'개 시험'];
  if(mode==='unseen')return [g.marked.size,'문항 검증'];
  return [g.wrong,'회 오답'];
}
export async function mountDiagnosis(app,s,index,hooks){
  const resources=await resourcesFor(s);if(!hooks.active())return;
  if(!s.documents.length&&!resources.virtual.length&&!s.books.length&&!s.studyNotes?.length&&!s.worksheets?.length){
    app.innerHTML='<h1>AI 약점 진단</h1><section id="diag-stats" class="study-empty">'+icon('weak',26)+
      '<h2>종이로 푼 시험지부터 채점하세요</h2><p>오답을 저장하면 다시 풀 주제를 추천해요. 전체 채점을 마치면 과목별 정답률도 볼 수 있어요.</p>'+
      '<button data-library>자료실 열기</button></section>';
    app.querySelector('[data-library]').onclick=guard(()=>hooks.enterLibrary(''));
    return;
  }
  const raw=s;
  s=analysisArchive(raw);
  if(raw!==s)index=notebookIndex(s,{resources});
  const files=await transaction(['files'],'readonly',({files},read,done)=>read(files.getAllKeys(),k=>done(new Set(k))));
  if(!hooks.active())return;
  const pool=exercisePool(raw,resources,files);
  const data=diagnosisIndex(s,index,resources),today=studyDay(new Date());
  const tasks=dueCoachTasks(s,today).filter(t=>t.coach.type==='weakness'||t.coach.type==='review');
  const attempts=new Map(s.sessions.map(a=>[a.id,a]));
  const notes=(s.studyNotes||[]).filter(n=>n.kind==='diagnosis'&&!n.hiddenAt).sort((a,b)=>String(b.updated).localeCompare(String(a.updated)));
  const restored=hooks.restore||{};
  let subject=restored.subject||'',period=restored.period||'30일',range=rangeFor(period,today,restored.range);
  let sweep=restored.sweep;
  let budget=budgets.includes(restored.budget)?restored.budget:0;
  let mode=restored.mode||'priority',result,ranks=[],limit=6,view=0,detailKey='',summary;
  app.innerHTML='<div class="diagnosis" id="diagnosis"><header class="diagnosis-title"><h1>AI 약점 진단</h1><button id="diag-rounds">회차 설정</button></header>'+
    rangeControls('diag',period)+'<div class="diag-subjects" aria-label="분석 과목">'+['',...subjects].map(v=>'<button data-subject="'+v+'" aria-pressed="'+(v===subject)+'">'+(v||'전체')+'</button>').join('')+'</div>'+
    '<section id="study-actions"></section><details class="more-diagnosis" id="diag-more" '+(restored.more?'open':'')+'><summary>상세 분석 · 문항 근거와 학습 범위</summary>'+
    '<details id="study-sweep" class="analysis-section" '+(sweep?.open?'open':'')+'><summary>기출 회독 · 과거 풀이 설정</summary><div class="study-insights" id="sweep-content"></div></details>'+
    '<div id="diag-stats"></div><section class="practice-panel" id="diag-plan" aria-label="맞춤 복습"></section><section class="rank-card"><div class="panel-heading"><div><small id="diag-caption"></small><h2 id="rank-title"></h2></div><label><span class="sr-only">진단 지표</span><select id="diag-metric">'+views.map(([id,label])=>'<option value="'+id+'">'+label+'</option>').join('')+'</select></label></div><p id="diag-definition" class="quiet"></p><div id="diag-ranking"></div></section>'+
    '<details class="deep-panel" id="deep"><summary>'+icon('weak',18)+'<span><b>취약 개념 심층 진단</b><small>문항 근거 · 오답 원인 · 맞춤 재출력</small></span></summary><div id="diag-detail"></div></details>'+
    '<details class="analysis-section" id="diag-saved"><summary><h2>ChatGPT 분석 보관함</h2></summary><div id="diag-saved-list"></div></details><details class="analysis-section" id="diag-comparison"><summary><h2>과목별 정답률</h2></summary><div id="diag-trend"></div></details>'+
    '<details class="analysis-section" id="recovery"><summary><h2>다시 풀어 확인한 문항</h2></summary><p id="diag-recovery"></p></details>'+
    '<section class="analysis-section theme-coverage"><div class="panel-heading"><h2>개념별 학습 범위</h2><label><span class="sr-only">표시할 범위</span><select id="coverage-filter">'+
    '<option value="priority">복습 우선</option><option value="all">교재 순서</option>'+levels.map(([key,name])=>'<option value="'+key+'">'+name+'</option>').join('')+
    '<option value="exam">기출 연결</option><option value="detail">세부 개념</option><option value="unknown">미분류</option></select></label></div>'+
    '<div id="coverage-summary"></div><div id="coverage-list"></div><button id="coverage-more">더 보기</button></section></details></div>';
  const root=app.querySelector('#diagnosis'),el=id=>root.querySelector('#'+id),active=()=>root.isConnected&&hooks.active();
  el('diag-rounds').onclick=guard(()=>analysisControls({subject,refresh:hooks.refresh,active}));
  el('coverage-filter').value=restored.coverage||'priority';
  bindRange(root,'diag',period,(p,r)=>{period=p;range=r;draw()},range);
  el('diag-metric').value=mode;
  hooks.remember?.(()=>({subject,period,range,mode,budget,sweep:{...sweep,open:el('study-sweep').open},more:el('diag-more').open,coverage:el('coverage-filter').value,detailKey,deep:el('deep').open}));
  root.querySelectorAll('[data-subject]').forEach(b=>b.onclick=()=>{subject=b.dataset.subject;root.querySelectorAll('[data-subject]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));draw()});
  el('diag-metric').onchange=()=>{mode=el('diag-metric').value;draw()};
  const scope=()=>({subject:subject||'전체',from:range[0]||'전체',to:range[1],confirmedAnswers:result.total.tested,correct:result.total.correct,wrongOccurrences:result.total.wrong});
  function recommend(t){
    const topic=t&&(t.theme||t.concept)?{key:t.key,label:t.label}:null;
    return hooks.recommend(t?.subject||subject,{range,topic});
  }
  function drawPlan(){
    const area=el('diag-plan'),t=result.plan.focus;
    const ids=new Set(t?.items.map(q=>q.id));
    const related=tasks.find(n=>n.questionIds.some(id=>ids.has(id)));
    area.innerHTML=reviewPanel(result,t,related);
    area.onclick=guard(async e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.hasAttribute('data-recommend'))return recommend(t);
      if(b.hasAttribute('data-practice-detail'))return focusGroup(t.group);
      if(b.hasAttribute('data-practice-open')){
        const row=t.rows[0];return hooks.openReader(row.doc.id,null,row.question.number);
      }
      if(b.hasAttribute('data-practice-print')){
        const {openPrint}=await import('./print-ui.js');
        if(active()&&b.isConnected)return openPrint(s,t.rows,{themeIds:[]},{title:t.subject+' 재확인 · '+t.label,resources});
      }
      if(b.hasAttribute('data-coach')){
        const {openStudyCoach}=await import('./study-coach-ui.js');
        if(active()&&b.isConnected)return openStudyCoach({subject,range},hooks);
      }
    });
  }
  function evidence(g){
    const rows=[...g.rows.values()].sort((a,b)=>b.latest.localeCompare(a.latest)),reasons=[...g.reasons].sort((a,b)=>b[1]-a[1]);
    return '<article><small>'+esc([g.unit.subject,g.unit.path,g.unit.concept&&g.unit.themeTitle].filter(Boolean).join(' › '))+'</small><h3>'+esc(g.unit.title)+'</h3>'+
      '<p>오답 기록 '+g.wrong+'회 · 반복 '+g.repeated.size+'문항 · '+(g.tested?'전체 채점 정답률 '+fmt(g.correct,g.tested)+' ('+g.correct+'/'+g.tested+')':'전체 채점 없음')+'</p>'+
      (g.marked.size?'<p>서로 다른 '+g.marked.size+'문항을 전체 채점했어요.'+(g.marked.size<3?' 새 문제를 더 풀어 이 주제를 확인하세요.':g.marked.size<10?' 정답률은 참고용이에요.':'')+'</p>':'')+
      '<p>기록한 오답 원인 · '+(reasons.length?reasons.map(([r,n])=>esc(r)+' '+n+'회').join(', '):'선택·이유 기록 없음')+'</p>'+
      '<div class="evidence-rows">'+rows.slice(0,12).map((r,i)=>{const mark=attempts.get(r.events.at(-1)?.session)?.grading?.details?.[r.question.number];return '<button data-evidence="'+i+'"><span>'+esc(r.doc.title)+' · '+r.question.number+'번'+(mark?.choice?'<small> · 선택 '+esc(mark.choice)+'번</small>':'')+'</span><small>'+studyDay(r.latest)+' · '+r.count+'회</small></button>'}).join('')+'</div>'+
      (rows.length>12?'<small>최근 12문항 표시 · 전체 '+rows.length+'문항</small>':'')+
      '<div class="row action-rail">'+(rows.length?'<button data-task="print">오답 A4 출력</button><button data-task="gpt">ChatGPT 심층 분석</button>':'')+
      (g.unit.theme?'<button data-task="collect">이 테마로 문제지 만들기</button>':'')+(g.unit.theme||g.unit.concept?'<button data-task="5">같은 개념 5문제</button><button data-task="10">10문제</button>':'')+'</div><p data-feedback role="status"></p></article>';
  }
  function showDetail(g){
    if(!g){el('diag-detail').innerHTML='<p>오답을 기록하거나 교재 테마를 연결하면 문항 근거를 확인할 수 있습니다.</p>';return}
    const area=el('diag-detail');area.innerHTML=evidence(g);detailKey=g.unit.key;
    const topic=result.plan.ranked.find(t=>t.key===detailKey);
    if(topic&&(topic.theme||topic.concept)){
      const next=document.createElement('button');next.textContent='이 약점으로 시험지 찾기';
      next.onclick=guard(()=>recommend(topic));area.querySelector('.action-rail').prepend(next);
    }
    const rows=[...g.rows.values()].sort((a,b)=>b.latest.localeCompare(a.latest));
    area.querySelectorAll('[data-evidence]').forEach(b=>b.onclick=guard(()=>{const r=rows[+b.dataset.evidence];return hooks.openReader(r.doc.id,null,r.question.number)}));
    area.querySelectorAll('[data-task]').forEach(b=>b.onclick=guard(async()=>{
      const task=b.dataset.task,stat=area.querySelector('[data-feedback]'),current=()=>active()&&b.isConnected;
      if(task==='collect')return hooks.collect(g.unit.subject,g.unit.theme);
      if(task==='print'){const {openPrint}=await import('./print-ui.js');if(current())openPrint(s,rows,{themeIds:[]},{title:g.unit.title+' 복습 문제지'});return}
      if(task==='gpt'){
        const {openExchange,notebookSources}=await import('./exchange-ui.js');const src=await notebookSources(s,rows);if(current())await openExchange(src,'diagnosis','',{...scope(),topic:g.unit.title,topicTested:g.tested,topicCorrect:g.correct,topicWrong:g.wrong});return;
      }
      b.disabled=true;
      try{
        const {selectMock}=await import('./mock-model.js'),{bankQuestions}=await import('./official-bank.js');
        const excludeIds=new Set(rows.flatMap(r=>{const p=resources.paperFor(r.doc);return [r.id,...(p?[p.id+'-Q'+r.question.number]:[])]}));
        const found=await selectMock(s,{subjects:[g.unit.subject],from:'0000',to:'9999',per:Number(task),theme:g.unit.theme,concept:g.unit.concept,excludeIds,excludePrinted:true,resources},p=>bankQuestions(p),(i,n)=>{if(current())stat.textContent=i+' / '+n+'책형 확인 중'});
        if(!current())return;
        if(found.selected.length<Number(task)){
          const {localPractice}=await import('./local-practice.js'),{storedRegions}=await import('./mock-ui.js');
          for(const item of found.selected)excludeIds.add(item.id);
          const tags=new Map((s.bankTags||[]).map(t=>[t.id,t]));
          const excludeKeys=new Set([...excludeIds].map(id=>tags.get(id)?.group).filter(Boolean));
          const rest=await localPractice(s,{subjects:[g.unit.subject],per:Number(task)-found.selected.length,theme:g.unit.theme,concept:g.unit.concept,excludeIds,excludeKeys,excludePrinted:true,resources},storedRegions);
          found.selected.push(...rest.selected);
        }
        if(!current())return;stat.textContent='새로 출력할 수 있는 문항 '+found.selected.length+' / '+task+'개'+(found.selected.length<Number(task)?' · 같은 분류에서 출력할 새 원본이 더 필요합니다.':'');
        if(found.selected.length){const {printable}=await import('./mock-ui.js');if(current())await printable(found.selected,current,stat,g.unit.title+' 추가 연습 '+found.selected.length+'문항')}
      }finally{if(current())b.disabled=false}
    }));
  }
  function focusGroup(g){el('diag-more').open=true;el('deep').open=true;showDetail(g);el('deep').scrollIntoView({block:'nearest'})}
  function coverage(){
    const f=el('coverage-filter').value,{rows,priority,totals,studied}=summary;
    const names=Object.fromEntries(levels),n=rows.length,stats=el('coverage-summary');
    const list=f==='detail'||f==='unknown'?result.groups.filter(g=>f==='detail'?g.unit.concept:!g.unit.theme&&!g.unit.concept)
      .map(summary.rowFor):
      f==='all'?rows:f==='priority'?priority:rows.filter(r=>f==='exam'?r.g.unit.sources.size:r.level===f);
    stats.innerHTML=n?'<div class="reach-title"><b>학습한 테마 '+studied+' / '+n+'</b><b>'+fmt(studied,n)+'</b></div>'+
      '<div class="reach-track" aria-hidden="true">'+levels.map(([k])=>'<i data-level="'+k+'" style="flex:'+totals[k]+'"></i>').join('')+'</div>'+
      '<div class="reach-filters">'+levels.map(([k,name])=>'<button data-level="'+k+'" aria-pressed="'+(k===f)+'">'+name+' <b>'+totals[k]+'</b></button>').join('')+'</div>'+
      '<details class="reach-guide"><summary>이 기간의 학습 범위와 판정 기준</summary><p>풀이·복습 기록이 있는 교재 테마의 비율입니다. 같은 테마의 세부 개념은 한 번만 셉니다.</p>'+
      '<p>반복 오답이 남았거나 다시 풀 문항이 2개 이상이면 집중 보완입니다. 다시 풀 문항이 없고 서로 다른 3문항 이상을 전체 채점했을 때 정답률 90% 이상이면 안정, 그보다 낮으면 복습 권장입니다.</p></details>':'';
    stats.querySelectorAll('button').forEach(b=>b.onclick=()=>{
      const select=el('coverage-filter');select.value=f===b.dataset.level?'priority':b.dataset.level;
      limit=6;coverage();stats.querySelector('[data-level="'+b.dataset.level+'"][aria-pressed]')?.focus({preventScroll:true});
    });
    const shown=list.slice(0,limit);
    el('coverage-list').innerHTML=shown.map(({g,level,count},i)=>{
      const info=[!subject&&g.unit.subject,g.unit.concept&&g.unit.themeTitle,count&&'다시 풀기 '+count+'문항',
        g.tested&&'정답 '+g.correct+'/'+g.tested+' · '+(g.marked.size<3?'추가 확인':fmt(g.correct,g.tested)),g.wrong&&'오답 기록 '+g.wrong+'회'].filter(Boolean).join(' · ');
      return '<details class="coverage-row"><summary><span><b>'+esc(g.unit.title)+'</b>'+(info?'<small>'+esc(info)+'</small>':'')+'</span>'+
        '<em data-level="'+level+'">'+names[level]+'</em></summary>'+
        '<p>'+esc([g.unit.subject,g.unit.path].filter(Boolean).join(' › '))+' · 연결 '+g.unit.linked.size+'문항 · 풀이 근거 '+g.answered.size+'문항 · 반복 오답 '+g.repeated.size+'문항</p><p>최근 학습 '+(g.lastKnown||'기록 없음')+' · 기출 '+g.unit.editions.size+'개 시험 · 숙지 표시 '+[...g.rows.values()].filter(r=>r.question.status==='숙지 완료').length+'문항</p><button data-unit="'+i+'">문항 근거와 연습</button></details>';
    }).join('')||'<p class="quiet">'+(n?'이 조건에 해당하는 테마가 없습니다.':'연결된 교재 테마가 없습니다. 세부 개념이나 미분류에서 기록을 확인하세요.')+'</p>';
    el('coverage-list').querySelectorAll('[data-unit]').forEach(b=>b.onclick=()=>focusGroup(shown[+b.dataset.unit].g));
    el('coverage-more').hidden=list.length<=limit;
    el('coverage-more').textContent='더 보기 · '+shown.length+' / '+list.length;
  }
  el('coverage-filter').onchange=()=>{limit=6;coverage()};el('coverage-more').onclick=()=>{limit+=12;coverage()};
  async function recovery(){
    if(!el('recovery').open)return;const token=view;
    const {recoveryEvidence}=await import('./related-study.js');if(!active()||token!==view)return;
    const inside=t=>{const day=studyDay(t);return day&&day>=range[0]&&day<=range[1]};
    const scoped={...s,sessions:s.sessions.filter(a=>a.grading&&inside(a.grading.updated)),reviews:s.reviews.filter(r=>inside(r.date)),worksheets:(s.worksheets||[]).map(w=>({...w,attempts:w.attempts.filter(a=>inside(a.updated))}))};
    const e=recoveryEvidence(scoped,result.evidence,resources);
    el('diag-recovery').textContent='기간 내 오답 '+e.total+'문항 중 같은 문항 재정답 '+e.same+'문항 · 다른 시험의 같은 개념에서 정답 근거가 있는 오답 '+e.transfer+'문항. 마지막 오답 이후의 기록을 집계합니다.';
  }
  async function saved(){
    if(!el('diag-saved').open)return;const token=view;
    const ids=new Set(result.evidence.flatMap(r=>{const p=resources.paperFor(r.doc);return [r.id,...(p?[p.id+'-Q'+r.question.number]:[])]}));
    const matches=notes.filter(n=>[...n.questionIds,...(n.officialIds||[])].some(id=>ids.has(id)));
    const {noteHtml}=await import('./exchange-ui.js');if(!active()||token!==view)return;
    el('diag-saved-list').innerHTML=matches.length?matches.map(n=>'<details><summary>'+esc(n.title)+' · '+esc(studyDay(n.updated))+'</summary>'+noteHtml(n)+'</details>').join(''):'<p class="quiet">이 기간의 오답에 연결해 저장한 ChatGPT 진단이 없습니다.</p>';
  }
  el('diag-saved').ontoggle=guard(saved);
  el('recovery').ontoggle=guard(recovery);
  function totalsPanel(m){
    const {counts:k,retest:r}=result.audit;
    const extra=[k.partial&&'부분 채점 '+k.partial+'회',k.individual&&'개별 오답 '+k.individual+'회',
      k.sheet&&'별도 문제지 기록 '+k.sheet+'회',k.graded&&'채점과 기간·연결이 다른 기록 '+k.graded+'회'].filter(Boolean);
    const matched='전체 채점 오답과 일치 '+k.matched+'회';
    const performance=r.tested?'<div class="retest-line"><span>같은 문항 재채점 '+r.tested+'개</span><b>'+fmt(r.before,r.tested)+' → '+fmt(r.after,r.tested)+'</b><span>오답에서 정답 '+r.improved+'개 · 정답에서 오답 '+r.lost+'개</span></div>':'';
    return '<dl class="diag-metrics">'+metric(fmt(m.correct,m.tested),'전체 채점 정답률')+metric(result.plan.active.size+'문항','다시 풀 문항')+metric(m.repeated.size+'문항','반복 오답')+'</dl>'+
      '<details class="score-ledger"><summary>집계 기준</summary><p>전체 채점 '+m.tested+'문항 · 정답 '+m.correct+' · 오답 '+(m.tested-m.correct)+'</p>'+
      '<p>오답 기록 '+m.wrong+'회 중 '+[matched,...extra].join(' · ')+'</p>'+
      (k.unlinked?'<p>같은 기간 오답 기록과 연결되지 않은 전체 채점 오답 '+k.unlinked+'건</p>':'')+
      '<p>정답률은 전체 채점한 답만 계산합니다. 부분 채점과 개별 오답은 복습에만 반영합니다. 같은 문항을 여러 번 틀리면 기록은 매번, 반복 문항은 한 번 셉니다.</p>'+
      (r.tested?'<p>재채점은 기간 안에 두 번 이상 전체 채점한 같은 문항의 첫 결과와 최근 결과를 비교합니다.</p>':'')+'</details>'+performance;
  }
  function paintActions(){
    const all=data.select(subject,'',range[1]).timeline;
    drawActions(el('study-actions'),{archive:raw,notebook:index,result,all,pool,hooks,range,budget,today,focusGroup,includeOverdue:period==='30일',
      setBudget:value=>{budget=value;paintActions();el('study-actions').querySelector('[data-budget]')?.focus({preventScroll:true})},
      chooseSubject:name=>{const pick=[...root.querySelectorAll('[data-subject]')].find(b=>b.dataset.subject===name);
        pick?.click();root.scrollIntoView({block:'start'})}});
  }
  function draw(){
    view++;limit=6;result=data.select(subject,...range);const m=result.total;summary=coverageSummary(result);
    el('diag-caption').textContent=(subject||'전체 과목')+' · '+(period==='직접 지정'?range.join(' – '):period);
    const label=views.find(([v])=>v===mode)[1];el('rank-title').textContent=mode==='priority'?'먼저 복습할 주제':label;
    el('diag-definition').textContent=explanations[mode];
    const changes=subjectChanges(result),brief=studyBrief(result,changes);
    el('diag-stats').innerHTML=totalsPanel(m)+(brief?'<p class="study-brief">'+esc(brief)+'</p>':'');
    paintActions();drawPlan();
    const details=el('study-sweep'),content=el('sweep-content');
    content.replaceChildren();
    function readSweep(){
      if(!details.open||!active()||content.childElementCount)return;
      loadCoverage(content,{archive:raw,pool,all:data.select('','',today).timeline,pace:data.select('','',today).pace,
        at:today,subject,notebook:index,hooks,saved:sweep,remember:v=>sweep=v});
    }
    details.ontoggle=readSweep;readSweep();
    ranks=rankedGroups(result,mode).slice(0,mode==='priority'||mode==='top'?4:8);
    el('diag-ranking').innerHTML=ranks.map((g,i)=>{
      const [value,unit]=rowValue(g,mode),t=mode==='priority'&&result.plan.ranked.find(t=>t.group===g);
      const end=t?'다시 풀기 '+t.items.length+'문항':esc(value)+' '+unit;
      const detail=[!subject&&g.unit.subject,g.tested?'정답 '+g.correct+'/'+g.tested+' · '+(g.marked.size<3?'추가 확인':fmt(g.correct,g.tested)):'전체 채점 없음',
        g.wrong&&'오답 '+g.wrong+'회',g.unit.editions.size&&'연결 기출 '+g.unit.editions.size+'회',g.lastWrong&&'최근 오답 '+g.lastWrong].filter(Boolean).join(' · ');
      return '<button class="rank-line" data-rank="'+i+'"><span><b>'+ (i+1)+'. '+esc(g.unit.title)+'</b><small>'+end+'</small></span>'+
        '<span class="rank-sub">'+esc(detail)+'</span>'+
        (['top','fresh','repeat','long','under'].includes(mode)?'<i><em style="width:'+Math.round(Number(value)/Math.max(1,Number(rowValue(ranks[0],mode)[0]))*100)+'%"></em></i>':'')+'</button>';
    }).join('')||'<p class="quiet">'+(result.plan.active.size&&mode==='priority'?'오답에 테마나 세부 개념을 연결하면 주제별로 표시됩니다.':'이 조건에 해당하는 개념이 없습니다.')+'</p>';
    el('diag-ranking').querySelectorAll('[data-rank]').forEach(b=>b.onclick=()=>focusGroup(ranks[+b.dataset.rank]));
    showDetail(ranks[0]||result.groups.find(g=>g.wrong));
    const report=subjectReport(result,changes);
    el('diag-comparison').hidden=!report;
    el('diag-trend').innerHTML=report;
    coverage();guard(recovery)();guard(saved)();
  }
  draw();
  if(restored.deep){
    const g=result.groups.find(g=>g.unit.key===restored.detailKey);
    if(g){showDetail(g);el('deep').open=true;el('diag-more').open=true}
  }
}
