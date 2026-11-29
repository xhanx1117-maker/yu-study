import {icon} from './interface.js';
import {$,esc,guard,notice} from './ui.js';
import {studyDay,periodRange} from './study-events.js';
import {queryStudy} from './study-query.js';
import {gradeSummary} from './paper-grading.js';
import {reviewQueue,weakThemes} from './review-plan.js';
import {openPrint} from './print-ui.js';
import {change} from './db.js';
import {record} from './model.js';
import {openStudyLog} from './study-ui.js';
import {coverage} from './topic-model.js';

const metric=(value,label)=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>';
export function homeOverview(s,rows,log){
  const today=studyDay(new Date()), current=log.filter(r=>r.day===today);
  const due=reviewQueue(rows,s.reviews,today).filter(item=>item.late>=0).length;
  const target=s.targetExam;
  const days=target?.day?Math.round((Date.parse(target.day+'T12:00:00Z')-Date.parse(today+'T12:00:00Z'))/86400000):null;
  const progress=Number.isFinite(days)?'<span class="target-tag">'+esc(target.name)+' · '+(days===0?'D-day':days>0?'D−'+days:'D+'+Math.abs(days))+'</span>':'';
  const day=new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Seoul'}).format(new Date());
  return '<section class="home-overview"><div class="overview-caption"><span><i></i>'+esc(day)+'</span>'+progress+'</div><div class="overview-content"><div><h2>오늘의 학습</h2>'+
    '<button class="hero-action" id="home-review">'+(due?'복습 '+due+'문항 열기':'오늘의 복습')+icon('arrow',16)+'</button></div><dl class="metrics">'+metric(due,'복습할 문항')+
    metric(current.filter(r=>r.kind==='wrong').length,'기록한 오답')+metric(current.filter(r=>r.kind==='solved').length,'풀이 완료')+'</dl></div></section>'+
    '<form id="home-search" class="home-search">'+icon('search')+'<input type="search" id="home-query" aria-label="기출문제 검색" placeholder="시험명, 연도, 과목으로 기출 찾기"><button type="submit">검색</button></form>'+
    '<div class="home-actions">'+[['bank','library','문제은행'],['weak','weak','약점 진단'],['workbook','print','맞춤 문제지'],['notes','cards','개념노트'],['mock','mock','모의고사']].map(([id,symbol,label])=>'<button id="home-'+id+'">'+icon(symbol)+'<span>'+label+'</span></button>').join('')+'</div>';
}

export async function mountHistory(app,s,hooks){
  const [from,to]=periodRange('최근 7일');
  const rows=await queryStudy(from,to);
  if(!hooks.active())return;
  const days=new Map();
  for(const r of rows){const d=days.get(r.day)||{wrong:0,solved:0};if(r.kind==='wrong')d.wrong++;if(r.kind==='solved')d.solved++;days.set(r.day,d)}
  const daily=Array.from({length:7},(_,i)=>new Date(Date.parse(from+'T12:00:00Z')+i*86400000).toISOString().slice(0,10));
  const max=Math.max(1,...Array.from(days.values(),d=>d.wrong));
  const docs=new Map(s.documents.map(d=>[d.id,d]));
  const attempts=s.sessions.filter(a=>a.grading||a.solvedAt).sort((a,b)=>(b.grading?.updated||b.solvedAt||'').localeCompare(a.grading?.updated||a.solvedAt||''));
  app.innerHTML='<div class="toolbar"><h1>학습 기록</h1><button id="history-export">기간별 기록 추출</button></div>'+
    '<h2>최근 7일 오답 기록</h2><div class="week-chart">'+daily.map(day=>{const item=days.get(day);return '<div><strong>'+(item?.wrong||0)+'</strong><i style="height:'+Math.round((item?.wrong||0)/max*44)+'px"></i><small>'+day.slice(5).replace('-','/')+'</small></div>'}).join('')+'</div>'+
    '<h2>최근 풀이 회차</h2><div class="study-rows">'+(attempts.slice(0,40).map(a=>{const d=docs.get(a.doc),grade=gradeSummary(a);
      return '<div><strong>'+esc(d?.title||'보관된 시험')+'</strong><span>'+esc(studyDay(a.grading?.updated||a.solvedAt))+' · '+
        (grade?grade.correct+' / '+grade.total+' · '+grade.score+'점':a.grading?'부분 채점 · 오답 '+a.grading.wrong.length+'개':'풀이 완료 · 점수 미기록')+'</span></div>'}).join('')||
    '<p class="empty">시험지에서 오답을 저장하거나 전체 채점을 완료하면 회차별 기록이 쌓입니다.</p>')+'</div>';
  $('#history-export').onclick=guard(()=>openStudyLog(hooks.refresh,s));
}

export function mountReview(app,s,index,hooks,mode){
  const today=studyDay(new Date()),queue=reviewQueue(index.rows,s.reviews,today);
  const groups=weakThemes(index.rows,today);
  const print=rows=>openPrint(s,rows,{themeIds:[]});
  const due=queue.filter(e=>e.late>=0),week=queue.filter(e=>e.late>=-6),repeated=queue.filter(e=>e.row.count>1);
  if(mode==='취약 영역'){
    app.innerHTML='<h1>약점 진단</h1><p class="sub">기기에 기록된 반복 오답 문항 수, 최근 7일 오답, 누적 횟수 순입니다.</p>'+
      (groups.map((g,i)=>'<section class="insight-row"><small>'+esc(g.subject)+'</small><h2>'+esc(g.title)+'</h2>'+
        '<p>고유 '+g.rows.length+'문항 · 반복 '+g.repeated+'문항 · 최근 7일 '+g.recent+'회 · 누적 '+g.events+'회</p><details><summary>근거 문항</summary>'+
        g.rows.map(r=>'<p>'+esc(r.doc.title)+' · '+r.question.number+'번 · '+r.count+'회</p>').join('')+'</details>'+
        '<div class="row"><button data-print-group="'+i+'">이 문항으로 A4 출력</button><button data-diagnose="'+i+'">ChatGPT로 근거 분석</button></div></section>').join('')||'<p class="empty">오답을 기록하면 과목과 교재 테마별로 근거 문항을 확인할 수 있습니다.</p>');
    app.querySelectorAll('[data-print-group]').forEach(b=>b.onclick=guard(()=>print(groups[Number(b.dataset.printGroup)].rows)));
    app.querySelectorAll('[data-diagnose]').forEach(b=>b.onclick=guard(async()=>{
      const {openExchange,notebookSources}=await import('./exchange-ui.js');
      await openExchange(await notebookSources(s,groups[Number(b.dataset.diagnose)].rows),'diagnosis');
    }));
    const evidencePanel=document.createElement('section');evidencePanel.className='insight-row';app.querySelector('h1').nextElementSibling.after(evidencePanel);
    import('./resource-store.js').then(async({resourcesFor})=>{
      const r=await resourcesFor(s),{recoveryEvidence}=await import('./related-study.js');if(!evidencePanel.isConnected)return;
      const evidence=recoveryEvidence(s,index.rows,r);
      evidencePanel.innerHTML='<h2>다시 풀어 확인한 문항</h2><p>기존 오답 '+evidence.total+'문항 중 같은 문항 재정답 '+evidence.same+'문항 · 다른 시험의 같은 개념에서 정답 근거가 있는 오답 '+evidence.transfer+'문항</p><small>마지막 오답 이후 기록을 봅니다. 다른 시험은 테마·개념이 일치하고 전체 채점이 끝난 경우에 포함합니다.</small>';
    }).catch(e=>{if(evidencePanel.isConnected)evidencePanel.textContent=e.message});
    const stats=coverage(s,index);
    app.insertAdjacentHTML('beforeend','<h2>개념별 학습 범위</h2><label>표시할 범위<select id="coverage-filter"><option value="all">전체</option><option value="unseen">풀이 근거 없음</option><option value="light">전체 채점 3문항 미만</option><option value="exam">기출에 분류한 개념</option></select></label><div id="coverage-list"></div><button id="coverage-more" hidden>더 보기</button>');
    let limit=16;
    function drawCoverage(){
      const mode=$('#coverage-filter').value;
      const shown=stats.filter(g=>mode==='all'||mode==='unseen'&&!g.answered.size||mode==='light'&&g.tested<3||mode==='exam'&&g.sources.size);
      $('#coverage-more').hidden=shown.length<=limit;
      $('#coverage-list').innerHTML=shown.slice(0,limit).map(g=>'<details class="box"><summary>'+esc(g.subject+' · '+g.label)+' · '+(g.tested?'전체 채점 '+g.tested+'건':g.answered.size?'부분 기록만 있음':'풀이 근거 없음')+'</summary>'+
        '<p>전체 채점 회차의 정답률 · '+(g.tested?Math.round(100*g.correct/g.tested)+'% ('+g.correct+'/'+g.tested+')':'분모 미확보')+'</p><p>최근 7일 오답 '+g.recent7+'회 · 30일 '+g.recent30+'회 · 누적 '+g.wrong+'회</p>'+
        '<p>다시 맞힌 복습 '+g.reviewCorrect+' / '+g.reviews+'회 · 마지막 기록 '+esc(studyDay(g.last)||'없음')+'</p>'+
        '<p>직접 분류한 공식 기출 '+g.sources.size+'문항 · '+g.editions.size+'개 시험'+(g.years.size?' · '+[...g.years].sort((a,b)=>b[0].localeCompare(a[0])).map(([y,ids])=>y+'년 '+ids.size+'회').join(', '):'')+'</p>'+
        (g.reasons.size?'<p>직접 기록한 오답 원인 · '+[...g.reasons].map(([r,n])=>esc(r)+' '+n+'회').join(', ')+'</p>':'')+'</details>').join('')||'<p class="empty">교재 목차를 가져오거나 공식 문항에 테마·개념을 지정하면 학습 범위를 볼 수 있습니다.</p>';
    }
    $('#coverage-filter').onchange=()=>{limit=16;drawCoverage()};$('#coverage-more').onclick=()=>{limit+=16;drawCoverage()};drawCoverage();
    return;
  }
  app.innerHTML='<h1>'+esc(mode)+'</h1><div class="bank-filters"><label>대상<select id="review-kind"><option value="due">오늘·밀린 복습</option><option value="week">앞으로 7일 · 밀린 복습 포함</option><option value="repeated">반복 오답</option><option value="all">미숙지 전체</option></select></label>'+
    '<label>문항 수<input type="number" id="review-limit" min="1" max="300" value="20"></label><button id="review-print" class="primary">A4 문제지 만들기</button></div>'+
    '<p id="review-count" class="sub"></p><div id="review-items" class="study-rows"></div>';
  if(mode==='맞춤 문제지')$('#review-kind').value=repeated.length?'repeated':'all';
  let selected=[];
  function draw(){
    const limit=Number($('#review-limit').value),set=({due,week,repeated,all:queue})[$('#review-kind').value];
    selected=Number.isInteger(limit)&&limit>=1&&limit<=300?set.slice(0,limit):[];
    $('#review-print').disabled=!selected.length;
    $('#review-count').textContent=set.length+'문항 중 '+selected.length+'문항 선택';
    $('#review-items').innerHTML=selected.map(({row,due},i)=>'<div><strong>'+esc(row.doc.title)+' · '+row.question.number+'번</strong><span>'+esc(row.linked[0]?.title||'미분류')+' · 오답 '+row.count+'회 · 복습일 '+due+'</span>'+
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
