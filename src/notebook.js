import {subjects} from './model.js';
import {icon} from './interface.js';
import {setDisclosure} from './motion.js';
import {change} from './db.js';
import {bookThemeAttr,$,esc,guard,modal,notice,on} from './ui.js';
import {analysisControls,bindAnalysis} from './analysis-ui.js';
import {emptyFilters,notebookFilters,notebookIndex,filterCandidates,searchRows,sortRows,groupCounts,totals,orders,setStatus,assignTheme} from './notebook-model.js';
import {openDetail,openTrash,confirmRemoval,selectOptions,themeName} from './notebook-detail.js';
import {bindSearch,searchKey} from './search.js';
import {paperBoard} from './ipad-host.js';
import {openQuestionGroup} from './workbook-ui.js';
import {openPrint} from './print-ui.js';
import {compareRegions} from './region-ui.js';
import {wrongPeriods,wrongDateRange,datedNotebookRows} from './workbook-selection.js';
import {studyDay} from './study-events.js';
import {noteLabel} from './notebook-labels.js';
import {reviewQueue,reviewEvidence} from './review-plan.js';
import {analysisArchive} from './analysis-policy.js';

let filters=emptyFilters(), editing=false, page=0;
let filtersOpen=false, groupOpen=false, groupType='kind';
const chosen=new Set(), pageSize=28;
export const notebookSnapshot=()=>({filters:structuredClone(filters),page,filtersOpen,groupOpen,groupType,editing,chosen:[...chosen]});
export function restoreNotebook(view){resetNotebook(notebookFilters(view.filters));page=view.page;filtersOpen=view.filtersOpen;groupOpen=view.groupOpen;groupType=view.groupType;editing=Boolean(view.editing);for(const id of view.chosen||[])chosen.add(id)}
export function resetNotebook(values={},closePanels=false){
  if(closePanels)filtersOpen=groupOpen=false;
  filters=notebookFilters(values);
  if(values.kind)filters.facet={type:'kind',value:values.kind};chosen.clear();page=0;editing=false;groupType='kind';
}
const button=(id,label,style='')=>'<button id="'+id+'" class="'+style+'">'+label+'</button>';
const facets={kind:'분류',year:'연도',book:'교재',part:'PART',chapter:'CHAPTER',theme:'테마'};
const kinds={unassigned:'미분류', repeated:'반복 오답', learning:'미숙지'};
const textCounts=t=>'고유 '+t.unique+'문항 · 누적 '+t.events+'회 · 반복 '+t.repeated+'문항 · 미숙지 '+t.learning+'문항';
const eligible=(t,f)=>(!f.subject||t.subject===f.subject)&&(!f.part||t.partId===f.part)&&(!f.chapter||t.chapterId===f.chapter);
function uniquePairs(pairs){return [...new Map(pairs.filter(([key])=>key)).entries()]}
function plainOptions(values){return [...new Set(values.filter(Boolean))].sort().reverse().map(s=>[s,s])}
const drop=(id,label,choices,current,placeholder='전체')=>'<label>'+label+'<select id="'+id+'">'+selectOptions(choices,current,placeholder)+'</select></label>';

function questionCard(row,review,paper){
  const id=esc(row.id),v=noteLabel(row,review,paper);
  const pick=editing?'<label class="pick-row"><input type="checkbox" data-pick="'+id+'" aria-label="'+esc([v.title,v.source,'선택'].filter(Boolean).join(' '))+'"></label>':'';
  const state=v.repeat?'repeat-count':'';
  return '<article class="notebook-card" data-q="'+id+'">'+pick+
    '<button class="open-question" data-detail="'+id+'">'+
      '<span class="note-label">'+(v.due?'<span class="note-today" role="img" aria-label="오늘 복습"></span>':'')+'<strong>'+(v.number?'<span class="note-code">'+esc(v.number)+'</span> ':'')+esc(v.title)+
        (v.more?' <span class="note-more" aria-label="보조 테마 '+v.more+'개">+'+v.more+'</span>':'')+'</strong>'+
        (v.source?'<small>'+esc(v.source)+'</small>':'')+'</span>'+
      '<span class="note-index">'+
        (v.reference?'<span class="theme-line">'+icon('book',14)+esc(v.reference)+'</span>':'')+
        (v.status?'<span class="note-state '+state+'">'+esc(v.status)+'</span>':'')+'</span>'+icon('chevron',15)+
    '</button></article>';
}

export function mountNotebook(app,archive,hooks){
  const index=notebookIndex(archive,{resources:hooks.resources}),globalCounts=groupCounts(index.rows);
  const analysis=analysisArchive(archive);
  const rows=analysis===archive?index.rows:notebookIndex(analysis,{resources:hooks.resources}).rows;
  const today=studyDay(new Date());
  const reviews=new Map(reviewQueue(rows,reviewEvidence(analysis,rows),today,{archive:analysis}).map(r=>[r.row.id,r]));
  const scopes=new Map([['',{rows:index.rows,counts:globalCounts,catalog:index.catalog}]]);
  let scope, candidates=[],list=[],themeChoices=[],themeQuery='';
  function selected(){return list.filter(row=>chosen.has(row.id))}
  const tabs=['',...subjects].map(name=>{
    const count=globalCounts.get(name?'subject:'+name:'all')?.unique||0;
    return '<button data-subject="'+name+'">'+(name||'전체')+' <b>'+count+'</b></button>';
  }).join('');
  app.innerHTML='<div class="toolbar notebook-heading"><h1>오답노트</h1><button id="notebook-ox">'+icon('bookmark',16)+' 선지 OX</button><button id="notebook-back" hidden>‹ 뒤로</button></div>'+
    '<div class="subject-tabs" aria-label="오답 과목">'+tabs+'</div><div class="note-controls"><div class="notebook-tools">'+
    '<details id="filters"><summary>'+icon('filter',18)+'필터 및 정렬</summary><div class="filter-grid"></div>'+
    '<details class="theme-options"><summary>교재 테마</summary><label>테마 검색<input type="search" id="f-theme-search" placeholder="테마 번호, 이름"></label><div class="filter-grid theme-scope"></div><div class="check-list"></div><p id="empty-themes" hidden></p></details>'+
    '<label>문제 텍스트 검색<input id="f-search" type="search" value="'+esc(filters.search)+'" placeholder="문제 본문, 시험지명, 메모"></label>'+button('f-clear','필터 초기화')+'</details>'+
    '<details id="group-panel"><summary>'+icon('layers',18)+'분류별 현황</summary><label>분류 기준<select id="group-type"></select></label><div class="facet-list"></div></details></div>'+
    '<div class="notebook-summary"><div><p class="notebook-counts" aria-live="polite"></p><button id="clear-facet" hidden></button></div><div class="row">'+button('study-log','학습 기록 추출')+button('edit-notebook','편집')+(paperBoard?button('pen-list','묶어 풀기','primary'):'')+button('print','')+'</div></div></div><div class="bulk-bar" hidden><span id="selection-count"></span>'+button('select-all','현재 목록 전체 선택')+button('select-none','선택 해제')+button('bulk-theme','테마 지정')+button('bulk-master','숙지 완료')+button('print-list','현재 목록 전체 출력')+button('bulk-exchange','ChatGPT 분석')+button('bulk-regions','영역 재분석')+button('bulk-remove','선택 제거','danger')+'</div>'+
    '<div class="notebook-list"></div><div class="row pager" hidden>'+button('nb-prev','이전')+'<span id="nb-page"></span>'+button('nb-next','다음')+'</div>'+
    '<div class="notebook-foot">'+button('mistake-trash','오답 휴지통'+(archive.removedMistakes?.length?' ('+new Set(archive.removedMistakes.flatMap(b=>b.events.map(e=>e.q))).size+')':''))+analysisControls()+'</div>';

  const filterPanel=$('#filters'),groupPanel=$('#group-panel'),themesPanel=$('.theme-options');
  const panels=[themesPanel,filterPanel,groupPanel];
  function dismissFilters(e){
    if($('#modal').open || e.isComposing || e.keyCode===229)return;
    if(e.type==='keydown' && e.key==='Escape'){
      const panel=panels.find(p=>p.open&&p.contains(e.target));
      if(panel){setDisclosure(panel,false);panel.querySelector('summary').focus({preventScroll:true});e.preventDefault()}
    }else if(e.type==='click' && !e.target.closest('button,label,input,textarea,select,a,summary,.notebook-tools,dialog')){
      for(const panel of panels)setDisclosure(panel,false);
    }
  }
  app.addEventListener('keydown',dismissFilters);app.addEventListener('click',dismissFilters);
  const field=$('#f-search'),themeField=$('#f-theme-search'),grid=$('.filter-grid'),cards=$('.notebook-list');
  if(!index.rows.length){
    // Keep recovery and study-log tools within reach without leading with zero counts.
    $('.notebook-heading').after(cards);
    cards.classList.add('first-mistakes');
    $('#mistake-trash').hidden=!archive.removedMistakes?.length;
  }
  filterPanel.open=filtersOpen;groupPanel.open=groupOpen;
  filterPanel.ontoggle=()=>{if(filterPanel.isConnected)filtersOpen=filterPanel.open};
  groupPanel.ontoggle=()=>{if(groupPanel.isConnected)groupOpen=groupPanel.open};

  function updateSelection(){
    $('#selection-count').textContent='선택 '+chosen.size+'문항';
    $('#print').textContent=chosen.size?'선택 '+chosen.size+'문항 출력':list.length+'문항 출력';
    $('#print-list').hidden=!chosen.size||chosen.size===list.length;
    for(const id of ['bulk-master','bulk-theme','bulk-exchange','bulk-regions','bulk-remove','select-none'])$('#'+id).disabled=!chosen.size;
  }
  function drawList(){
    page=Math.max(0,Math.min(page,Math.ceil(list.length/pageSize)-1));
    cards.innerHTML=list.slice(page*pageSize,(page+1)*pageSize).map(row=>questionCard(row,reviews.get(row.id),hooks.resources?.paperFor?.(row.doc))).join('')||
      (index.rows.length?'<section class="study-empty"><h2>조건에 맞는 오답이 없어요</h2><button data-all-mistakes>전체 오답 보기</button></section>':
        '<section class="study-empty">'+icon('notebook',26)+'<h2>틀린 문항이 여기에 모여요</h2>'+
        '<p>채점할 때 틀린 번호를 눌러 저장하세요. 헷갈린 정답은 △로 표시해 홈에서 복습할 수 있어요.</p><button data-library>자료실 열기</button></section>');
    $('#print').hidden=!list.length;
    if(paperBoard)$('#pen-list').hidden=!list.length;
    $('#edit-notebook').hidden=!archive.documents.length&&!editing;
    $('.pager').hidden=list.length<=pageSize;
    $('#nb-page').textContent=(page+1)+' / '+Math.max(1,Math.ceil(list.length/pageSize));
    $('#nb-prev').disabled=page===0;$('#nb-next').disabled=(page+1)*pageSize>=list.length;
    $('.bulk-bar').hidden=!editing;$('#edit-notebook').textContent=editing?'편집 종료':'편집';updateSelection();
  }
  function showBack(){
    $('#notebook-back').hidden=!(filters.subject||filters.year||filters.part||filters.chapter||filters.facet||filters.period!=='전체 기간'||
      filters.themeIds.length||filters.search||filters.sort!=='recent'||filterPanel.open||groupPanel.open);
  }
  for(const panel of [filterPanel,groupPanel]){
    panel.querySelector('summary').addEventListener('click',()=>{if(!panel.open)hooks.checkpoint?.()});
    panel.addEventListener('toggle',()=>{if(panel.isConnected)showBack()});
  }
  on('notebook-back',hooks.back);
  on('notebook-ox',async()=>{const {openOx}=await import('./ox-ui.js');await openOx(filters.subject)});
  function updateResults(){
    showBack();
    const matching=searchRows(candidates,filters.search);
    let invalid='';
    try{
      const range=wrongDateRange(filters.period,filters.start,filters.end);
      list=range?sortRows(datedNotebookRows(matching,range,false),filters.sort):matching;
    }catch(error){invalid=error.message;list=[]}
    $('#print').disabled=Boolean(invalid)||!list.length;
    if(chosen.size){
      const ids=new Set(list.map(row=>row.id));
      for(const id of chosen)if(!ids.has(id))chosen.delete(id);
    }
    const n=totals(list),summary='반복 '+n.repeated+'문항 · 미숙지 '+n.learning+'문항';
    const due=list.filter(row=>reviews.get(row.id)?.late===0).length;
    const counts=$('.notebook-counts');
    counts.textContent=invalid||(filters.period==='전체 기간'?summary:
      filters.period+' · 기간 내 오답 '+list.reduce((n,r)=>n+r.matchedEvents.length,0)+'회 · '+textCounts(n));
    if(!invalid&&due&&filters.period==='전체 기간'){
      counts.innerHTML='<span class="note-today"></span>오늘 복습 '+due+'문항'+(n.repeated?' · 반복 '+n.repeated+'문항':'');
    }
    const clear=$('#clear-facet'),facet=filters.facet;
    clear.hidden=!facet;
    if(facet){
      const label=facet.type==='kind'?kinds[facet.value]:index.catalog.find(t=>t.book===facet.value)?.path.split(' › ')[0];
      clear.textContent=(label||facet.value)+' · 조건 해제';
    }
    drawList();
  }
  const search=bindSearch(field,value=>{
    const changed=searchKey(filters.search).trim()!==searchKey(value).trim();
    if(!filters.search&&value)hooks.checkpoint?.();
    filters.search=value;
    if(changed){page=0;chosen.clear();updateResults()}
  });

  function showThemes(){
    const needle=searchKey(themeQuery).trim();let matches=0;
    for(const {label,text} of themeChoices){
      const hidden=!text.includes(needle);
      if(label.hidden!==hidden)label.hidden=hidden;
      if(!hidden)matches++;
    }
    const empty=$('#empty-themes');empty.hidden=matches>0;
    empty.textContent=themeChoices.length?'검색된 테마가 없습니다.':'등록된 테마가 없습니다.';
  }
  const themeSearch=bindSearch(themeField,value=>{themeQuery=value;showThemes()});
  function themeSummary(){themesPanel.querySelector('summary').textContent='교재 테마'+(filters.themeIds.length?' · '+filters.themeIds.length+'개 선택':filters.part||filters.chapter?' · 범위 선택':'')}
  let filtersDirty=true,groupsDirty=true,themesDirty=true;
  function drawFilters(){
    if(!filterPanel.open||!filtersDirty)return;
    filtersDirty=false;
    grid.innerHTML=drop('f-period','오답 기록 기간 (한국시간)',wrongPeriods.slice(1).map(v=>[v,v]),filters.period,'전체 기간')+
      '<div id="f-custom-dates" '+(filters.period==='직접 기간 지정'?'':'hidden')+'><label>시작일<input id="f-start" type="date" placeholder="YYYY-MM-DD" value="'+esc(filters.start)+'"></label>'+
      '<label>종료일<input id="f-end" type="date" placeholder="YYYY-MM-DD" value="'+esc(filters.end)+'"></label></div>'+
      drop('f-year','시험 연도',plainOptions(scope.rows.map(r=>r.doc.year)),filters.year)+
      '<label>정렬<select id="f-sort">'+Object.entries(orders).map(([id,name])=>'<option value="'+id+'" '+(filters.sort===id?'selected':'')+'>'+name+'</option>').join('')+'</select></label>';
    themesDirty=true;
    if(filters.themeIds.length||filters.part||filters.chapter)themesPanel.open=true;
    themeSummary();drawThemeChoices();
  }
  function drawThemeChoices(){
    if(!filterPanel.open||!themesPanel.open||!themesDirty)return;
    themesDirty=false;
    const catalog=scope.catalog,partThemes=catalog.filter(t=>!filters.part||t.partId===filters.part);
    $('.theme-scope',themesPanel).innerHTML=(catalog.some(t=>t.partId)?drop('f-part','PART',uniquePairs(catalog.map(t=>[t.partId,t.partTitle])),filters.part):'')+
      (partThemes.some(t=>t.chapterId)?drop('f-chapter','CHAPTER',uniquePairs(partThemes.map(t=>[t.chapterId,t.chapterTitle])),filters.chapter):'');
    const available=catalog.filter(t=>eligible(t,filters));
    const checks=$('.check-list',themesPanel);
    checks.innerHTML=available.map(t=>'<label'+bookThemeAttr(t.subject)+'><input type="checkbox" data-ft="'+esc(t.id)+'" '+(filters.themeIds.includes(t.id)?'checked':'')+'> '+esc(t.path+' · '+themeName(t))+'</label>').join('');
    themeChoices=Array.from(checks.children,label=>({label,text:searchKey(label.textContent)}));
    showThemes();
  }
  function drawGroups(){
    if(!groupPanel.open||!groupsDirty)return;
    groupsDirty=false;
    const {rows:subjectRows,catalog,counts:scopedCounts}=scope;
    const groupChoices={kind:Object.entries(kinds),year:plainOptions(subjectRows.map(r=>r.doc.year)),book:uniquePairs(catalog.map(t=>[t.book,t.path.split(' › ')[0]])),
      part:uniquePairs(catalog.map(t=>[t.partId,t.partTitle])),chapter:uniquePairs(catalog.map(t=>[t.chapterId,t.chapterTitle])),theme:catalog.map(t=>[t.id,themeName(t)])};
    $('#group-type').innerHTML=Object.entries(facets).filter(([k])=>groupChoices[k].length).map(([k,name])=>'<option value="'+k+'" '+(groupType===k?'selected':'')+'>'+name+'</option>').join('');
    $('.facet-list').innerHTML=(groupChoices[groupType]||[]).map(([key,name])=>{
      const n=scopedCounts.get(groupType+':'+key)||totals([]);
      return '<button data-group="'+esc(key)+'"><strong'+bookThemeAttr(groupType==='theme'?filters.subject:'')+'>'+esc(name)+'</strong><small>'+textCounts(n)+'</small></button>';
    }).join('');
  }
  function applyFilters(){
    const facet=filters.facet;
    candidates=filterCandidates(scope.rows,facet?{...filters,[facet.type]:facet.value}:filters);updateResults();
  }
  function drawScope(){
    if(!scopes.has(filters.subject)){
      const rows=index.rows.filter(row=>row.doc.subject===filters.subject);
      scopes.set(filters.subject,{rows,counts:groupCounts(rows),catalog:index.catalog.filter(t=>t.subject===filters.subject)});
    }
    scope=scopes.get(filters.subject);
    if(filters.part&&!scope.catalog.some(t=>t.partId===filters.part))filters.part='';
    if(filters.chapter&&!scope.catalog.some(t=>t.chapterId===filters.chapter&&(!filters.part||t.partId===filters.part)))filters.chapter='';
    if(filters.themeIds.length){
      const allowed=new Set(scope.catalog.filter(t=>eligible(t,filters)).map(t=>t.id));
      filters.themeIds=filters.themeIds.filter(id=>allowed.has(id));
    }
    for(const tab of app.querySelectorAll('[data-subject]'))tab.setAttribute('aria-pressed',String(tab.dataset.subject===filters.subject));
    filtersDirty=groupsDirty=themesDirty=true;
    drawFilters();drawGroups();applyFilters();
  }
  for(const [panel,draw] of [[filterPanel,drawFilters],[themesPanel,drawThemeChoices],[groupPanel,drawGroups]]){
    panel.addEventListener('toggle',draw);
    panel.addEventListener('yu-unfold',draw);
  }
  function reset(values){
    hooks.checkpoint?.();resetNotebook(values);search.reset(filters.search);themeSearch.reset();themeQuery='';themesPanel.open=false;drawScope();
  }
  $('.subject-tabs').onclick=guard(e=>{
    const b=e.target.closest('[data-subject]');if(!b)return;
    const subject=b.dataset.subject;
    if(subject===filters.subject)return;
    const allowed=index.catalog.filter(t=>!subject||t.subject===subject);
    const values={...filters,subject,facet:null,themeIds:filters.themeIds.filter(id=>allowed.some(t=>t.id===id))};
    if(!allowed.some(t=>t.partId===values.part))values.part='';
    if(!allowed.some(t=>t.chapterId===values.chapter))values.chapter='';
    if(values.year&&!index.rows.some(r=>(!subject||r.doc.subject===subject)&&String(r.doc.year)===values.year))values.year='';
    reset(values);
  });
  function changeFilter(e){
    const key=e.target.id.slice(2);
    if(!['period','start','end','year','sort','part','chapter'].includes(key))return;
    const value=e.target.value||(key==='period'?'전체 기간':'');
    if(filters[key]===value)return;
    hooks.checkpoint?.();filters[key]=value;page=0;chosen.clear();
    if(key==='period'){
      if(value==='직접 기간 지정'){
        filters.start||=studyDay(new Date());filters.end||=studyDay(new Date());
        $('#f-start').value=filters.start;$('#f-end').value=filters.end;
      }
      $('#f-custom-dates').hidden=value!=='직접 기간 지정';
    }
    if(key==='part'||key==='chapter'){
      if(key==='part')filters.chapter='';
      const available=scope.catalog.filter(t=>eligible(t,filters));filters.themeIds=filters.themeIds.filter(id=>available.some(t=>t.id===id));
      themesDirty=true;drawThemeChoices();themeSummary();
    }
    if(['period','start','end'].includes(key))updateResults();
    else applyFilters();
  }
  grid.onchange=guard(changeFilter);
  grid.oninput=e=>{if(e.target.matches('input[type=date]'))changeFilter(e)};
  $('.theme-scope',themesPanel).onchange=guard(changeFilter);
  $('.check-list',themesPanel).onchange=guard(e=>{
    const input=e.target.closest('[data-ft]');if(!input)return;
    hooks.checkpoint?.();const ids=new Set(filters.themeIds);if(input.checked)ids.add(input.dataset.ft);else ids.delete(input.dataset.ft);
    filters.themeIds=[...ids];themeSummary();page=0;chosen.clear();applyFilters();
  });
  on('f-clear',()=>reset({subject:filters.subject}));
  on('clear-facet',()=>{hooks.checkpoint?.();filters.facet=null;page=0;chosen.clear();applyFilters()});
  on('group-type',e=>{groupType=e.target.value;groupsDirty=true;drawGroups()},'change');
  $('.facet-list').onclick=guard(e=>{
    const b=e.target.closest('[data-group]');if(!b)return;
    hooks.checkpoint?.();const value=b.dataset.group;
    filters={...emptyFilters(),subject:filters.subject,period:filters.period,start:filters.start,end:filters.end,sort:filters.sort,...(groupType==='theme'?{themeIds:[value]}:['kind','book'].includes(groupType)?{facet:{type:groupType,value}}:{[groupType]:value})};
    page=0;chosen.clear();search.reset();themeSearch.reset();themeQuery='';filtersDirty=true;drawFilters();applyFilters();setDisclosure(groupPanel,false);
  });
  on('study-log',async()=>{const {openStudyLog}=await import('./study-ui.js');return openStudyLog(hooks.refresh,archive)});
  on('edit-notebook',()=>{editing=!editing;chosen.clear();drawList()});
  cards.onclick=guard(e=>{
    if(e.target.closest('[data-all-mistakes]'))return reset({});
    if(e.target.closest('[data-library]'))return hooks.enterLibrary('');
    const b=e.target.closest('[data-detail]');if(b)return openDetail(archive,index,index.byId.get(b.dataset.detail),{...hooks,neighbors:list})});
  cards.onchange=e=>{const b=e.target.closest('[data-pick]');if(!b)return;if(b.checked)chosen.add(b.dataset.pick);else chosen.delete(b.dataset.pick);updateSelection()};
  on('select-all',()=>{list.forEach(r=>chosen.add(r.id));drawList()});on('select-none',()=>{chosen.clear();drawList()});
  on('bulk-regions',()=>compareRegions(selected(),hooks));
  on('bulk-exchange',async()=>{
    const {openExchange,notebookSources}=await import('./exchange-ui.js');
    await openExchange(await notebookSources(archive,selected()));
  });
  on('bulk-remove',()=>confirmRemoval(selected().flatMap(row=>row.matchedEvents||row.events),hooks.refresh));
  on('bulk-master',async()=>{await change(s=>{setStatus(s,[...chosen],'숙지 완료')});await hooks.refresh();notice('숙지 완료로 변경했습니다.')});
  on('bulk-theme',()=>{const rows=selected(),sub=rows[0].doc.subject;
    if(rows.some(r=>r.doc.subject!==sub))return notice('한 과목의 문항을 선택하세요.');
    modal('<h2>선택 '+rows.length+'문항의 주 테마</h2><select id="bulk-target"'+bookThemeAttr(sub)+'>'+selectOptions(index.catalog.filter(t=>t.subject===sub).map(t=>[t.id,t.path+' · '+themeName(t)]),'','테마 연결 모두 해제')+'</select>'+button('bulk-apply','적용','primary'),{protectEdits:true});
    on('bulk-apply',async()=>{const id=$('#bulk-target').value;await change(s=>{assignTheme(s,rows.map(r=>r.id),id)});$('#modal').close();await hooks.refresh()});
  });
  let printRequest=0;
  async function printNotebook(onlySelected){
    const request=++printRequest;
    const compatible=searchRows(candidates,filters.search);
    const rows=onlySelected?compatible.filter(row=>chosen.has(row.id)):compatible;
    const printFilters={...filters};
    const resources=archive.officialPapers?.length?await (await import('./resource-store.js')).resourcesFor(archive):null;
    if(request!==printRequest||!cards.isConnected)return;
    openPrint(archive,rows,printFilters,{wrongPeriods:true,resources});
  }
  if(paperBoard)on('pen-list',async()=>{
    const rows=chosen.size?selected():list;
    if(!rows.length)return;
    const groups=new Map();
    for(const row of rows){
      if(!groups.has(row.doc.subject))groups.set(row.doc.subject,[]);
      groups.get(row.doc.subject).push({doc:row.doc.id,number:row.question.number});
    }
    const refs=[...groups.values()].flat();
    await openQuestionGroup($('#pen-list'),refs,(filters.subject?filters.subject+' · ':'')+'오답 복습',hooks.refresh);
  });
  on('print',()=>printNotebook(chosen.size>0));on('print-list',()=>printNotebook(false));
  on('mistake-trash',()=>openTrash(archive,hooks.refresh));
  on('nb-prev',()=>{page--;drawList();app.scrollIntoView()});on('nb-next',()=>{page++;drawList();app.scrollIntoView()});
  bindAnalysis(archive,()=>list,()=>scope.catalog,hooks.refresh);
  drawScope();
  if(hooks.detail&&index.byId.has(hooks.detail))openDetail(archive,index,index.byId.get(hooks.detail),{...hooks,neighbors:list});
  const remember=()=>{if(field.value!==filters.search){filters.search=field.value;page=0}};
  app.addEventListener('yu-leave-list',remember);
  return ()=>{app.removeEventListener('yu-leave-list',remember);app.removeEventListener('keydown',dismissFilters);app.removeEventListener('click',dismissFilters);search.dispose();themeSearch.dispose()};
}
