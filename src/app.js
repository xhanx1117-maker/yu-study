import {watchOfflineFiles} from './offline-files.js';
import {practiceEditions} from './practice-paper.js';
import {nextPractice} from './practice-learning.js';
import {policySubject,saveSourceReview} from './source-review.js';
import {icon,startAppearance,useAppearance,appearancePicker} from './interface.js';
import {bindPress,enterView,pendingView,retireMotion,departTab,dragView,releaseView,switchTab,stopTab} from './motion.js';
import {bindTabSwipe} from './tab-swipe.js';
import {recentViews,recentGroups,clearRecent} from './reader-memory.js';
import {linkEditor} from './link-editor.js';
import {navigation} from './navigation.js';
import {materialKind,materialIndex,lawFlags,mixedType} from './materials.js';
import {classifyExam} from './exam-catalog.js';
import {paperDisplayTitle,examSuggestions} from './library-labels.js';
import {agencyMarkCredits} from './agency-marks.js';
import {classificationStamp} from './classification-review.js';
import {subjects,themes} from './model.js';
import {resetLibrary,leaveLibraryTrash,librarySnapshot,restoreLibrary} from './library-state.js';
import {studyStates,studyState,studyStats,setStudy} from './exam-catalog.js';
import {state,change,readViewState,get,putMeta} from './db.js';
import {pdfPicker,savePdf,importError} from './import-pdf.js';
import {bookThemeAttr,$,esc,options,action,on,pick,notice,clearNotice,guard,modal,canDismissForBack,markModalSaved} from './ui.js';
let notebookModule;
const notebookSnapshot=()=>notebookModule?.notebookSnapshot();
function restoreNotebook(view){
  if(view)notebookModule?.restoreNotebook(view);else notebookModule?.resetNotebook({},true);
}
import {changeDocumentSubject,notebookIndex} from './notebook-model.js';
import {mountQueue} from './home-queue.js';
import {mountDaily} from './daily-ui.js';
import {homeSources} from './home-recent.js';
import {printedStorage,queueReceipts} from './printed-state.js';
import {mountResume} from './home-review.js';
import {mountRecall} from './recall-home.js';
import {mountOutputs} from './home-outputs.js';
import {mountStopwatch} from './stopwatch.js';
import {studyDay} from './study-events.js';
import {queryStudy} from './study-query.js';
import {observeTarget,editTarget,targetFields,bindTargetFields} from './exam-target.js';
import {homeOverview,homeActions,homeMetrics,recentHomeWrong,historySnapshot,restoreHistory} from './study-dashboard.js';
import {onPad,attachPad,readyPad} from './ipad-host.js';
attachPad();
const menus=['홈','자료실','오답노트','학습 기록','설정'],app=$('#app');
let section='홈',revision=0,cleanup,practiceSnapshot,readerAbort,readerFiles,readerRoute=null,restoreDetail=null;
// A slow IndexedDB open can still complete. Offer a fresh connection only on
// request and only while the user is looking at the initial loading screen.
const boot=document.createElement('section');
boot.dataset.loading='';
boot.innerHTML='<p role="status">자료를 불러오는 중…</p>';
app.append(boot);
let bootTimer;
function offerBootRetry(error){
 if(boot.parentNode!==app)return;
 app.inert=false;app.removeAttribute('aria-busy');app.removeAttribute('data-waiting');
 $('#view-progress').hidden=true;
 if(!$('#boot-retry',boot)){
   boot.className='study-empty';
   boot.insertAdjacentHTML('afterbegin','<h2>자료를 여는 데 시간이 걸리고 있어요</h2>');
   boot.insertAdjacentHTML('beforeend','<p>계속 기다리거나 앱을 다시 열 수 있어요. 저장된 자료와 학습 기록은 그대로 유지돼요.</p><button type="button" id="boot-retry" class="primary">앱 다시 열기</button>');
   $('#boot-retry',boot).onclick=()=>{if(boot.parentNode===app&&!$('#modal').open)location.reload()};
 }
 if(error){
   $('h2',boot).textContent='자료를 열지 못했어요';
   $('[role=status]',boot).textContent=error.name==='QuotaExceededError'?'기기의 저장 공간을 확인해 주세요.':
     error.name==='SecurityError'?'브라우저에서 이 앱의 저장 공간을 사용할 수 없어요.':'다른 Yu: study 창이 열려 있다면 닫고 다시 시도해 주세요.';
   $('p:last-of-type',boot).textContent='앱을 다시 열어도 저장된 자료와 학습 기록은 그대로 유지돼요.';
 }
}
function bootProgress(event){
 if(boot.parentNode!==app)return;
 if(event)$('[role=status]',boot).textContent=event.detail;
 clearTimeout(bootTimer);
 if(!$('#boot-retry',boot))bootTimer=setTimeout(()=>offerBootRetry(),12000);
}
window.addEventListener('yu-storage-progress',bootProgress);
bootProgress();
bindPress();startAppearance();

const nav=$('nav');nav.innerHTML=menus.map((m,i)=>'<button data-menu="'+i+'" style="grid-column:'+(i+1)+'">'+icon(['home','library','notebook','history','settings'][i],18)+'<span>'+m+'</span></button>').join('');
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
  const position={key:listKey(section),y:window.scrollY,settings:section==='설정'?openSettings():[]};
  if(position.y>0&&position.settings.includes('storage')){
    const status=app.querySelector('[data-settings-panel="storage"] [data-space-ready]');
    if(status)position.spaceSize={width:status.offsetWidth,height:status.offsetHeight};
  }
  listPositions.set(section,position);
  return position;
}
function captureView(){
  if(pendingTab)return pendingTab.snapshot;
  if(readerRoute?.cancelled)return readerRoute.cancelled;
  const position=rememberList();
  return {section,workspace:app.querySelector('[data-theme-print]')?'theme-print':app.querySelector('.round-modes [aria-pressed=true]')?.dataset.workspace,practice:practiceSnapshot?.(),nextSubject:app.querySelector('[data-next-subject][aria-pressed=true]')?.dataset.nextSubject,settings:section==='설정'?openSettings():[],spaceSize:position?.spaceSize,reader:readerRoute&&{...readerRoute},library:librarySnapshot(),
    notebook:notebookSnapshot(),history:historySnapshot(),y:window.scrollY};
}
const router=navigation(captureView,async (view,direction)=>{
  pendingTab=null;restoreLibrary(view.library);restoreNotebook(view.notebook);restoreHistory(view.history);restoreDetail=view.overlay?.detail;
  const tab=menus.indexOf(view.section)-menus.indexOf(section);
  if(tab&&menus.includes(section)&&menus.includes(view.section)&&!readerRoute&&!view.reader)direction=Math.sign(tab);
  await show(view.section,view.reader?.id,view.reader?.number,view.reader||{nextSubject:view.nextSubject,practice:view.practice},direction,view.reader?null:view);
},canDismissForBack);
function primaryIndex(){
  if(app.inert||readerRoute||document.querySelector('dialog[open]')||section==='자료실'&&app.querySelector('#trash-back'))return -1;
  return menus.indexOf(section);
}
const cancelSwipe=bindTabSwipe(app,{index:primaryIndex,count:menus.length,
  go:(index,offset)=>guard(()=>root(menus[index],offset))(),move:x=>dragView(app,x),release:(x,settle)=>releaseView(app,x,settle)});
function enterLibrary(subject,query=''){
  const previous=router.snapshot();
  resetLibrary(subject);
  if(query)restoreLibrary({...librarySnapshot(),query});
  return root('자료실',0,previous);
}
async function root(name,offset=0,origin=null){
  if(pendingTab?.name===name)return;
  if(!pendingTab&&name===section&&primaryIndex()>=0)return;
  const mainTab=menus.includes(name)&&!readerRoute&&!$('#modal').open&&(primaryIndex()>=0||pendingTab);
  const previous=mainTab?(pendingTab?.snapshot||origin||router.snapshot()):null;
  const from=mainTab?previous.section:section;
  const direction=mainTab?Math.sign(menus.indexOf(name)-menus.indexOf(from)):'forward';
  if($('#modal').open){if(!canDismissForBack())return;$('#modal').close()}
  if(!mainTab){pendingTab=null;router.step()}
  if(name==='자료실'&&librarySnapshot().trash){const y=leaveLibraryTrash();listPositions.set(name,{key:listKey(name),y})}
  restoreDetail=null;
  const trip=mainTab?{snapshot:previous,name}:null;
  pendingTab=trip;
  try{
    const saved=listPositions.get(name);
    const landing=saved&&saved.key===listKey(name)?saved:{y:0};
    const arrived=await show(name,undefined,undefined,{},direction,landing,offset);
    if(trip&&arrived&&pendingTab===trip&&name!==from)router.stepTab(previous);
  }finally{if(pendingTab===trip)pendingTab=null}
}
function openReader(id,anchor,number,page,attempt){
  rememberList();router.step();return show('자료실',id,number,{anchor,page,round:attempt?{doc:id,attempt}:null});
}
function openHome(e,button){
  // Pointer navigation should leave Space free. Preserve focus for keyboard users.
  if(e.detail>0&&document.activeElement===button)button.blur();
  return root('홈');
}
nav.onclick=guard(e=>{
  const b=e.target.closest('button');
  if(b)return menus[b.dataset.menu]==='홈'?openHome(e,b):root(menus[b.dataset.menu]);
});
$('#brand-home').onclick=guard(e=>openHome(e,e.currentTarget));
const uid=()=>crypto.randomUUID(),allThemes=s=>themes({schemaVersion:1,books:s.books,guide:true});
const header=(name,buttons='')=>'<div class="toolbar"><h1>'+name+'</h1><div class="row">'+buttons+'</div></div>';
function empty(msg){return '<p class="empty">'+msg+'</p>'}
let collectionSeed;
async function show(name=section,id,number,position={},direction='forward',landing=null,offset=0){
 if(name==='개념노트')name='학습 기록';
 const turn=++revision,active=()=>turn===revision;
 cancelSwipe();stopTab();
 const moved=name!==section||(id||null)!==(readerRoute?.id||null);
 const starting=boot.parentNode===app,offered=starting&&$('#boot-retry',boot);
 const tab=!starting&&moved&&typeof direction==='number'&&direction!==0;
 const related=Boolean(readerFiles&&readerRoute&&id&&position.resume);
 if(!related){readerFiles?.retire();readerFiles=null}
 app.inert=!starting&&Boolean(app.firstChild);
 if(!offered)app.setAttribute('aria-busy','true');
 const progress=$('#view-progress');progress.hidden=true;app.removeAttribute('data-waiting');retireMotion(app);
 if(tab)departTab(app,direction,offset);
 // Startup has its own live status. A late tab change must not cover its retry.
 const slow=starting?null:setTimeout(()=>{if(active()){progress.hidden=false;pendingView(app)}},250);
 app.ondrop=app.ondragover=null;readerAbort?.abort();readerAbort=null;
 const closing=cleanup?.();cleanup=null;practiceSnapshot=null;
 section=name;readerRoute=id?{id,number,...position}:null;
 // A history replay may show a paper, but must not repeat the original tap.
 if(readerRoute?.selection){delete readerRoute.selection;delete readerRoute.recommended}
 try{
   const snapshot=readViewState();
   const [s,prepared]=await Promise.all([snapshot,prepareView(name,id,snapshot,active),closing]);
   if(!active())return false;
   const commit=async()=>{
     if(!active())return;
     selectNav(name);
     app.dataset.layout=id?'reader':['자료실','공식 문제은행'].includes(name)?'catalog':'study';
     app.dataset.section=name;
     await mountView(name,id,number,position,turn,s,prepared,landing);
     if(!active())return;
     if(landing){
       if(name==='설정'){
         for(const panel of app.querySelectorAll('details[data-settings-panel]')){
           panel.open=(landing.settings||[]).includes(panel.dataset.settingsPanel);
           if(panel.open)panel.dispatchEvent(new Event('yu-unfold'));
         }
         $('#settings-back').hidden=!openSettings().length;
         // Reserve only the last measured space. Never scroll again after the user takes over.
         const size=landing.spaceSize;
         if(landing.y&&size?.width&&size.height){
           const status=app.querySelector('[data-settings-panel="storage"][open] p[role=status]');
           if(status?.offsetWidth===size.width)status.style.minHeight=size.height+'px';
         }
       }
       if(landing.y||window.scrollY||window.scrollX)window.scrollTo({left:0,top:landing.y,behavior:'instant'});
     }
   };
   if(tab)await switchTab(app,direction,commit,active);
   else{
     await commit();
     if(active()){if(moved&&direction)enterView(app,related?'material':direction);else releaseView(app,0,false)}
   }
   return active();
 }catch(error){
   if(active()){
     releaseView(app,0,false);
     if(starting)offerBootRetry(error);
   }
   throw error;
 }
 finally{
   clearTimeout(slow);
   if(active()&&starting){clearTimeout(bootTimer);window.removeEventListener('yu-storage-progress',bootProgress)}
   if(active()){app.inert=false;app.removeAttribute('aria-busy');app.removeAttribute('data-waiting');progress.hidden=true}
 }
}
// Finish asynchronous reads against the old, still-visible screen. Only the
// small synchronous mount and the destination scroll belong in the paint swap.
async function prepareView(name,id,snapshot,active){
 if(id)return import('./reader.js');
 if(name==='오답노트'||['취약 영역','오늘의 복습','맞춤 문제지'].includes(name)){
   const module=name==='오답노트'?import('./notebook.js'):import('./dashboard-detail.js');
   const catalog=snapshot.then(async s=>s.officialPapers?.length&&active()?(await import('./resource-store.js')).resourcesFor(s):undefined);
   return Promise.all([module,catalog]);
 }
 if(name==='홈'){
   const today=studyDay(new Date());
   return Promise.all([recentViews(),queryStudy(today,today),get('meta','home:outputs-cleared-through'),today]);
 }
 if(name==='설정')return Promise.all([import('./storage-ui.js'),import('./sync-ui.js').then(async m=>[m,await m.readSyncStatus()]),import('./project-ui.js'),import('./guide-ui.js')]);
 if(name==='학습 기록'||name==='자료실'){
   const catalog=Promise.all([snapshot,import('./resource-store.js')]).then(([s,store])=>active()?store.resourcesFor(s):undefined);
   if(name==='자료실')return Promise.all([import('./library-ui.js'),catalog]);
   return Promise.all([import('./dashboard-detail.js'),catalog,import('./diagnosis-ui.js')]);
 }
}
function selectNav(name){
 const parent=['공식 문제은행','테마별 기출'].includes(name)?'자료실':name==='다음 시험지 추천'?'홈':
   ['취약 영역','오늘의 복습','맞춤 문제지','실전 모의고사'].includes(name)?'학습 기록':name;
 const next=menus.indexOf(parent);
 if(next<0||nav.dataset.active===String(next))return;
 nav.dataset.active=String(next);
 nav.style.setProperty('--active-tab',next);
 for(const button of nav.children){
   if(button.dataset.menu===String(next))button.setAttribute('aria-current','page');
   else button.removeAttribute('aria-current');
 }
}
async function mountView(name,id,number,position,turn,s,prepared,landing){
 if(id){
   try{
     if(position.selection&&!position.selection.matches(s))throw position.selection.stale;
     readerAbort=new AbortController();
     readerFiles??=prepared.readerSession();
     // Keep a historical round local to this reader, even across answer/solution tabs.
     const companion=(next,anchor)=>show('자료실',next,number,{anchor,resume:true,round:readerRoute?.round});
     const end=await prepared.reader(id,()=>turn===revision,number,s,companion,{
       ...position,files:readerFiles,signal:readerAbort.signal,openNext:openReader,back:()=>router.back()||root('자료실'),
       onRecommendOpen:()=>{if(turn===revision)delete readerRoute.recommended},
       onSelectRound:()=>{if(turn===revision)readerRoute.round=null}
     });
     if(turn===revision)cleanup=end;else end?.();
   }catch(error){
     if(turn===revision){
       if(position.selection&&error===position.selection.stale){
         const {previous}=position.selection;
         // A new grade would normally rotate the subject. This tap did not start a paper.
         delete previous.practice?.stamp;
         readerRoute={cancelled:previous};
         notice(error.message);
         router.back();
         return;
       }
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
 const [allViews,log,clearedThrough,loadedDay]=prepared;
 const {docs,views,outputs:output}=homeSources(s,allViews,clearedThrough);
 if(turn!==revision)return;
 const recent=recentGroups(docs,views).slice(0,5);
 const recentWrong=recentHomeWrong(s,docs);
 let entries=output;
 const recentOutput='<section class="home-output" hidden><div class="recent-heading"><h2>최근 인쇄·생성 PDF</h2>'+
   '<button id="clear-output-recent" aria-label="인쇄·생성 기록 지우기">기록 지우기</button></div><ul class="recent-outputs"></ul></section>';
 const latest=recentMistakes(recentWrong);
 const lastRead=recent.length?'<div class="recent-heading"><h2>최근 열람한 PDF</h2><button id="clear-recent" aria-label="열람 기록 지우기">기록 지우기</button></div>'+recentList(docs,recent):'';
 const papers='<div class="home-lower home-papers"><section id="home-queue" hidden></section>'+recentOutput+'</div>';
 const history=lastRead||latest?'<div class="home-lower">'+[lastRead,latest].filter(Boolean).map(group=>'<div>'+group+'</div>').join('')+'</div>':'';
 app.innerHTML=header('학습 서재',docs.length?pdfPicker():'')+
   homeOverview(log)+homeActions()+'<section class="home-resume" hidden></section>'+papers+(docs.length?history:firstSteps())+action('home-daily-log','오늘 오답 복사·내보내기');
 if(onPad&&!s.documents.length){
   const intro=document.createElement('section');
   intro.className='pad-import';
   intro.innerHTML='<div><h2>기존 서재 가져오기</h2><p>파일 앱에서 Yu-study 백업 ZIP을 선택하면 시험지와 풀이 기록을 이어 쓸 수 있어요.</p></div>'+action('ipad-load','백업 복원','primary');
   app.querySelector('.toolbar')?.after(intro);intro.querySelector('button').onclick=guard(()=>runRestore());
 }
 const unmountResume=mountResume($('.home-resume',app),s,docs);
 const unmountStopwatch=mountStopwatch($('.home-overview',app),router);
 const unmountRecall=mountRecall($('.home-resume',app),s);
 const latestView=recent[0];
 const refreshHome=()=>section==='홈'&&!readerRoute&&!app.inert&&show('홈');
 const outputHost=$('.home-output',app);
 function renderOutputs(archive,visible,list){
   entries=list;
   outputHost.hidden=!list.length;
   mountOutputs($('.recent-outputs',outputHost),archive,visible,list,{
     open:openReader,refresh:refreshHome,active:()=>turn===revision
   });
 }
 renderOutputs(s,docs,output);
 const updateOutputs=guard(async()=>{
   const next=await state();
   if(turn!==revision)return;
   const visible=homeSources(next,[],clearedThrough);
   renderOutputs(next,visible.docs,visible.outputs);
   if(!$('#home-queue [data-queue-pick]',app))queue(next);
 });
 const upcoming=onPad?[]:nextPractice(practiceEditions(s,queueReceipts(s)));
 if(upcoming.length){
   const practiceButton=document.createElement('button');
   practiceButton.id='home-practice';
   practiceButton.innerHTML='<b>오늘의 실전</b><span>'+upcoming.map(({doc})=>esc(doc.subject)+' '+doc.practicePaper.round+'회').join(' · ')+'</span><b aria-hidden="true">›</b>';
   $('#home-daily').after(practiceButton);
   practiceButton.onclick=guard(async()=>{
     const {openBatch}=await import('./practice-batch-ui.js');
     if(practiceButton.isConnected)openBatch(practiceEditions(s,queueReceipts(s)),refreshHome,{today:true});
   });
 }
 const queue=mountQueue($('#home-queue'),s,docs,{open:openReader,refresh:refreshHome,changed:next=>daily.reload(next)});
 const daily=mountDaily($('#home-daily'),s,docs,loadedDay,{
   open:openReader,go:root,refresh:refreshHome,queue,
   recent:latestView&&{...latestView,doc:docs.find(d=>d.id===latestView.anchor)||docs.find(d=>d.id===latestView.id)}
 });
 on('home-history',()=>root('학습 기록'));
 for(const [id,target] of [['home-topics','테마별 기출'],['home-weak','취약 영역'],['home-next','다음 시험지 추천'],['home-mock','실전 모의고사']])on(id,()=>root(target));
 on('home-daily-log',async()=>{const {openStudyLog}=await import('./study-ui.js');return openStudyLog(()=>show('홈'),s,{compact:true})});
 const metrics=$('.today-metrics',app);
 let displayedDay=loadedDay;
 const refreshDay=guard(async day=>{
   if(day===displayedDay||turn!==revision)return;
   displayedDay=day;daily.update(day);
   for(const value of metrics.querySelectorAll('dd'))value.textContent='…';
   try{
     const rows=await queryStudy(day,day);
     if(turn===revision&&displayedDay===day)metrics.innerHTML=homeMetrics(rows,day);
   }catch(error){
     if(turn!==revision||displayedDay!==day)return;
     displayedDay='';
     for(const value of metrics.querySelectorAll('dd'))value.textContent='—';
     throw error;
   }
 });
 const stopClock=observeTarget($('#home-target'),s.targetExam,()=>editTarget(s.targetExam,async target=>{await change(v=>{v.targetExam=target});await show('홈')}),refreshDay);
 const printChange=e=>{if(!e.key||e.key===printedStorage)updateOutputs()};
 window.addEventListener('storage',printChange);
 window.addEventListener('yu-print-mark',updateOutputs);
 window.addEventListener('yu-output-saved',updateOutputs);
 cleanup=()=>{unmountRecall();unmountResume();unmountStopwatch();stopClock();daily.stop();window.removeEventListener('storage',printChange);window.removeEventListener('yu-print-mark',updateOutputs);window.removeEventListener('yu-output-saved',updateOutputs)};
 app.querySelectorAll('[data-home-wrong]').forEach(b=>b.onclick=guard(()=>{const row=recentWrong[+b.dataset.homeWrong];return openReader(row.doc.id,null,row.question.number)}));
 on('clear-output-recent',async()=>{if(entries.length){await putMeta('home:outputs-cleared-through',entries[0].at);await show('홈')}});
 on('clear-recent',async()=>{await clearRecent();await show('홈')});
 }else if(name==='다음 시험지 추천'){
   const {mountNextPage}=await import('./next-paper-ui.js');
   if(turn!==revision)return;
   await mountNextPage(app,s,position.nextSubject,openReader,()=>router.back()||root('홈'),
     position.practice,snapshot=>{if(turn===revision)practiceSnapshot=snapshot},()=>turn===revision,()=>openImport(),
     (id,retry,selection)=>{
       if(turn!==revision)return;
       const previous=captureView();
       router.step(previous);
       const round=selection.attempt?{doc:id,attempt:selection.attempt}:null;
       return show('자료실',id,undefined,{round,selection:{...selection,previous},
         recommended:round?(retry?'retake':'new'):undefined});
     });
 }else if(name==='테마별 기출'){
   const {mountTopicPractice}=await import('./topic-practice-ui.js');
   if(turn!==revision)return;
   cleanup=mountTopicPractice(app,s,{initialSubject:position.practice?.subject||librarySnapshot().subject,
     saved:position.practice,remember:snapshot=>{if(turn===revision)practiceSnapshot=snapshot},
     back:()=>router.back()||root('자료실'),openReader});
 }else if(name==='자료실'){
 const open=openReader,refresh=()=>show('자료실');
 const [{mountLibrary,confirmTrash},resources]=prepared,counts=new Map();
 const openBank=async p=>(await import('./bank-ui.js')).showPaper(p,openReader);
 cleanup=mountLibrary(app,s,{open,bankCatalog:()=>root('공식 문제은행'),openTopics:()=>root('테마별 기출'),resources,counts,openBank,edit:(...args)=>editDoc(confirmTrash,...args),refresh,checkpoint:router.step,back:()=>{if(!router.back()){resetLibrary();return refresh()}},bring:openImport,inventory:async sub=>(await import('./holdings.js')).inventory(id=>resources.byPaper.has(id)?openBank(resources.byPaper.get(id)):open(id),sub)});
 // Deep restoration needs the full result height. A new search at the top
 // can show its progress and accept input while the question index resolves.
 if(landing?.y>0)await cleanup.ready;
 else cleanup.ready?.catch(error=>{if(turn===revision)notice(error.message,'error')});
 }else if(name==='설정'){settings(s,prepared)}
 else if(name==='공식 문제은행'){
   const {mountBank}=await import('./bank-ui.js');if(turn!==revision)return;
   cleanup=mountBank(app,s,{openReader,refresh:()=>show(name),back:()=>router.back()||root('홈')});
 }else if(name==='학습 기록'){
   const leave=await prepared[0].mountHistory(app,s,{go:root,enterLibrary,openReader,openRound:(doc,attempt)=>openReader(doc,null,undefined,undefined,attempt),
     collect:(subject,themeIds)=>{collectionSeed={subject,themeIds};return root('실전 모의고사')},
     refresh:()=>section===name&&show(name,undefined,undefined,{},null,{y:window.scrollY}),active:()=>turn===revision},prepared[1]);
   if(turn===revision)cleanup=leave;else leave?.();

 }else if(name==='실전 모의고사'){
   const {mountMock}=await import('./mock-ui.js');if(turn===revision){cleanup=mountMock(app,s,collectionSeed,openReader,landing?.workspace,()=>router.back()||root('홈'));collectionSeed=null}
 }else if(['취약 영역','오늘의 복습','맞춤 문제지'].includes(name)){
   await prepared[0].mountReview(app,s,notebookIndex(s,{resources:prepared[1]}),{enterLibrary,refresh:()=>show(name,undefined,undefined,{practice:practiceSnapshot?.()},null,{y:window.scrollY}),active:()=>turn===revision,openReader,
     restore:position.practice,remember:snapshot=>{practiceSnapshot=snapshot},
     recommend:(nextSubject,focus)=>{
       router.step();
       return show('다음 시험지 추천',undefined,undefined,{nextSubject,practice:{focus}},'forward',{y:0});
     },
     collect:(subject,theme)=>{collectionSeed={subject,theme};return root('실전 모의고사')}},name);
   if(name==='맞춤 문제지'){
     const {listWorksheets}=await import('./worksheet-ui.js');if(turn===revision)listWorksheets(app,s,()=>show(name));
   }
 }else{
   app.ondrop=app.ondragover=null;
   const detail=restoreDetail;restoreDetail=null;
   notebookModule=prepared[0];cleanup=notebookModule.mountNotebook(app,s,{resources:prepared[1],detail,enterLibrary,checkpoint:router.step,back:()=>{if(!router.back())return root('오답노트')},refresh:()=>show('오답노트'),openOriginal:(doc,n,anchor,page)=>openReader(doc,anchor,n,page)});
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
const recentClock=new Intl.DateTimeFormat('sv-SE',{
  timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
});
function firstSteps(){
  const steps=[
    ['file','시험지 찾기','PDF를 가져온 뒤 과목이나 연도로 찾아보세요.'],
    onPad?['marker','펜슬로 풀기','필기 풀이를 열고 검정이나 하늘색 펜으로 선지 번호를 톡 누르세요.']:['print','종이로 풀기','시험지에서 인쇄를 눌러 A4로 출력하세요.'],
    ['review','채점하고 복습하기','틀린 번호와 헷갈린 정답(△)을 표시하면 복습지로 모아 볼 수 있어요.']
  ];
  return '<section class="first-steps"><h2>첫 시험지부터 복습까지</h2><ol>'+steps.map(([symbol,title,text])=>
    '<li>'+icon(symbol)+'<div><strong>'+title+'</strong><p>'+text+'</p></div></li>').join('')+'</ol></section>';
}
function recentMistakes(rows){
  if(!rows.length)return '';
  const grouped=new Map();
  for(const [i,{doc,question}] of rows.entries()){
    if(!grouped.has(doc.id))grouped.set(doc.id,{title:esc(paperDisplayTitle(doc)),items:[]});
    grouped.get(doc.id).items.push({i,n:question.number});
  }
  return '<h2>최근 오답</h2><div class="recent-wrong">'+[...grouped.values()].map(({title,items})=>{
    const label=icon('bookmark',17)+'<span>'+title+'</span>';
    if(items.length===1)return '<button data-home-wrong="'+items[0].i+'">'+label+'<strong>'+items[0].n+'번</strong></button>';
    return '<div class="recent-set"><button class="recent-title" data-home-wrong="'+items[0].i+'" aria-label="'+title+' 최근 오답 '+items[0].n+'번 열기">'+
      label+'</button><div class="row">'+items.map(({i,n})=>
      '<button data-home-wrong="'+i+'" aria-label="'+title+' '+n+'번 열기">'+n+'번</button>').join('')+'</div></div>';
  }).join('')+'</div>';
}
function recentList(docs,entries){
  const byId=new Map(docs.map(d=>[d.id,d]));
  return entries.map(({id,anchor,time})=>{
    const paper=byId.get(anchor)||byId.get(id);
    const viewedAt=new Date(time);
    // Older entries may only have a calendar date.
    const stamp=time.length>10&&Number.isFinite(+viewedAt)?recentClock.format(viewedAt):time.slice(0,10);
    return '<button class="recent-pdf" data-doc="'+esc(id)+'" data-owner="'+esc(paper.id)+'">'+
      icon('file',18)+'<strong>'+esc(paperDisplayTitle(paper))+'</strong><time title="'+esc(stamp)+'">'+esc(stamp)+'</time></button>';
  }).join('');
}
async function runRestore(merge=false){
  // A previous success message must not look like completion of this merge.
  clearNotice();
  const [file]=await pick('.zip');if(!file)return;
  function progress(){
    const panel=modal('<h2>전체 백업 '+(merge?'병합':'복원')+'</h2><p role="status">백업 파일을 확인하고 있습니다.</p>');
    panel.setAttribute('aria-busy','true');
    return panel;
  }
  let panel=progress();
  try{
    const [{resolveMerges},{restore}]=await Promise.all([import('./sync-ui.js'),import('./backup.js')]);
    const restored=await resolveMerges(choices=>{
      // Conflict resolution replaces the section. Cover the resumed write as well.
      if(!panel.isConnected)panel=progress();
      return restore(file,{merge,choices,interactive:choices.size===0,onProgress:(i,n)=>{
        const line=panel.querySelector('[role=status]');
        if(line)line.textContent=onPad&&i===n?'원본 확인 완료 · 풀이 기록을 정리하고 있어요.':'원본 확인 · '+i+' / '+n;
      }});
    });
    if(restored){await show();notice('복원했습니다.')}
  }finally{if(panel.isConnected)$('#modal').close()}
}
async function openImport(files){
  const {importMenu}=await import('./bulk-ui.js');
  return importMenu({refresh:kind=>{resetLibrary('',kind);return show('자료실')},restore:()=>runRestore(),manual:async()=>{
    const files=await pick('application/pdf,.pdf',true);if(!files.length)return;
    const dialog=$('#modal');await new Promise(resolve=>{dialog.addEventListener('close',resolve,{once:true});dialog.close()});return imports(files);
  }},files);
}
function fields(d,s){return '<label>제목<input id="title" value="'+esc(d.title)+'"></label><div class="row"><label>과목<select id="sub">'+options(['미분류',...subjects,'통합'],d.subject)+'</select></label><label>연도<input id="yr" value="'+esc(d.year)+'" size="5"></label><label>시험 종류<input id="et" list="ets" value="'+esc(d.exam)+'"><datalist id="ets">'+options(examSuggestions(s))+'</datalist></label></div><label>유형<select id="type">'+options([...new Set(['기출문제지','정답지','해설지',mixedType,'모의고사','기본서','요약서','추가자료','개인 정리자료','기타',d.type].filter(Boolean))],d.type)+'</select></label><label>문항 수 (1~300)<input id="num" type="number" min="1" max="300" value="'+d.count+'"></label><label>태그<input id="tags" value="'+esc(d.tags)+'"></label>'}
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
function editDoc(confirmTrash,s,d,recommendation){const stat=studyStats(s).get(d.id);modal('<h2>자료 관리</h2>'+(recommendation?'<p>원본 PDF를 대조해 찾은 분류 후보입니다. 저장을 누르기 전에는 기존 자료가 바뀌지 않습니다.</p>':'')+fields({...d,...recommendation},s)+extraFields({...d,...recommendation},s,stat)+action('apply','변경 저장','primary')+action('fav',d.favorite?'즐겨찾기 해제':'즐겨찾기 추가')+action('remove',d.deleted?'복구':'휴지통으로 이동'),{protectEdits:true});const links=$('#doc-links')?linkEditor($('#doc-links'),d,s.documents):null;markModalSaved();async function modify(fn){await change(v=>{
   const current=v.documents.find(x=>x.id===d.id);
   if(!current||recommendation&&classificationStamp(current)!==classificationStamp(d))throw Error('자료가 바뀌었습니다. 다시 검토해 주세요.');
   return fn(current,v);
 });$('#modal').close();await show()}
 on('apply',()=>{const a=values();if(materialKind(d)==='문제지'&&materialKind(a)!=='문제지'&&stat?.attempts&&!confirm('자료 유형을 변경하고 연결된 오답 이력 '+stat.attempts+'회를 보존할까요?'))return;return modify((x,v)=>{const oldLinks=recommendation?materialIndex(v.documents).groups:null;if(v.questions.some(q=>q.doc===x.id&&q.number>a.count))throw Error('기록된 문항 번호보다 문항 수를 줄일 수 없습니다.');changeDocumentSubject(v,x,a.subject);if(x.count!==a.count)x.countLocked=true;
    Object.assign(x,a);x.grade=$('#doc-grade').value.trim();x.round=$('#doc-round').value.trim();x.date=$('#doc-date').value;x.form=$('#doc-form').value.trim();x.agency=$('#doc-agency').value.trim();
    if($('#doc-reviewed').checked)x.reviewReasons=[];
    x.rank=$('#doc-rank').value.trim();x.recruitmentYear=$('#doc-recruit').value.trim();
    if($('#doc-law'))saveSourceReview(x,$('#doc-law').value);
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
 (policySubject(d.subject)?'<label>법령·제도 검토<select id="doc-law"><option value="">표시 없음</option>'+options(lawFlags,d.lawReview)+'</select></label>':'')+
 (kind==='정답지'?'<label>정답 판본<select id="answer-edition"><option value="">미확인</option>'+options(['최종','잠정'],d.answerEdition)+'</select></label><label>출처<select id="answer-authority"><option value="">미확인</option>'+options(['공식','비공식'],d.authority)+'</select></label><label><input id="doc-combined" type="checkbox" '+(d.combined?'checked':'')+'> 통합 정답지</label>'+val('doc-forms','적용 책형 (쉼표로 구분)',d.forms?.join(', '))+'<div class="row">'+subjects.map(sub=>'<label><input type="checkbox" data-cover="'+sub+'" '+(d.answerSubjects?.includes(sub)?'checked':'')+'> '+sub+'</label>').join('')+'</div>':'')+
 '</details>'+(kind==='문제지'?'<details class="box"><summary>정답지·해설지 연결</summary><div id="doc-links"></div></details>':'');
}
function settings(s,[{storageTools},[{syncTools},syncStatus],{projectTools},{mountGuides}]){
 const ts=allThemes(s);
 const version=document.querySelector('meta[name="yu-study-version"]')?.content;
 const groups='<div class="settings-columns"><div class="settings-column" id="settings-study"></div><div class="settings-column" id="settings-data"></div></div>';
 app.innerHTML='<header class="settings-header"><div class="row"><button id="settings-back" hidden>‹ 뒤로</button><h1>설정</h1></div>'+
   '<p class="sub">기기 저장 · '+esc(onPad?'iPad '+yuDevice.version+(yuDevice.build?' ('+yuDevice.build+')':'')+' · 서재 v'+version:version?'v'+version:'개발 버전')+'</p></header>'+
   '<dl class="profile-assets"><div><dt>등록 PDF</dt><dd>'+s.documents.filter(d=>!d.deleted).length+'</dd></div>'+
   '<div><dt>문제지 보관</dt><dd>'+(s.worksheets||[]).length+'</dd></div>'+
   '<div><dt>교재 테마</dt><dd>'+ts.filter(t=>t.enabled).length+'</dd></div></dl>'+groups;
 const study=app.querySelector('#settings-study'),data=app.querySelector('#settings-data');
 study.innerHTML='<section class="settings-group"><h2 id="profile-settings">'+icon('settings',17)+'화면 및 학습</h2>'+
   appearancePicker()+
   '<details class="box" data-settings-panel="target"><summary>목표 시험 D-day</summary>'+targetFields(s.targetExam)+'</details></section>'+
   '<section class="settings-group settings-books"><h2>'+icon('book',17)+'교재 및 테마</h2><div id="study-guides"></div><div class="row">'+action('seed','목차 JSON 가져오기')+action('custom','테마 추가')+'</div>'+
   s.books.map(b=>'<details class="box" data-settings-panel="'+esc('book-'+b.id)+'"><summary>'+esc(b.title===b.subject?b.subject:b.subject+' · '+b.title)+'</summary></details>').join('')+'</section>';
 data.innerHTML='<section class="settings-group settings-backup"><h2>'+icon('layers',17)+'전체 백업 및 복원</h2>'+
   '<div class="setting-line"><span><small>최근 백업</small>'+esc(s.lastBackup?.slice(0,10)||'기록 없음')+'</span>'+action('backup','전체 백업 저장','primary')+'</div>'+
   '<div class="setting-line"><span>현재 자료 교체</span>'+action('restore','백업 복원')+'</div>'+
   '<div class="setting-line"><span>기존 자료와 합치기</span>'+action('merge-restore','백업 병합')+'</div></section>';
 const byBook=new Map();
 for(const theme of ts){
   if(!byBook.has(theme.book))byBook.set(theme.book,[]);
   byBook.get(theme.book).push(theme);
 }
 const guideHost=study.querySelector('#study-guides');
 mountGuides(guideHost,s);
 for(const panel of app.querySelectorAll('[data-settings-panel^="book-"]')){
   const populate=()=>{
     if(panel.childElementCount>1)return;
     const rows=byBook.get(panel.dataset.settingsPanel.slice(5))||[];
     panel.insertAdjacentHTML('beforeend',rows.map(t=>'<p'+bookThemeAttr(t.subject)+'>'+esc(t.path+' / '+(t.number||'')+' '+t.title+(t.page?' · p.'+t.page:''))+'</p>').join(''));
   };
   panel.addEventListener('yu-unfold',populate,{once:true});
   panel.addEventListener('toggle',()=>{if(panel.open)populate()});
 }
 study.querySelector('#appearance').onchange=e=>useAppearance(e.target.value);
 bindTargetFields(app.querySelector('[data-settings-panel="target"]'),async target=>{await change(v=>{v.targetExam=target});await show('설정');const panel=app.querySelector('[data-settings-panel="target"]');if(panel)panel.open=true});
 on('seed',async()=>{const [f]=await pick('.json');if(!f)return;const seed=JSON.parse(await f.text());themes(seed);await change(v=>{const books=[...v.books];for(const b of seed.books){const i=books.findIndex(x=>x.id===b.id);if(i<0)books.push(b);else books[i]=b}const rows=themes({schemaVersion:1,books,guide:true});for(const q of v.questions)if([q.theme,...q.secondary].filter(Boolean).some(id=>!rows.some(t=>t.id===id&&t.enabled&&t.subject===v.documents.find(d=>d.id===q.doc)?.subject)))throw Error('기존 오답 테마 연결을 유지해야 합니다.');v.books=books});await show();notice('목차를 가져왔습니다.')});
 on('custom',()=>{modal('<h2>개인 테마 추가</h2><label>과목<select id="cs">'+options(subjects)+'</select></label><label>테마명<input id="ct"></label>'+action('csave','추가'),{protectEdits:true});on('csave',async()=>{const title=$('#ct').value.trim(),sub=$('#cs').value;if(!title)return;await change(v=>{let b=v.books.find(x=>x.id==='custom-'+sub);if(!b){b={id:'custom-'+sub,title:'개인 목차',subject:sub,themes:[]};v.books.push(b)}b.themes.push({id:uid(),title,number:String(b.themes.length+1)})});$('#modal').close();await show()})});
 on('backup',async()=>{
   const panel=modal('<h2>전체 백업</h2><p role="status">원본 PDF와 학습 기록을 ZIP에 담고 있습니다.</p>');
   panel.setAttribute('aria-busy','true');
   try{const {backup}=await import('./backup.js');const ok=await backup((percent,i,n)=>{
     const line=panel.querySelector('[role=status],p');
     if(line)line.textContent=n?'백업 파일 확인 · '+i+' / '+n:'파일 앱으로 내보내는 중 · '+Math.floor(percent*100)+'%';
   });await show();notice(ok===false?'저장을 취소했어요.':onPad?'백업을 파일 앱에 저장했어요.':'백업 ZIP을 생성했습니다.')}finally{if(panel.isConnected)$('#modal').close()}
 });on('restore',()=>runRestore());on('merge-restore',()=>runRestore(true));
 storageTools(data,s);
 const storage=data.querySelector('[data-settings-panel="storage"]');
 storage.insertAdjacentHTML('beforeend',action('persist','영속 저장 요청'));
 on('persist',async()=>notice(await navigator.storage?.persist?.()?'영속 저장이 허용되었습니다.':'이 환경에서 영속 저장이 허용되지 않았습니다.'));
 if(onPad)$('#persist').hidden=true;
 syncTools(data,()=>runRestore(true),syncStatus);
 projectTools(study,s);
 study.insertAdjacentHTML('beforeend',agencyMarkCredits());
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
guard(async()=>{await show();await readyPad();await sampleLink()})();
window.addEventListener('hashchange',guard(sampleLink));
if(!onPad&&'serviceWorker' in navigator)watchOfflineFiles(navigator.serviceWorker).catch(e=>notice('오프라인 준비 실패 · '+e.message));
