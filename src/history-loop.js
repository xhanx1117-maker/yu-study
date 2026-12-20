import {esc,guard,notice} from './ui.js';
import {recallByCode} from './b5-recall.js';
import {change} from './db.js';
import {performanceIndex,examKinds,exposureNames,inScope,performanceGroups,scopedMastery,targetMap,round1,markSummary,reviewComparison} from './performance.js';

const pct=v=>v==null?'—':v+'%';
const value=(n,unit)=>n==null?'—':n+unit;
const sign=(n,unit)=>n==null?'—':(n>0?'+':'')+n+unit;
const note=s=>'<p class="loop-note">'+esc(s)+'</p>';
const metric=(label,v)=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(v)+'</dd></div>';
const options=(entries,current)=>Object.entries(entries).map(([id,name])=>
  '<option value="'+esc(id)+'"'+(id===current?' selected':'')+'>'+esc(name)+'</option>').join('');
const picker=(name,id,items,current)=>'<label>'+name+'<select data-loop="'+id+'">'+options(items,current)+'</select></label>';
const modes={scores:'성적·시간',mastery:'유형·테마',training:'약점 훈련',final:'시험 직전'};
const clearText='선택한 조건에 확정 채점이 없어요. 기간을 늘리거나 시험지에서 전체 채점을 완료하세요.';

function scoreView(index,scope,size,targets){
  const rows=index.attempts.filter(a=>inScope(a,scope)).reverse();
  const groups=performanceGroups(index.attempts,scope,size,targets);
  const matched=reviewComparison(index.attempts,scope);
  const comparison=matched.length?'<details class="pace-list"><summary>같은 문항을 다시 풀었을 때</summary>'+
    matched.map(r=>note(r.subject+' · '+r.count+'문항 · '+pct(r.before)+' → '+pct(r.after)+' · 오답에서 △ 없이 정답 '+r.improved+'개 · 다시 틀림 '+r.stillWrong+'개 · 정답에서 오답 '+r.regressed+'개')).join('')+
    note('선택 범위에서 두 번 이상 채점한 같은 문항의 첫 결과와 마지막 결과를 비교해요. 같은 회차의 중복은 한 번만 세요.')+'</details>':'';
  const marked=markSummary(rows).filter(g=>g.wrong||g.uncertain);
  const counts=items=>Object.entries(items).sort((a,b)=>b[1]-a[1]).map(([k,n])=>k+' '+n).join(' · ');
  const causes=marked.length?'<details class="pace-list"><summary>오답 원인과 △ 정답</summary>'+
    marked.map(g=>note(g.subject+' · 오답 '+g.wrong+' · △ '+g.uncertain+' · 원인 미입력 '+g.withoutReason)+
      (counts(g.wrongReasons)?note('오답 · '+counts(g.wrongReasons)):'')+
      (counts(g.uncertainReasons)?note('△ · '+counts(g.uncertainReasons)):'')).join('')+'</details>':'';
  const cards=groups.map(g=>{
    const r=g.recent,p=g.previous;
    const shift=p.count?'직전 '+p.count+'회 대비 '+sign(g.accuracyChange,'%p')+
      (g.secondsChange!==null?' · 문항당 '+sign(g.secondsChange,'초'):''):'비교할 이전 회차 없음';
    return '<article><h3>'+esc(g.subject)+' · '+examKinds[g.kind]+'</h3><p class="loop-meta">'+
      exposureNames[g.exposure]+' · 최근 '+r.count+'회 중 시간 입력 '+r.timed+'회</p><dl>'+
      metric('정답률',pct(r.accuracy))+metric('문항당',value(r.seconds,'초'))+
      metric('25문항 환산',value(r.minutes25,'분'))+metric('목표 대비',sign(r.delta,'분'))+
      '</dl>'+note(shift)+(p.count&&p.timed&&r.timed?note('시간 입력 회차 정답률 '+pct(p.timedAccuracy)+' → '+pct(r.timedAccuracy)):'')+'</article>';
  }).join('');
  const records=rows.slice(0,40).map((r,i)=>{
    const delta=r.minutes25&&targets[r.subject]?round1(r.minutes25-targets[r.subject]):null;
    return '<button data-pace-attempt="'+i+'"><span><b>'+esc(r.subject+' · '+examKinds[r.kind])+'</b><small>'+
      esc(r.day+' · '+exposureNames[r.exposure]+' · '+r.title)+'</small></span><span><b>'+r.score+'점 · '+(r.minutes?r.minutes+'분':'시간 입력')+
      '</b><small>'+r.total+'문항 · '+(r.seconds?r.seconds+'초/문항'+(delta!==null?' · 환산 '+sign(delta,'분'):''):'△ '+r.flags)+'</small></span></button>';
  }).join('');
  return {rows,html:'<details class="loop-goals"><summary>25문항 목표 시간 · '+
    esc(Object.entries(targets).map(([k,v])=>k+' '+v+'분').join(' / '))+'</summary><div>'+
    Object.entries(targets).map(([k,v])=>'<label>'+k+'<input type="number" min="1" max="120" inputmode="numeric" data-target="'+k+'" value="'+v+'"></label>').join('')+
    '<button data-set-targets>저장</button></div>'+note('개인 연습용 기준이에요. 목표 대비 +는 더 걸린 시간이에요.')+'</details>'+
    (cards?'<div class="pace-grid">'+cards+'</div>'+note('확정 채점의 문항 수로 가중 평균해요. 시간 미입력은 속도 계산에서 제외해요.')+causes+comparison+
      '<details class="pace-list"><summary>회차별 실제 시간 · 입력 및 수정</summary>'+records+
      (rows.length>40?note('최근 40회까지 표시해요. 이전 기록은 위에서 기간을 좁혀 주세요.'):'')+'</details>':note(clearText))};
}
function masteryView(topics,limit){
  if(!topics.length)return note(clearText);
  return note('복합 문항은 주 유형에 한 번만 집계해요. 평가에는 처음 푼 문항 중 △ 없이 맞힌 비율을 써요. 첫 풀이 5문항 미만은 판단을 보류해요.')+
    '<div class="mastery-list"><div class="loop-row loop-head"><span>주 유형 · 교재 테마</span><span>풀이</span><span>오답</span><span>정답률</span><span>평가</span></div>'+
    topics.slice(0,limit).map((t,i)=>'<details><summary class="loop-row"><span><small>'+esc(t.subject)+'</small>'+esc(t.title)+'</span>'+
      '<span>'+t.total+'</span><span>'+t.wrong+'</span><span>'+pct(t.accuracy)+'</span><span class="level" data-level="'+t.status+'">'+t.status+'</span></summary>'+
      '<div class="loop-evidence"><dl>'+metric('최초 '+t.first+'문항',pct(t.freshAccuracy))+metric('재풀이 '+t.repeats+'문항',pct(t.repeatAccuracy))+
      metric('최근 '+t.recentCount+'문항',pct(t.recentAccuracy))+metric('반복 오답',t.repeatedWrong+'회')+'</dl>'+
      note('△ 정답 '+t.flags+'회 · 오답 후 다시 맞힘 '+t.recovered+'회 · 마지막 복습 '+(t.lastReview||'기록 없음'))+
      (t.duplicates?note('같은 회차 중복 '+t.duplicates+'문항은 재풀이에서 제외해요.'):'')+
      (t.freshChange!==null?note('새 문항 직전 5개 '+pct(t.previousFreshAccuracy)+' → 최근 5개 '+pct(t.recentFreshAccuracy)):'')+
      (t.code?note(recallByCode[t.code]):'')+
      (t.theme?'<button data-focus-type="'+i+'">이 유형으로 훈련</button>':'')+
      '</div></details>').join('')+'</div>'+
      (topics.length>limit?'<button data-loop-more>유형 더 보기 · '+(topics.length-limit)+'개 남음</button>':'')+
      note('첫 풀이에서 △ 없이 맞힌 비율이 50% 미만이면 집중, 75% 미만은 취약, 90% 미만은 양호, 그 이상은 안정으로 표시해요.');
}
export function mountLoop(host,s,hooks,resources,view){
  let index,scope={},targets=targetMap(s.paceTargets),size=view.paceSize||5,tab=view.loopTab||'scores',limit=12;
  let kind=view.loopKind||'',exposure=view.loopExposure||'',life;
  host.innerHTML='<details class="learning-loop"><summary>실전 성적과 복습 <span>풀이 시간 · 풀이법 유형 · 약점 훈련</span></summary>'+
    '<div class="loop-content"><div class="loop-tabs" role="group" aria-label="실전 성적과 복습">'+
    Object.entries(modes).map(([key,label])=>'<button data-loop-tab="'+key+'">'+label+'</button>').join('')+
    '</div><div class="loop-filters"></div><div class="loop-body"></div></div></details>';
  const panel=host.firstElementChild,body=host.querySelector('.loop-body'),filters=host.querySelector('.loop-filters');
  const store=()=>Object.assign(view,{loopOpen:panel.open,loopTab:tab,loopKind:kind,loopExposure:exposure,paceSize:size});
  const getIndex=()=>index??=performanceIndex(s,resources);
  function draw(focus){
    life?.abort();if(!panel.open||!host.isConnected)return;
    life=new AbortController();const {signal}=life;
    getIndex();
    store();
    for(const b of host.querySelectorAll('[data-loop-tab]'))b.setAttribute('aria-pressed',String(tab===b.dataset.loopTab));
    const choose=tab==='scores'||tab==='mastery';
    filters.hidden=!choose;
    filters.innerHTML=choose?picker('시험 종류','kind',{'':'전체',...examKinds},kind)+
      picker('풀이 구분','exposure',{'':'전체',...exposureNames},exposure)+
      (tab==='scores'?picker('비교','size',{5:'최근 5회',10:'최근 10회'},String(size)):''):'';
    const selection=choose?{...scope,kind,exposure}:scope;
    body.onclick=null;
    if(tab==='scores'){
      const {html,rows}=scoreView(index,selection,size,targets);body.innerHTML=html;
      body.onclick=guard(async e=>{
        if(e.target.closest('[data-set-targets]')){
          const next={};
          for(const input of body.querySelectorAll('[data-target]')){
            if(!input.value||!input.checkValidity()){input.reportValidity();input.focus();return}
            next[input.dataset.target]=Number(input.value);
          }
          await change(v=>{v.paceTargets=next});targets=next;
          if(!signal.aborted){draw();notice('목표 시간을 저장했어요.')}return;
        }
        const b=e.target.closest('[data-pace-attempt]');if(!b)return;
        const a=rows[+b.dataset.paceAttempt];
        if(a.sheet){
          const {openSheet}=await import('./worksheet-ui.js');
          if(!signal.aborted)return openSheet(a.sourceId,hooks.refresh,a.id,hooks.active);
        }else return hooks.openRound(a.sourceId,a.id);
      });
      return;
    }
    if(tab==='mastery'){
      const topics=scopedMastery(index,s,selection);
      body.innerHTML=masteryView(topics,limit);
      body.onclick=e=>{
        if(e.target.closest('[data-loop-more]')){limit+=24;draw();return}
        const button=e.target.closest('[data-focus-type]');
        if(button){tab='training';draw(topics[+button.dataset.focusType])}
      };return;
    }
    const {subject,from,to}=scope;
    body.innerHTML=note('학습 기록을 정리하고 있어요.');
    const task=tab==='training'?import('./weak-training-ui.js'):import('./final-review-ui.js');
    task.then(m=>{if(!signal.aborted)return m.show(body,{index,s,hooks,resources,subject,from,to,focus,signal})})
      .catch(error=>{if(!signal.aborted)body.innerHTML=note(error.message)});
  }
  host.querySelector('.loop-tabs').onclick=e=>{
    const b=e.target.closest('[data-loop-tab]');if(!b||b.dataset.loopTab===tab)return;
    tab=b.dataset.loopTab;draw();
  };
  filters.onchange=e=>{
    const {value,dataset}=e.target;
    if(dataset.loop==='kind')kind=value;
    if(dataset.loop==='exposure')exposure=value;
    if(dataset.loop==='size')size=Number(value);
    limit=12;draw();
  };
  panel.ontoggle=()=>{if(host.isConnected){store();draw()}};
  panel.open=!!view.loopOpen;
  return {getIndex,show(subject,[from,to]){scope={subject,from,to};limit=12;draw()},cancel(){life?.abort()}};
}
