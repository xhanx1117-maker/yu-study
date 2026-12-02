import {kinds,materialIndex,materialKind,answerLabel,coversSubject,setMaterialType} from './materials.js';
import {companionButtons,chooseVariant,coverage} from './material-ui.js';
import {subjects} from './model.js';
import {gradeOf,bookletLabel} from './exam-identity.js';
import {searchBook} from './bank-search.js';
import {libraryQuestionMatches} from './library-question-search.js';
import {paperDisplayTitle} from './library-labels.js';
import {change,get,state} from './db.js';
import {searchKey,bindSearch} from './search.js';
import {esc,action,options,modal,notice,guard} from './ui.js';
import {commonExams,studyStats} from './exam-catalog.js';
import {changeDocumentSubject} from './notebook-model.js';
import {download} from './backup.js';
import {makeZip} from './archive-zip.js';
import {resourceButtons,resourceAnswerTitle,showResource,showResourceAudit} from './resource-ui.js';
import {fillSummaries} from './resource-store.js';

const defaults={subject:'',year:'',exam:'',query:'',grade:'',question:'',questionDraft:null,trash:false,kind:'문제지',page:0,filterOpen:false};
const filters={...defaults};
let beforeTrash;
export function leaveLibraryTrash(){if(filters.trash)restoreLibrary(beforeTrash?.view||defaults);return beforeTrash?.y||0}
export function resetLibrary(subject='',kind='문제지'){
  Object.assign(filters,defaults,{subject,kind});
}
export const librarySnapshot=()=>({...filters});
export function restoreLibrary(view){
  for(const key of Object.keys(defaults))filters[key]=view?.[key]??defaults[key];
}
export function paperCard(d,manage=false,group=null,inTrash=false,resources,counts,filterable=false,title=paperDisplayTitle(d)){
  const id=esc(d.id),kind=materialKind(d),p=resources?.paperFor(d),notes=resources?.notesFor(d).size;
  const meta=[...(title!==d.title?[]:[d.subject,d.year,d.exam]),d.form&&bookletLabel(d.form),d.date,d.round&&'제'+d.round+'회',kind==='정답지'?answerLabel(d):'',d.lawReview].filter(Boolean);
  if(d.resourceOwner)return '<article class="item material-card" data-card="'+id+'"><button class="material-title" data-doc="'+id+'"><strong>'+esc(d.title)+'</strong><small>'+esc([d.subject,d.exam,d.form&&bookletLabel(d.form)].filter(Boolean).join(' · '))+'</small></button></article>';
  const quickFilters=filterable?[[d.year,'연도'],[d.exam,'시험']].map(([value,label],i)=>value?'<button type="button" data-card-filter="'+(i?'exam':'year')+'" aria-label="'+esc(label+': '+value+' 필터 적용')+'">'+esc(value)+'</button>':'').join(''):'';
  const original=filterable&&!d.bankOnly&&kind==='문제지'?'<button data-save-paper>원본 PDF 저장</button>':'';
  const secondary=p||notes;
  const groupActions=companionButtons(group,d.id,false,secondary?{answers:!!p,solutions:!!notes||!!d.bankOnly}:undefined);
  const resourceActions=resources?resourceButtons(d,resources,counts,group):'';
  return '<article class="item material-card" data-card="'+id+'"><div class="toolbar"><button class="material-title" data-doc="'+id+'"><strong>'+esc(title)+'</strong>'+(meta.length?'<small>'+esc(meta.join(' · '))+'</small>':'')+'</button>'+
    (manage&&!inTrash&&!d.bankOnly?'<button data-favorite="'+id+'" aria-label="'+esc(d.title)+' 즐겨찾기" aria-pressed="'+!!d.favorite+'">'+(d.favorite?'★':'☆')+'</button>':'')+'</div>'+
    (manage?'<div class="row material-actions">'+quickFilters+(inTrash?'<button data-restore-one="'+id+'">복원</button><button class="danger" data-purge-one="'+id+'">영구 삭제</button>':original+groupActions+resourceActions)+
    (d.bankOnly?'':'<button data-edit="'+id+'">자료 관리</button>')+'</div>':'')+'</article>';
}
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
function libraryCatalogue(s,resources,trash){
  const papers=[...s.documents,...resources.virtual],index=materialIndex(papers);
  const structured=papers.filter(d=>!d.deleted&&materialKind(d)==='문제지'&&!resources.aliases.has(d.id)).flatMap(d=>{
    const p=resources.paperFor(d),notes=resources.notesFor(d).size;
    return [[p,'answers','정답지','문항별 정답표'],[notes,'notes','해설지','문항별 해설']].filter(r=>r[0]).map(([,view,type,label])=>({
      ...d,id:'resource-'+view+'-'+d.id,title:d.title+' · '+label,type,bankOnly:true,resourceOwner:d,resourceView:view
    }));
  });
  const docs=[...papers,...structured],byId=new Map(docs.map(d=>[d.id,d]));
  const kindCounts=new Map(),subjectCounts=new Map(),years=new Set(),exams=new Set(s.examTypes),grades=new Set();
  const namedSubjects=[...new Set(['',...subjects,'통합','미분류'])];
  const rows=docs.filter(d=>!!d.deleted===trash).map(d=>{
    const label=paperDisplayTitle(d),kind=materialKind(d),year=String(d.year||''),grade=gradeOf(d.grade||d.exam)||gradeOf(d.title);
    if(year)years.add(year);if(d.exam)exams.add(d.exam);if(grade)grades.add(grade);
    if(!resources.aliases.has(d.id)){
      const covered=namedSubjects.filter(sub=>coversSubject(d,sub));
      for(const group of [kind,'전체 자료']){
        kindCounts.set(group,(kindCounts.get(group)||0)+1);
        for(const sub of covered){const key=group+'|'+sub;subjectCounts.set(key,(subjectCounts.get(key)||0)+1)}
      }
    }
    return {d,label,kind,year,grade,text:searchKey([label,d.title,d.filename,d.originalFilename,d.tags,d.agency,d.form].filter(Boolean).join(' '))};
  });
  rows.sort((a,b)=>titleOrder.compare(b.year,a.year)||titleOrder.compare(a.d.exam||'',b.d.exam||'')||
    titleOrder.compare(a.label,b.label)||titleOrder.compare(a.d.title||'',b.d.title||'')||titleOrder.compare(a.d.id,b.d.id));
  return {docs,byId,rows,index,kindCounts,subjectCounts,years,exams,grades};
}
export function mountLibrary(app,s,{open,edit,bring,refresh,inventory,resources,counts,openBank,checkpoint=()=>{},back}){
  const f=filters,{docs,byId,rows,index,kindCounts,subjectCounts,years,exams,grades}=libraryCatalogue(s,resources,f.trash);
  const choices=(items,selected,reverse=false)=>{
    const values=new Set(items);if(selected)values.add(selected);
    const sorted=[...values].sort(titleOrder.compare);return reverse?sorted.reverse():sorted;
  };
  const advanced='<form id="library-question-form" class="row filters"><label>급수<select id="lib-grade">'+options(['전체 급수',...choices(grades,f.grade)],f.grade)+'</select></label>'+
    '<label>문항 본문·선지<input id="lib-question" type="search" value="'+esc(f.questionDraft??f.question)+'"></label><button type="submit">문항 검색</button></form>';
  app.innerHTML='<div class="toolbar catalog-heading"><h1>'+(f.trash?'자료실 휴지통':'자료실')+'</h1>'+action(f.trash?'trash-back':'scope-back',f.trash?'‹ 자료실':'‹ 뒤로')+'<div class="row">'+action('bring','자료 가져오기','primary')+action('library-edit','편집')+action('trash',f.trash?'자료실 보기':'휴지통')+'<details class="library-management"><summary>자료 관리 도구</summary><div class="row">'+action('resource-audit','연결 현황')+action('class-preview','분류 미리보기')+action('import-explanations','해설 가져오기')+action('convert-solutions','해설 PDF 변환')+action('inventory','보유 현황')+'</div></details>'+'</div></div>'+
    '<div class="library-discover"><div id="kind-tabs" class="subject-tabs" aria-label="자료 유형"></div><div id="lib-subjects" class="subject-tabs" aria-label="자료 과목"></div>'+
    '<div class="library-primary-filters"><label class="library-query">제목·태그 검색<input id="query" type="search" value="'+esc(f.query)+'" placeholder="예: 2026 지방직 9급 행정학"></label>'+
    '<label>시험 연도<select id="year">'+options(['전체 연도',...choices(years,f.year,true)],f.year)+'</select></label>'+
    '<label>시험 종류<select id="exam">'+options(['전체 시험',...choices(exams,f.exam)],f.exam)+'</select></label></div>'+
    '<details class="box library-filters" '+(f.filterOpen?'open':'')+'><summary>검색 조건</summary>'+advanced+'</details></div><div id="trash-actions" class="row"></div>'+
    '<div id="library-batch" class="box" hidden></div><div class="row library-results-head"><p id="library-result-count" role="status" aria-atomic="true"></p>'+action('clear-quick-library','검색 조건 지우기')+'</div><div id="library-results"></div><div class="row" id="library-pages"></div>';
  const at=id=>app.querySelector('#'+id),results=at('library-results'),pages=at('library-pages'),tools=at('library-batch');
  let current=[],page=f.page,editing=false,selected=new Set(),drawId=0;
  let questionHits=null,request=0,searchPending=false,searchError='';
  const matchesScope=({d,year,grade})=>(!f.year||f.year===year)&&(!f.exam||f.exam===d.exam)&&(!f.grade||f.grade===grade)&&coversSubject(d,f.subject);
  async function findQuestions(reset){
    const token=++request;
    const active=()=>results.isConnected&&token===request;
    searchPending=!!f.question;searchError='';questionHits=null;
    if(!searchPending){draw(reset);return}
    tabs();
    if(reset)page=0;
    at('library-result-count').textContent='저장된 문항을 검색하는 중…';
    results.replaceChildren();pages.replaceChildren();
    try{
      const list=rows.filter(row=>row.kind==='문제지'&&!resources.aliases.has(row.d.id)&&matchesScope(row)).map(row=>row.d);
      const found=await libraryQuestionMatches(list,s,resources,f.question,active,searchBook,d=>get('meta','auto-regions:'+d.id+':'+d.hash));
      if(active())questionHits=found;
    }catch(e){if(active()){questionHits=new Map();searchError='문항 검색을 완료하지 못했습니다. '+e.message}}
    if(active()){searchPending=false;draw(reset)}
  }
  const advancedForm=at('library-question-form');
  at('lib-question').oninput=e=>{f.questionDraft=e.target.value===f.question?null:e.target.value};
  advancedForm.onsubmit=e=>{
    e.preventDefault();checkpoint();f.question=at('lib-question').value.trim();f.questionDraft=null;findQuestions(true);
  };
  at('convert-solutions').onclick=guard(async()=>{const {batchCommentary}=await import('./explanation-batch.js');await batchCommentary()});
  at('import-explanations').onclick=guard(async()=>{const {openPersonalImport}=await import('./personal-ui.js');await openPersonalImport()});
  at('clear-quick-library').onclick=guard(()=>{
    checkpoint();const {kind,trash,filterOpen}=f;
    Object.assign(f,defaults,{kind,trash,filterOpen});return refresh();
  });
  at('resource-audit').onclick=guard(()=>showResourceAudit(refresh));
  at('class-preview').onclick=guard(async()=>{const {previewClassifications}=await import('./classification-review-ui.js');return previewClassifications(edit)});
  const trashActions=at('trash-actions');
  let journal;
  let paintedTabs;
  function tabs(){
    const scopeBack=at('scope-back');
    if(scopeBack)scopeBack.hidden=!(f.kind!=='문제지'||f.subject||f.year||f.exam||f.query||f.grade||f.question||f.filterOpen);
    const tabState=[f.kind,f.subject].join('|');
    if(tabState===paintedTabs)return;paintedTabs=tabState;
    const types=f.trash?['전체 자료',...kinds]:[...kinds];
    if(kindCounts.has('기타 자료')||f.kind==='기타 자료')types.push('기타 자료');
    at('kind-tabs').innerHTML=types.map(k=>'<button data-kind="'+k+'" aria-pressed="'+(k===f.kind)+'">'+k+' '+(kindCounts.get(k)||0)+'</button>').join('');
    const visibleSubjects=new Set(['',...subjects]);
    for(const sub of ['통합','미분류',f.subject])if(sub&&(sub===f.subject||subjectCounts.has(f.kind+'|'+sub)))visibleSubjects.add(sub);
    at('lib-subjects').innerHTML=[...visibleSubjects].map(sub=>'<button data-lib-sub="'+esc(sub)+'" aria-pressed="'+(sub===f.subject)+'">'+esc(sub||'전체')+' '+(subjectCounts.get(f.kind+'|'+sub)||0)+'</button>').join('');
  }
  function trashBar(){
    if(!f.trash)return;
    const count=kindCounts.get('전체 자료')||0;
    trashActions.innerHTML='<button id="trash-select-all">전체 선택</button><button id="restore-marked" '+(!selected.size?'disabled':'')+'>선택 복원</button><button id="purge-marked" '+(!selected.size?'disabled':'')+'>선택 영구 삭제</button><button id="empty-library-trash" class="danger" '+(!count?'disabled':'')+'>휴지통 비우기</button>'+
      (journal?'<button id="resume-purge">중단된 삭제 확인</button><button id="cancel-pending">삭제 대기 해제</button>':'');
  }
  if(f.trash)import('./trash-ui.js').then(async mod=>{journal=await mod.pendingPurge();if(app.contains(trashActions))trashBar()});
  async function purge(ids){return (await import('./trash-ui.js')).purgeDialog(ids,refresh)}
  async function restoreIds(ids){await change(v=>{for(const d of v.documents)if(ids.has(d.id))d.deleted=false});return refresh()}
  trashActions.onclick=guard(async e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.id==='trash-select-all'){selected=new Set(current.map(r=>r.d.id));paint()}
    if(b.id==='restore-marked')return restoreIds(selected);
    if(b.id==='purge-marked')return purge([...selected]);
    if(b.id==='empty-library-trash')return purge(docs.filter(d=>d.deleted).map(d=>d.id));
    if(b.id==='resume-purge')return purge();
    if(b.id==='cancel-pending'){await (await import('./trash-ui.js')).cancelPending(journal.id);return refresh()}
  });
  at('kind-tabs').onclick=e=>{const b=e.target.closest('[data-kind]');if(!b||b.dataset.kind===f.kind)return;checkpoint();f.kind=b.dataset.kind;draw()};
  at('lib-subjects').onclick=e=>{const b=e.target.closest('[data-lib-sub]');if(!b||b.dataset.libSub===f.subject)return;checkpoint();f.subject=b.dataset.libSub;findQuestions(true)};
  const filterPanel=app.querySelector('.library-filters');
  filterPanel.querySelector('summary').addEventListener('click',()=>{if(!filterPanel.open)checkpoint()});
  filterPanel.ontoggle=e=>{if(e.target.isConnected){f.filterOpen=e.target.open;tabs()}};
  function editBar(){
    tools.hidden=!editing;if(!editing)return;
    tools.innerHTML='<div class="row"><strong>선택 '+selected.size+'개</strong>'+action('select-results','현재 필터 전체 선택')+action('select-none','선택 해제')+
      (f.trash?action('restore-docs','선택 복원'):action('edit-selected','분류·파일명 일괄 수정')+action('export-zip','선택 ZIP 저장')+action('export-one','원본 PDF 저장')+action('trash-docs','선택 삭제'))+'</div>';
  }
  function resultCard({d,label}){
    const selectable=editing||f.trash;
    const card=paperCard(d,true,index.groupFor(d.id),f.trash,resources,counts,!selectable,label);
    if(selectable)return '<div class="library-pick"><input type="checkbox" aria-label="'+esc(d.title)+' 선택" data-select="'+esc(d.id)+'" '+(selected.has(d.id)?'checked':'')+'>'+card+'</div>';
    if(!questionHits)return card;
    const owner=(d.resourceOwner||d).id;
    const hits=questionHits.get(owner).map(n=>'<button data-hit-doc="'+esc(owner)+'" data-hit-number="'+n+'">'+n+'번</button>').join('');
    return '<div>'+card+'<div class="row lib-question-hits" aria-label="일치한 문항">'+hits+'</div></div>';
  }
  function paint(){
    const max=Math.max(1,Math.ceil(current.length/pageSize));page=Math.max(0,Math.min(page,max-1));
    f.page=page;const slice=current.slice(page*pageSize,(page+1)*pageSize);
    const scope=[f.subject,f.year&&f.year+'년',f.exam,f.grade,f.query.trim(),f.question].filter(Boolean);
    const filterApplied=scope.length>0;
    const label=(scope.length?scope.join(' · ')+'  |  ':'')+current.length+'건'+(max>1?' · '+(page+1)+' / '+max+'쪽':'');
    const count=at('library-result-count');if(count.textContent!==(searchError||label))count.textContent=searchError||label;
    at('clear-quick-library').hidden=!filterApplied;
    results.innerHTML=slice.length?slice.map(resultCard).join(''):'<p class="empty">'+(filterApplied?'현재 조건에 맞는 자료가 없습니다. 검색어를 줄이거나 조건을 지워 보세요.':'표시할 자료가 없습니다.')+'</p>';
    const token=++drawId,pending=slice.map(r=>resources.paperFor(r.d)).filter(p=>p&&!counts.has(p.contentHash));
    if(pending.length)fillSummaries(pending,counts,()=>results.isConnected&&token===drawId).then(()=>{
      if(!results.isConnected||token!==drawId)return;
      for(const button of results.querySelectorAll('[data-resource="answers"]')){
        const owner=byId.get(button.closest('[data-card]').dataset.card),paper=resources.paperFor(owner);
        if(paper)button.textContent=resourceAnswerTitle(counts.get(paper.contentHash),paper.count||owner.count);
      }
    }).catch(e=>{if(results.isConnected)notice(e.message)});
    pages.innerHTML=max>1?'<span class="sub">'+(page+1)+' / '+max+'쪽</span>'+
      (page>0?action('list-prev','이전 목록'):'')+(page+1<max?action('list-next','다음 목록'):''):'';
    editBar();trashBar();
  }
  function draw(reset=true){
    tabs();if(searchPending)return;
    const needle=searchKey(f.query).trim();
    current=rows.filter(row=>(editing?!row.d.bankOnly:!resources.aliases.has(row.d.id))&&
      (f.kind==='전체 자료'||row.kind===f.kind)&&matchesScope(row)&&row.text.includes(needle)&&(!questionHits||questionHits.has((row.d.resourceOwner||row.d).id)));
    if(reset)page=0;selected.clear();paint();
  }
  const search=bindSearch(at('query'),value=>{if(!f.query&&value)checkpoint();f.query=value;draw()});
  for(const [id,key] of [['year','year'],['exam','exam'],['lib-grade','grade']])at(id).onchange=e=>{
    checkpoint();f[key]=e.target.selectedIndex?e.target.value:'';findQuestions(true);
  };
  at('bring').onclick=guard(()=>bring());
  at('inventory').onclick=guard(()=>inventory(f.subject));at('trash').onclick=guard(()=>{if(f.trash&&back)return back();beforeTrash={view:librarySnapshot(),y:window.scrollY};checkpoint();Object.assign(f,defaults,{trash:!f.trash,kind:f.trash?'문제지':'전체 자료'});return refresh()});at(f.trash?'trash-back':'scope-back').onclick=back;
  at('library-edit').onclick=()=>{editing=!editing;at('library-edit').textContent=editing?'편집 마침':'편집';selected.clear();draw(false)};
  pages.onclick=e=>{const b=e.target.closest('button');if(!b)return;page+=b.id==='list-next'?1:-1;paint();results.scrollIntoView({block:'start'})};
  results.onchange=e=>{const id=e.target.dataset.select;if(!id)return;if(e.target.checked)selected.add(id);else selected.delete(id);editBar();trashBar()};
  results.onclick=guard(async e=>{
    const b=e.target.closest('button'),card=e.target.closest('[data-card]');
    if(b?.dataset.hitDoc){const owner=byId.get(b.dataset.hitDoc);return showResource(owner,'notes',open,Number(b.dataset.hitNumber))}
    if(!card||e.target.closest('input,a'))return;
    const id=card.dataset.card,d=byId.get(id),g=index.groupFor(id);
    if(b?.dataset.cardFilter&&!editing){
      const key=b.dataset.cardFilter,value=String(d[key]||'');
      if(!value)return;
      checkpoint();f[key]=f[key]===value?'':value;at(key).selectedIndex=0;
      if(f[key])at(key).value=f[key];
      findQuestions(true);at(key).focus({preventScroll:true});return;
    }
    if(b?.dataset.cardFilter)return;
    if(b?.hasAttribute('data-save-paper')){
      const blob=await get('files',d.hash);
      if(!blob)throw Error('이 기기에 원본 PDF가 없습니다.');
      if(!results.isConnected)return;
      download(blob,d.filename||d.title+'.pdf');return;
    }
    if(d.resourceOwner)return showResource(d.resourceOwner,d.resourceView,open);
    if(b?.dataset.resource)return showResource(d,b.dataset.resource,open);
    if(d.bankOnly&&(!b||b.dataset.doc||b.dataset.openMaterial===id))return openBank(resources.paperFor(d));
    if(b?.dataset.linkReview)return coverage(index,f.subject,refresh,b.dataset.linkReview);
    if(b?.dataset.edit)return edit(s,d);
    if(b?.dataset.restoreOne)return restoreIds(new Set([id]));
    if(b?.dataset.purgeOne)return purge([id]);
    if(b?.dataset.favorite){
      let value;await change(v=>{const doc=v.documents.find(x=>x.id===id);if(doc)value=doc.favorite=!doc.favorite});
      d.favorite=value;
      b.textContent=value?'★':'☆';b.setAttribute('aria-pressed',String(value));return;
    }
    if(b?.dataset.variants)return chooseVariant(g[b.dataset.variants],next=>open(next,g.paper?.id));
    if(!f.trash&&!editing||b?.dataset.doc||b?.dataset.openMaterial)return open(b?.dataset.openMaterial||id,g?.paper?.id);
  });
  tools.onclick=guard(async e=>{
    const b=e.target.closest('button');if(!b)return;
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
    await change(v=>{for(const d of v.documents)if(selected.has(d.id))d.deleted=remove});await refresh();
  });
  app.ondragover=e=>e.preventDefault();app.ondrop=guard(e=>{e.preventDefault();return bring([...e.dataTransfer.files])});
  const remember=()=>{const draft=at('query').value;if(draft!==f.query){f.query=draft;f.page=0}};
  app.addEventListener('yu-leave-list',remember);
  const updated=guard(()=>{remember();return refresh()});window.addEventListener('yu-study-resources-changed',updated);
  let mounted=true;
  if(resources.holds.size)import('./resource-store.js').then(({verifyOrders})=>verifyOrders(s,{active:()=>mounted})).then(r=>{if(mounted&&r.found)updated()}).catch(e=>{if(mounted)notice(e.message)});
  const ready=findQuestions(false);
  const dispose=()=>{mounted=false;request++;app.removeEventListener('yu-leave-list',remember);window.removeEventListener('yu-study-resources-changed',updated);drawId++;app.ondrop=app.ondragover=null;search.dispose()};
  return Object.assign(dispose,{ready});
}
export function confirmTrash(docs,s){
  const ids=new Set(docs.map(d=>d.id)),stats=studyStats(s);let count=0,events=0;
  for(const id of ids){const row=stats.get(id);count+=row?.wrong.size||0;events+=row?.attempts||0}
  return confirm('자료 '+ids.size+'개를 자료 휴지통으로 옮길까요? 연결된 고유 오답 '+count+'문항 · 이력 '+events+'건은 원본과 함께 보존되며 자료를 복원할 수 있습니다.');
}
function bulkEdit(docs,s,refresh){
  const section=modal('<h2>자료 '+docs.length+'개 일괄 수정</h2><label>과목<select id="bulk-sub">'+options(['변경 안 함',...subjects,'미분류'])+'</select></label><label>연도<input id="bulk-year" inputmode="numeric" placeholder="변경 안 함"></label>'+
    '<label>시험 종류<input id="bulk-exam" list="bulk-exams" placeholder="변경 안 함"><datalist id="bulk-exams">'+options([...new Set([...commonExams,...s.examTypes])])+'</datalist></label>'+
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
