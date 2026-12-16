import {subjects,themes} from './model.js';
import {bookThemeText,esc,guard,modal,notice,markModalSaved} from './ui.js';
import {bindSearch} from './search.js';
import {change,state} from './db.js';
import {collectionFilters,filterCollection,sortCollection,sampleCollection,sourceRef,volumeRanges} from './collection-model.js';
import {loadCollection,printVolume,classificationAdapter} from './collection-store.js';
import {keepPreset} from './collection-archive.js';
import {themePicker} from './collection-themes.js';
import {previewQuestion,yearCaption,sourceCaption} from './collection-preview.js';
import {analysisControls,bindAnalysis} from './analysis-ui.js';
import {mockSourceCaption} from './mock-source-scope.js';

const pageSize=30;
let draft;
const option=(id,text)=>'<option value="'+esc(id)+'">'+esc(text)+'</option>';
const emptyIndex=()=>({rows:[],examNames:[],warnings:[],mixed:0});
const readyText={ready:'인쇄 가능',region:'문항 영역 확인 필요',missing:'원본 PDF 누락'};
function countInput(value,label,zero=false){const n=Number(value);if(!Number.isSafeInteger(n)||n<(zero?0:1))throw Error(label+'를 확인하세요.');return n}
export function mountCollection(root,archive,seed,onMode,openReader){
  let s=archive,index=emptyIndex(),result,sorted=[],byId=new Map(),page=!seed&&draft?.page||0,reviewPage=0,selectedOnly=Boolean(!seed&&draft?.selectedOnly),tab='matches',building,printing,stamp=0,loaded=false;
  const fallback=collectionFilters(subjects.includes('행정법')?'행정법':subjects[0]),f=Object.assign(fallback,!seed&&draft?.filters),
    catalog=themes({schemaVersion:1,books:s.books,guide:true}).filter(t=>t.enabled),themeMap=new Map(catalog.map(t=>[t.id,t]));
  const books=[...s.books,...['국어','영어'].map(subject=>({id:'b5-'+subject,subject,title:subject+' B5 실전풀이법'}))];
  if(seed){
    Object.assign(f,collectionFilters(seed.subject));
    const chosen=(seed.themeIds||[seed.theme]).map(id=>themeMap.get(id)).filter(t=>t?.subject===seed.subject);
    if(chosen.length){
      f.book=chosen[0].book;
      f.themeIds=chosen.filter(t=>t.book===f.book).map(t=>t.id);
    }
  }
  let chosen=new Set(!seed&&draft?.chosen||[]),planId=!seed&&draft?.planId,savedSheets=new Map();
  root.innerHTML='<div class="collect-filters"><div class="collect-fields"><label>과목<select id="collect-sub">'+subjects.map(v=>option(v,v)).join('')+'</select></label><label>교재<select id="collect-book"></select></label></div>'+
    '<fieldset class="collect-years"><legend>기출 출제연도</legend><input type="number" aria-label="시작 연도" id="collect-from" placeholder="전체" min="1900" max="2200"><span>–</span><input type="number" aria-label="끝 연도" id="collect-to" placeholder="전체" min="1900" max="2200"><small id="year-caption"></small></fieldset>'+
    '<details id="theme-picker" class="collect-picker"><summary>교재 테마 선택</summary><label class="sr-only" for="theme-query">테마 번호·이름 검색</label><input type="search" id="theme-query" placeholder="테마 번호 또는 테마명 검색"><div id="collect-tree"></div></details><div class="collect-chiprow"><div class="collect-chips" id="collect-chips"></div><button id="collect-jump">기출 후보 ↓</button></div>'+
    '<label class="collect-query">문항 본문·선지 검색<input id="collect-query" type="search" placeholder="지문이나 선지에 포함된 표현"></label>'+
    '<div class="collect-fields" id="sample-options"><label>뽑을 문항 수<input id="collect-count" type="number" min="1" inputmode="numeric"></label><label>선별 방식<select id="collect-draw">'+option('balanced','테마를 고르게')+option('random','전체에서 무작위')+'</select></label></div>'+
    '<details class="collect-options"><summary>시험 범위·중복·출력 설정</summary><div class="collect-fields"><label>연도 기준<select id="collect-yearBasis">'+option('examYear','확인된 시행연도 우선 · 없으면 자료 표기')+option('held','확인된 시행연도만')+option('listed','자료 표기 연도')+option('recruitment','선발연도')+'</select></label><label>자료 출처<select id="collect-source">'+option('all','문제은행 + 등록 PDF')+option('bank','공식 문제은행')+option('library','자료실 PDF')+'</select></label></div>'+
    '<fieldset><legend>시험 종류 · 미선택 시 출제 범위 전체</legend><p class="quiet" id="mock-source-scope">'+esc(mockSourceCaption)+'</p><div id="collect-exams"></div></fieldset>'+
    '<label class="tick"><input type="checkbox" id="collect-collapse">같은 내용 합치기</label><label class="tick"><input type="checkbox" id="collect-unseen">이미 풀이한 문항 제외</label><label class="tick"><input type="checkbox" id="collect-unprinted">최근 30일 출력·보관한 문항 제외</label>'+
    '<div class="collect-fields"><label>모음집 정렬<select id="collect-sort">'+option('theme','교재 테마 순서')+option('year','연도 순서')+option('exam','시험 순서')+option('random','무작위 순서')+'</select></label><label>권당 최대 문항 수<input type="number" min="1" id="collect-volume"></label></div></details>'+
    '<details class="collect-options"><summary>출제 조건 저장·불러오기</summary><div class="collect-fields"><label>조건 이름<input id="preset-title" maxlength="80" placeholder="예: 행정법 집중 복습"></label><button id="preset-save">이름 붙여 저장</button></div><div class="collect-fields"><select id="preset-list" aria-label="저장한 출제 조건"></select><button id="preset-load">불러오기</button></div></details></div>'+
    '<section class="collect-results"><header><div><h2>기출 후보</h2><strong id="collect-total" aria-live="polite"></strong></div><button id="index-cancel" hidden>검색 준비 취소</button></header><p id="collect-progress" role="status"></p><p class="quiet" id="conditions"></p>'+
    '<div class="collect-toolbar"><button id="collect-all">결과 전체 선택</button><button id="collect-available" hidden>인쇄 가능한 문항 선택</button><button id="collect-clear">선택 해제</button><button id="collect-only" aria-pressed="false">선택한 문항만</button><button id="collect-sample">자동 선별</button></div><p id="sample-feedback" aria-live="polite"></p>'+
    '<div class="candidate-list" id="collect-list"></div><div class="collect-pager" id="collect-pager"></div>'+
    '<details class="collect-options" id="collect-issues"><summary id="issues-title">미분류·인쇄 준비 확인</summary><p id="issues-detail"></p><div class="collect-toolbar"><button data-review="unclassified">미분류 확인</button><button data-review="pending">인쇄 준비 확인</button></div><div id="review-list"></div><div class="collect-pager" id="review-pager"></div><div id="review-gpt">'+analysisControls(true)+'</div></details>'+
    '<div class="collection-confirm"><div><strong id="compose-title"></strong><small id="volume-hint"></small></div><button class="primary" id="collect-confirm">선택 순서 확정</button></div></section>'+
    '<section class="collect-plans"><h2>확정한 문제지</h2><select id="plan-pick" aria-label="확정한 문제지 선택"></select><div id="plan-volumes"></div><p role="status" id="volume-progress"></p><button id="volume-cancel" hidden>준비 취소</button></section>';
  const el=id=>root.querySelector('#'+id),running=()=>root.isConnected;
  const picker=themePicker(root,catalog,f,()=>refresh(true));
  const search=bindSearch(el('collect-query'),value=>{f.query=value;refresh(true)});
  function checklistBox(){el('collect-exams').innerHTML=index.examNames.map(name=>'<label class="tick"><input type="checkbox" data-exam="'+esc(name)+'" '+(f.exams.includes(name)?'checked':'')+'>'+esc(name)+'</label>').join('')||'<span class="quiet">등록된 시험 없음</span>'}
  function syncFields(){
    el('collect-sub').value=f.subject;
    el('collect-book').innerHTML=option('','전체 교재')+books.filter(b=>b.subject===f.subject).map(b=>option(b.id,b.title)).join('');el('collect-book').value=f.book;
    for(const k of ['from','to','yearBasis','source','sort','count','draw','volume'])el('collect-'+k).value=f[k];
    for(const k of ['collapse','unseen','unprinted'])el('collect-'+k).checked=f[k];
    search.reset(f.query);picker.reset();checklistBox();modeButtons();
  }
  function modeButtons(){const sample=f.mode==='mock';el('sample-options').hidden=!sample;el('collect-sample').hidden=!sample;el('compose-title').textContent=sample?'기출 재구성 모의고사':'테마별 기출 모음';onMode(f.mode)}
  el('collect-jump').onclick=()=>el('collect-total').scrollIntoView({block:'center'});
  function currentFilters(){
    const labels={examYear:'시행연도 우선 · 미확인 시 자료 표기',held:'확인된 시행연도',listed:'자료 표기 연도',recruitment:'선발연도'};
    el('year-caption').textContent=labels[f.yearBasis];
    const years=f.from||f.to?(f.from||'이전')+' – '+(f.to||'현재'):'전체 연도';
    return [f.subject,books.find(b=>b.id===f.book)?.title,years,f.exams.join('·')||'출제 범위 전체',f.themeIds.length?'테마 '+f.themeIds.length+'개':'전체 테마',
      f.source==='bank'?'공식 문제은행':f.source==='library'?'등록 PDF':'',f.query?'본문 «'+f.query+'»':'',
      f.collapse?'같은 내용 합침':'다른 시험 반복 출제 포함',f.unseen?'풀이 문항 제외':'',f.unprinted?'최근 출력 제외':''].filter(Boolean).join(' · ');
  }
  function refresh(filterChange=false){
    if(filterChange){page=reviewPage=0;el('sample-feedback').textContent=''}
    el('conditions').textContent=currentFilters();
    const valid=(!f.from||/^\d{4}$/.test(f.from))&&(!f.to||/^\d{4}$/.test(f.to))&&(!f.from||!f.to||f.from<=f.to);
    result=valid?filterCollection(index,{...f,mockExamOnly:true},catalog):{matches:[],unclassified:[],pending:[],unknownYear:0,collapsed:0};
    sorted=sortCollection(result.matches,f,catalog);
    if(valid&&loaded){const allowed=new Set(sorted.map(r=>r.id));chosen=new Set([...chosen].filter(id=>allowed.has(id)))}
    draw();if(!valid)el('collect-list').textContent='시작 연도와 끝 연도를 네 자리로 확인하세요.';
  }
  function pageButtons(box,at,total){
    box.innerHTML=total>pageSize?'<button data-page="-1" '+(at<=0?'disabled':'')+'>이전</button><small>'+(at+1)+' / '+Math.ceil(total/pageSize)+'쪽</small><button data-page="1" '+((at+1)*pageSize>=total?'disabled':'')+'>다음</button>':'';
  }
  function card(r,review=false,serial=0){
    const tags=r.themeIds.map(id=>themeMap.get(id)).filter(Boolean),summary=tags.slice(0,2).map(t=>[t.number,t.title].join(' ')).join(' · ')+(tags.length>2?' 외 '+(tags.length-2):'');
    return '<article data-result-id="'+esc(r.id)+'">'+(review?'':'<label class="candidate-pick"><input type="checkbox" aria-label="'+esc(sourceCaption(r)+' 선택')+'" data-check="'+esc(r.id)+'" '+(chosen.has(r.id)?'checked':'')+'></label>')+
      '<div><button class="candidate-title" data-preview="'+esc(r.id)+'">'+(serial?'<span class="candidate-serial">'+serial+'번</span>':'')+esc(sourceCaption(r))+'</button><small>'+esc(yearCaption(r))+' · '+bookThemeText(tags[0],summary||'테마 미분류')+'</small><p>'+esc(r.excerpt.slice(0,110)||'저장된 문항 본문 없음')+'</p><span class="candidate-state">'+esc(r.cropMessage||readyText[r.ready])+' · '+esc(r.answer)+' · '+(r.explanation?'해설 연결':'해설 미등록')+'</span></div>'+
      (!review&&f.mode==='mock'&&chosen.has(r.id)?'<button class="swap" data-swap="'+esc(r.id)+'">교체</button>':'')+'</article>';
  }
  function reviewRows(){return (tab==='pending'?result?.pending:result?.unclassified)||[]}
  function drawReview(){
    if(!el('collect-issues').open)return;
    const list=reviewRows();reviewPage=Math.max(0,Math.min(reviewPage,Math.ceil(list.length/pageSize)-1));
    el('review-list').innerHTML=list.slice(reviewPage*pageSize,(reviewPage+1)*pageSize).map(r=>card(r,true)).join('')||'<p class="quiet">이 조건에서 검토할 문항이 없습니다.</p>';
    pageButtons(el('review-pager'),reviewPage,list.length);el('review-gpt').hidden=tab==='pending'||!list.length;
  }
  function draw(){
    const selected=f.mode==='mock'?[...chosen].map(id=>byId.get(id)).filter(Boolean):sorted.filter(r=>chosen.has(r.id)),shown=selectedOnly?selected:sorted;
    if(loaded)page=Math.max(0,Math.min(page,Math.ceil(shown.length/pageSize)-1));
    el('collect-jump').textContent=loaded?'결과 '+sorted.length+'문항 ↓':'기출 후보 ↓';el('collect-total').textContent='조건에 맞는 문항 '+sorted.length+'개 / 선택 '+selected.length+'개';
    el('collect-only').setAttribute('aria-pressed',String(selectedOnly));
    el('collect-list').innerHTML=shown.slice(page*pageSize,(page+1)*pageSize).map((r,i)=>card(r,false,selectedOnly?page*pageSize+i+1:0)).join('')||
      '<p class="empty">'+(loaded?(selectedOnly?'현재 선택한 문항이 없습니다.':'일치하는 문항이 없습니다. 위의 연도·교재·시험·본문 조건과 아래 미분류 자료를 확인하세요.'):'검색을 준비하고 있습니다.')+'</p>';
    pageButtons(el('collect-pager'),page,shown.length);
    const nMissing=result.pending.filter(r=>r.ready==='missing').length;
    el('issues-title').textContent='미분류 '+result.unclassified.length+' · 원본 누락 '+nMissing+' · 영역 확인 '+(result.pending.length-nMissing);
    el('issues-detail').textContent=['검토 수는 원본 기준입니다. 미분류는 테마를 적용하기 전의 문항이며 ChatGPT 분류 요청은 현재 검토 페이지를 사용합니다.',result.unknownYear?'선택한 연도 기준 미확인 '+result.unknownYear+'문항.':'',result.collapsed?'같은 내용 '+result.collapsed+'문항을 합쳤습니다.':'',
      index.mixed?'문제·해설 혼합 '+index.mixed+'개 파일은 자료실에서 문제지만 분리해 등록하세요.':'',...index.warnings].filter(Boolean).join(' ');
    const volume=Number(f.volume);
    el('volume-hint').textContent=selected.length&&Number.isSafeInteger(volume)&&volume>0?'전체 '+selected.length+'문항 · '+volumeRanges(selected.length,volume).length+'권 · 권당 최대 '+volume+'문항':'인쇄할 문항을 선택하세요.';
    for(const id of ['collect-all','collect-clear','collect-only','collect-sample'])el(id).disabled=!loaded;
    el('collect-available').hidden=!loaded||!result.pending.length;
    el('collect-confirm').disabled=!loaded||!selected.length;drawReview();
  }
  async function build(reset=false){
    const ticket=++stamp;building?.abort();const task=new AbortController();building=task;loaded=false;index=emptyIndex();byId=new Map();if(reset)chosen.clear();
    el('index-cancel').hidden=false;el('collect-progress').textContent='저장된 문항 색인을 읽는 중…';refresh();
    try{
      const next=await loadCollection(s,f.subject,task.signal,(n,total)=>{if(ticket===stamp)el('collect-progress').textContent='시험 자료 '+n+' / '+total+' 확인 중'},catalog);
      if(ticket!==stamp||task.signal.aborted||!running())return;
      const rows=next.rows.filter(r=>r.mockEligible),allowed=new Set(rows.map(r=>r.exam).filter(Boolean));
      index={...next,rows,examNames:next.examNames.filter(name=>allowed.has(name))};
      f.exams=f.exams.filter(name=>allowed.has(name));byId=new Map(rows.map(r=>[r.id,r]));loaded=true;el('collect-progress').textContent='';checklistBox();refresh();
    }catch(error){if(ticket===stamp){el('collect-progress').textContent=task.signal.aborted?'검색 준비를 취소했습니다.':error.message;el('collect-list').textContent='';el('index-cancel').textContent='검색 준비 다시 시작'}}
    finally{if(ticket===stamp){building=null;el('index-cancel').hidden=loaded}}
  }
  el('index-cancel').onclick=()=>{if(building)building.abort();else{el('index-cancel').textContent='검색 준비 취소';build()}};
  el('collect-sub').onchange=()=>{f.subject=el('collect-sub').value;f.book='';f.themeIds=[];f.exams=[];selectedOnly=false;syncFields();build(true)};
  el('collect-book').onchange=()=>{f.book=el('collect-book').value;f.themeIds=f.themeIds.filter(id=>!f.book||themeMap.get(id)?.book===f.book);picker.reset();refresh(true)};
  for(const k of ['from','to','source','yearBasis','sort'])el('collect-'+k).onchange=e=>{f[k]=e.target.value;refresh(true)};
  for(const k of ['collapse','unseen','unprinted'])el('collect-'+k).onchange=e=>{f[k]=e.target.checked;refresh(true)};
  for(const k of ['count','volume','draw'])el('collect-'+k).oninput=e=>{f[k]=k==='draw'?e.target.value:Number(e.target.value);el('sample-feedback').textContent='';draw()};
  el('collect-exams').onchange=()=>{f.exams=[...el('collect-exams').querySelectorAll(':checked')].map(b=>b.dataset.exam);refresh(true)};
  el('collect-all').onclick=()=>{if(!search.flush())return;chosen=new Set(sorted.map(r=>r.id));draw()};
  el('collect-available').onclick=()=>{if(!search.flush())return;chosen=new Set(sorted.filter(r=>r.ready==='ready').map(r=>r.id));draw()};
  el('collect-clear').onclick=()=>{chosen.clear();draw()};
  el('collect-only').onclick=()=>{selectedOnly=!selectedOnly;page=0;draw()};
  el('collect-list').onchange=e=>{const b=e.target.closest('[data-check]');if(!b)return;if(b.checked)chosen.add(b.dataset.check);else chosen.delete(b.dataset.check);draw()};
  el('collect-sample').onclick=guard(()=>{if(!search.flush())return;const count=countInput(f.count,'뽑을 문항 수'),pool=sampleCollection(sorted,count,f.draw,f.themeIds);chosen=new Set(pool.map(r=>r.id));
    el('sample-feedback').textContent='요청 '+count+'문항 · 선별 '+pool.length+'문항'+(pool.length<count?' · '+(count-pool.length)+'문항 부족. 현재 조건에서 원본이 있는 후보를 모두 사용했습니다.':'');page=0;draw()});
  root.addEventListener('click',e=>{
    const b=e.target.closest('[data-preview],[data-swap],[data-review],[data-page]');if(!b)return;
    if(b.dataset.preview){const r=byId.get(b.dataset.preview);if(r)previewQuestion(s,r,themeMap,openReader)}
    else if(b.dataset.swap){const options=sorted.filter(r=>r.ready!=='missing'&&!chosen.has(r.id));
      if(!options.length){el('sample-feedback').textContent='현재 범위에 교체할 다른 문항이 없습니다.';return}
      const other=options[Math.floor(Math.random()*options.length)];chosen=new Set([...chosen].map(id=>id===b.dataset.swap?other.id:id));
      el('sample-feedback').textContent='교체한 문항 · '+sourceCaption(other);draw();
    }else if(b.dataset.review){tab=b.dataset.review;reviewPage=0;drawReview()}
    else if(b.closest('#review-pager')){reviewPage+=Number(b.dataset.page);drawReview()}else{page+=Number(b.dataset.page);draw()}
  });
  el('collect-issues').ontoggle=drawReview;
  const classification=classificationAdapter(()=>reviewRows().slice(reviewPage*pageSize,(reviewPage+1)*pageSize).filter(r=>!r.themeIds.length));
  bindAnalysis(s,classification.reviewRows,()=>catalog.filter(t=>t.subject===f.subject),async()=>{s=await state();await build()},classification);
  function presets(){el('preset-list').innerHTML=option('','저장한 조건 선택')+(s.collectionPresets||[]).map(p=>option(p.id,p.title)).join('')}
  el('preset-save').onclick=guard(async()=>{if(!search.flush())return;const title=el('preset-title').value.trim();if(!title)throw Error('조건 이름을 입력하세요.');
    let preset;await change(v=>{preset=keepPreset(v,title,f)});s=await state();presets();el('preset-list').value=preset.id;notice('출제 조건을 저장했습니다.')});
  el('preset-load').onclick=guard(async()=>{const entry=s.collectionPresets?.find(p=>p.id===el('preset-list').value);if(!entry)throw Error('불러올 조건을 선택하세요.');
    Object.assign(f,collectionFilters(),structuredClone(entry.filters));el('preset-title').value=entry.title;selectedOnly=false;syncFields();await build(true)});
  function plans(){
    const list=[...(s.collectionPlans||[])].reverse();savedSheets=new Map((s.worksheets||[]).filter(w=>w.planId).map(w=>[w.planId+'/'+w.volumeNumber,w]));
    el('plan-pick').innerHTML=option('','문제지 선택')+list.map(p=>option(p.id,p.title+' · '+p.refs.length+'문항')).join('');el('plan-pick').value=planId||'';drawVolumes();
  }
  function drawVolumes(){
    const plan=s.collectionPlans?.find(p=>p.id===planId);el('plan-volumes').innerHTML=plan?'<p>전체 '+plan.refs.length+'문항 · 권마다 출력 번호는 1번부터 시작합니다.</p>'+
      volumeRanges(plan.refs.length,plan.volume).map(({start,end},i)=>'<button data-volume="'+i+'"><strong>'+(i+1)+'권</strong><span>전체 순서 '+(start+1)+'–'+end+' · '+(end-start)+'문항</span><b>'+(savedSheets.has(plan.id+'/'+(i+1))?'재출력·채점':'A4 미리보기')+'</b></button>').join(''):'<p class="quiet">문항 순서를 확정하면 여기서 권별로 출력하고 채점할 수 있습니다.</p>';
  }
  el('plan-pick').onchange=e=>{planId=e.target.value;drawVolumes()};
  el('collect-confirm').onclick=guard(async()=>{
    if(!search.flush())return;
    const rows=f.mode==='mock'?[...chosen].map(id=>byId.get(id)).filter(Boolean):sorted.filter(r=>chosen.has(r.id));
    if(!rows.length)return;const missing=rows.filter(r=>r.ready==='missing');
    if(missing.length){el('sample-feedback').textContent='원본 PDF 누락 '+missing.length+'문항. 원본을 등록하거나 해당 문항을 직접 해제하세요.';return}
    const volume=countInput(f.volume,'권당 최대 문항 수'),ranges=volumeRanges(rows.length,volume);
    const type=f.mode==='mock'?'기출 재구성 모의고사':'테마별 기출 모음';
    const title=f.subject+' '+type+(f.from||f.to?' '+[f.from||'이전',f.to||'현재'].join('–'):'');
    const panel=modal('<h2>문제지 구성 확정</h2><label>문제지 이름<input id="plan-title" maxlength="100" value="'+esc(title)+'"></label><p>'+type+' · '+rows.length+'문항 · '+ranges.length+'권</p><div class="plan-ranges">'+ranges.map((r,i)=>'<span>'+(i+1)+'권 · '+(r.end-r.start)+'문항</span>').join('')+'</div><button id="plan-save" class="primary">이 순서로 보관</button>');
    panel.querySelector('#plan-save').onclick=guard(async e=>{const b=e.currentTarget,name=panel.querySelector('input').value.trim();if(!name)throw Error('문제지 이름을 입력하세요.');b.disabled=true;
      try{const plan={id:crypto.randomUUID(),title:name,mode:f.mode,created:new Date().toISOString(),volume,refs:rows.map(sourceRef)};
        await change(v=>{(v.collectionPlans??=[]).push(plan)});planId=plan.id;s=await state();plans();markModalSaved();document.querySelector('#modal').close();el('plan-volumes').scrollIntoView({block:'center'});
      }finally{b.disabled=false}});
  });
  el('plan-volumes').onclick=guard(async e=>{
    const b=e.target.closest('[data-volume]');if(!b||printing)return;
    const i=Number(b.dataset.volume),plan=s.collectionPlans.find(p=>p.id===planId),stored=savedSheets.get(plan.id+'/'+(i+1));
    if(stored){const {openSheet}=await import('./worksheet-ui.js');return openSheet(stored.id,async()=>{s=await state();plans()})}
    const task=new AbortController();printing=task;const status=el('volume-progress');el('volume-cancel').hidden=false;b.disabled=true;status.textContent='원본 문항 준비 중…';
    try{await printVolume(plan,i+1,volumeRanges(plan.refs.length,plan.volume)[i],task.signal,status,sheet=>{savedSheets.set(plan.id+'/'+(i+1),sheet);if(running())drawVolumes()},new Map(index.rows.map(r=>[r.id,r.themeIds])));
      if(!task.signal.aborted)status.textContent='';
    }catch(error){status.textContent=task.signal.aborted?'준비를 취소했습니다. 선택과 확정한 순서를 유지했습니다.':error.message}
    finally{printing=null;b.disabled=false;el('volume-cancel').hidden=true}
  });
  el('volume-cancel').onclick=()=>printing?.abort();
  syncFields();presets();plans();build();
  return {mode(value){f.mode=value;modeButtons();el('sample-feedback').textContent='';draw()},dispose(){
    draft={filters:structuredClone(f),chosen:[...chosen],planId,page,selectedOnly};stamp++;building?.abort();printing?.abort();picker.dispose();search.dispose();
  }};
}
