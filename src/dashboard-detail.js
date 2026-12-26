import {renderRecent} from './workbook-ui.js';
import {analysisArchive} from './analysis-policy.js';
import {notebookIndex} from './notebook-model.js';
import {exposureRates,percentage} from './performance.js';
import {mountLoop} from './history-loop.js';
import {icon} from './interface.js';
import {bookThemeText,$,esc,guard,notice} from './ui.js';
import {studyDay} from './study-events.js';
import {worksheetHistory} from './home-recent.js';
import {gradeSummary,uncertainNumbers} from './paper-grading.js';
import {reviewQueue,reviewEvidence} from './review-plan.js';
import {setStatus} from './notebook-model.js';
import {topicLabel} from './b5-types.js';
import {change} from './db.js';
import {subjects,record} from './model.js';
import {metric,historyView} from './study-dashboard.js';
import {themeHistory} from './theme-history.js';
import {mountThemeHistory} from './theme-history-ui.js';

function exposureTable(attempts,scope){
  const data=exposureRates(attempts,scope);
  if(!data.length)return '<p class="quiet">전체 채점한 시험지에서 첫 풀이와 재풀이를 구분해요.</p>';
  const cell=r=>r.total?percentage(r.correct,r.total)+'%<small>'+r.correct+' / '+r.total+'</small>':'—';
  return '<div class="period-report"><table aria-label="풀이별 정답률"><thead><tr><th scope="col">과목</th><th scope="col">첫 풀이</th><th scope="col">재풀이</th></tr></thead><tbody>'+
    data.sort((a,b)=>subjects.indexOf(a.subject)-subjects.indexOf(b.subject)).map(row=>
      '<tr><th scope="row">'+esc(row.subject)+'</th><td>'+cell(row.first)+'</td><td>'+cell(row.repeat)+'</td></tr>').join('')+
    '</tbody></table><p>이 기간에 푼 문항 중 이전에 채점한 적이 있는 문항은 재풀이에 포함해요. 한 회차에 같은 문항이 여러 번 나오면 한 번만 세고, 한 번이라도 틀렸으면 오답으로 봐요.</p></div>';
}

export async function mountHistory(app,s,hooks,prepared){
  const [{historyCounts,rangeFor},{bindRange,rangeControls},{resourcesFor}]=await Promise.all([
    import('./diagnosis-model.js'),import('./diagnosis-ui.js'),import('./resource-store.js')]);
  const resources=prepared||await resourcesFor(s);if(!hooks.active())return;
  const all=s;
  s=analysisArchive(s);
  const docs=new Map(s.documents.map(d=>[d.id,d])),attempts=[];
  const focus=[];
  const themes=themeHistory(s,docs,resources);
  const selectCounts=historyCounts(s,docs,resources,row=>focus.push(row),themes.add),today=studyDay(new Date());
  const [{mountFocus,mountRetests},{retestHistory,timeHistory}]=await Promise.all([import('./history-focus.js'),import('./retest-history.js')]);
  const retests=retestHistory(s,docs,resources);
  if(!hooks.active())return;
  const roundCounts=new Map();
  for(const a of all.sessions){
    if(a.kind==='worksheet')continue;
    const d=docs.get(a.doc);if(!d||d.deleted)continue;
    // Count blank rounds too, in the same order as the reader's round picker.
    const number=(roundCounts.get(a.doc)||0)+1;roundCounts.set(a.doc,number);
    if(!a.grading&&!a.solvedAt)continue;
    const grade=gradeSummary(a);
    attempts.push({doc:d.hash&&!d.libraryHidden?d.id:null,attempt:a.id,number,flags:uncertainNumbers(a).size,date:a.solvedAt||a.grading?.updated,subjects:[d.subject],title:d.title,score:grade?grade.correct+' / '+grade.total+' · '+grade.score+'점':a.grading?'부분 채점 · 오답 '+a.grading.wrong.length+'개':'풀이 완료 · 점수 미기록'});
  }
  for(const w of all.worksheets||[])if(w.attempts.length)for(const row of worksheetHistory(w,docs))attempts.push(row);
  for(const a of attempts)a.day=studyDay(a.date);
  attempts.sort((a,b)=>b.date.localeCompare(a.date));
  let {subject,period,limit}=historyView;
  let range=rangeFor(period,today,historyView.custom);
  app.innerHTML='<div class="toolbar"><h1>학습 기록</h1><div class="row"><button id="history-analysis">회차별 분석 설정</button><button id="history-coach">AI 학습 코치</button><button id="history-export">기간별 기록 추출</button></div></div>'+
    rangeControls('history',period)+'<div class="diag-subjects" aria-label="기록 과목">'+['',...subjects].map(v=>'<button data-h-sub="'+esc(v)+'" aria-pressed="'+(v===subject)+'">'+esc(v||'전체')+'</button>').join('')+'</div><div id="history-papers" hidden></div><div id="history-stats"></div>'+
    '<details id="history-trend" class="analysis-section"><summary>'+icon('weak',17)+'첫 풀이와 재풀이 정답률</summary><div id="history-chart"></div></details>'+
    '<section id="history-loop"></section><section id="history-themes" aria-label="교재 테마 분석"></section><div id="history-focus"></div><div id="history-retests"></div>'+
    '<div class="home-paths"><button id="history-weak">'+icon('weak')+'AI 약점 진단</button><button id="history-mock">'+icon('mock')+'실전 동형 모의고사</button><button id="history-review">'+icon('review')+'오답 복습</button><button id="history-workbook">'+icon('layers')+'보관한 맞춤 문제지</button></div>'+
    '<h2>풀이 회차</h2><div id="history-attempts" class="study-rows"></div><button id="history-more">회차 더 보기</button>';
  const loop=mountLoop($('#history-loop'),s,hooks,resources,historyView);
  const panel=mountThemeHistory($('#history-themes'),themes,resources,hooks,historyView);
  const trend=$('#history-trend');
  trend.open=historyView.trend??false;
  function compare(){
    const target=$('#history-chart');
    if(!trend.isConnected||trend.hidden||!trend.open)return;
    const key=JSON.stringify([subject,...range]);
    if(target.dataset.scope===key)return;
    target.innerHTML=exposureTable(loop.getIndex().attempts,{subject,from:range[0],to:range[1]});
    target.dataset.scope=key;
  }
  trend.ontoggle=()=>{if(trend.isConnected){historyView.trend=trend.open;compare()}};
  function draw(changed=false){
    Object.assign(historyView,{subject,period,limit,custom:period==='직접 지정'?range:[]});
    const result=selectCounts(subject,...range),m=result.total,inside=v=>v.day>=range[0]&&v.day<=range[1]&&(!subject||v.subjects.includes(subject));
    const list=attempts.filter(inside);
    const excluded=new Set((all.studyModes||[]).filter(m=>m.mode==='off').map(m=>m.id));
    const counted=a=>!excluded.has((a.sheet?'sheet:':'paper:')+a.attempt);
    const flags=focus.filter(r=>!r.reason&&r.day>=range[0]&&r.day<=range[1]&&(!subject||subject===r.subject)).length;
    $('#history-stats').hidden=!attempts.length&&!focus.length&&!m.wrong&&!m.tested;
    const rate=result.accuracy===null?'':' data-graded style="--accuracy:'+result.accuracy+'%"';
    $('#history-stats').innerHTML='<dl class="diag-metrics"'+rate+'>'+metric(result.accuracy===null?'—':result.accuracy+'%','정답률')+
      metric(m.tested?(m.tested-m.correct)+' / '+m.tested:'—','오답 / 전체 문항')+metric(m.correct?flags+' / '+m.correct:'—','△ / 정답')+'</dl>';
    loop.show(subject,range);
    panel.show(range,changed);
    mountFocus($('#history-focus'),focus,docs,subject,range,hooks.openReader);
    mountRetests($('#history-retests'),retests(subject,range),timeHistory(list.filter(counted),subject),docs,hooks.openReader);
    trend.hidden=!m.tested;
    compare();
    renderRecent($('#history-papers'),all,{subject,refresh:hooks.refresh,history:true});
    const attemptsHost=$('#history-attempts');
    const displayed=list.slice(0,limit);
    attemptsHost.innerHTML=displayed.map((a,i)=>{
      const part=subject&&a.scores?.get(subject);
      const flags=part?a.subjectFlags.get(subject):a.flags;
      const times=(subject?[subject]:a.subjects).filter(n=>a.minutes?.[n]).map(n=>n+' '+a.minutes[n]+'분');
      const text='<strong>'+esc(a.title)+' <b>'+a.number+'회</b></strong><span>'+
        esc((counted(a)?'':'분석 제외 · ')+a.day+' · '+(part?subject+' '+part:a.score)+(flags?' · △ '+flags:'')+(times.length?' · '+times.join(' · '):''))+'</span>';
      return a.attempt&&(a.sheet||a.doc&&hooks.openRound)?
        '<button data-round-index="'+i+'">'+text+icon('chevron',17)+'</button>':'<div>'+text+'</div>';
    }).join('')||(attempts.length?
      '<section class="study-empty"><p>이 기간과 과목에 저장된 회차가 없어요.</p><button data-all-rounds>전체 기록 보기</button></section>':
      '<section class="study-empty">'+icon('history',26)+'<h3>저장한 회차를 다시 열 수 있어요</h3>'+
      '<p>시험지에서 ‘표시만 저장’을 누르면 풀이 회차가 여기에 남아요. 전체 채점을 마치면 점수도 보여요.</p><button data-library>자료실 열기</button></section>');
    attemptsHost.onclick=guard(async event=>{
      if(event.target.closest('[data-library]'))return hooks.enterLibrary('');
      if(event.target.closest('[data-all-rounds]')){
        app.querySelector('[data-h-sub=""]').click();
        app.querySelector('[data-period="전체"]').click();
        return;
      }
      const button=event.target.closest('[data-round-index]');if(!button)return;
      const row=displayed[Number(button.dataset.roundIndex)];
      if(row.doc)return hooks.openRound(row.doc,row.attempt);
      const {openSheet}=await import('./worksheet-ui.js');
      if(hooks.active()&&button.isConnected)await openSheet(row.sheet,hooks.refresh,row.attempt,hooks.active);
    });
    $('#history-more').hidden=limit>=list.length;
  }
  bindRange(app,'history',period,(p,r)=>{period=p;range=r;limit=30;draw(true)},historyView.custom);
  app.querySelectorAll('[data-h-sub]').forEach(b=>b.onclick=()=>{subject=b.dataset.hSub;app.querySelectorAll('[data-h-sub]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));limit=30;draw(true)});
  $('#history-weak').onclick=()=>hooks.go('취약 영역');$('#history-mock').onclick=()=>hooks.go('실전 모의고사');
  $('#history-review').onclick=()=>hooks.go('오늘의 복습');$('#history-workbook').onclick=()=>hooks.go('맞춤 문제지');
  $('#history-analysis').onclick=guard(async()=>{
    const {analysisControls}=await import('./analysis-controls.js');
    return analysisControls({subject,refresh:hooks.refresh,active:hooks.active});
  });
  $('#history-coach').onclick=guard(async()=>{const {openStudyCoach}=await import('./study-coach-ui.js');return openStudyCoach({subject,range},hooks)});
  $('#history-export').onclick=guard(async()=>{const m=await import('./study-ui.js');if(hooks.active())return m.openStudyLog(hooks.refresh,s,{subject,period,range})});$('#history-more').onclick=()=>{limit+=30;draw()};draw();
  return ()=>{loop.cancel();panel.cancel?.()};
}

export function mountReview(app,s,index,hooks,mode){
  if(mode==='취약 영역')return import('./diagnosis-ui.js').then(m=>m.mountDiagnosis(app,s,index,hooks));
  const active=analysisArchive(s);
  if(active!==s){s=active;index=notebookIndex(s)}
  const today=studyDay(new Date()),queue=reviewQueue(index.rows,reviewEvidence(s,index.rows),today,{archive:s});
  const intake=queue.filter(e=>e.intake);
  async function print(rows){
    const {openPrint}=await import('./print-ui.js');
    if(hooks.active())return openPrint(s,rows,{themeIds:[]});
  }
  const due=queue.filter(e=>e.late>=0),overdue=queue.filter(e=>e.late>=14),week=queue.filter(e=>e.late>=-6),repeated=queue.filter(e=>e.row.count>1);
  const stored=mode==='맞춤 문제지';
  app.innerHTML='<h1>'+esc(stored?'맞춤 문제지':'오답 복습')+'</h1>';
  if(!index.rows.length){
    if(!stored){
      app.insertAdjacentHTML('beforeend','<section class="study-empty">'+icon('review',26)+'<h2>아직 복습할 오답이 없어요</h2><p>채점할 때 저장한 오답을 모아 다시 풀고 결과를 기록할 수 있어요.</p><button data-library>자료실 열기</button></section>');
      app.querySelector('[data-library]').onclick=guard(()=>hooks.enterLibrary(''));
    }
    return;
  }
  const review=document.createElement(stored?'details':'section');
  if(stored){review.className='box new-worksheet';review.open=!s.worksheets?.length}
  app.append(review);
  review.innerHTML=(stored?'<summary>오답으로 새 문제지 만들기</summary>':'')+'<div class="bank-filters"><label>대상<select id="review-kind"><option value="intake">오늘 정리 ('+intake.length+')</option><option value="due">오늘·밀린 복습</option><option value="overdue">14일 이상 밀림 ('+overdue.length+')</option><option value="week">앞으로 7일 · 밀린 복습 포함</option><option value="repeated">반복 오답</option><option value="all">미숙지 전체</option></select></label>'+
    '<label>문항 수<input type="number" id="review-limit" min="1" max="300" value="20"></label><button id="review-print" class="primary">A4 문제지 만들기</button></div>'+
    '<p id="review-count" class="sub"></p><div id="review-items" class="study-rows"></div>';
  if(mode==='맞춤 문제지')$('#review-kind').value=repeated.length?'repeated':'all';
  if(!stored){
    $('#review-kind').value=intake.length?'intake':'due';
    review.insertAdjacentHTML('afterbegin','<p class="sub review-route">당일에 다시 맞혀도 내일 한 번 더 확인해요. 이후에는 반복 오답과 과목별 복습 결과에 따라 간격을 조정해요.</p>');
  }
  let selected=[];
  function draw(){
    const limit=Number($('#review-limit').value),set=({intake,due,overdue,week,repeated,all:queue})[$('#review-kind').value];
    selected=Number.isInteger(limit)&&limit>=1&&limit<=300?set.slice(0,limit):[];
    $('#review-print').disabled=!selected.length;
    $('#review-count').textContent=!Number.isInteger(limit)||limit<1||limit>300?'문항 수는 1~300 사이의 정수로 입력하세요.':set.length+'문항 중 '+selected.length+'문항 선택';
    $('#review-items').innerHTML=selected.map(({row,due,stage,streak},i)=>'<div><strong>'+esc(row.doc.title)+' · '+row.question.number+'번</strong><span>'+bookThemeText(row.linked[0],topicLabel(row.linked[0])||'미분류')+' · 오답 '+row.count+'회 · '+stage+(streak?' '+streak+'일':'')+' · 복습일 '+due+'</span>'+
      (mode==='오늘의 복습'?'<div class="row"><button data-result="부분 이해" data-i="'+i+'">부분 이해</button><button data-result="이해 완료" data-i="'+i+'">이해 완료</button><button data-result="정답" data-i="'+i+'">다시 맞힘</button><button data-result="오답" data-i="'+i+'">다시 틀림</button></div>':'')+'</div>').join('')||'<p class="empty">현재 조건에 해당하는 복습 문항이 없습니다.</p>';
  }
  $('#review-kind').onchange=draw;$('#review-limit').oninput=draw;$('#review-print').onclick=guard(()=>print(selected.map(e=>e.row)));
  $('#review-items').onclick=guard(async e=>{
    const b=e.target.closest('[data-result]');if(!b||b.disabled)return;
    const {row}=selected[Number(b.dataset.i)],outcome=b.dataset.result,when=new Date().toISOString();b.disabled=true;
    await change(v=>{
      const q=v.questions.find(q=>q.id===row.id),d=v.documents.find(d=>d.id===row.doc.id&&!d.deleted);
      if(!q||!d)throw Error('문항이 변경되었습니다. 다시 열어 주세요.');
      const last=items=>items.filter(r=>r.q===q.id&&(r.outcome||r.status)).map(r=>r.date+'|'+r.id).sort().at(-1);
      if(last(v.reviews)!==last(s.reviews))throw Error('다른 창에서 복습 결과가 바뀌었습니다.');
      if(outcome==='부분 이해'||outcome==='이해 완료'){
        setStatus(v,[q.id],outcome);return;
      }
      v.reviews.push({id:crypto.randomUUID(),q:q.id,date:when,outcome});
      if(outcome==='오답'){
        const session=crypto.randomUUID();v.reviews.at(-1).session=session;
        v.sessions.push({id:session,doc:d.id,date:when,kind:'review'});
        record(v,d,session,[q.number],when);
      }
    });
    await hooks.refresh();notice('복습 결과를 저장했습니다.');
  });draw();
}
