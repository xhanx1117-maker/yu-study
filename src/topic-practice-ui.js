import {esc,guard,notice,modal} from './ui.js';
import {addResultReview,statusLine,renderRecent} from './workbook-ui.js';
import {icon} from './interface.js';
import {extraCategories} from './extra-topic-keys.js';
import {themes} from './model.js';
import {mixSides,mixOrder} from './practice-mix.js';
import {state} from './db.js';
import {guidePage,pageLabel} from './guide-catalog.js';
import {guideLinks,bindGuides} from './guide-ui.js';
import {bookletLabel} from './exam-identity.js';
import {practiceSubjects,newPracticeFilters,topicMatches,filterPractice,practiceDraft,restorePractice,practiceHistory,practiceIndex} from './topic-practice.js';
import {indexPractice,readPractice,savePractice,printPractice,resetPractice} from './topic-practice-store.js';
import {explainPractice,practiceRun} from './topic-practice-run.js';
import {openMockReading} from './mock-reading.js';

const size=40,fmt=n=>n.toLocaleString('ko-KR');
const options=(list,v,head='')=>(head?'<option value="">'+head+'</option>':'')+list.map(n=>'<option value="'+esc(n)+'" '+(String(n)===String(v)?'selected':'')+'>'+esc(n)+'</option>').join('');
const bareSubject=name=>practiceSubjects.includes(name)?name:'행정법';
const radio=(name,items,selected)=>'<div class="tp-segment">'+items.map(v=>'<button data-'+name+'="'+v+'" aria-pressed="'+(selected===v)+'">'+v+'</button>').join('')+'</div>';
const titleFor=(f,map)=>{
  const t=map.get(f.topics[0]);
  return f.subject+' · '+(t?[t.number,t.title].filter(Boolean).join(' ')+(f.topics.length>1?' 외 '+(f.topics.length-1)+'개':''):'테마별 기출');
};
const countLine=s=>['미풀이','오답','△'].filter(k=>s[k]).map(k=>k+' '+fmt(s[k])).join('  ·  ');

export function mountTopicPractice(app,s,{initialSubject,back,remember,saved,openReader}){
  const life=new AbortController(),signal=life.signal;
  let f=saved?.filters||newPracticeFilters(bareSubject(initialSubject)),term=saved?.term||'',page=saved?.page||0;
  let index,catalog,byId,draft,run,active,working=false,view,searchTimer,includeBlankRuns=!!saved?.includeBlankRuns;
  let shuffle=new Map(),selected=new Set(saved?.selected||[]);
  const query=selector=>app.querySelector(selector);
  const alive=()=>!signal.aborted;
  remember(()=>({subject:f.subject,filters:{...f,topics:[...f.topics]},term,page,selected:[...selected],includeBlankRuns}));
  app.innerHTML='<section class="tp" aria-label="테마별 기출"><div class="tp-browser"></div><div class="tp-run" hidden></div></section>';
  const browser=query('.tp-browser'),runner=query('.tp-run');
  const h=selector=>browser.querySelector(selector);
  function chooseCatalog(items){
    catalog=themes({schemaVersion:1,books:s.books||[]}).filter(t=>t.enabled!==false&&t.subject===f.subject);
    catalog.push(...extraCategories(f.subject,items));
    byId=new Map(catalog.map(t=>[t.id,t]));
    f.topics=f.topics.filter(t=>t==='-'||byId.has(t));
  }
  function sequence(){
    return selected.size?view.rows.filter(r=>selected.has(r.key)):f.limit?view.rows.slice(0,f.limit):view.rows;
  }
  function mix(){
    if(f.topics.length!==2||f.topics.some(id=>!byId.has(id)||byId.get(id).practiceOnly))return [[],[]];
    const rows=selected.size?view.rows.filter(r=>selected.has(r.key)):view.rows;
    return mixSides(rows,f.subject,f.topics,selected.size?0:f.limit);
  }
  function updateFooter(){
    const count=selected.size||(f.limit?Math.min(f.limit,view.rows.length):view.rows.length);
    const target=h('.tp-footer');
    const all=h('[data-all]');
    if(all){
      all.checked=selected.size>0&&selected.size===view.rows.length;
      all.indeterminate=!!selected.size&&!all.checked;
    }
    target.innerHTML='<div>'+(selected.size||!f.limit||count!==f.limit?'<strong>'+fmt(count)+'문항</strong>':'')+
      (selected.size?'<button data-unselect>선택 해제</button>':'<select data-filter="limit" aria-label="문항 수">'+
        [0,10,20,25].map(n=>'<option value="'+n+'" '+(n===f.limit?'selected':'')+'>'+(n?n+'문항':'전체')+'</option>').join('')+'</select>')+
      '</div><div><button data-read>해설</button><button data-print>인쇄·PDF</button><button data-begin class="primary">풀기</button></div>';
    for(const b of target.querySelectorAll('[data-read],[data-print],[data-begin]'))b.disabled=!count||working;
    const guide=h('.tp-guide');
    if(guide&&f.topics.length===2){
      const [side]=mix();
      guide.replaceChildren();
      if(side.length){
        const button=document.createElement('button');
        button.type='button';button.dataset.contrast='';button.disabled=working;
        button.textContent='교차 풀기 · 각 '+side.length+'문항';
        guide.append(button);
      }
    }
  }
  function drawTopics(){
    const scroll=h('.tp-themes');
    const all=term?catalog.filter(t=>topicMatches(t,term)):catalog;
    const choices=all.slice();
    if(!term||'미분류'.includes(term))choices.push({id:'-',title:'미분류',number:''});
    scroll.innerHTML=choices.map(t=>{
      const info=view.topics.get(t.id);
      if(!info||t.id==='-'&&!info.전체)return '';
      const chosen=f.topics.includes(t.id);
      const page=guidePage(t);
      return '<button data-theme="'+esc(t.id)+'" aria-pressed="'+chosen+'"><span class="tp-top-label"><b>'+
        (t.number?'<small>'+esc(t.number)+'</small> ':'')+esc(t.title)+'</b><span>'+fmt(info.전체)+'</span></span>'+
        '<span class="tp-totals">'+(chosen?icon('check',13):'')+esc(countLine(info)||(!info.전체?'연결 문항 없음':'모두 풀이'))+
        (page?'<small>'+esc(pageLabel(page))+'</small>':'')+'</span></button>';
    }).join('')||'<p class="tp-message">'+(catalog.length?'검색된 테마가 없어요.':'설정에서 필기노트 목차를 먼저 가져와 주세요.')+'</p>';
    h('[data-themes-reset]').textContent=f.topics.length?'선택 해제 '+f.topics.length:'전체 테마';
    h('[data-themes-reset]').disabled=!f.topics.length;
  }
  function drawList(reset=false){
    const container=h('.tp-results'),total=view.rows.length,pages=Math.max(1,Math.ceil(total/size));
    page=Math.min(Math.max(0,page),pages-1);
    const shown=view.rows.slice(page*size,(page+1)*size);
    container.innerHTML=shown.map((r,i)=>{
      const label=[r.title,bookletLabel(r.form),r.number+'번'].filter(Boolean).join(' · ');
      const theme=byId.get(r.ids[0]),match=f.topics.length&&theme&&!f.topics.includes(theme.id);
      return '<div class="tp-result"><label><input type="checkbox" data-select="'+i+'" aria-label="'+esc(label)+' 선택" '+(selected.has(r.key)?'checked':'')+'></label>'+
        '<button class="tp-item" data-go="'+i+'"><span class="tp-meta"><b>'+esc(label)+'</b><span data-state="'+r.status+'">'+r.status+'</span></span>'+
        '<span class="tp-stem">'+esc(r.stem||'원문 문제 보기')+'</span>'+
        '<small>'+esc([theme&&(match?'대표 · ':'')+[theme.number,theme.title].filter(Boolean).join(' '),r.textOnly?'문제지 연결 필요':!r.answers.length&&'정답 확인 필요',!r.hasNotes&&'해설 미등록'].filter(Boolean).join(' · '))+
        '</small></button><button class="tp-link" data-solution="'+i+'" aria-label="'+esc(label)+' 문항 해설">해설</button></div>';
    }).join('')||'<div class="tp-message"><p>'+(index.rows.length?'조건에 맞는 문제가 없어요.':'보관한 '+f.subject+' 기출문제지가 없어요.')+'</p>'+
      (index.rows.length?'<button data-reset>필터 초기화</button>':'<button data-back>돌아가기</button>')+'</div>';
    if(pages>1)container.insertAdjacentHTML('beforeend','<div class="tp-pages"><button data-page="-1" '+(!page?'disabled':'')+'>이전</button><span>'+(page+1)+' / '+pages+'</span><button data-page="1" '+(page>=pages-1?'disabled':'')+'>다음</button></div>');
    if(reset)container.scrollTop=0;
    updateFooter();
  }
  function draw(reset=true){
    if(reset){page=0;selected.clear()}
    if(f.order==='무작위'&&!shuffle.size)shuffle=new Map(index.items.map(r=>[r.key,Math.random()]));
    view=filterPractice(index,catalog,f,shuffle);
    const keep=new Set(view.rows.map(r=>r.key));
    selected=new Set([...selected].filter(k=>keep.has(k)));
    const chips=h('.tp-picked');
    chips.hidden=!f.topics.length;
    chips.innerHTML=f.topics.map(id=>{
      const t=byId.get(id);
      return '<button data-theme="'+esc(id)+'" aria-label="'+esc(t?.title||'미분류')+' 선택 해제">'+esc(t?[t.number,t.title].filter(Boolean).join(' '):'미분류')+' ×</button>';
    }).join('');
    const guide=h('.tp-guide'),one=f.topics.length===1&&byId.get(f.topics[0]);
    guide.innerHTML=one&&!one.practiceOnly?guideLinks([one],{includeTitle:false}):'';
    if(one&&!one.practiceOnly)bindGuides(guide,s,[one]);
    h('.tp-facets').innerHTML=['전체','미풀이','오답','△'].map(status=>'<button data-status="'+status+'" aria-pressed="'+(status===f.status)+
      '" aria-label="'+(status==='△'?'헷갈림':status)+' '+view.stats[status]+'">'+status+' <b>'+fmt(view.stats[status])+'</b></button>').join('');
    h('[data-all]').disabled=!view.rows.length;
    drawTopics();drawList(reset);
  }
  function resumeBanner(){
    renderRecent(h('[data-theme-recent]'),s,{subject:f.subject,origin:'theme',refresh:graded});
    const box=h('.tp-resume');
    box.hidden=!draft;
    if(!draft)return;
    const ok=restorePractice(draft,index,f.subject);
    const done=Object.values(draft.marks).filter(v=>v.choice).length;
    box.innerHTML='<span>'+esc(ok?draft.title+' · '+done+' / '+draft.refs.length+' 응답':'원본이나 정답이 바뀌어 이 풀이를 이어갈 수 없어요.')+'</span>'+
      '<div><button data-forget>지우기</button>'+(ok?'<button data-resume>이어서 풀기 '+icon('chevron',14)+'</button>':'')+'</div>';
  }
  function filters(){
    h('.tp-content').innerHTML='<div data-theme-recent hidden></div><div class="tp-resume" hidden></div><div class="tp-columns">'+
      '<section class="tp-nav"><div class="tp-nav-head"><h2>'+(f.subject==='행정법'?'테마':'포인트')+'</h2><button data-themes-reset>전체 테마</button></div>'+
      '<input type="search" data-topic-query aria-label="테마 검색" placeholder="번호 또는 주제 검색" value="'+esc(term)+'">'+
      '<div class="tp-themes"></div><label class="tp-related"><input type="checkbox" data-related '+(f.related?'checked':'')+'>관련 테마 포함</label></section>'+
      '<section class="tp-pool"><div class="tp-picked" hidden></div><div class="tp-head"><div class="tp-facets"></div><div class="tp-guide"></div></div>'+
      '<div class="tp-tools"><input type="search" data-query placeholder="발문·선지 검색" aria-label="발문·선지 검색" value="'+esc(f.query)+'">'+
      '<details class="tp-conditions"><summary>조건'+(f.from||f.to||f.grade||f.agency?' · 적용':'')+'</summary><div>'+
      '<label>시작 연도<select data-filter="from">'+options(index.years,f.from,'전체')+'</select></label>'+
      '<label>종료 연도<select data-filter="to">'+options(index.years,f.to,'전체')+'</select></label>'+
      '<label>출제기관<select data-filter="agency">'+options(index.agencies,f.agency,'전체')+'</select></label>'+
      '<label>급수<select data-filter="grade">'+options(index.grades,f.grade,'전체')+'</select></label>'+
      (index.blankRuns||includeBlankRuns?'<label class="tp-all-marks"><input type="checkbox" data-bulk '+(includeBlankRuns?'checked':'')+'>선지 입력 없는 전 문항 오답 회차 포함</label>':'')+
      '<button data-clear>조건 초기화</button><button data-done>완료</button></div></details>'+
      '<select data-filter="order" aria-label="문항 정렬">'+options(['최신순','과거순','무작위'],f.order)+'</select></div>'+
      '<div class="tp-all"><label><input type="checkbox" data-all>전체 선택</label><span data-summary></span><button data-reset-status>풀이 초기화</button></div>'+
      '<div class="tp-results"></div><small role="status" class="tp-progress"></small><div class="tp-footer"></div></section></div>';
    resumeBanner();draw(false);
  }

  async function reload(subject,reset=false){
    active?.abort();active=new AbortController();
    const current=active.signal;
    clearTimeout(searchTimer);
    if(reset){f=newPracticeFilters(subject);term='';page=0;selected.clear();shuffle.clear();includeBlankRuns=false}
    runner.hidden=true;browser.hidden=false;
    browser.innerHTML='<header class="tp-title"><button data-back aria-label="뒤로">'+icon('back',18)+'</button><h1>테마별 기출</h1>'+
      radio('subject',practiceSubjects,subject)+'</header><div class="tp-content"><p class="tp-message" role="status">기출문제 정리 중…</p></div>';

    try{
      const [result,stored]=await Promise.all([indexPractice(s,subject,{signal:current,includeBlankRuns,
        progress:(a,b)=>{if(!current.aborted)h('.tp-message').textContent='기출문제 정리 중 · '+fmt(a)+' / '+fmt(b)}}),readPractice(subject)]);
      if(current.aborted)return;
      index=result;
      chooseCatalog(index.items);
      draft=stored&&!s.worksheets?.some(w=>w.practiceRunId===stored.token)?stored:null;
      filters();
    }catch(error){
      if(!current.aborted)h('.tp-content').innerHTML='<p class="tp-message">'+esc(error.message)+' <button data-retry>다시 시도</button></p>';
    }
  }
  async function graded(){
    const next=await state();
    if(!alive())return;
    s=next;await reload(f.subject);
  }
  function commit({archive,sheet,attempt=sheet.attempts.at(-1)}){
    s=archive;draft=null;
    const correct=sheet.refs.length-attempt.wrong.length;
    runner.innerHTML='<div class="tp-run-bar"><button data-return>'+icon('back',17)+'목록</button><h2>'+esc(sheet.title)+'</h2></div>'+
      '<div class="tp-finish"><h2>'+correct+' / '+sheet.refs.length+' 정답</h2><p>'+statusLine(sheet,attempt)+'</p>'+
      '<div class="tp-actions">'+
      '<button class="primary" data-summary-read>문항 해설</button></div></div>';
    runner.removeAttribute('aria-busy');
    runner.querySelector('[data-return]').onclick=guard(async()=>{run?.teardown();run=null;await graded()});
    addResultReview(runner,sheet,attempt,signal);
    runner.querySelector('[data-summary-read]').onclick=e=>openMockReading(archive,sheet,{opener:e.currentTarget,attempt,start:1});
  }
  function statuses(reset=index.reset){
    index=practiceIndex(index.items,practiceHistory(s,{includeBlankRuns,subject:f.subject}),reset);
  }
  function resetDialog(){
    const subject=f.subject,previous=index.reset;
    const focus=selected.size?view.rows.filter(r=>selected.has(r.key)):view.rows;
    const group=new Set(focus.map(r=>r.key));
    const copies=index.rows.filter(r=>r.copies.some(c=>group.has(c.key))).flatMap(r=>r.copies);
    const limited=focus.length>0&&focus.length<index.rows.length;
    const solved=rows=>fmt(rows.filter(r=>r.status!=='미풀이').length);
    const panel=modal('<h2>'+subject+' 풀이 초기화</h2>'+
      '<p>테마별 기출의 정답·오답·△ 표시만 미풀이로 바꿔요. 성적과 오답노트, 필기, 이어 풀기는 그대로 남아요.</p>'+
      '<div class="tp-reset-actions">'+
      (limited?'<button data-scope="list">'+(selected.size?'선택한 문항':'현재 목록')+' <small>'+solved(focus)+'문항 초기화</small></button>':'')+
      '<button data-scope="all">'+subject+' 전체 <small>'+solved(index.rows)+'문항 초기화</small></button>'+
      (previous?.previous?'<button data-scope="undo">직전 초기화 되돌리기</button>':'')+'</div>');
    for(const b of panel.querySelectorAll('[data-scope]'))b.onclick=guard(async()=>{
      if(working||!alive()||f.subject!==subject)return;
      working=true;
      try{
        const scope=b.dataset.scope,undo=scope==='undo';
        const result=await resetPractice(subject,previous,scope==='list'?copies:null,undo);
        s=await state();
        if(!alive()||subject!==f.subject)return;
        if(panel.isConnected)panel.closest('dialog').close();
        statuses(result);f.status='전체';draw();
        notice(undo?'풀이 표시를 되돌렸어요.':'미풀이로 바꿨어요. 풀이 초기화에서 되돌릴 수 있어요.');
      }finally{working=false;if(alive())updateFooter()}
    });
  }
  async function resetDraft(){
    if(!draft)return;
    await savePractice(draft,draft.revision,'discard');
    draft=null;if(alive())resumeBanner();
  }
  async function start(rows,resume=false,mixed=false){
    if(working||!rows?.length||!alive())return;
    if(!resume&&draft){
      if(draft.refs.length===rows.length&&restorePractice(draft,index,f.subject)?.every((r,i)=>r.key===rows[i].key))resume=true;
      else{
        if(!confirm('이 과목에 저장된 풀이가 있어요. 이어 풀기를 지우고 새로 시작할까요?'))return;
        await resetDraft();
      }
    }
    if(!alive())return;
    const value=resume?draft:{...practiceDraft(f.subject,rows),title:mixed?f.subject+' · 교차 훈련':titleFor(f,byId)};
    if(!resume&&rows.length===1&&byId.has(rows[0].ids[0])){
      const t=byId.get(rows[0].ids[0]);
      value.title=f.subject+' · '+[t.number,t.title].filter(Boolean).join(' ');
    }
    runner.hidden=false;browser.hidden=true;runner.innerHTML='';
    run=practiceRun(runner,s,rows,value,{commit,leave:async(copy,reloadSheet)=>{
      if(reloadSheet){s=await state();if(!alive())return;statuses();draw(false)}
      run=null;draft=copy||null;runner.hidden=true;runner.innerHTML='';browser.hidden=false;
      resumeBanner();
    },original:r=>openReader(r.doc.id,undefined,r.number)});
    window.scrollTo(0,0);
  }
  browser.addEventListener('click',guard(async e=>{
    const b=e.target.closest('button');
    if(!b||!alive())return;
    const a=b.dataset;
    if('back'in a)return back();
    if(working)return;
    if('subject'in a)return a.subject===f.subject?undefined:reload(a.subject,true);
    if('retry'in a)return reload(f.subject);
    if('resetStatus'in a)return resetDialog();
    if('reset'in a){if(includeBlankRuns){includeBlankRuns=false;statuses()}f=newPracticeFilters(f.subject);term='';page=0;selected.clear();return filters()}
    if('clear'in a){if(includeBlankRuns){includeBlankRuns=false;statuses()}Object.assign(f,{from:'',to:'',agency:'',grade:''});selected.clear();page=0;return filters()}
    if('done'in a){h('.tp-conditions').open=false;return}
    if('resume'in a)return start(restorePractice(draft,index,f.subject),true);
    if('forget'in a){if(confirm('이 과목의 이어 풀기를 지울까요? 채점 기록은 유지돼요.'))await resetDraft();return}
    if('theme'in a||'themesReset'in a){
      const id=a.theme;
      f.topics=!id?[]:f.topics.includes(id)?f.topics.filter(k=>k!==id):[...f.topics,id];
      draw();return;
    }
    if('status'in a){f.status=a.status;draw();return}
    if('page'in a){page+=Number(a.page);drawList(true);return}
    if('unselect'in a){selected.clear();drawList();return}
    if('go'in a)return start([view.rows[page*size+Number(a.go)]]);
    if('solution'in a){
      const rows=view.rows.slice(page*size,page*size+size);
      return explainPractice(s,rows,b,Number(a.solution)+1);
    }
    if('read'in a)return explainPractice(s,sequence(),b);
    if('contrast'in a)return start(mixOrder(mix()),false,true);
    if('begin'in a)return start(sequence());
    if('print'in a){
      const rows=sequence(),status=h('.tp-progress');
      if(rows.some(r=>r.textOnly))return notice('문제지가 없는 '+rows.filter(r=>r.textOnly).length+'문항을 빼거나 보완 자료를 병합한 뒤 인쇄해 주세요.','error');
      working=true;updateFooter();
      status.textContent='원문과 인쇄 영역 확인 중…';
      try{await printPractice(titleFor(f,byId),rows,active.signal,status,()=>{if(alive())void graded()})}
      finally{working=false;if(status.isConnected){status.textContent='';updateFooter()}}
    }
  }),{signal});
  browser.addEventListener('input',e=>{
    const el=e.target;
    if('topicQuery'in el.dataset){term=el.value;drawTopics();h('.tp-themes').scrollTop=0}
    if('query'in el.dataset){
      clearTimeout(searchTimer);
      const value=el.value;
      searchTimer=setTimeout(()=>{if(alive()&&el.isConnected){f.query=value;draw()}},110);
    }
  },{signal});
  browser.addEventListener('change',e=>{
    const el=e.target,a=el.dataset;
    if('all'in a){selected=el.checked?new Set(view.rows.map(r=>r.key)):new Set();drawList();return}
    if('select'in a){
      const key=view.rows[page*size+Number(a.select)].key;
      if(el.checked)selected.add(key);else selected.delete(key);
      updateFooter();return;
    }
    if('bulk'in a){
      includeBlankRuns=el.checked;
      statuses();draw();return;
    }
    if('related'in a){f.related=el.checked;draw();return}
    if('filter'in a){
      const key=a.filter;
      if(key==='limit'){f.limit=Number(el.value);updateFooter();return}
      f[key]=el.value;
      if(f.from&&f.to&&f.from>f.to){
        const other=key==='from'?'to':'from';f[other]=f[key];
        h('[data-filter="'+other+'"]').value=f[other];
      }
      if(key==='order')shuffle.clear();
      h('.tp-conditions summary').textContent='조건'+(f.from||f.to||f.grade||f.agency?' · 적용':'');
      draw();
    }
  },{signal});
  document.addEventListener('pointerdown',e=>{
    const d=h('.tp-conditions[open]');
    if(d&&!d.contains(e.target))d.open=false;
  },{signal});
  window.addEventListener('keydown',e=>{
    if(e.defaultPrevented||run||document.querySelector('dialog[open]')||!alive())return;
    if(e.key==='Escape'&&h('.tp-conditions[open]')){e.preventDefault();h('.tp-conditions').open=false}
  },{signal});
  void reload(f.subject).catch(error=>{if(alive())notice(error.message,'error')});
  return ()=>{
    life.abort();clearTimeout(searchTimer);active?.abort();run?.teardown();
    return run?.flushed().catch(error=>notice(error.message,'error'));
  };
}
