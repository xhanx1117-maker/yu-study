import {icon} from './interface.js';
import {bookThemeText,$,esc,guard,notice} from './ui.js';
import {studyDay} from './study-events.js';
import {worksheetHistory} from './home-recent.js';
import {gradeSummary} from './paper-grading.js';
import {reviewQueue} from './review-plan.js';
import {openPrint} from './print-ui.js';
import {change} from './db.js';
import {subjects,record} from './model.js';


const metric=(value,label)=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>';
export function recentHomeWrong(s,documents){
  const docs=new Map(documents.map(d=>[d.id,d])),latest=new Map(),recentWrong=[];
  for(const event of s.events){
    if(!latest.has(event.q)||event.date>latest.get(event.q))latest.set(event.q,event.date||'');
  }
  for(const question of s.questions){
    const doc=docs.get(question.doc);
    if(!doc||!latest.has(question.id))continue;
    const at=latest.get(question.id);
    if(recentWrong.length===3&&at<=recentWrong[2].at)continue;
    const before=recentWrong.findIndex(row=>row.at<at);
    recentWrong.splice(before<0?recentWrong.length:before,0,{doc,question,at});
    if(recentWrong.length>3)recentWrong.pop();
  }
  return recentWrong;
}
export function homeMetrics(log,today=studyDay(new Date())){
  let wrong=0,solved=0;
  for(const row of log)if(row.day===today){
    if(row.kind==='wrong')wrong++;
    if(row.kind==='solved')solved++;
  }
  return metric(wrong,'기록한 오답')+metric(solved,'풀이 완료');
}
export function homeOverview(log){
  const day=new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Seoul'}).format(new Date());
  return '<section class="home-overview"><div class="overview-caption"><span><i></i><span data-home-date>'+esc(day)+'</span></span><button id="home-target" class="exam-banner" aria-label="목표시험 날짜 설정"></button></div><div class="overview-content"><div><button id="home-history">오늘의 학습'+icon('arrow',14)+'</button>'+
    '</div><dl class="metrics today-metrics">'+
    homeMetrics(log)+'</dl></div><div id="home-daily"></div></section>'+
    '<form id="home-search" class="home-search">'+icon('search')+'<input type="search" id="home-query" aria-label="기출문제 검색" placeholder="시험명, 연도, 과목으로 기출 찾기"><button type="submit">검색</button></form>'+
    '<div class="home-actions">'+[['bank','library','문제은행'],['weak','weak','AI 약점 진단'],['next','layers','다음 시험지 추천'],['mock','mock','실전 동형 모의고사']].map(([id,symbol,label])=>'<button id="home-'+id+'">'+icon(symbol)+'<span>'+label+'</span></button>').join('')+'</div>';
}

const historyView={subject:'',period:'7일',custom:[],limit:30};
export const historySnapshot=()=>({...historyView,custom:[...historyView.custom]});
export function restoreHistory(saved){if(saved)Object.assign(historyView,saved)}
export async function mountHistory(app,s,hooks){
  const [{historyCounts,rangeFor},{bindRange,rangeControls,trendChart},{resourcesFor}]=await Promise.all([
    import('./diagnosis-model.js'),import('./diagnosis-ui.js'),import('./resource-store.js')]);
  const resources=await resourcesFor(s);if(!hooks.active())return;
  const docs=new Map(s.documents.map(d=>[d.id,d])),attempts=[];
  const focus=[];
  const selectCounts=historyCounts(s,docs,resources,row=>focus.push(row)),today=studyDay(new Date());
  const {mountFocus}=await import('./history-focus.js');
  if(!hooks.active())return;
  for(const a of s.sessions)if(a.grading||a.solvedAt){
    const d=docs.get(a.doc);if(!d||d.deleted)continue;
    const grade=gradeSummary(a);
    attempts.push({date:a.solvedAt||a.grading?.updated,subjects:[d.subject],title:d.title,score:grade?grade.correct+' / '+grade.total+' · '+grade.score+'점':a.grading?'부분 채점 · 오답 '+a.grading.wrong.length+'개':'풀이 완료 · 점수 미기록'});
  }
  for(const w of s.worksheets||[])if(w.attempts.length)for(const row of worksheetHistory(w,docs))attempts.push(row);
  for(const a of attempts)a.day=studyDay(a.date);
  attempts.sort((a,b)=>b.date.localeCompare(a.date));
  const logs=(s.outputLog||[]).map(e=>({...e,day:studyDay(e.at)}));
  let {subject,period,limit}=historyView;
  let range=rangeFor(period,today,historyView.custom);
  app.innerHTML='<div class="toolbar"><h1>학습 기록</h1><div class="row"><button id="history-coach">AI 학습 코치</button><button id="history-export">기간별 기록 추출</button></div></div>'+
    rangeControls('history',period)+'<div class="diag-subjects" aria-label="기록 과목">'+['',...subjects].map(v=>'<button data-h-sub="'+v+'" aria-pressed="'+(v===subject)+'">'+(v||'전체')+'</button>').join('')+'</div><div id="history-stats"></div><div id="history-focus"></div>'+
    '<div class="home-paths"><button id="history-weak">'+icon('weak')+'AI 약점 진단</button><button id="history-mock">'+icon('mock')+'실전 동형 모의고사</button></div><div class="row"><button id="history-review">오답 복습</button><button id="history-workbook">보관한 맞춤 문제지</button></div>'+
    '<section class="analysis-section"><h2>기간별 오답 변화</h2><div id="history-chart"></div></section><h2>풀이 회차</h2><div id="history-attempts" class="study-rows"></div><button id="history-more">회차 더 보기</button>';
  function draw(){
    Object.assign(historyView,{subject,period,limit,custom:period==='직접 지정'?range:[]});
    const result=selectCounts(subject,...range),m=result.total,inside=v=>v.day>=range[0]&&v.day<=range[1]&&(!subject||v.subjects.includes(subject));
    const list=attempts.filter(inside),outputs=logs.filter(inside);
    $('#history-stats').innerHTML='<dl class="diag-metrics">'+metric(list.length,'풀이 회차')+metric(m.wrong+'회','기록한 오답')+metric(outputs.length+'회','PDF 내보내기')+'</dl><p class="denominator">전체 채점 '+m.tested+'건 · 정답 '+m.correct+'건 · 정답률 '+(result.accuracy===null?'—':result.accuracy+'%')+'</p>';
    mountFocus($('#history-focus'),focus,docs,subject,range,m,hooks.openReader);
    $('#history-chart').innerHTML=trendChart(result.days,...range);
    $('#history-attempts').innerHTML=list.slice(0,limit).map(a=>{
      const part=subject&&a.scores?.get(subject);
      return '<div><strong>'+esc(a.title)+'</strong><span>'+esc(a.day+' · '+(part?subject+' '+part:a.score))+'</span></div>';
    }).join('')||'<p class="empty">이 기간에 저장한 풀이 회차가 없습니다.</p>';
    $('#history-more').hidden=limit>=list.length;
  }
  bindRange(app,'history',period,(p,r)=>{period=p;range=r;limit=30;draw()},historyView.custom);
  app.querySelectorAll('[data-h-sub]').forEach(b=>b.onclick=()=>{subject=b.dataset.hSub;app.querySelectorAll('[data-h-sub]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));limit=30;draw()});
  $('#history-weak').onclick=()=>hooks.go('취약 영역');$('#history-mock').onclick=()=>hooks.go('실전 모의고사');
  $('#history-review').onclick=()=>hooks.go('오늘의 복습');$('#history-workbook').onclick=()=>hooks.go('맞춤 문제지');
  $('#history-coach').onclick=guard(async()=>{const {openStudyCoach}=await import('./study-coach-ui.js');return openStudyCoach({subject,range},hooks)});
  $('#history-export').onclick=guard(async()=>{const m=await import('./study-ui.js');if(hooks.active())return m.openStudyLog(hooks.refresh,s,{subject,period,range})});$('#history-more').onclick=()=>{limit+=30;draw()};draw();
}

export function mountReview(app,s,index,hooks,mode){
  if(mode==='취약 영역')return import('./diagnosis-ui.js').then(m=>m.mountDiagnosis(app,s,index,hooks));
  const today=studyDay(new Date()),queue=reviewQueue(index.rows,s.reviews,today);
  const print=rows=>openPrint(s,rows,{themeIds:[]});
  const due=queue.filter(e=>e.late>=0),week=queue.filter(e=>e.late>=-6),repeated=queue.filter(e=>e.row.count>1);
  app.innerHTML='<h1>'+esc(mode==='오늘의 복습'?'오답 복습':mode)+'</h1><div class="bank-filters"><label>대상<select id="review-kind"><option value="due">오늘·밀린 복습</option><option value="week">앞으로 7일 · 밀린 복습 포함</option><option value="repeated">반복 오답</option><option value="all">미숙지 전체</option></select></label>'+
    '<label>문항 수<input type="number" id="review-limit" min="1" max="300" value="20"></label><button id="review-print" class="primary">A4 문제지 만들기</button></div>'+
    '<p id="review-count" class="sub"></p><div id="review-items" class="study-rows"></div>';
  if(mode==='맞춤 문제지')$('#review-kind').value=repeated.length?'repeated':'all';
  let selected=[];
  function draw(){
    const limit=Number($('#review-limit').value),set=({due,week,repeated,all:queue})[$('#review-kind').value];
    selected=Number.isInteger(limit)&&limit>=1&&limit<=300?set.slice(0,limit):[];
    $('#review-print').disabled=!selected.length;
    $('#review-count').textContent=set.length+'문항 중 '+selected.length+'문항 선택';
    $('#review-items').innerHTML=selected.map(({row,due},i)=>'<div><strong>'+esc(row.doc.title)+' · '+row.question.number+'번</strong><span>'+bookThemeText(row.linked[0],row.linked[0]?.title||'미분류')+' · 오답 '+row.count+'회 · 복습일 '+due+'</span>'+
      (mode==='오늘의 복습'?'<div class="row"><button data-result="정답" data-i="'+i+'">다시 맞힘</button><button data-result="오답" data-i="'+i+'">다시 틀림</button></div>':'')+'</div>').join('')||'<p class="empty">현재 조건에 해당하는 복습 문항이 없습니다.</p>';
  }
  $('#review-kind').onchange=draw;$('#review-limit').oninput=draw;$('#review-print').onclick=guard(()=>print(selected.map(e=>e.row)));
  $('#review-items').onclick=guard(async e=>{
    const b=e.target.closest('[data-result]');if(!b||b.disabled)return;
    const {row}=selected[Number(b.dataset.i)],outcome=b.dataset.result,when=new Date().toISOString();b.disabled=true;
    await change(v=>{
      const q=v.questions.find(q=>q.id===row.id),d=v.documents.find(d=>d.id===row.doc.id&&!d.deleted);
      if(!q||!d)throw Error('문항이 변경되었습니다. 다시 열어 주세요.');
      const last=items=>items.filter(r=>r.q===q.id&&r.outcome).map(r=>r.date+'|'+r.id).sort().at(-1);
      if(last(v.reviews)!==last(s.reviews))throw Error('다른 창에서 복습 결과가 바뀌었습니다.');
      v.reviews.push({id:crypto.randomUUID(),q:q.id,date:when,outcome});
      if(outcome==='오답'){
        const session=crypto.randomUUID();v.sessions.push({id:session,doc:d.id,date:when,kind:'review'});
        record(v,d,session,[q.number]);
      }
    });
    await hooks.refresh();notice('복습 결과를 저장했습니다.');
  });draw();
}
