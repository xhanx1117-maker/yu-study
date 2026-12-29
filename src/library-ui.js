import {parsePaperCode} from './paper-code.js';
import {icon} from './interface.js';
import {bindCardPress} from './card-press.js';
import {bindYearRail} from './year-rail.js';
import {kinds,materialIndex,materialKind,coversSubject,setMaterialType} from './materials.js';
import {coverage} from './material-ui.js';
import {subjects} from './model.js';
import {gradeOf,bookletLabel} from './exam-identity.js';
import {searchLibraryQuestions} from './library-question-search.js';
import {representativeQuestions} from './library-question-duplicates.js';
import {searchView} from './library-search-view.js';
import {paperCard,cardDetails,paperCardStatus,linkedCardGroup} from './library-card.js';
import {paperDisplayTitle,examSuggestions,libraryExamCategory,libraryPsatLabel,isCourtExam} from './library-labels.js';
import {updateCards} from './library-cards.js';
import {courtPaperIds} from './material-trash.js';
import {printMarks,printQueue} from './printed-state.js';
import {gradingQueue} from './grading-queue.js';
import {completedPaperRounds} from './paper-grading.js';
import {bookletGroups,collapseBooklets} from './booklet-views.js';
import {setBookletPreference} from './booklet-preferences.js';
import {change,get} from './db.js';
import {searchKey,bindSearch} from './search.js';
import {esc,action,options,modal,notice,guard} from './ui.js';
import {commonExams,studyStats} from './exam-catalog.js';
import {changeDocumentSubject} from './notebook-model.js';
import {download} from './download.js';
import {makeZip} from './archive-zip.js';
import {showResource,showResourceAudit} from './resource-ui.js';
import {fillSummaries} from './resource-store.js';
import {yearInfo} from './collection-model.js';

import {defaults,filters,returnViews,clearLegacyCategory,librarySnapshot,restoreLibrary} from './library-state.js';
export {leaveLibraryTrash,resetLibrary,librarySnapshot,restoreLibrary} from './library-state.js';

export function spaceStats(s){
  const byHash=new Map(),bySubject=new Map();let bytes=0,keyBytes=0,unknown=0;
  for(const d of s.documents){
    if(byHash.has(d.hash))continue;byHash.set(d.hash,d);
    if(!Number.isFinite(d.size)){unknown++;continue}bytes+=d.size;
    bySubject.set(d.subject,(bySubject.get(d.subject)||0)+d.size);if(d.type==='정답지')keyBytes+=d.size;
  }
  return {byHash,bySubject,bytes,keyBytes,unknown};
}
const pageSize=48,titleOrder=new Intl.Collator('ko',{numeric:true});
const nationalGradeRank=grade=>grade==='9급'?0:grade==='7급'?1:2;
// Fixed positions let a finger find the same year even as the archive grows.
const studyYears=Array.from({length:13},(_,i)=>String(2015+i));
const studyYear=year=>studyYears.includes(year);
const olderYear=year=>/^(?:19|20)\d{2}$/.test(year)&&Number(year)<2015;
function yearLabel(value){
  if(value==='archive')return '2014년 이하 전체';
  if(value==='undated')return '연도 미확인';
  return value?value+'년':'전체';
}
function yearMatches(selected,year,manage){
  if(selected==='archive')return olderYear(year);
  if(selected==='undated')return !year;
  if(selected)return selected===year;
  return manage||!year||studyYear(year);
}
function libraryCatalogue(s,resources,f){
  const docs=[...s.documents,...resources.virtual,...(f.trash?resources.virtualTrash:[])];
  let links;
  const linkIndex=()=>links??=materialIndex(docs);
  const hasCompanions=docs.some(d=>!d.deleted&&['정답지','해설지'].includes(materialKind(d)));
  const byId=new Map(docs.map(d=>[d.id,d]));
  const groupFor=id=>hasCompanions?linkedCardGroup(byId.get(id),resources,linkIndex()):null;
  const kindCounts=new Map(),optionalSubjects=new Set(),years=new Set(),exams=new Set(),grades=new Set();
  const rows=docs.filter(d=>(f.trash||f.files||!d.generatedItem?.drill)&&!!d.deleted===f.trash&&(f.trash||(f.files?!d.bankOnly:materialKind(d)==='문제지'))&&
    (f.trash||f.files||Boolean(d.libraryHidden)===f.hiddenOnly&&!isCourtExam(d,resources.paperFor(d)))).map(d=>{
    const paper=resources.paperFor(d),family=libraryExamCategory(d,paper);
    const title=paperDisplayTitle(d,paper),psat=libraryPsatLabel(d,paper);
    const category=psat&&family==='기타 시험'?'PSAT':family;
    const exam=category==='PSAT'&&!/PSAT|피셋/i.test(d.exam||'')?psat:d.exam;
    const suffix=psat.replace(/언어논리|7급/g,word=>title.includes(word)?'':word).trim();
    const label=suffix&&!/PSAT/i.test(title)?[title,suffix].filter(Boolean).join(' · '):title;
    const evidence=yearInfo(paper,d);
    const year=evidence.conflict?'':evidence.held||(evidence.listed!==evidence.recruitment?evidence.listed:'');
    const kind=materialKind(d),grade=gradeOf(d.grade||d.exam)||gradeOf(d.title)||
      (psat?gradeOf([paper?.grade,paper?.exam,d.filename,d.originalFilename].join(' ')):'');
    years.add(year);if(exam&&category!=='법원')exams.add(exam);if(grade)grades.add(grade);
    if(f.files||!resources.aliases.has(d.id)&&!resources.exactCopies.has(d.id)){
      const covered=['통합','미분류'].filter(sub=>coversSubject(d,sub));
      for(const group of [kind,'전체 자료']){
        kindCounts.set(group,(kindCounts.get(group)||0)+1);
        for(const sub of covered)optionalSubjects.add(group+'|'+sub);
      }
    }
    const originals=f.files||f.trash?[d]:resources.originalsFor(d);
    const names=originals.flatMap(doc=>[doc.title,doc.filename,doc.originalFilename,doc.tags]);
    const keywords=psat?['국어',psat,psat.replace(' ',''),grade==='7급'?'PSAT 7급 7급 PSAT PSAT7급 7급PSAT':'']:[];
    return {d,label,category,kind,year,grade,psat,exam,text:searchKey([label,...names,...keywords,year,d.subject,exam,grade,d.agency,bookletLabel(d.form||paper?.form),paper?.id].filter(Boolean).join(' '))};
  });
  rows.sort((a,b)=>titleOrder.compare(b.year,a.year)||titleOrder.compare(a.d.exam||'',b.d.exam||'')||
    titleOrder.compare(a.label,b.label)||titleOrder.compare(a.d.title||'',b.d.title||'')||titleOrder.compare(a.d.id,b.d.id));
  return {docs,byId,rows,linkIndex,groupFor,kindCounts,optionalSubjects,years,exams,grades};
}
export function mountLibrary(app,s,{open,bankCatalog,openTopics,edit,bring,refresh,inventory,resources,counts,openBank,checkpoint=()=>{},back}){
  const f=filters;clearLegacyCategory(f);
  const {docs,byId,rows,linkIndex,groupFor,kindCounts,optionalSubjects,years,exams,grades}=libraryCatalogue(s,resources,f);
  const courtIds=courtPaperIds(s),hasFiles=docs.some(d=>!d.deleted);
  const choices=(items,selected,reverse=false)=>{
    const values=new Set(items);if(selected)values.add(selected);
    const sorted=[...values].sort(titleOrder.compare);return reverse?sorted.reverse():sorted;
  };
  const rounds=completedPaperRounds(s.sessions);
  const progress=new Map();
  for(const row of printQueue(gradingQueue(s,s.documents),printMarks())){
    if(row.hidden||row.kind!=='original'||progress.has(row.doc))continue;
    if(row.partial||row.printed)progress.set(row.doc,row.partial?'채점 중':'출력함');
  }
  const activeSessions=new Set(s.documents.map(d=>d.session).filter(Boolean));
  for(const record of s.sessions){
    const marks=record.grading;
    if(activeSessions.has(record.id)&&record.kind!=='worksheet'&&marks&&!marks.confirmed&&(marks.wrong?.length||Object.keys(marks.details||{}).length))
      progress.set(record.doc,'채점 중');
  }
  let automatic=[],booklets=bookletGroups(rows,s,resources,counts);
  const coreCategories=['국가직','서울시','지방직'];
  const categories=[...coreCategories,...choices(rows.map(row=>row.category).filter(c=>c!=='법원'&&!coreCategories.includes(c)))];
  if(!categories.includes(f.category))f.category='';
  const examChoices=()=>f.category?new Set(rows.filter(row=>row.category===f.category).map(row=>row.exam).filter(Boolean)):exams;
  if(f.exam&&!examChoices().has(f.exam))f.exam='';
  if(f.grade&&!grades.has(f.grade))f.grade='';
  const examOptions=()=>options(['전체 시험',...choices(examChoices(),f.exam)],f.exam);
  const availableYears=choices(years,'',true);
  const railYears=rows.length||studyYear(f.year)?['',...studyYears]:[''];
  const yearButtons=railYears.map(year=>{
    const empty=year&&!years.has(year)?' data-year-empty aria-description="등록된 자료 없음"':'';
    return '<button type="button" data-lib-year="'+year+'" aria-label="'+(year?year+'년':'전체 연도')+'" aria-pressed="'+(year===f.year)+'"'+empty+'><span>'+(year?year.slice(2):'전체')+'</span></button>';
  }).join('');
  const otherYears=availableYears.filter(y=>y&&!studyYear(y));
  const archiveValues=[...(otherYears.some(olderYear)?['archive']:[]),...otherYears,...(years.has('')?['undated']:[])];
  if(f.year&&!studyYear(f.year)&&!archiveValues.includes(f.year))archiveValues.push(f.year);
  const archiveSelect=archiveValues.length?'<label class="library-archive-year">보관 연도<select id="lib-archive-year"><option value="">기본 목록</option>'+archiveValues.map(y=>'<option value="'+esc(y)+'"'+(y===f.year?' selected':'')+'>'+esc(yearLabel(y))+'</option>').join('')+'</select></label>':'';
  const advanced=!f.trash&&!f.files?'<details class="box library-filters" '+(f.filterOpen?'open':'')+'><summary>검색 조건</summary><form id="library-question-form" class="row filters"><label>문항 본문·선지<input id="lib-question" type="search" value="'+esc(f.questionDraft??f.question)+'"></label><button type="submit">문항 검색</button></form>'+archiveSelect+'</details>':archiveSelect;
  app.innerHTML='<div class="toolbar catalog-heading"><h1>'+(f.trash?'자료실 휴지통':f.files?'원본 파일 관리':f.hiddenOnly?'숨긴 시험지':'자료실')+'</h1>'+action(f.trash?'trash-back':'scope-back',f.trash||f.files?'‹ 자료실':'‹ 뒤로')+'<div class="row">'+action('bring','자료 가져오기','primary')+action('library-edit','편집')+action('trash',f.trash?'자료실 보기':'휴지통')+'<details class="library-management"><summary>자료 관리 도구</summary><div class="row">'+action('manage-originals','원본 파일 관리')+action('library-cleanup','시험지 일괄 정리')+action('library-hidden',f.hiddenOnly?'숨긴 시험지 보기 종료':'숨긴 시험지 보기')+''+action('resource-audit','연결 현황')+action('class-preview','분류 미리보기')+action('import-explanations','해설 가져오기')+action('convert-solutions','해설 PDF 변환')+action('inventory','보유 현황')+'</div></details>'+'</div></div>'+
    '<div class="library-discover"><label class="library-query"><span class="sr-only">제목·태그 검색</span><input id="query" type="search" value="'+esc(f.query)+'" enterkeyhint="search" placeholder="시험명, 과목, 태그, 시험지 번호"></label>'+
    '<div id="lib-subjects" class="subject-tabs" aria-label="자료 과목"></div><div class="library-primary-filters">'+
    (f.files||f.trash?'<label>파일 유형<select id="file-kind">'+options(['전체 자료',...kinds,'기타 자료'],f.kind)+'</select></label>':'')+
    '<label><span class="sr-only">시험 범주</span><select id="lib-category">'+options(['전체 범주',...categories],f.category)+'</select></label>'+
    '<label><span class="sr-only">급수</span><select id="lib-grade">'+options(['전체 급수',...choices([...grades,'9급','8급','7급','5급'],f.grade,true)],f.grade)+'</select></label>'+
    '<label><span class="sr-only">시험 종류</span><select id="exam">'+examOptions()+'</select></label></div>'+advanced+'</div>'+
    '<div class="library-layout"><div class="library-years" role="group" aria-label="시험 연도"><div class="library-year-scroll">'+yearButtons+'</div></div><div class="library-list-column"><div id="trash-actions" class="row"></div>'+
    '<div id="library-batch" class="box" hidden></div><div class="row library-results-head"><p id="library-result-count" role="status" aria-atomic="true"></p>'+action('clear-quick-library','검색 조건 지우기')+'</div><div id="question-search-tools" hidden></div><div id="library-results"></div><div class="row" id="library-pages"></div>'+
    '<div class="search-print-dock" hidden><button id="print-search-selection" class="primary"></button><small data-print-progress role="status"></small></div></div></div>';
  const at=id=>app.querySelector('#'+id),results=at('library-results'),pages=at('library-pages'),tools=at('library-batch');
  let current=[],page=f.page,editing=false,selected=new Set(),drawId=0,expandCopies=false,copyCount=0;
  let questionHits=null,displayHits=null,request=0,searchPending=false,searchError='',missingText=0;
  let reading=0;
  function readResource(doc,mode,n){
    const key=++reading,scope=request;
    return showResource(doc,mode,open,n,undefined,()=>mounted&&scope===request&&key===reading);
  }
  const questions=searchView({controls:at('question-search-tools'),dock:app.querySelector('.search-print-dock'),results,pages,count:at('library-result-count'),filters:f,open,
    detail:(doc,n)=>readResource(doc,'notes',n),redraw:(reset=false)=>draw(reset),pageTo:value=>{page=value;paint()}});
  let searchKeys;
  const matchesScope=({d,year,grade,category,psat,exam})=>yearMatches(f.year,year,f.files||f.trash)&&
    (!f.category||f.category===category)&&(!f.exam||f.exam===exam)&&(!f.grade||f.grade===grade)&&
    (f.subject==='국어'&&!!psat||coversSubject(d,f.subject));
  async function findQuestions(reset){
    const token=++request;
    const active=()=>results.isConnected&&token===request;
    searchPending=!!f.question&&!f.trash&&!f.files;searchError='';questionHits=displayHits=null;questions.hide();
    if(!searchPending){draw(reset);return}
    tabs();
    if(reset)page=0;
    at('library-result-count').textContent='저장된 문항을 검색하는 중…';
    results.replaceChildren();pages.replaceChildren();
    try{
      const list=rows.filter(row=>row.kind==='문제지'&&!resources.aliases.has(row.d.id)&&!resources.exactCopies?.has(row.d.id));
      const [{bankQuestions},{fileKeys},{transaction}]=await Promise.all([import('./official-bank.js'),import('./collection-store.js'),import('./db.js')]);
      searchKeys??=Promise.all([fileKeys(),transaction(['meta'],'readonly',({meta},read,done)=>read(meta.getAllKeys(IDBKeyRange.bound('auto-regions:','auto-regions:\\uffff')),done))])
        .then(([files,regions])=>({files:new Set(files),regionKeys:new Set(regions)})).catch(error=>{searchKeys=null;throw error});
      const {files,regionKeys}=await searchKeys;
      const found=await searchLibraryQuestions(list.map(r=>r.d),s,resources,f.question,{active,files,regionKeys,loadBook:bankQuestions,
        selected:f.questionSelected,scope:new Set(list.filter(matchesScope).map(r=>r.d.id)),loadRegions:d=>get('meta','auto-regions:'+d.id+':'+d.hash)});
      if(active())questionHits=found;
    }catch(e){if(active()){questionHits={hits:new Map(),byId:new Map(),unindexed:new Map()};searchError='문항 검색을 완료하지 못했습니다. '+e.message}}
    if(active()){searchPending=false;draw(reset)}
  }
  const advancedForm=at('library-question-form');
  const bodyInput=at('lib-question');let composing=false;
  if(bodyInput){
    bodyInput.oncompositionstart=()=>{composing=true};bodyInput.oncompositionend=()=>{composing=false};
    bodyInput.onkeydown=e=>{if(e.key==='Enter'&&(composing||e.isComposing||e.keyCode===229))e.preventDefault()};
    bodyInput.oninput=e=>{f.questionDraft=e.target.value===f.question?null:e.target.value};
  }
  if(advancedForm)advancedForm.onsubmit=e=>{
    e.preventDefault();if(!bodyInput||composing)return;
    checkpoint();if(f.question!==bodyInput.value.trim()){f.questionView='questions';f.questionOnly=false}
    f.question=bodyInput.value.trim();f.questionDraft=null;findQuestions(true);
  };
  at('convert-solutions').onclick=guard(async()=>{const {batchCommentary}=await import('./explanation-batch.js');await batchCommentary()});
  at('import-explanations').onclick=guard(async()=>{const {openPersonalImport}=await import('./personal-ui.js');await openPersonalImport()});
  at('clear-quick-library').onclick=guard(()=>{
    checkpoint();const {kind,trash,files,filterOpen}=f;
    Object.assign(f,defaults,{kind,trash,files,filterOpen});return refresh();
  });
  at('manage-originals').onclick=guard(()=>{if(f.files)return;returnViews.files={view:librarySnapshot(),y:window.scrollY};checkpoint();Object.assign(f,defaults,{files:true,kind:'전체 자료'});return refresh()});
  at('library-cleanup').onclick=guard(async()=>{
    const {previewCleanup}=await import('./library-cleanup.js');
    previewCleanup(s,resources,confirmTrash,refresh);
  });
  if(courtIds.length){
    const courtButton=document.createElement('button');
    courtButton.id='purge-court-papers';
    courtButton.textContent='법원 시험지 영구 삭제 ('+courtIds.length+')';
    at('manage-originals').after(courtButton);
    courtButton.onclick=guard(async()=>{const {purgeDialog}=await import('./trash-ui.js');return purgeDialog(courtIds,refresh,{scope:'court'})});
  }
  if(openTopics&&!f.trash&&!f.files&&!f.hiddenOnly){
    const topics=document.createElement('button');
    topics.id='library-topics';
    topics.innerHTML='테마별 기출';
    topics.onclick=guard(openTopics);
    at('bring').before(topics);
  }
  if(bankCatalog){
    const bank=document.createElement('button');bank.id='library-bank';bank.textContent='공식 문제은행';
    bank.onclick=guard(bankCatalog);at('resource-audit').before(bank);
  }
  at('resource-audit').onclick=guard(()=>showResourceAudit(refresh));
  const themeButton=document.createElement('button');
  themeButton.textContent='검증 테마 가져오기';
  at('import-explanations').after(themeButton);
  themeButton.onclick=guard(async()=>{const {importReviewedThemes}=await import('./reviewed-themes-ui.js');return importReviewedThemes()});
  const bookletButton=document.createElement('button');
  bookletButton.textContent='검증 책형 가져오기';themeButton.after(bookletButton);
  bookletButton.onclick=guard(async()=>{
    const {importVerifiedBooklets}=await import('./booklet-catalog-ui.js');
    importVerifiedBooklets(verified=>{s.verifiedBookletPairs=verified;booklets=bookletGroups(rows,s,resources,counts,automatic);draw(false)});
  });
  at('class-preview').onclick=guard(async()=>{const {previewClassifications}=await import('./classification-review-ui.js');return previewClassifications(edit)});
  const trashActions=at('trash-actions');
  let journal;
  let paintedTabs;
  function tabs(){
    const scopeBack=at('scope-back');
    if(scopeBack)scopeBack.hidden=!(f.files||f.hiddenOnly||f.kind!=='문제지'||f.subject||f.year||f.category||f.exam||f.query||f.grade||f.question||f.filterOpen);
    const tabState=[f.kind,f.subject].join('|');
    if(tabState===paintedTabs)return;paintedTabs=tabState;
    const visibleSubjects=new Set(['',...subjects]);
    for(const sub of ['통합','미분류',f.subject])if(sub&&(sub===f.subject||optionalSubjects.has(f.kind+'|'+sub)))visibleSubjects.add(sub);
    at('lib-subjects').innerHTML=[...visibleSubjects].map(sub=>'<button data-lib-sub="'+esc(sub)+'" aria-pressed="'+(sub===f.subject)+'">'+esc(sub||'전체')+'</button>').join('');
  }
  function trashBar(){
    if(!f.trash)return;
    const count=kindCounts.get('전체 자료')||0;
    trashActions.innerHTML='<button id="trash-select-all">전체 선택</button><button id="restore-marked" '+(!selected.size?'disabled':'')+'>선택 복원</button><button id="purge-marked" '+(!selected.size?'disabled':'')+'>선택 영구 삭제</button><button id="empty-library-trash" class="danger" '+(!count?'disabled':'')+'>휴지통 비우기</button>'+
      (journal?'<button id="resume-purge">중단된 삭제 확인</button><button id="cancel-pending">삭제 대기 해제</button>':'');
  }
  if(f.trash)import('./trash-ui.js').then(async mod=>{journal=await mod.pendingPurge();if(app.contains(trashActions))trashBar()});
  async function purge(ids){return (await import('./trash-ui.js')).purgeDialog(ids,refresh)}
  async function restoreIds(ids){await change(v=>updateCards(v,Array.from(ids,id=>byId.get(id)),'deleted',false));return refresh()}
  trashActions.onclick=guard(async e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.id==='trash-select-all'){selected=new Set(current.map(r=>r.d.id));paint()}
    if(b.id==='restore-marked')return restoreIds(selected);
    if(b.id==='purge-marked')return purge([...selected]);
    if(b.id==='empty-library-trash')return purge(docs.filter(d=>d.deleted).map(d=>d.id));
    if(b.id==='resume-purge')return purge();
    if(b.id==='cancel-pending'){await (await import('./trash-ui.js')).cancelPending(journal.id);return refresh()}
  });
  const fileKind=at('file-kind');
  if(fileKind)fileKind.onchange=e=>{f.kind=e.target.value;draw()};
  at('lib-subjects').onclick=e=>{const b=e.target.closest('[data-lib-sub]');if(!b||b.dataset.libSub===f.subject)return;checkpoint();f.subject=b.dataset.libSub;findQuestions(true)};
  const filterPanel=app.querySelector('.library-filters');
  if(filterPanel){
    filterPanel.querySelector('summary').addEventListener('click',()=>{if(!filterPanel.open)checkpoint()});
    filterPanel.ontoggle=e=>{if(e.target.isConnected){f.filterOpen=e.target.open;tabs()}};
  }
  function editBar(){
    tools.hidden=!editing;if(!editing)return;
    const picks=Array.from(selected,id=>byId.get(id));
    tools.innerHTML='<div class="row"><strong aria-live="polite">선택 '+selected.size+'개</strong>'+action('select-results','현재 필터 전체 선택')+action('select-none','선택 해제')+
      (copyCount?action('expand-copies',expandCopies?'대표 시험지만 보기':'다른 책형·중복 '+copyCount+'개 더 보기'):'')+
      (f.trash?action('restore-docs','선택 복원'):action('edit-selected','분류·파일명 일괄 수정')+action('export-zip','선택 ZIP 저장')+action('export-one','원본 PDF 저장')+action('trash-docs','선택 삭제'))+'</div>';
    const missing=picks.filter(d=>!d.hash).length,bank=picks.some(d=>d.bankOnly);
    for(const b of tools.querySelectorAll('button')){
      if(['select-results','expand-copies'].includes(b.id))continue;
      b.disabled=!picks.length||b.id==='edit-selected'&&bank||b.id.startsWith('export-')&&!!missing||b.id==='export-one'&&picks.length!==1;
    }
    if(bank&&!f.trash){
      const hint=document.createElement('small');hint.className='sub';
      hint.textContent=missing?'원본 PDF가 없는 시험지 '+missing+'개가 포함되어 있습니다. 선택한 시험지는 모두 휴지통으로 옮길 수 있습니다.':'문제은행 시험지의 분류와 파일명은 원본 등록 후 변경할 수 있습니다.';
      tools.append(hint);
    }
  }
  function resultCard({d,label,grade,category}){
    const selectable=editing||f.trash;
    const owners=new Set([d.id,resources.paperFor(d)?.id,...resources.originalsFor(d).map(doc=>doc.id)]);
    let completed=0;
    for(const id of owners)completed+=rounds.get(id)||0;
    const card=paperCard(d,groupFor(d.id),f.trash,resources,counts,label,{grade,category,completed,progress:progress.get(d.id)});
    if(selectable)return '<div class="library-pick"><input type="checkbox" aria-label="'+esc(d.title)+' 선택" data-select="'+esc(d.id)+'" '+(selected.has(d.id)?'checked':'')+'>'+card+'</div>';
    if(!displayHits)return card;
    const owner=(d.resourceOwner||d).id;
    const hits=displayHits.hits.get(owner).map(({number:n})=>'<button data-hit-doc="'+esc(owner)+'" data-hit-number="'+n+'">'+n+'번</button>').join('');
    return '<div>'+card+'<div class="row lib-question-hits" aria-label="일치한 문항">'+hits+'</div></div>';
  }
  function paintPages(max){
    pages.innerHTML=max>1?'<span class="sub">'+(page+1)+' / '+max+'쪽</span>'+
      (page>0?action('list-prev','이전 목록'):'')+(page+1<max?action('list-next','다음 목록'):''):'';
  }
  // Only the asynchronous grouping pass can reuse a page from this mount.
  // A pending marker may outlive a failed lookup: keep the normal retry path.
  function sameCards(previous,slice){
    if(previous.page!==page||!slice.length||previous.slice.length!==slice.length||
      results.children.length!==slice.length||results.querySelector('[data-bank-key]'))return false;
    return slice.every((row,i)=>{
      const id=row.d.id;
      if(previous.slice[i]!==row||results.children[i].dataset.card!==id||
        previous.booklets.get(id)!==booklets.get(id))return false;
      const paper=resources.paperFor(row.d),summary=paper&&counts.get(paper.contentHash);
      return !paper||!!summary&&!summary.unreadable;
    });
  }
  function paint(previous){
    let searchLabel='';
    if(displayHits){
      const display=questions.render(displayHits,current,page,value=>{page=f.page=value},missingText);searchLabel=display.prefix;
      at('clear-quick-library').hidden=false;
      if(!display.papers){drawId++;editBar();trashBar();return}
    }else questions.hide();
    const max=Math.max(1,Math.ceil(current.length/pageSize));page=Math.max(0,Math.min(page,max-1));
    f.page=page;const slice=current.slice(page*pageSize,(page+1)*pageSize);
    const scope=[f.subject,f.year&&yearLabel(f.year),f.category,f.exam,f.grade,f.query.trim(),f.question].filter(Boolean);
    const filterApplied=scope.length>0;
    const label=(scope.length?scope.join(' · ')+'  |  ':'')+(searchLabel||(f.trash?'자료 ':f.files?'파일 ':'시험지 ')+current.length+'개')+(max>1?' · '+(page+1)+' / '+max+'쪽':'');
    const count=at('library-result-count');if(count.textContent!==(searchError||label))count.textContent=searchError||label;
    at('clear-quick-library').hidden=!filterApplied;
    if(previous&&sameCards(previous,slice)){
      if(previous.max!==max)paintPages(max);
      return;
    }
    const first=!hasFiles&&!filterApplied&&!f.trash&&!f.files&&!f.hiddenOnly;
    if(!first&&results.contains(at('bring')))app.querySelector('.catalog-heading>.row').prepend(at('bring'));
    if(first){
      const bring=at('bring');
      results.innerHTML='<section class="study-empty library-start">'+icon('layers',26)+'<h2>첫 시험지를 가져오세요</h2>'+
        '<p>PDF나 ZIP 파일을 골라 주세요. 과목과 연도별로 정리해 두면 다음에 바로 찾을 수 있어요.</p></section>';
      results.firstElementChild.append(bring);
    }else{
      results.innerHTML=slice.length?slice.map(resultCard).join(''):'<p class="empty">'+
        (filterApplied?'현재 조건에 맞는 자료가 없습니다. 검색어를 줄이거나 조건을 지워 보세요.':
        f.trash?'휴지통이 비어 있어요.':f.hiddenOnly?'숨겨 둔 시험지가 없어요.':'표시할 자료가 없습니다.')+'</p>';
    }
    const token=++drawId,pending=slice.map(r=>resources.paperFor(r.d)).filter(p=>p&&!counts.has(p.contentHash));
    if(pending.length)fillSummaries(pending,counts,()=>results.isConnected&&token===drawId).then(()=>{
      if(!results.isConnected||token!==drawId)return;
      for(const status of results.querySelectorAll('[data-bank-key]')){
        const owner=byId.get(status.closest('[data-card]').dataset.card),paper=resources.paperFor(owner);
        if(paper){
          const group=groupFor(owner.id);
          status.outerHTML=paperCardStatus(owner,group,resources,counts);
        }
      }
    }).catch(e=>{if(results.isConnected)notice(e.message)});
    paintPages(max);
    editBar();trashBar();
  }
  function draw(reset=true,previous){
    tabs();if(searchPending)return;
    // Match each word anywhere in this paper's own catalogue entry.
    const needle=searchKey(f.query).trim();
    const words=needle?needle.split(/\s+/u):[];
    missingText=0;
    current=rows.filter(row=>
      (f.kind==='전체 자료'||row.kind===f.kind)&&matchesScope(row)&&words.every(word=>row.text.includes(word)));
    if(questionHits){
      for(const row of current)missingText+=questionHits.unindexed.get(row.d.id)||0;
      current=current.filter(row=>questionHits.hits.has(row.d.id));
    }
    copyCount=0;
    if(!f.files&&!f.trash){
      let shown=current.filter(({d})=>!resources.aliases.has(d.id)&&!resources.exactCopies.has(d.id));
      if(!needle&&!f.question&&!f.hiddenOnly)shown=collapseBooklets(shown,booklets);
      copyCount=current.length-shown.length;
      if(!editing||!expandCopies)current=shown;
    }
    if(f.category==='국가직'&&!f.files&&!f.trash)current.sort((a,b)=>nationalGradeRank(a.grade)-nationalGradeRank(b.grade));
    displayHits=null;
    if(questionHits&&!editing&&!searchError){
      displayHits=representativeQuestions(questionHits,current,f.questionSelected);
      if(displayHits.duplicates)current=current.filter(row=>displayHits.hits.has(row.d.id));
    }
    if(reset)page=0;selected.clear();paint(previous);
  }
  at('query').addEventListener('keydown',guard(async e=>{
    if(e.key!=='Enter'||e.isComposing||e.keyCode===229)return;
    const input=e.currentTarget,code=parsePaperCode(input.value.trim());
    if(!code)return;
    e.preventDefault();
    const current=()=>results.isConnected&&parsePaperCode(input.value.trim())===code;
    const {openPaperCode}=await import('./worksheet-ui.js');
    if(current())return openPaperCode(code,refresh,current);
  }));
  const search=bindSearch(at('query'),value=>{if(!f.query&&value)checkpoint();f.query=value;draw()});
  const rail=app.querySelector('.library-years');
  const railScroll=rail.querySelector('.library-year-scroll');
  const activeYear=rail.querySelector('[aria-pressed="true"]');
  if(activeYear)railScroll.scrollTop=Math.max(0,activeYear.offsetTop-railScroll.clientHeight/2);
  const archiveYear=at('lib-archive-year');
  function selectYear(year){
    if(f.year===year)return;
    checkpoint();f.year=year;
    for(const b of rail.querySelectorAll('[data-lib-year]'))b.setAttribute('aria-pressed',String(b.dataset.libYear===year));
    if(archiveYear)archiveYear.value=archiveValues.includes(year)?year:'';
    findQuestions(true);
    const heading=at('library-result-count');
    if(heading.getBoundingClientRect().bottom<0)heading.scrollIntoView({block:'start'});
  }
  bindYearRail(rail,selectYear);
  if(archiveYear)archiveYear.onchange=e=>selectYear(e.target.value);
  for(const [id,key] of [['lib-category','category'],['exam','exam'],['lib-grade','grade']])at(id).onchange=e=>{
    checkpoint();f[key]=e.target.selectedIndex?e.target.value:'';
    if(key==='category'){
      if(f.exam&&!examChoices().has(f.exam))f.exam='';
      at('exam').innerHTML=examOptions();
    }
    findQuestions(true);
  };
  at('bring').onclick=guard(()=>bring());
  at('inventory').onclick=guard(()=>inventory(f.subject));at('trash').onclick=guard(()=>{if(f.trash&&back)return back();returnViews.trash={view:librarySnapshot(),y:window.scrollY};checkpoint();Object.assign(f,defaults,{trash:!f.trash,kind:f.trash?'문제지':'전체 자료'});return refresh()});at(f.trash?'trash-back':'scope-back').onclick=f.files&&!f.trash?guard(async()=>{
    const previous=returnViews.files;restoreLibrary(previous?.view||defaults);returnViews.files=null;await refresh();window.scrollTo(0,previous?.y||0);
  }):f.hiddenOnly?guard(()=>{f.hiddenOnly=false;return refresh()}):back;
  at('library-edit').onclick=()=>{editing=!editing;expandCopies=false;at('library-edit').textContent=editing?'편집 마침':'편집';selected.clear();draw(false)};
  pages.onclick=e=>{const b=e.target.closest('button');if(!b)return;page+=b.id==='list-next'?1:-1;paint();results.scrollIntoView({block:'start'})};
  at('library-hidden').onclick=guard(()=>{
    if(f.trash||f.files)Object.assign(f,defaults,{hiddenOnly:true});
    else f.hiddenOnly=!f.hiddenOnly;
    return refresh();
  });
  function showCardMenu(d){
    const panel=modal('<h2>자료실 동작</h2><p class="sub">'+esc(paperDisplayTitle(d))+'</p><div class="row card-press-actions">'+
      '<button data-library-toggle="favorite">'+(d.favorite?'즐겨찾기 해제':'즐겨찾기 추가')+'</button>'+
      '<button data-library-toggle="libraryHidden">'+(d.libraryHidden?'자료실에 다시 표시':'자료실에서 숨기기')+'</button>'+
      '<button data-library-toggle="deleted" class="danger">휴지통으로 이동</button></div>');
    panel.onclick=guard(async e=>{
      const b=e.target.closest('button[data-library-toggle]');if(!b||b.disabled)return;
      const field=b.dataset.libraryToggle;
      if(!['favorite','libraryHidden','deleted'].includes(field))return;
      if(field==='deleted'&&!confirmTrash([d],s))return;
      for(const button of panel.querySelectorAll('button'))button.disabled=true;
      try{
        await change(v=>updateCards(v,[d],field,!d[field]));
        panel.closest('dialog').close();
        await refresh();
      }finally{for(const button of panel.querySelectorAll('button'))button.disabled=false}
    });
  }
  const unbindPress=bindCardPress(results,{
    eligible:card=>!editing&&!f.trash&&!f.files&&byId.has(card.dataset.card),
    open:card=>showCardMenu(byId.get(card.dataset.card))
  });
  results.onchange=e=>{if(questions.checked(e.target))return;const id=e.target.dataset.select;if(!id)return;if(e.target.checked)selected.add(id);else selected.delete(id);editBar();trashBar()};
  results.onclick=guard(async e=>{
    const b=e.target.closest('button'),card=e.target.closest('[data-card]');
    if(b?.dataset.searchDetail||b?.dataset.searchOriginal||b?.dataset.searchCrop)return questions.click(b);
    if(b?.dataset.hitDoc){const n=Number(b.dataset.hitNumber),hit=displayHits?.hits.get(b.dataset.hitDoc)?.find(h=>h.number===n);if(hit)return readResource(hit.detailDoc,'notes',n)}
    if(!card||e.target.closest('input,a'))return;
    const id=card.dataset.card,d=byId.get(id),g=groupFor(id);
    function openLinked(target,owner=g?.paper?.id){
      if(owner===d.id&&target!==d.id){
        const parents=linkIndex().parents.get(target)||[];
        const copies=resources.originalsFor(d);
        owner=parents.find(p=>p.id===owner)?.id||parents.find(p=>copies.some(copy=>copy.id===p.id))?.id;
      }
      return open(target,owner);
    }
    const booklet=booklets.get(d.id);
    if(b?.hasAttribute('data-card-more'))return cardDetails(d,g||linkIndex().groupFor(d.id),resources,{
      booklet,counts,cardMenu:!f.trash&&!f.files?()=>showCardMenu(d):null,chooseBooklet:async paperId=>{
        let saved;
        await change(v=>{setBookletPreference(v,booklet,paperId);saved=v.bookletPreferences});
        s.bookletPreferences=saved;booklets=bookletGroups(rows,s,resources,counts,automatic);draw(false);
      },
      openBooklet:async id=>{
        const doc=byId.get(id);if(!doc)return;
        if(!doc.bankOnly)return open(id);
        const {registerBankPaper}=await import('./official-bank.js');
        return open(await registerBankPaper(resources.paperFor(doc)));
      },
      open:openLinked,edit:()=>edit(s,d),read:()=>readResource(d,'notes'),review:()=>coverage(linkIndex(),f.subject,refresh,d.id),
      save:async(hash,name)=>{const blob=await get('files',hash);if(!blob)throw Error('이 기기에 원본 PDF가 없습니다.');download(blob,name)}
    });
    if(b?.dataset.resource)return readResource(d,b.dataset.resource);
    if(d.bankOnly&&!f.trash&&(!b&&!editing||b?.dataset.doc||b?.dataset.openMaterial===id)){
      const paper=resources.paperFor(d);
      if(!paper.pdfHash)return openBank(paper);
      const {registerBankPaper}=await import('./official-bank.js');
      const registered=await registerBankPaper(paper);
      if(results.isConnected)return open(registered);
      return;
    }
    if(b?.dataset.restoreOne)return restoreIds(new Set([id]));
    if(b?.dataset.purgeOne)return purge([id]);
    if(!f.trash&&!editing||b?.dataset.doc||b?.dataset.openMaterial)return openLinked(b?.dataset.openMaterial||id);
  });
  tools.onclick=guard(async e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.id==='expand-copies'){expandCopies=!expandCopies;draw();return}
    if(b.id==='select-results'||b.id==='select-none'){selected=b.id==='select-results'?new Set(current.map(r=>r.d.id)):new Set();paint();return}
    if(!selected.size){notice('먼저 자료를 선택하세요.');return}
    const chosen=Array.from(selected,id=>byId.get(id));
    if(b.id==='edit-selected')return bulkEdit(chosen,s,refresh);
    if(b.id==='export-one'){if(chosen.length!==1){notice('한 개는 원본 PDF, 여러 개는 ZIP 저장을 선택하세요.');return}const d=chosen[0],blob=await get('files',d.hash);if(!blob)throw Error('원본 PDF가 없습니다.');download(blob,d.filename||d.title+'.pdf');return}
    if(b.id==='export-zip'){
      const section=modal('<h2>선택 자료 ZIP 저장</h2><p role="status"></p>');section.setAttribute('aria-busy','true');
      async function* files(){let i=0;for(const d of chosen){
        section.querySelector('p').textContent=(++i)+' / '+chosen.length+' · '+d.title;
        const blob=await get('files',d.hash);if(!blob)throw Error('원본 PDF가 없습니다.');
        const name=(d.filename||d.title+'.pdf').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_');
        yield {path:String(i).padStart(4,'0')+'/'+name,blob};
      }}
      try{download(await makeZip(files()),'Yu-study-선택자료.zip')}finally{document.querySelector('#modal').close()}
      return;
    }
    const remove=b.id==='trash-docs';
    if(remove&&!confirmTrash(chosen,s))return;
    await change(v=>updateCards(v,chosen,'deleted',remove));await refresh();
  });
  app.ondragover=e=>e.preventDefault();app.ondrop=guard(e=>{e.preventDefault();return bring([...e.dataTransfer.files])});
  const remember=()=>{const draft=at('query').value;if(draft!==f.query){f.query=draft;f.page=0}};
  app.addEventListener('yu-leave-list',remember);
  const updated=guard(()=>{remember();return refresh()});window.addEventListener('yu-study-resources-changed',updated);
  let mounted=true;
  if(!f.trash&&!f.files)import('./automatic-booklet-store.js').then(({automaticBooklets})=>
    automaticBooklets(s,{active:()=>mounted})).then(groups=>{
      if(!mounted||!groups.length)return;
      const redraw=!searchPending&&!editing&&!selected.size;
      const plain=redraw&&!f.hiddenOnly&&!f.query&&!f.question&&!questionHits&&!displayHits&&!searchError;
      const previous=plain?{
        page,max:Math.ceil(current.length/pageSize),slice:current.slice(page*pageSize,(page+1)*pageSize),booklets
      }:null;
      automatic=groups;booklets=bookletGroups(rows,s,resources,counts,automatic);
      if(redraw)draw(false,previous);
    }).catch(()=>{/* Optional grouping must not block access to originals. */});
  if(resources.holds.size)import('./resource-store.js').then(({verifyOrders})=>verifyOrders(s,{active:()=>mounted})).then(r=>{if(mounted&&r.found)updated()}).catch(e=>{if(mounted)notice(e.message)});
  const ready=findQuestions(false);
  const dispose=()=>{unbindPress();mounted=false;request++;questions.hide();app.removeEventListener('yu-leave-list',remember);window.removeEventListener('yu-study-resources-changed',updated);drawId++;app.ondrop=app.ondragover=null;search.dispose()};
  return Object.assign(dispose,{ready});
}
export function confirmTrash(docs,s){
  const ids=new Set(docs.map(d=>d.id)),stats=studyStats(s);let count=0,events=0;
  for(const id of ids){const row=stats.get(id);count+=row?.wrong.size||0;events+=row?.attempts||0}
  return confirm('자료 '+ids.size+'개를 자료 휴지통으로 옮길까요? 연결된 고유 오답 '+count+'문항 · 이력 '+events+'건은 원본과 함께 보존되며 자료를 복원할 수 있습니다.');
}
function bulkEdit(docs,s,refresh){
  const section=modal('<h2>자료 '+docs.length+'개 일괄 수정</h2><label>과목<select id="bulk-sub">'+options(['변경 안 함',...subjects,'미분류'])+'</select></label><label>연도<input id="bulk-year" inputmode="numeric" placeholder="변경 안 함"></label>'+
    '<label>시험 종류<input id="bulk-exam" list="bulk-exams" placeholder="변경 안 함"><datalist id="bulk-exams">'+options(examSuggestions(s,commonExams))+'</datalist></label>'+
    '<label>자료 유형<select id="bulk-kind">'+options(['변경 안 함',...kinds])+'</select></label><label>파일명 형식<input id="bulk-name" placeholder="{연도}_{시험}_{과목}_{책형}"></label><small>{제목}, {번호}도 사용할 수 있습니다. 비워 두면 현재 이름을 유지합니다.</small>'+
    '<label><input id="bulk-reviewed" type="checkbox"> 선택 자료의 분류 검토 완료</label>'+action('apply-batch','적용','primary'),{protectEdits:true});
  section.querySelector('#apply-batch').onclick=guard(async()=>{
    const val=id=>section.querySelector('#'+id).value.trim(),sub=val('bulk-sub'),year=val('bulk-year'),exam=val('bulk-exam'),pattern=val('bulk-name'),verified=section.querySelector('#bulk-reviewed').checked;
    if(year&&!/^(?:19|20)\d{2}$/.test(year))throw Error('연도는 네 자리로 입력하세요.');
    const order=new Map(docs.map((d,i)=>[d.id,i+1]));
    const kind=val('bulk-kind'),changedIds=new Set(docs.filter(d=>materialKind(d)!==kind).map(d=>d.id));
    const affected=new Set(s.questions.filter(q=>changedIds.has(q.doc)).map(q=>q.id));
    const eventCount=s.events.filter(e=>affected.has(e.q)).length;
    if(kind!=='변경 안 함'&&changedIds.size&&!confirm('자료 '+changedIds.size+'개의 유형을 '+kind+'로 바꿀까요? 연결 문항 '+affected.size+'개 · 오답 이력 '+eventCount+'회를 보존합니다.'))return;
    await change(v=>{
      for(const d of v.documents)if(order.has(d.id)){
        if(kind!=='변경 안 함'||sub!=='변경 안 함'||exam||year||verified)d.classificationLocked=true;
        if(kind!=='변경 안 함')setMaterialType(d,kind);
        if(sub!=='변경 안 함')changeDocumentSubject(v,d,sub);if(year)d.year=year;if(exam){d.exam=exam;const grade=exam.match(/[1-9]급/);if(grade)d.grade=grade[0]}
        if(verified)d.reviewReasons=[];
        if(pattern){const fields={'연도':d.year,'과목':d.subject,'시험':d.exam,'책형':d.form,'제목':d.title,'번호':order.get(d.id)};
          const next=pattern.replace(/\{(연도|과목|시험|책형|제목|번호)\}/g,(_,k)=>fields[k]||'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/\.pdf$/i,'').trim();if(!next)throw Error('파일명이 비어 있습니다.');d.originalFilename||=d.filename||d.title+'.pdf';d.title=next;d.filename=next+'.pdf'}
      }
      if(exam&&!v.examTypes.includes(exam))v.examTypes.push(exam);
    });document.querySelector('#modal').close();await refresh();
  });
}
