import {icon,startAppearance,useAppearance,appearance} from './interface.js';
import {bindPress,enterView,pendingView,retireMotion,departTab,dragView,releaseView} from './motion.js';
import {bindTabSwipe} from './tab-swipe.js';
import {recentViews,recentGroups,clearRecent} from './reader-memory.js';
import {linkEditor} from './link-editor.js';
import {navigation} from './navigation.js';
import {materialKind,materialIndex,lawFlags,mixedType} from './materials.js';
import {classifyExam} from './exam-catalog.js';
import {paperDisplayTitle} from './library-labels.js';
import {classificationStamp} from './classification-review.js';
import {subjects,themes} from './model.js';
import {mountLibrary,resetLibrary,leaveLibraryTrash,confirmTrash,librarySnapshot,restoreLibrary} from './library-ui.js';
import {studyStates,studyState,studyStats,setStudy} from './exam-catalog.js';
import {state,change,readViewState} from './db.js';
import {pdfPicker,savePdf,importError} from './import-pdf.js';
import {$,esc,options,action,on,pick,notice,guard,modal,canDismissForBack,markModalSaved} from './ui.js';
import {backup,restore} from './backup.js';
import {mountNotebook,resetNotebook,notebookSnapshot,restoreNotebook} from './notebook.js';
import {changeDocumentSubject,notebookIndex,groupCounts,totals} from './notebook-model.js';
import {reader} from './reader.js';
import {periodRange} from './study-events.js';
import {queryStudy} from './study-query.js';
import {resourcesFor,summaries} from './resource-store.js';
import {observeTarget,editTarget,targetFields,bindTargetFields} from './exam-target.js';
import {homeOverview,mountHistory,mountReview,historySnapshot,restoreHistory} from './study-dashboard.js';
const menus=['홈','자료실','오답노트','학습 기록','설정'],app=$('#app');
let section='홈',revision=0,cleanup,readerAbort,readerRoute=null,restoreDetail=null;
window.addEventListener('yu-storage-progress',e=>{const loading=document.querySelector('#app > [data-loading]');if(loading)loading.textContent=e.detail});
bindPress();startAppearance();

const nav=$('nav');nav.innerHTML=menus.map((m,i)=>'<button data-menu="'+i+'">'+icon(['home','library','notebook','history','settings'][i],18)+'<span>'+m+'</span></button>').join('');
const openSettings=()=>[...app.querySelectorAll('details[data-settings-panel][open]')].map(panel=>panel.dataset.settingsPanel);
const listPositions=new Map();
let pendingTab=null;
function listKey(name){
  if(name==='자료실')return JSON.stringify(librarySnapshot());
  if(name==='오답노트')return JSON.stringify(notebookSnapshot());
  if(name==='학습 기록')return JSON.stringify(historySnapshot());
  return name;
}
function rememberList(){
  if(readerRoute||app.inert||!menus.includes(section))return;
  app.dispatchEvent(new Event('yu-leave-list'));
  listPositions.set(section,{key:listKey(section),y:window.scrollY,settings:section==='설정'?openSettings():[]});
}
const router=navigation(()=>{
  if(pendingTab)return pendingTab.snapshot;
  rememberList();
  return {section,settings:section==='설정'?openSettings():[],reader:readerRoute&&{...readerRoute},library:librarySnapshot(),
    notebook:notebookSnapshot(),history:historySnapshot(),y:window.scrollY};
},async (view,direction)=>{
  pendingTab=null;restoreLibrary(view.library);restoreNotebook(view.notebook);restoreHistory(view.history);restoreDetail=view.overlay?.detail;
  const tab=menus.indexOf(view.section)-menus.indexOf(section);
  if(tab&&menus.includes(section)&&menus.includes(view.section)&&!readerRoute&&!view.reader)direction=Math.sign(tab);
  await show(view.section,view.reader?.id,view.reader?.number,view.reader||{},direction,view.reader?null:view);
},canDismissForBack);
function primaryIndex(){
  if(app.inert||readerRoute||$('#modal').open||section==='자료실'&&app.querySelector('#trash-back'))return -1;
  return menus.indexOf(section);
}
const cancelSwipe=bindTabSwipe(app,{index:primaryIndex,count:menus.length,
  go:(index,offset)=>guard(()=>root(menus[index],offset))(),move:x=>dragView(app,x),release:(x,settle)=>releaseView(app,x,settle)});
async function root(name,offset=0){
  if(pendingTab?.name===name)return;
  if(!pendingTab&&name===section&&primaryIndex()>=0)return;
  const mainTab=menus.includes(name)&&!readerRoute&&!$('#modal').open&&(primaryIndex()>=0||pendingTab);
  const previous=mainTab?(pendingTab?.snapshot||router.snapshot()):null;
  const from=mainTab?previous.section:section;
  const direction=mainTab?Math.sign(menus.indexOf(name)-menus.indexOf(from)):'forward';
  if($('#modal').open){if(!canDismissForBack())return;$('#modal').close()}
  if(!mainTab){pendingTab=null;router.step()}
  if(name==='자료실'&&librarySnapshot().trash){const y=leaveLibraryTrash();listPositions.set(name,{key:listKey(name),y})}
  restoreDetail=null;
  const trip=mainTab?{snapshot:previous,name}:null;
  pendingTab=trip;
  try{
    if(direction&&mainTab)departTab(app,direction,offset);
    const saved=listPositions.get(name);
    const landing=saved?.key===listKey(name)?saved:{y:0};
    const arrived=await show(name,undefined,undefined,{},direction,landing);
    if(trip&&arrived&&pendingTab===trip&&name!==from)router.step(previous);
  }finally{if(pendingTab===trip)pendingTab=null}
}
function openReader(id,anchor,number,page){
  rememberList();router.step();return show('자료실',id,number,{anchor,page});
}
nav.onclick=guard(e=>{const b=e.target.closest('button');if(b)return root(menus[b.dataset.menu])});
$('#brand-home').onclick=guard(()=>root('홈'));
const uid=()=>crypto.randomUUID(),allThemes=s=>themes({schemaVersion:1,books:s.books});
const header=(name,buttons='')=>'<div class="toolbar"><h1>'+name+'</h1><div class="row">'+buttons+'</div></div>';
function empty(msg){return '<p class="empty">'+msg+'</p>'}
let collectionSeed;
async function show(name=section,id,number,position={},direction='forward',landing=null){
 const turn=++revision;
 cancelSwipe();
 const moved=name!==section||(id||null)!==(readerRoute?.id||null);
 // Keep the previous view visible while reading, but retire its controls as
 // soon as their listeners are disposed. The navigation bar stays available.
 app.inert=Boolean(app.firstChild);app.setAttribute('aria-busy','true');
 const progress=$('#view-progress');progress.hidden=true;app.removeAttribute('data-waiting');retireMotion(app);
 const slow=setTimeout(()=>{if(turn===revision){progress.hidden=false;pendingView(app)}},200);
 try{
   await mountView(name,id,number,position,turn);
   if(turn!==revision)return false;
   if(landing){
     if(name==='설정')for(const panel of app.querySelectorAll('details[data-settings-panel]'))panel.open=(landing.settings||[]).includes(panel.dataset.settingsPanel);
     window.scrollTo({left:0,top:landing.y,behavior:'instant'});
   }
   if(moved&&direction)enterView(app,direction);else releaseView(app,0,false);
   return true;
 }catch(error){if(turn===revision)releaseView(app,0,false);throw error}
 finally{
   clearTimeout(slow);
   if(turn===revision){app.inert=false;app.removeAttribute('aria-busy');app.removeAttribute('data-waiting');progress.hidden=true}
 }
}
async function mountView(name,id,number,position,turn){section=name;readerRoute=id?{id,number,...position}:null;app.ondrop=app.ondragover=null;readerAbort?.abort();readerAbort=null;const closing=cleanup?.();cleanup=null;nav.querySelectorAll('button').forEach((b,i)=>{if(menus[i]===name || menus[i]==='자료실'&&name==='공식 문제은행' || menus[i]==='학습 기록'&&['취약 영역','오늘의 복습','맞춤 문제지','개념노트','실전 모의고사'].includes(name))b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});if(!app.firstChild)app.innerHTML='<p data-loading role="status">자료를 불러오는 중…</p>';const [s]=await Promise.all([readViewState(),closing]);if(turn!==revision)return;app.dataset.layout=id?'reader':['자료실','공식 문제은행'].includes(name)?'catalog':'study';app.dataset.section=name;const docs=s.documents.filter(d=>!d.deleted);
 if(id){
   try{
     readerAbort=new AbortController();const end=await reader(id,()=>turn===revision,number,s,(next,anchor)=>show('자료실',next,number,{anchor,resume:true}),{...position,signal:readerAbort.signal,openNext:openReader,back:()=>router.back()||root('자료실')});
     if(turn===revision)cleanup=end;else end?.();
   }catch(error){
     if(turn===revision){
       await show('자료실');
       modal('<h2>PDF를 열지 못했습니다</h2><p>'+esc(
         error.name==='PasswordException'
           ?'암호가 설정된 PDF입니다. 파일 앱에서 암호를 해제한 사본을 저장한 뒤 가져오세요.'
           :'파일 앱에서 원본 PDF가 열리는지 확인해 주세요. '+(error.message||'원본 읽기 실패')
       )+'</p>');
     }
   }
   return;
 }
 if(name==='홈'){
 const range=periodRange('오늘');const [views,log]=await Promise.all([recentViews(),queryStudy(...range)]);
 const recent=recentGroups(docs,views).slice(0,5);if(turn!==revision)return;
 const catalog=s.officialPapers?.length?await resourcesFor(s):null;if(turn!==revision)return;
 const homePapers=catalog?[...docs.filter(d=>materialKind(d)==='문제지'&&!catalog.aliases.has(d.id)),...catalog.virtual]:docs.filter(d=>materialKind(d)==='문제지');
 const homeIndex=notebookIndex(s),groups=groupCounts(homeIndex.rows),unique=key=>groups.get(key)?.unique||0;
 const themes=new Map();
 for(const row of homeIndex.rows){const theme=row.linked[0];if(!theme||row.question.status==='숙지 완료')continue;
   const key=JSON.stringify([row.doc.subject,theme.id]);if(!themes.has(key))themes.set(key,{title:row.doc.subject+' · '+[theme.number,theme.title].filter(Boolean).join(' '),rows:[],count:0});
   const group=themes.get(key);group.rows.push(row);group.count+=row.count;
 }
 const recommendation=[...themes.values()].sort((a,b)=>b.count-a.count)[0];
 const recentWrong=homeIndex.rows.slice().sort((a,b)=>b.latest.localeCompare(a.latest)).slice(0,3);
 const weakSubject=new Map();for(const row of homeIndex.rows)if(row.question.status!=='숙지 완료')weakSubject.set(row.doc.subject,(weakSubject.get(row.doc.subject)||0)+row.count);
 const leader=[...weakSubject].sort((a,b)=>b[1]-a[1])[0];
 const focus='<div class="home-paths"><button id="home-focus">'+icon('weak')+'<span><b>취약 과목</b><small>'+esc(leader?leader[0]+' · 미숙지 문항 누적 오답 '+leader[1]+'회':'첫 채점 후 확인')+'</small></span></button></div>';
 const latest='<h2>최근 오답</h2>'+(recentWrong.length?'<div class="recent-wrong">'+recentWrong.map((r,i)=>'<button data-home-wrong="'+i+'"><span>'+esc(r.doc.subject)+' · '+esc(r.doc.title)+'</span><strong>'+r.question.number+'번</strong></button>').join('')+'</div>':empty('종이로 풀고 틀린 번호를 기록하면 여기에 표시됩니다.'));
 const suggested=recommendation?'<div class="home-recommendation"><div><small>추천 복습</small><strong>'+esc(recommendation.title)+'</strong><span>오답 '+recommendation.rows.length+'문항 · 누적 '+recommendation.count+'회</span></div>'+action('home-print-weak','A4 문제지 만들기')+'</div>':'';
 app.innerHTML=header('학습 서재',pdfPicker()) +homeOverview(s,homeIndex.rows,log)+focus+'<h2>과목별 서재</h2>'+'<div class="grid">'+subjects.map((sub,i)=>'<button class="card" data-sub="'+i+'"><strong class="subjectmark">'+sub+'</strong><small>자료 '+homePapers.filter(d=>d.subject===sub).length+' · 오답 '+unique('subject:'+sub)+'</small></button>').join('')+'</div><h2>최근 열람한 PDF</h2>'+recentList(docs,recent)+latest+action('home-daily-log','오늘 오답 복사·내보내기')+'<h2>복습할 문제</h2>'+suggested+'<div class="row">'+action('unc','미분류 '+unique('kind:unassigned')+'문항')+action('rep','반복 오답 '+unique('kind:repeated')+'문항')+'</div><p class="sub">최근 백업 · '+esc(s.lastBackup?.slice(0,10)||'아직 없음')+'</p>';
 for(const [id,target] of [['home-bank','공식 문제은행'],['home-review','오늘의 복습'],['home-weak','취약 영역'],['home-workbook','맞춤 문제지'],['home-notes','개념노트'],['home-mock','실전 모의고사']])on(id,()=>root(target));
 on('home-daily-log',async()=>{const {openStudyLog}=await import('./study-ui.js');return openStudyLog(()=>show('홈'),s,{compact:true})});
 const completed=new Map(),byId=new Map(docs.map(d=>[d.id,d]));
 for(const a of [...s.sessions].filter(a=>a.kind!=='worksheet'&&(a.grading?a.grading.confirmed:a.solvedAt)).sort((a,b)=>String(b.solvedAt||b.date).localeCompare(String(a.solvedAt||a.date)))){
   const doc=byId.get(a.doc);if(doc&&!completed.has(doc.subject))completed.set(doc.subject,doc);
 }
 const available=new Set(homePapers.filter(d=>d.hash).map(d=>d.subject));
 for(const pref of s.nextPaperPreferences||[])if(pref.mode!=='available')available.add(pref.subject);
 for(const subject of subjects)if(!completed.has(subject)&&available.has(subject))completed.set(subject,{subject});
 for(const doc of completed.values()){
   const box=document.createElement('details');box.className='box';const summary=document.createElement('summary');summary.textContent=doc.subject+' · 다음 추천 시험지';box.append(summary);app.append(box);
   box.addEventListener('toggle',guard(async()=>{if(!box.open||box.children.length>1)return;const slot=document.createElement('div');box.append(slot);const {mountNext}=await import('./next-paper-ui.js');await mountNext(slot,s,doc,openReader)}));
 }
 on('home-focus',()=>root('취약 영역'));
 cleanup=observeTarget($('#home-target'),s.targetExam,()=>editTarget(s.targetExam,async target=>{await change(v=>{v.targetExam=target});await show('홈')}));
 app.querySelectorAll('[data-home-wrong]').forEach(b=>b.onclick=guard(()=>{const row=recentWrong[+b.dataset.homeWrong];return openReader(row.doc.id,null,row.question.number)}));
 if(recommendation)on('home-print-weak',async()=>{const {openPrint}=await import('./print-ui.js');return openPrint(s,recommendation.rows,{themeIds:[]})});
 $('#home-search').onsubmit=guard(e=>{e.preventDefault();const q=$('#home-query').value.trim();router.step();resetLibrary();restoreLibrary({...librarySnapshot(),query:q});return show('자료실')});
 on('clear-recent',async()=>{await clearRecent();await show('홈')});
 app.querySelectorAll('[data-sub]').forEach(b=>b.onclick=guard(()=>{router.step();resetLibrary(subjects[b.dataset.sub]);return show('자료실')}));on('unc',()=>{router.step();resetNotebook({kind:'unassigned'});return show('오답노트')});on('rep',()=>{router.step();resetNotebook({kind:'repeated'});return show('오답노트')});
 }else if(name==='자료실'){
 const open=(id,owner)=>openReader(id,owner),refresh=()=>show('자료실');
 const [recent,resources,counts]=await Promise.all([recentViews(),resourcesFor(s),s.officialPapers?.length?summaries():new Map()]);if(turn!==revision)return;
 const dates=new Map((recent||[]).map(r=>[r.id,r.time]));for(const d of docs)if(dates.has(d.id))d.opened=dates.get(d.id);
 const openBank=async p=>(await import('./bank-ui.js')).showPaper(p,openReader);
 cleanup=mountLibrary(app,s,{open,resources,counts,openBank,edit:editDoc,refresh,checkpoint:router.step,back:()=>{if(!router.back()){resetLibrary();return refresh()}},bring:openImport,inventory:async sub=>(await import('./holdings.js')).inventory(id=>resources.byPaper.has(id)?openBank(resources.byPaper.get(id)):open(id),sub)});
 await cleanup.ready;
 }else if(name==='설정'){await settings(s,()=>turn===revision)}
 else if(name==='공식 문제은행'){
   const {mountBank}=await import('./bank-ui.js');if(turn!==revision)return;
   cleanup=mountBank(app,s,{openReader,refresh:()=>show(name),back:()=>router.back()||root('홈')});
 }else if(name==='학습 기록'){
   await mountHistory(app,s,{go:root,refresh:()=>show(name),active:()=>turn===revision});
 }else if(name==='개념노트'){
   const {mountNotes}=await import('./exchange-ui.js');if(turn===revision)mountNotes(app,s,()=>show(name));
 }else if(name==='실전 모의고사'){
   const {mountMock}=await import('./mock-ui.js');if(turn===revision){cleanup=mountMock(app,s,collectionSeed,openReader);collectionSeed=null}
 }else if(['취약 영역','오늘의 복습','맞춤 문제지'].includes(name)){
   await mountReview(app,s,notebookIndex(s),{refresh:()=>show(name),active:()=>turn===revision,openReader,collect:(subject,theme)=>{collectionSeed={subject,theme};return root('실전 모의고사')}},name);
   if(name==='맞춤 문제지'){
     const {listWorksheets}=await import('./worksheet-ui.js');if(turn===revision)listWorksheets(app,s,()=>show(name));
   }
 }else{
   app.ondrop=app.ondragover=null;
   const detail=restoreDetail;restoreDetail=null;
   cleanup=mountNotebook(app,s,{detail,checkpoint:router.step,back:()=>{if(!router.back())return root('오답노트')},refresh:()=>show('오답노트'),openOriginal:(doc,n,anchor,page)=>openReader(doc,anchor,n,page)});
   return;
 }
 if(turn!==revision)return;
 on('pdf-files',e=>{
   const files=[...e.target.files];
   if(files.length>1||/\.zip$/i.test(files[0]?.name||'')){e.target.value='';return openImport(files)}
   return imports(files);
 },'change');
 if(name==='홈')app.querySelectorAll('[data-doc]').forEach(b=>b.onclick=guard(()=>openReader(b.dataset.doc,b.dataset.owner)));
 if(name!=='자료실'){app.ondragover=null;app.ondrop=null}
}
function recentList(docs,entries){
  if(!entries.length)return empty('최근 열람한 자료가 없습니다.');
  const byId=new Map(docs.map(d=>[d.id,d]));return entries.map(r=>{const d=byId.get(r.id),p=byId.get(r.anchor)||d,title=paperDisplayTitle(p);return '<button class="item material-title" data-doc="'+esc(d.id)+'" data-owner="'+esc(p.id)+'"><strong>'+esc(title)+'</strong><small>'+esc([...(title===p.title?[p.subject,p.year,p.exam]:[]),p.form&&p.form+'형',materialKind(d),r.time.slice(0,10)].filter(Boolean).join(' · '))+'</small></button>'}).join('')+action('clear-recent','열람 기록 지우기');
}
async function runRestore(merge=false){
  const [file]=await pick('.zip');if(!file)return;
  const panel=modal('<h2>전체 백업 '+(merge?'병합':'복원')+'</h2><p role="status">백업의 무결성을 확인하고 있습니다.</p>');
  panel.setAttribute('aria-busy','true');
  try{
    const {resolveMerges}=await import('./sync-ui.js');
    if(await resolveMerges(choices=>restore(file,{merge,choices,interactive:choices.size===0,onProgress:(i,n)=>{
      const line=panel.querySelector('[role=status]');if(line)line.textContent='원본 확인 · '+i+' / '+n;
    }}))){await show();notice('복원했습니다.')}
  }finally{if(panel.isConnected)$('#modal').close()}
}
async function openImport(files){
  const {importMenu}=await import('./bulk-ui.js');
  return importMenu({refresh:kind=>{resetLibrary('',kind);return show('자료실')},restore:()=>runRestore(),manual:async()=>{
    const files=await pick('application/pdf,.pdf',true);if(!files.length)return;
    const dialog=$('#modal');await new Promise(resolve=>{dialog.addEventListener('close',resolve,{once:true});dialog.close()});return imports(files);
  }},files);
}
function fields(d,s){return '<label>제목<input id="title" value="'+esc(d.title)+'"></label><div class="row"><label>과목<select id="sub">'+options(['미분류',...subjects,'통합'],d.subject)+'</select></label><label>연도<input id="yr" value="'+esc(d.year)+'" size="5"></label><label>시험 종류<input id="et" list="ets" value="'+esc(d.exam)+'"><datalist id="ets">'+options(s.examTypes)+'</datalist></label></div><label>유형<select id="type">'+options([...new Set(['기출문제지','정답지','해설지',mixedType,'모의고사','기본서','요약서','추가자료','개인 정리자료','기타',d.type].filter(Boolean))],d.type)+'</select></label><label>문항 수 (1~300)<input id="num" type="number" min="1" max="300" value="'+d.count+'"></label><label>태그<input id="tags" value="'+esc(d.tags)+'"></label>'}
function values(){const count=+$('#num').value,title=$('#title').value.trim();if(!title||!Number.isInteger(count)||count<1||count>300)throw Error('제목과 문항 수를 확인하세요.');return {title,count,year:$('#yr').value.trim(),exam:$('#et').value.trim(),subject:$('#sub').value,type:$('#type').value,tags:$('#tags').value.trim()}}
async function imports(files){
  if(!files.length||$('#modal').open)return;
  const dialog=$('#modal'),picker=$('#pdf-files');
  let index=0,saved=0,busy=false,controller;const savedKinds=new Set();
  function preventBusyClose(e){if(busy)e.preventDefault()}
  dialog.addEventListener('cancel',preventBusyClose);
  dialog.addEventListener('close',()=>{
    dialog.removeEventListener('cancel',preventBusyClose);
    if(picker)picker.value='';
    if(saved)guard(async()=>{
      // An earlier subject/year/trash filter must not hide newly imported files.
      resetLibrary('',savedKinds.size===1?[...savedKinds][0]:'문제지');
      await show('자료실');
      notice(saved+'개 PDF를 이 기기에 저장했습니다.');
    })();
  },{once:true});

  async function next(){
    if(index>=files.length){dialog.close();return}
    const file=files[index++];
    modal('<h2>PDF 가져오기 · '+index+' / '+files.length+'</h2><p>자료 정보를 불러오는 중…</p>');
    const archive=await state();
    if(!dialog.open)return;
    const defaults=classifyExam(file.name,undefined,archive.examTypes);
    modal('<h2>PDF 가져오기 · '+index+' / '+files.length+'</h2>'+
      '<p class="sub">'+esc(file.name)+' · '+(file.size/1048576).toFixed(1)+' MB</p>'+
      fields(defaults,archive)+
      '<p id="import-progress" role="status" aria-live="polite">등록 시 PDF에서 자료 유형과 시험 정보를 확인합니다. 직접 수정한 값은 우선 적용합니다.</p>'+
      '<progress id="import-meter" max="100" hidden></progress>'+
      '<p id="import-error" class="import-error" role="alert" hidden></p>'+
      '<div class="row">'+action('add','등록','primary')+
      action('skip','건너뛰기')+action('read-cancel','읽기 취소')+'</div>',{protectEdits:true});
    const touched=new Set(),names={sub:'subject',yr:'year',et:'exam',num:'count',type:'type',title:'title',tags:'tags'};
    const section=dialog.querySelector('section');
    const track=e=>{if(names[e.target.id])touched.add(names[e.target.id])};
    for(const event of ['input','change'])section.addEventListener(event,track);
    $('#read-cancel').hidden=true;
    on('skip',next);
    on('read-cancel',()=>controller?.abort());
    on('add',async()=>{
      if(busy)return;
      const error=$('#import-error'),message=$('#import-progress'),meter=$('#import-meter');
      error.hidden=true;
      let metadata;
      try{metadata={...defaults,...values()}}catch(e){error.textContent=e.message;error.hidden=false;return}
      busy=true;
      controller=new AbortController();
      const add=$('#add'),skip=$('#skip'),cancel=$('#read-cancel'),close=$('form button',dialog);
      const inputs=[...dialog.querySelectorAll('section input,section select')];
      add.disabled=skip.disabled=close.disabled=true;
      inputs.forEach(input=>input.disabled=true);
      cancel.hidden=false;
      let complete=false;
      try{
        await savePdf(file,metadata,{
          signal:controller.signal,
          inferMetadata(probe){
            const inferred=classifyExam(file.name,probe,archive.examTypes);
            for(const key of Object.values(names))if(touched.has(key)||metadata[key]!==defaults[key])inferred[key]=metadata[key];
            if(['subject','year','exam','type'].some(k=>touched.has(k)))inferred.classificationLocked=true;
            if(touched.has('count'))inferred.countLocked=true;
            metadata=inferred;return inferred;
          },
          onProgress(label,percent){
            message.textContent=label+(percent==null?'…':' · '+percent+'%');
            meter.hidden=false;
            if(percent==null)meter.removeAttribute('value');else meter.value=percent;
            if(label==='기기에 저장 중')cancel.disabled=true;
          }
        });
        saved++;savedKinds.add(materialKind(metadata));
        complete=true;
      }catch(e){
        error.textContent=importError(e);
        error.hidden=false;
        message.textContent='파일을 다시 선택하려면 닫기를 누른 뒤 PDF 가져오기를 누르세요.';
        add.textContent='다시 시도';
      }finally{
        busy=false;
        add.disabled=skip.disabled=close.disabled=false;
        inputs.forEach(input=>input.disabled=false);
        cancel.hidden=true;
        cancel.disabled=false;
        meter.hidden=true;
      }
      if(complete)await next();
    });
  }
  await next();
}
function editDoc(s,d,recommendation){const stat=studyStats(s).get(d.id);modal('<h2>자료 관리</h2>'+(recommendation?'<p>원본 PDF를 대조해 찾은 분류 후보입니다. 저장을 누르기 전에는 기존 자료가 바뀌지 않습니다.</p>':'')+fields({...d,...recommendation},s)+extraFields({...d,...recommendation},s,stat)+action('apply','변경 저장','primary')+action('fav',d.favorite?'즐겨찾기 해제':'즐겨찾기 추가')+action('remove',d.deleted?'복구':'휴지통으로 이동'),{protectEdits:true});const links=$('#doc-links')?linkEditor($('#doc-links'),d,s.documents):null;markModalSaved();async function modify(fn){await change(v=>{
   const current=v.documents.find(x=>x.id===d.id);
   if(!current||recommendation&&classificationStamp(current)!==classificationStamp(d))throw Error('자료가 바뀌었습니다. 다시 검토해 주세요.');
   return fn(current,v);
 });$('#modal').close();await show()}
 on('apply',()=>{const a=values();if(materialKind(d)==='문제지'&&materialKind(a)!=='문제지'&&stat?.attempts&&!confirm('자료 유형을 변경하고 연결된 오답 이력 '+stat.attempts+'회를 보존할까요?'))return;return modify((x,v)=>{const oldLinks=recommendation?materialIndex(v.documents).groups:null;if(v.questions.some(q=>q.doc===x.id&&q.number>a.count))throw Error('기록된 문항 번호보다 문항 수를 줄일 수 없습니다.');changeDocumentSubject(v,x,a.subject);if(x.count!==a.count)x.countLocked=true;
    Object.assign(x,a);x.grade=$('#doc-grade').value.trim();x.round=$('#doc-round').value.trim();x.date=$('#doc-date').value;x.form=$('#doc-form').value.trim();x.agency=$('#doc-agency').value.trim();
    if($('#doc-reviewed').checked)x.reviewReasons=[];
    x.rank=$('#doc-rank').value.trim();x.recruitmentYear=$('#doc-recruit').value.trim();
    if($('#doc-law'))x.lawReview=$('#doc-law').value;
    if($('#answer-edition')){x.answerEdition=$('#answer-edition').value;x.authority=$('#answer-authority').value;x.combined=$('#doc-combined').checked;x.forms=$('#doc-forms').value.split(/[\s,·/]+/).filter(Boolean);x.answerSubjects=[...document.querySelectorAll('[data-cover]:checked')].map(b=>b.dataset.cover)}
    if(materialKind(x)!=='문제지'&&['queued','error'].includes(x.analysisState))x.analysisState='off';
    if(['subject','type','exam','year','round','form','agency','rank','date','grade','recruitmentYear'].some(k=>(x[k]||'')!==(d[k]||''))||$('#doc-reviewed').checked)x.classificationLocked=true;
    if(links)links(x);
    if(studyState(x,stat)!==$('#doc-study').value)setStudy(v,x,$('#doc-study').value);
    if(a.exam&&!v.examTypes.includes(a.exam))v.examTypes.push(a.exam);
    if(oldLinks){
      const nextLinks=materialIndex(v.documents).groups;
      for(const [id,old] of oldLinks)for(const kind of ['answers','solutions']){
        if(!old[kind].length)continue;
        const next=nextLinks.get(id)?.[kind]||[];
        if(old[kind][0].id!==next[0]?.id||old[kind].some(record=>!next.some(match=>match.id===record.id)))
          throw Error('기존 정답 또는 해설 연결이 바뀔 수 있어 이 추천을 저장하지 않았습니다.');
      }
    }})});on('fav',()=>modify(x=>{x.favorite=!x.favorite}));on('remove',()=>{if(d.deleted||confirmTrash([d],s))return modify(x=>{x.deleted=!x.deleted})})}
function extraFields(d,s,stat){
 const val=(id,label,value)=>'<label>'+label+'<input id="'+id+'" value="'+esc(value)+'"></label>';
 const kind=materialKind(d);
 return '<details class="box"><summary>분류 검토 · 풀이 상태</summary><p>'+esc(d.reviewReasons?.join(' · ')||'분류 확인됨')+'</p><div class="row">'+val('doc-grade','급수',d.grade)+val('doc-rank','계급',d.rank)+val('doc-recruit','선발연도',d.recruitmentYear)+val('doc-round','시험 회차',d.round)+val('doc-form','책형',d.form)+val('doc-agency','시행 기관',d.agency)+'<label>시행일<input id="doc-date" type="date" value="'+esc(d.date)+'"></label></div><label><input id="doc-reviewed" type="checkbox"> 분류 검토 완료</label><label>풀이 상태<select id="doc-study">'+options(studyStates,studyState(d,stat))+'</select></label>'+
 (d.subject==='행정법'?'<label>현행법 검토<select id="doc-law"><option value="">표시 없음</option>'+options(lawFlags,d.lawReview)+'</select></label>':'')+
 (kind==='정답지'?'<label>정답 판본<select id="answer-edition"><option value="">미확인</option>'+options(['최종','잠정'],d.answerEdition)+'</select></label><label>출처<select id="answer-authority"><option value="">미확인</option>'+options(['공식','비공식'],d.authority)+'</select></label><label><input id="doc-combined" type="checkbox" '+(d.combined?'checked':'')+'> 통합 정답지</label>'+val('doc-forms','적용 책형 (쉼표로 구분)',d.forms?.join(', '))+'<div class="row">'+subjects.map(sub=>'<label><input type="checkbox" data-cover="'+sub+'" '+(d.answerSubjects?.includes(sub)?'checked':'')+'> '+sub+'</label>').join('')+'</div>':'')+
 '</details>'+(kind==='문제지'?'<details class="box"><summary>정답지·해설지 연결</summary><div id="doc-links"></div></details>':'');
}
async function settings(s,active){const ts=allThemes(s);
 const [space,{storageTools},{syncTools,readSyncStatus},{projectTools}]=await Promise.all([
   navigator.storage?.estimate?.(),import('./storage-ui.js'),import('./sync-ui.js'),import('./project-ui.js')]);
 const syncStatus=await readSyncStatus();if(!active())return;app.innerHTML='<div class="row"><button id="settings-back" hidden>‹ 뒤로</button><h1>마이페이지</h1></div>'+'<p class="sub">기기 저장 · v0.14.0</p><dl class="diag-metrics profile-assets"><div><dt>등록 PDF</dt><dd>'+s.documents.filter(d=>!d.deleted).length+'</dd></div><div><dt>문제지 보관</dt><dd>'+(s.worksheets||[]).length+'</dd></div><div><dt>교재 테마</dt><dd>'+ts.filter(t=>t.enabled).length+'</dd></div></dl><h2 id="profile-settings">설정</h2>'+'<h2>교재 및 테마</h2><div class="row">'+action('seed','목차 JSON 가져오기')+action('custom','테마 추가')+'</div>'+s.books.map(b=>'<details class="box" data-settings-panel="'+esc('book-'+b.id)+'"><summary>'+esc(b.subject+' · '+b.title)+'</summary>'+ts.filter(t=>t.book===b.id).map(t=>'<p>'+esc(t.path+' / '+(t.number||'')+' '+t.title+(t.page?' · p.'+t.page:''))+'</p>').join('')+'</details>').join('')+'<h2>전체 백업 및 복원</h2><p>최근 백업 · '+esc(s.lastBackup?.slice(0,10)||'아직 없음')+'</p><p class="sub">사이트 데이터 삭제나 저장 공간 정리에 대비해 PDF가 포함된 ZIP을 파일 앱에 보관하세요.</p><div class="row">'+action('backup','전체 백업 저장','primary')+action('restore','백업 복원')+action('merge-restore','백업 병합')+action('persist','영속 저장 요청')+'</div><p>사용 중인 공간 · '+(space?Math.round(space.usage/1048576)+' MB':'확인 불가')+'</p>';
 app.insertAdjacentHTML('beforeend','<details class="box" data-settings-panel="target"><summary>목표 시험 D-day</summary>'+targetFields(s.targetExam)+'</details>');
 const theme=document.createElement('label');theme.className='appearance-setting';theme.textContent='화면 모드';
 const select=document.createElement('select');select.id='appearance';for(const [value,text] of [['system','시스템 설정'],['light','라이트'],['dark','다크']])select.add(new Option(text,value));
 select.value=appearance();select.onchange=()=>useAppearance(select.value);theme.append(select);app.querySelector('#profile-settings').after(theme);
 bindTargetFields(app.querySelector('[data-settings-panel="target"]'),async target=>{await change(v=>{v.targetExam=target});await show('설정');const panel=app.querySelector('[data-settings-panel="target"]');if(panel)panel.open=true});
 on('seed',async()=>{const [f]=await pick('.json');if(!f)return;const seed=JSON.parse(await f.text());themes(seed);await change(v=>{const books=[...v.books];for(const b of seed.books){const i=books.findIndex(x=>x.id===b.id);if(i<0)books.push(b);else books[i]=b}const rows=themes({schemaVersion:1,books});for(const q of v.questions)if([q.theme,...q.secondary].filter(Boolean).some(id=>!rows.some(t=>t.id===id&&t.enabled&&t.subject===v.documents.find(d=>d.id===q.doc)?.subject)))throw Error('기존 오답 테마 연결을 유지해야 합니다.');v.books=books});await show();notice('목차를 가져왔습니다.')});
 on('custom',()=>{modal('<h2>개인 테마 추가</h2><label>과목<select id="cs">'+options(subjects)+'</select></label><label>테마명<input id="ct"></label>'+action('csave','추가'),{protectEdits:true});on('csave',async()=>{const title=$('#ct').value.trim(),sub=$('#cs').value;if(!title)return;await change(v=>{let b=v.books.find(x=>x.id==='custom-'+sub);if(!b){b={id:'custom-'+sub,title:'개인 목차',subject:sub,themes:[]};v.books.push(b)}b.themes.push({id:uid(),title,number:String(b.themes.length+1)})});$('#modal').close();await show()})});
 on('backup',async()=>{
   const panel=modal('<h2>전체 백업</h2><p role="status">원본 PDF와 학습 기록을 ZIP에 담고 있습니다.</p>');
   panel.setAttribute('aria-busy','true');
   try{await backup();await show();notice('백업 ZIP을 생성했습니다.')}finally{if(panel.isConnected)$('#modal').close()}
 });on('restore',()=>runRestore());on('merge-restore',()=>runRestore(true));on('persist',async()=>notice(await navigator.storage?.persist?.()?'영속 저장이 허용되었습니다.':'이 환경에서 영속 저장이 허용되지 않았습니다.'));
 storageTools(app,s);
 syncTools(app,()=>runRestore(true),syncStatus);projectTools(app,s);
 const backButton=$('#settings-back');
 backButton.onclick=()=>{if(!router.back())root('설정')};
 for(const panel of app.querySelectorAll('details[data-settings-panel]')){
   panel.querySelector('summary').addEventListener('click',()=>{if(!panel.open)router.step()});
   panel.addEventListener('toggle',()=>{if(panel.isConnected)backButton.hidden=!openSettings().length});
 }
 app.insertAdjacentHTML('beforeend','<footer class="settings-credit">Made by Yuchan.</footer>');
}
async function sampleLink(){
  if(!location.hash.startsWith('#sample?'))return;
  if($('#modal').open){notice('현재 작업을 닫은 뒤 샘플 링크를 여세요.');return}
  const fragment=location.hash;
  history.replaceState(null,'',location.pathname+location.search);
  const {openSample}=await import('./sample-print.js');await openSample(fragment);
}
guard(async()=>{await show();await sampleLink()})();window.addEventListener('hashchange',guard(sampleLink));if('serviceWorker' in navigator)navigator.serviceWorker.register(new URL('sw.js',document.baseURI),{scope:'./'}).catch(e=>notice('오프라인 준비 실패 · '+e.message));
