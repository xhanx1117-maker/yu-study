import {onPad} from './ipad-host.js';
import {paperRounds} from './paper-rounds.js';
import {deleteRound} from './round-store.js';
import {confirmRoundRemoval,roundDate,roundPicker} from './round-picker.js';
import {pencilReader} from './paper-pencil.js';
import {priorPrint} from './printed-ui.js';
import {originalKey,editionHint} from './printed-state.js';
import {paperReview} from './review-place.js';
import {answerChanges} from './answer-review-ui.js';
import {quickMarks} from './quick-marks.js';
import {paperEdits} from './mark-details.js';
import {topicResolver} from './guide-catalog.js';
import {addReviewList} from './guide-ui.js';
import {markFeedback} from './motion.js';
import {icon} from './interface.js';
import {canDiscoverCount,expandedScanCount} from './scan-count.js';
import {paperDisplayTitle} from './library-labels.js';
import {gradeSummary,saveGrade,sessionWrongNumbers,uncertainNumbers} from './paper-grading.js';
import {editMark,gradeModeButtons,updateGradeMode,bindGradeHold,paperGradePrompt} from './grade-ui.js';
import {paperOmissions,policyKey} from './analysis-policy.js';
import {printOriginal} from './original-print.js';
import {state,get,change} from './db.js';
import {materialKind,materialIndex,answerLabel} from './materials.js';
import {resourcesFor,fillSummaries} from './resource-store.js';
import {resourceButtons,showResource} from './resource-ui.js';
import {companionButtons,chooseVariant} from './material-ui.js';
import {readPosition,writePosition,viewed} from './reader-memory.js';
import {paperDrafts,mergeDraft} from './grade-drafts.js';
import {studyStates,studyState,studyStats,setStudy} from './exam-catalog.js';
import {stats,themes} from './model.js';
import {regionRecord,protectedRegion,usableRegion} from './region-records.js';
import {paint,detect,textContent} from './pdf.js';
import {readerSession} from './reader-pdf.js';
export {readerSession};
import {$,esc,notice,guard,on,action,options} from './ui.js';
import {download} from './download.js';
function gradingControls(count){
 return '<details id="grading" class="box paper-grading" open><summary>종이 시험지 채점</summary>'+
   '<div class="grade-round"><select id="sessions" aria-label="풀이 회차"></select>'+action('newSession','새 회차')+'</div>'+
   gradeModeButtons()+'<div class="numbers" role="group" aria-label="채점할 문항"></div>'+
   '<div class="grade-editor"><label for="mark-number">문항</label><input id="mark-number" type="number" inputmode="numeric" min="1" max="'+count+'" value="1">'+
   action('edit-mark','문항 기록 편집')+'</div>'+
   '<label class="paper-duration">풀이 시간 <input id="paper-minutes" type="text" inputmode="numeric" maxlength="3" autocomplete="off" placeholder="선택">분</label>'+
   '<div class="grade-save">'+action('partial-grade','표시만 저장')+action('finish-grade','전체 채점 완료','primary')+'</div><div class="grade-status"><p id="paper-score" class="sub" role="status"></p><button id="cancel-marks" hidden>변경 취소</button></div>'+
   '<button id="jump-paper">'+icon('file',16)+'<span>시험지로 돌아가기</span></button><div id="wrong-explanations"></div><div id="next-after-grade"></div></details>';
}
// Older archives can keep validated rectangles only on the question.
function savedRegions(doc,archive){
 const map={...doc.detected};
 for(const q of archive.questions){
   if(q.doc!==doc.id)continue;
   const crop=regionRecord(doc,q);
   if(crop.regions?.length || crop.reviewed===true)map[q.number]={regions:crop.regions,text:crop.text||'',reviewed:protectedRegion(crop),regionVersion:crop.regionVersion};
 }
 return map;
}
export async function reader(id,alive,questionNumber,s,openDoc,context={}){
 s??=await state();const d=s.documents.find(x=>x.id===id);if(!d||!alive())return;
 const isPaper=materialKind(d)==='문제지',index=materialIndex(s.documents),group=index.groupFor(d.id,context.anchor);
 const [resources,blob,position,automatic]=await Promise.all([resourcesFor(s),get('files',d.hash),readPosition(d),
   isPaper&&d.externalRegions?get('meta','auto-regions:'+d.id+':'+d.hash):null]);
 if(!alive())return;
 // Only this paper's answer coverage is displayed in the reader.
 const counts=new Map();
 const owner=group?.paper||d,official=resources.paperFor(owner);
 if(official){await fillSummaries([official],counts,alive);if(!owner.officialPaperId&&alive())await change(v=>{
   const doc=v.documents.find(a=>a.id===owner.id);
   if(doc&&!doc.deleted&&doc.hash===owner.hash&&doc.year===owner.year&&doc.exam===owner.exam&&doc.subject===owner.subject&&doc.form===owner.form&&!doc.officialPaperId)doc.officialPaperId=official.id;
 });}
 if(!alive())return;if(!blob)throw Error('이 기기에서 원본 PDF를 찾을 수 없습니다.');
 const requested=context.round?.doc===id?context.round.attempt:undefined;
 // Pin the current round without applying a historical round's scroll reset.
 const historical=requested&&!context.selection;
 if(requested&&!s.sessions.some(a=>a.doc===id&&a.id===requested&&a.kind!=='worksheet'))throw Error('선택한 풀이 회차를 찾을 수 없습니다.');
 const files=context.files||readerSession();
 const linked=Boolean(context.files&&(group?.answers?.length||group?.solutions?.length));
 const {pdf,close}=await files.open(blob,context.signal,linked);if(!alive()){await close();return}
 const baseDoc=x=>automatic?{...x,detected:{...automatic,...x.detected}}:x;
 const focus=isPaper&&!context.resume&&(s.questions.find(q=>q.doc===id && q.number===questionNumber&&q.regions.length) || baseDoc(d).detected?.[questionNumber]);
 let page=Math.min(context.page||focus?.regions?.[0]?.page||position.page||1,pdf.numPages),regionN=questionNumber||1,edit=false,busy=false,session=requested||d.session,detected=isPaper?savedRegions(baseDoc(d),s):{},sharedRange=null,selected=new Set(),rev=0;
 // Paint off-screen first. Swap the heading and its PDF in the same frame.
 const tablet=matchMedia('(min-width:760px)');
 if(!context.resume&&(historical||focus||questionNumber))files.wide=false;
 let pencil;
 const renderWidth=()=>pencil?.zoom>1.08?Math.min(2250,Math.ceil(1100*pencil.zoom)):files.wide&&tablet.matches?Math.min(1660,Math.max(1100,Math.ceil((innerWidth-32)*devicePixelRatio))):1100;
 const displayPage=(n,canvas,signal)=>paint(pdf,n,canvas,renderWidth(),null,signal,'display',4000000);
 const firstPage=document.createElement('canvas');
 try{await displayPage(page,firstPage,context.signal)}
 catch(error){firstPage.width=firstPage.height=1;await close();throw error}
 if(!alive()){firstPage.width=firstPage.height=1;await close();return}
 const app=$('#app');app.innerHTML='<header class="reader-header"><div class="reader-title">'+action('view-back',icon('back',18)+'뒤로')+'<h1>'+esc(paperDisplayTitle(d))+'</h1><div class="reader-tools">'+action('reader-wide','')+(isPaper?action('print-original',icon('print',18)+'인쇄')+'<button id="jump-grade" aria-controls="grading">'+icon('review',18)+'채점</button>':'')+'</div></div><div class="row workspace-tabs reader-actions" role="group" aria-label="시험지 자료">'+companionButtons(group,id,true,{answers:!!official,solutions:!!resources.notesFor(owner).size})+resourceButtons(owner,resources,counts)+'</div></header><div class="workspace"><div><div class="reader-toolbar"><div class="reader-pages" role="group" aria-label="페이지 이동">'+action('prev','이전')+'<label class="visually-hidden" for="pg">페이지</label><input id="pg" type="number" inputmode="numeric" min="1" max="'+pdf.numPages+'" value="'+page+'"><span class="reader-page-total" aria-label="전체 '+pdf.numPages+'페이지">/ '+pdf.numPages+'</span>'+action('next','다음')+'</div>'+(isPaper?'<div class="ink-launch">'+action('pencil-toggle',icon('marker',18)+'필기 풀이')+'</div>':'')+action('original','원본 저장')+'</div><div class="sheet"><div class="paper"><canvas></canvas></div></div></div><div>'+gradingControls(d.count)+'<details class="box region-tools"><summary>문항 영역 검수</summary><label>문항 번호 <input id="rn" type="number" min="1" max="'+d.count+'" value="1"></label>'+action('auto','자동 인식')+action('drag','영역 그리기')+'<details class="shared-edit"><summary>공통 지문 지정</summary><label>시작 문항<input id="shared-first" type="number" min="1" max="'+d.count+'" value="'+regionN+'"></label><label>끝 문항<input id="shared-last" type="number" min="1" max="'+d.count+'" value="'+Math.min(d.count,regionN+1)+'"></label>'+action('shared-drag','이 문항들의 공통 지문 그리기')+'</details>'+action('whole','현재 페이지 추가')+action('undoReg','마지막 영역 제거')+action('resetReg','영역 초기화')+'<p class="sub" id="reginfo"></p></details></div></div>';
 app.querySelector('.paper canvas').replaceWith(firstPage);files.clearFrame();
 let describeStudy;
 const sheet=app.querySelector('.sheet');let saveTimer,baseline=new Set(),restoreScroll=true,positionDirty=false;
 // readPosition also returns a fallback for first visits. That fallback is
 // not stored yet, even if page, scroll and zoom match exactly.
 let savedPosition=position.id===d.id&&position.hash===d.hash?position:null;
 function persist(){
   clearTimeout(saveTimer);if(!positionDirty)return;positionDirty=false;
   const inkZoom=pencil?.zoom||1;
   const value={page:painted||page,zoom:1,inkZoom,x:sheet.scrollLeft/inkZoom,y:sheet.scrollTop/inkZoom,windowY:window.scrollY,
     ...(sheet.scrollTop||inkZoom>1?{pageWidth:sheet.clientWidth}:{})};
   if(savedPosition&&Object.keys(value).every(k=>value[k]===(savedPosition[k]??(k==='zoom'?1:0))))return;
   const prior=savedPosition;savedPosition=value;
   return writePosition(d,value).catch(error=>{
     if(savedPosition===value){savedPosition=prior;positionDirty=true}
     throw error;
   });
 }
 function moved(){positionDirty=true;clearTimeout(saveTimer);saveTimer=setTimeout(()=>guard(persist)(),350)}
 async function switchTo(next,anchor,n,targetPage){
   const ownerId=anchor||group?.paper?.id||context.anchor;
   if(Number.isSafeInteger(targetPage)&&targetPage>0){
     if(next===id)return go(targetPage);
     if(context.openNext)return context.openNext(next,ownerId,undefined,targetPage);
   }
   if(next!==id)return n&&context.openNext?context.openNext(next,ownerId,n):openDoc(next,ownerId);
   if(!isPaper||!Number.isInteger(n)||n<1||n>d.count)return;
   showMark=true;regionN=n;$('#rn').value=n;$('#mark-number').value=n;
   const found=detected[n]?.regions?.[0];
   if(found)await go(found.page);
   if(!alive())return;
   overlay();
   (sheet.querySelector('.rect')||sheet).scrollIntoView({block:'center'});
   if(!found)notice(n+'번의 원본 페이지 위치는 아직 확인되지 않았습니다.');
 }
 // Invalidate on intent, before a slow save can update the session id.
 let reading=0;
 function readingRequest(){
   const request=++reading,round=session;
   return ()=>request===reading&&session===round&&alive()&&!lifetime.signal.aborted;
 }
 function resource(doc,mode,n=0){
   return showResource(doc,mode,switchTo,n,isPaper?session:undefined,readingRequest());
 }
 app.querySelector('.workspace-tabs').onclick=guard(e=>{
   const b=e.target.closest('button');if(b?.dataset.resource)return resource(owner,b.dataset.resource);
   if(b?.dataset.variants)return chooseVariant(group[b.dataset.variants],switchTo);
   if(b?.dataset.openMaterial)return switchTo(b.dataset.openMaterial);
 });
 on('view-back',e=>{reading++;return context.back?.(e)});
 if(isPaper){
   function jump(target,control){
     control.focus({preventScroll:true});
     const instant=matchMedia('(prefers-reduced-motion: reduce)').matches;
     target.scrollIntoView({block:'start',behavior:instant?'instant':'smooth'});
   }
   on('jump-grade',()=>{
     const grading=app.querySelector('#grading');
     grading.open=true;
     jump(grading,grading.querySelector('summary'));
   });
   on('jump-paper',async()=>{
     const target=markedPage();
     if(target&&target!==painted)await go(target);
     if(!alive())return;
     const region=target&&paper.querySelector('.rect');
     if(region)region.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
     else jump(app.querySelector('.reader-header'),$('#jump-grade'));
   });
   on('print-original',async()=>{
     const options={edition:editionHint(s.documents,[d])};
     if(!await pencil?.print(blob,options)&&alive())return printOriginal(d,blob,lifetime.signal,undefined,session,options);
   });
 }
 const lifetime=new AbortController();
 window.addEventListener('yu-dialog-open',()=>{reading++},{signal:lifetime.signal});
 if(isPaper)$('#pencil-toggle').addEventListener('click',()=>{reading++},{signal:lifetime.signal});
 if(isPaper)priorPrint($('#print-original'),originalKey(d),'',lifetime.signal);
 const workspace=app.querySelector('.workspace'),wideButton=$('#reader-wide',app);
 const column=workspace.lastElementChild;
 column.id='reader-panel';
 wideButton.setAttribute('aria-controls',column.id);
 function layout(){
   const wide=Boolean(files.wide&&tablet.matches);
   workspace.classList.toggle('paper-only',wide);
   wideButton.setAttribute('aria-expanded',String(!wide));
   wideButton.innerHTML=wide?icon('panel',17)+(isPaper?'채점 보기':'자료 정보'):icon('expand',17)+'넓게 보기';
 }
 layout();
 // A page's text scales with its displayed width. Preserve the top reading
 // line on tablet rotation and split-view resizes, including when WebKit
 // clamps scrollTop before dispatching the resize notification.
 let pageWidth=0,offset=0,leftOffset=0;
 function readOffset(){
   if(pageWidth&&pageWidth===sheet.clientWidth){
     offset=Math.max(0,sheet.scrollTop)/pageWidth;
     leftOffset=Math.max(0,sheet.scrollLeft)/pageWidth;
   }
 }
 function fitWidth(){
   const width=sheet.clientWidth;
   if(!width||width===pageWidth||!alive())return;
   pageWidth=width;
   sheet.scrollTop=offset*width;
   if(pencil?.zoom>1)sheet.scrollLeft=leftOffset*width;
   readOffset();moved();
 }
 tablet.addEventListener('change',layout,{signal:lifetime.signal});
 on('reader-wide',async()=>{
   if(!tablet.matches)return;
   if(edit)drawing(false);
   readOffset();files.wide=!files.wide;layout();fitWidth();
   if(files.wide&&renderWidth()>paper.querySelector('canvas').width+60)await draw(true);
 });

 if(!isPaper)column.innerHTML='<p class="box">'+esc(materialKind(d)==='정답지'?answerLabel(d):d.type)+'</p>'+(questionNumber?'<p>'+questionNumber+'번 · 페이지를 직접 선택하거나 문항 번호를 찾으세요.</p><button id="find-number">'+questionNumber+'번 위치 찾기</button><div id="number-hits" role="status"></div>':'');
 else{
   const tools=document.createElement('details');tools.className='box';tools.innerHTML='<summary>시험지 풀이·복습 상태</summary><label>상태<select id="reader-study">'+options(studyStates)+'</select></label><p class="sub" id="reader-stat"></p>';
   column.querySelector('.region-tools').before(tools);
   describeStudy=v=>{
     const doc=v.documents.find(x=>x.id===id),counts=studyStats(v).get(id);
     if(!doc)return;
     $('#reader-study').value=studyState(doc,counts);
     $('#reader-stat').textContent='풀이 '+(counts?.solved.size||0)+'회 · 마지막 풀이 '+(counts?.lastSolved?.slice(0,10)||'없음')+' · 마지막 복습 '+([doc.lastReview||'',counts?.lastReview||''].sort().at(-1)?.slice(0,10)||'없음')+' · 고유 오답 '+(counts?.wrong.size||0)+' · 누적 '+(counts?.attempts||0)}
   on('reader-study',async e=>{const status=e.target.value;await saveDoc((doc,v)=>setStudy(v,doc,status));const v=await state();if(alive())describeStudy(v)},'change');
   if(group?.status?.answers?.needsReview){const hint=document.createElement('small');hint.textContent='정답지 연결 검토 · 자료 관리에서 정답지를 지정할 수 있습니다.';tools.append(hint)}
 }
 async function saveDoc(fn){await change(v=>{fn(v.documents.find(x=>x.id===id),v)})}
 let shownAttempt,recommendationKey,summary,mode='wrong',flagBaseline=new Set(),uncertain=new Set();
 let annotations={},duration,drawDetails,showChanges;
 function rememberPaper(){
   reading++;
   const extra={};
   if(duration!==(shownAttempt?.grading?.minutes??null))extra.duration=duration;
   if(Object.keys(annotations).length)extra.details=annotations;
   paperDrafts.remember(d,shownAttempt,selected,baseline,uncertain,flagBaseline,undefined,extra);
 }
 function refreshGrades(){
   updateGradeMode(column,mode,selected.size,uncertain.size);
   const dirty=!!paperDrafts.read(d,shownAttempt),tag=uncertain.size?' · △ 정답 '+uncertain.size:'';
   const partial=$('#partial-grade'),finish=$('#finish-grade'),score=$('#paper-score');
   const completed=summary?.total===d.count&&!dirty;
   finish.parentElement.hidden=completed;
   finish.disabled=completed;
   $('#cancel-marks').hidden=!dirty;
   finish.textContent=summary?'수정한 채점 저장':'전체 채점 완료';
   partial.hidden=Boolean(shownAttempt?.grading?.confirmed);
   partial.disabled=!dirty;
   score.classList.toggle('completed',completed);
   if(completed){
     const blanks=paperOmissions(shownAttempt.grading,d.count)?.size;
     score.innerHTML='<span>'+icon('check',16)+'채점 완료</span><strong>'+summary.score+'점</strong>'+
       '<small>'+summary.total+'문항 · 정답 '+summary.correct+' · 오답 '+summary.wrong+
       (blanks?' (미응답 '+blanks+' 포함)':'')+tag+(duration?' · '+duration+'분':'')+'</small>';
   }else{
     score.textContent=dirty?(partial.hidden?'저장 전 · 이번 회차만 수정해요.':'저장 전 · 전체 채점은 점수까지 기록해요.'):
       summary?'기존 '+summary.total+'문항 기록은 유지돼요. 전체 '+d.count+'문항을 확인한 뒤 채점을 저장해 주세요.':
       (selected.size||uncertain.size||Object.keys(shownAttempt?.grading?.details||{}).length?'부분 풀이'+tag+' · ':'')+'오답과 △만 표시하세요. 나머지는 정답으로 채점해요.';
   }
   $('#wrong-explanations').hidden=dirty;$('#next-after-grade').hidden=dirty;
   showChanges?.(completed);
   pencil?.updateControls();
 }
 function paintNumber(b){
   const n=Number(b.dataset.n),wrong=selected.has(n),flag=uncertain.has(n);
   const history=b.dataset.history,mark=wrong?'오답':flag?'헷갈린 정답':'표시 없음';
   b.classList.toggle('selected',wrong);
   b.classList.toggle('uncertain',flag);
   b.setAttribute('aria-pressed',wrong||flag);
   b.setAttribute('aria-label',n+'번 · '+mark+(history?' · '+history:''));
   $('small',b).textContent=[wrong?'×':flag?'△':'',history].filter(Boolean).join(' ');
 }
 async function panel(v){
   v??=await state();if(!alive())return;
   const list=paperRounds(v,id);
   describeStudy(v);
   $('#sessions').innerHTML=list.map((a,i)=>'<option value="'+esc(a.id)+'" '+(a.id===session?'selected':'')+'>'+ (i+1)+'회 · '+esc(roundDate(a.date))+'</option>').join('');
   updateRounds(list);
   if(shownAttempt?.id!==session)mode='wrong';
   $('#sessions').title=$('#sessions').selectedOptions[0]?.textContent||'';
   shownAttempt=list.find(a=>a.id===session);summary=gradeSummary(shownAttempt);
   baseline=sessionWrongNumbers(shownAttempt,v.events);flagBaseline=uncertainNumbers(shownAttempt);
   const draft=paperDrafts.read(d,shownAttempt);
   selected=mergeDraft(baseline,draft);uncertain=mergeDraft(flagBaseline,draft?.flags);
   for(const n of selected)uncertain.delete(n);
   annotations={...draft?.details};
   duration=draft?.duration!==undefined?draft.duration:shownAttempt?.grading?.minutes??null;
   $('#paper-minutes').value=duration||'';
   drawDetails?.();
   const current=shownAttempt;
   await resultPanel(v);
   if(!alive()||current!==shownAttempt)return;
   const counts=stats(v),byNumber=new Map(v.questions.filter(q=>q.doc===id).map(q=>[q.number,q]));
   $('.numbers').innerHTML=Array.from({length:d.count},(_,i)=>{
     const n=i+1,count=counts.get(id+'#'+n)||0;
     const history=[count?count+'회':'',byNumber.get(n)?.status==='숙지 완료'?'✔':''].filter(Boolean).join(' ');
     return '<button data-n="'+n+'" data-history="'+history+'" title="길게 눌러 채점 기록 편집">'+String(n).padStart(2,'0')+'<small></small></button>';
   }).join('');
   for(const b of column.querySelectorAll('[data-n]'))paintNumber(b);
   refreshGrades();
   await pencil?.round(shownAttempt);
 }
 // Changing the analysis policy must not reload the live ink board or its answers.
 async function resultPanel(v){
   const key=policyKey(session),policy=v.studyModes?.find(m=>m.id===key);
   const stamp=session+'|'+(shownAttempt?.grading?.revision||'')+'|'+(policy?.revision||'');
   if(recommendationKey!==stamp){
     recommendationKey=stamp;
     showChanges?.(false);
     const attempt=shownAttempt;
     showChanges=summary&&summary.total===d.count?answerChanges($('.grade-status',column),
       {archive:v,doc:d,attempt},n=>{
         if(alive()&&session===attempt.id&&!paperDrafts.read(d,attempt))
           return resource(d,'notes',n);
       },()=>{if(alive()&&session===attempt.id&&!paperDrafts.read(d,attempt)){recommendationKey='';return panel()}}):null;
     const links=$('#wrong-explanations');
     links.replaceChildren();
     const score=$('.grade-status',column);
     if(summary?.total===d.count)$('.numbers',column).after(score,links);
     else{
       $('.grade-save',column).after(score);
       $('#jump-paper',column).after(links);
     }
     function explain(title,numbers,attribute){
       if(!numbers.length)return;
       const row=document.createElement('div');row.className='row';
       const label=document.createElement('span');label.className='sub';label.textContent=title;row.append(label);
       for(const n of numbers){
         const button=document.createElement('button');button.dataset[attribute]=n;button.textContent=n+'번';
         button.setAttribute('aria-label',n+'번 '+title+' 열기');row.append(button);
       }
       links.append(row);
     }
     if(summary){
       if(shownAttempt.grading.wrong.length||flagBaseline.size){
         const review=document.createElement('button');
         review.dataset.readerReview='';
         review.textContent='오답·△ 해설 모아보기';
         const {sheet,attempt:saved}=paperReview(d,shownAttempt);
         const {refs}=sheet;
         review.onclick=guard(async()=>{
           const current=readingRequest();
           const {reviewSheet}=await import('./practice-review-ui.js');
           if(!review.isConnected||!current()||links.hidden)return;
           return reviewSheet(v,sheet,saved);
         });
         const guide=topicResolver(v,resources,themes({schemaVersion:1,books:v.books}));
         const group=document.createElement('div');group.className='grade-review-actions';
         group.append(review);
         addReviewList(group,v,[...saved.wrong,...saved.uncertain].map(n=>guide(d,n)),{attempt:saved,sheet:{refs}});
         links.append(group);
       }
       explain('오답 확인',shownAttempt.grading.wrong,'wrongExplanation');
       explain('△ 다시 보기',[...flagBaseline],'uncertainExplanation');
     }
     if(shownAttempt?.grading){
       const {roundAnalysis,paceBreakdown}=await import('./analysis-controls.js');
       if(!alive()||recommendationKey!==stamp)return;
       const active=()=>alive()&&attempt.id===session&&recommendationKey===stamp&&!links.hidden;
       const analysis=roundAnalysis({id:key,policy,settings:true,run:gradeAction,active,
         refresh:async()=>{
           const fresh=await state();
           if(!active())return;
           await resultPanel(fresh);
           if(alive()&&attempt.id===session&&!links.hidden)showChanges?.(summary?.total===d.count);
         }});
       links.insertBefore(analysis,links.querySelector('.row'));
       links.insertAdjacentHTML('beforeend',paceBreakdown(attempt.grading.pace,
         {result:summary?.total===d.count?attempt.grading:undefined}));
       for(const b of links.querySelectorAll('[data-pace-read]'))b.onclick=guard(()=>{
         if(active()&&b.isConnected&&!paperDrafts.read(d,attempt))return resource(d,'notes',+b.dataset.paceRead);
       });
     }
     const host=$('#next-after-grade');host.replaceChildren();
     if(summary){
       host.innerHTML='<details><summary>다음 시험지 추천</summary><div></div></details>';
       const disclosure=host.firstElementChild,slot=disclosure.lastElementChild;
       const suggest=async()=>{
         if(!disclosure.open||slot.hasChildNodes()||!slot.isConnected)return;
         slot.innerHTML='<p class="sub" role="status">추천할 시험지를 찾는 중…</p>';
         try{
           const {mountNext}=await import('./next-paper-ui.js');
           if(slot.isConnected&&alive())await mountNext(slot,v,d,id=>context.openNext?context.openNext(id):openDoc(id));
         }catch(error){if(slot.isConnected)slot.textContent=error.message}
       };
       disclosure.addEventListener('yu-unfold',suggest);
       disclosure.addEventListener('toggle',suggest);
     }
   }
 }
 let showMark=Boolean(questionNumber);
 const regionTools=column.querySelector('.region-tools');
 regionTools?.addEventListener('toggle',overlay);
 function markedPage(){
   const row=detected[regionN];
   if(!showMark||!row?.reviewed)return;
   return row.regions?.find(r=>usableRegion(r)&&!r.shared&&r.page<=pdf.numPages)?.page;
 }
 function overlay(){
   if(!alive()||!isPaper)return;
   const target=markedPage(),jump=$('#jump-paper');
   jump.toggleAttribute('data-other-page',Boolean(target&&target!==painted));
   $('span',jump).textContent=target?regionN+'번 원문 보기 · '+target+'쪽':'시험지로 돌아가기';
   const rs=detected[regionN]?.regions||[];
   paper.querySelectorAll('.rect').forEach(x=>x.remove());
   if(showMark||regionTools.open)for(const r of rs){
     if(r.page!==painted)continue;
     const el=document.createElement('i');el.className='rect';
     Object.assign(el.style,{left:r.x*100+'%',top:r.y*100+'%',width:r.w*100+'%',height:r.h*100+'%'});
     paper.append(el);
   }
   $('#reginfo').textContent=regionN+'번 · 영역 '+rs.length+'개 · '+(detected[regionN]?.reviewed?'수동 지정':'검수 필요');
 }
 // Retain one adjacent screen canvas at most, never a crop, print canvas or PDF.
 // Discard it before rendering a third page and when the tab goes into the background.
 let rendering,painted=page,previousPage;
 function dropPrevious(){
   if(!previousPage)return;
   previousPage.canvas.width=previousPage.canvas.height=1;previousPage=null;
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)dropPrevious()},{signal:lifetime.signal});
 async function draw(refine=false){
   const token=++rev,drawPage=page;
   rendering?.abort();
   if(drawPage!==painted||refine){
     let cv;
     if(previousPage?.number===drawPage&&previousPage.canvas.width+60>=renderWidth()){
       cv=previousPage.canvas;previousPage=null;
     }else{
       dropPrevious();
       cv=document.createElement('canvas');
       const controller=rendering=new AbortController();
       try{await displayPage(drawPage,cv,controller.signal)}
       catch(error){cv.width=cv.height=1;if(controller.signal.aborted||!alive())return;page=painted||1;$('#pg').value=page;throw error}
       if(!alive()||token!==rev){cv.width=cv.height=1;return}
     }
     const old=paper.querySelector('canvas');old.replaceWith(cv);
     if(painted&&Math.abs(drawPage-painted)===1&&old.width*old.height<=2000000&&!document.hidden)
       previousPage={canvas:old,number:painted};
     else old.width=old.height=1;
     painted=drawPage;
     pencil?.showPage();
   }
   $('#pg').value=drawPage;
   $('#prev').disabled=drawPage<=1;$('#next').disabled=drawPage>=pdf.numPages;overlay();
   if(restoreScroll){
     restoreScroll=false;
     const same=!context.page&&!focus&&(!historical||context.resume);
     const previousScale=[1.5,2].includes(position.zoom)?position.zoom:1;
     const ratio=position.pageWidth>0?sheet.clientWidth/position.pageWidth:1/previousScale;
     if(same&&Number.isFinite(position.inkZoom))pencil?.restoreZoom(position.inkZoom);
     const scale=same?ratio*(pencil?.zoom||1):0;
     sheet.scrollTo((position.x||0)*scale,(position.y||0)*scale);
     window.scrollTo(0,same?position.windowY||0:0);
     if(historical&&!context.resume&&gradingPanel&&matchMedia('(max-width:759px)').matches)gradingPanel.scrollIntoView({block:'start'});
   }
   moved();
 }
 async function go(n){offset=leftOffset=0;pencil?.stopMotion();sheet.scrollTo(0,0);page=Math.min(pdf.numPages,Math.max(1,Math.trunc(Number(n))||1));await draw()}
 async function updateRegions(fn){await saveDoc((x,v)=>{const map=savedRegions(x,v),row=map[regionN]||automatic?.[regionN]&&structuredClone(automatic[regionN])||{regions:[]};fn(row.regions);map[regionN]={...row,reviewed:true,text:'',regions:row.regions};x.detected=map;const q=v.questions.find(q=>q.doc===id&&q.number===regionN);if(q)Object.assign(q,map[regionN]);detected={...automatic,...map}});overlay()}
 async function scan(){
   if(busy)return;
   busy=true;notice('문항 위치를 분석하고 있습니다.');
   try{
     const expand=!official&&canDiscoverCount(d,s.documents);
     const map=await detect(pdf,expand?Math.max(300,d.count):d.count,{signal:lifetime.signal});
     let nextCount=0,recognized=0;
     await saveDoc((x,v)=>{
       if(!x||x.deleted||x.hash!==d.hash)return;
       if(expand&&canDiscoverCount(x,v.documents)){
         nextCount=expandedScanCount(x,map,pdf.numPages,v.questions);
         if(nextCount){x.count=nextCount;x.countKnown=true}
       }
       const rows=savedRegions(x,v);
       for(const [key,row] of Object.entries(map)){
         if(Number(key)>x.count)continue;
         recognized++;
         if(protectedRegion(rows[key]))continue;
         rows[key]=row;
         const q=v.questions.find(q=>q.doc===id&&q.number===Number(key));
         if(q)Object.assign(q,row);
       }
       x.detected=rows;x.scanned=true;
       if(x.analysisState)x.analysisState=recognized?'done':'manual';
       detected={...automatic,...rows};
     });
     if(!alive())return;
     if(nextCount){
       d.count=nextCount;d.countKnown=true;
       for(const input of app.querySelectorAll('#rn,#mark-number,#shared-first,#shared-last'))input.max=nextCount;
       await panel();
     }
     pencil?.refreshPositions();overlay();notice(recognized+'개 문항을 인식했습니다. 영역을 확인하세요.');
   }finally{busy=false}
 }
 function focusMark(n){
   showMark=true;$('#mark-number').value=n;regionN=n;$('#rn').value=n;overlay();
 }
 function editNumber(n){
   if(!Number.isInteger(n)||n<1||n>d.count)throw Error('문항 번호를 확인하세요.');
   const current={...shownAttempt?.grading?.details?.[n],...annotations[n]};
   const previouslyGraded=summary&&n<=summary.total;
   const state=selected.has(n)?'오답':uncertain.has(n)||baseline.has(n)||previouslyGraded?'정답':current?.state||'미채점';
   editMark(n,{reason:'',choice:0,note:'',...current,state,uncertain:uncertain.has(n)},value=>gradeAction(async()=>{
     const complete=summary?.total===d.count,graded=value.state==='정답'||value.state==='오답';
     if(complete&&!graded){
       if(!confirm(n+'번을 '+value.state+' 상태로 바꾸면 다시 채점을 완료할 때까지 이번 회차의 점수가 표시되지 않아요. 저장할까요?'))return false;
     }else if(complete&&baseline.has(n)!==(value.state==='오답')){
       const correct=summary.correct+(value.state==='정답'?1:-1);
       if(!confirm(n+'번을 '+value.state+'으로 바꾸면 이번 회차가 '+summary.score+'점에서 '+Math.round(correct*1000/d.count)/10+'점으로 바뀌어요. 저장할까요?'))return false;
     }
     await saveMarks(complete&&graded,n,value);
     if(alive()&&paperDrafts.read(d,shownAttempt))notice(n+'번을 저장했어요. 다른 표시는 아직 저장 전이에요.');
   }),d.subject);
 }
 if(isPaper){
   const grid=$('.numbers');
   $('#paper-minutes').oninput=e=>{
     const input=e.target;
     input.value=input.value.normalize('NFKC').replace(/[^0-9]/g,'').replace(/^0+/,'').slice(0,3);
     duration=Number(input.value)||null;
     if(!pencil?.active)rememberPaper();refreshGrades();
   };
   const guide=topicResolver(s,resources,themes({schemaVersion:1,books:s.books}));
   drawDetails=quickMarks($('.paper-duration',column),{
     marked:()=>({wrong:selected,doubts:uncertain}),
     describe:n=>({label:n+'번',subject:d.subject,count:d.practicePaper||d.generatedItem?.drill?4:5,topic:guide(d,n)[0]}),
     get:n=>annotations[n]||shownAttempt?.grading?.details?.[n],
     set:(n,v)=>{
       const prior=shownAttempt?.grading?.details?.[n];
       if(v.reason===(prior?.reason||'')&&v.choice===(prior?.choice||0))delete annotations[n];
       else annotations[n]=v;
       rememberPaper();refreshGrades();
     }
   });
   for(const b of column.querySelectorAll('[data-grade-mode]'))b.onclick=()=>{
     mode=b.dataset.gradeMode;
     updateGradeMode(column,mode,selected.size,uncertain.size);
   };
   grid.onclick=e=>{
     const b=e.target.closest('[data-n]');if(!b)return;
     const n=Number(b.dataset.n),flag=mode==='uncertain';
     const marks=flag?uncertain:selected;
     (flag?selected:uncertain).delete(n);
     if(marks.has(n))marks.delete(n);else marks.add(n);
     if(!marks.has(n))delete annotations[n];
     if(selected.has(n)&&annotations[n]?.reason==='추측 정답')annotations[n]={...annotations[n],reason:''};
     rememberPaper();drawDetails(n);
     paintNumber(b);markFeedback(b);refreshGrades();focusMark(n);
   };
   bindGradeHold(grid,guard(n=>{focusMark(n);editNumber(n)}),lifetime.signal);
 }
 const gradingPanel=$('#finish-grade')?.closest('details');
 async function gradeAction(run){
   if(gradingPanel.inert)return;
   reading++;
   gradingPanel.inert=true;
   try{return await run()}finally{gradingPanel.inert=false}
 }
 async function saveMarks(finish=false,number,value){
   const target=session,source=shownAttempt,draft=number==null?paperDrafts.read(d,source):null,revision=source?.grading?.revision||'';
   let saved;
   const edits=number==null?paperEdits(draft?.details,source?.grading?.details,selected,uncertain):{[number]:value};
   await saveDoc((x,v)=>{
     const attempt=v.sessions.find(a=>a.id===target),current=sessionWrongNumbers(attempt,v.events);
     const flags=mergeDraft(uncertainNumbers(attempt),draft?.flags);
     saved=saveGrade(v,x,target,mergeDraft(current,draft),{finish,edits,expected:revision,uncertain:flags,minutes:draft?.duration});
     for(const q of v.questions.filter(q=>q.doc===id)){const crop=regionRecord(baseDoc(x),q);if(crop!==q)Object.assign(q,crop)}
   });
   paperDrafts.forget(d,source,number,saved?.revision);if(alive())await panel();
 }
 on('wrong-explanations',e=>{
   const button=e.target.closest('[data-wrong-explanation],[data-uncertain-explanation]');
   if(button)return resource(owner,'notes',Number(button.dataset.wrongExplanation||button.dataset.uncertainExplanation));
 });
 on('cancel-marks',()=>gradeAction(async()=>{
   if(!paperDrafts.read(d,shownAttempt)||!confirm('이번 회차에서 저장하지 않은 표시만 취소할까요?'))return;
   paperDrafts.forget(d,shownAttempt);await panel();
   if(alive())notice('저장 전 변경을 취소했어요.');
 }));
 on('partial-grade',()=>gradeAction(async()=>{
   if(shownAttempt?.grading?.confirmed||!paperDrafts.read(d,shownAttempt))return;
   await saveMarks();
   if(alive())notice('표시를 저장했어요. 남은 문항은 나중에 채점할 수 있어요.');
 }));
 on('finish-grade',()=>gradeAction(async()=>{
   if(pencil?.active)return pencil.finish();
   const editing=summary?.total===d.count;
   if(editing&&!paperDrafts.read(d,shownAttempt))return;
   if(!confirm(paperGradePrompt(d.count,selected.size,uncertain.size,pencil?.saved,editing)))return;
   await saveMarks(true);if(!alive())return;notice('이번 회차 채점을 완료했습니다.');
 }));
 on('edit-mark',()=>editNumber(Number($('#mark-number').value)));
 const updateRounds=isPaper&&roundPicker($('#sessions'),(target,label,index)=>gradeAction(async()=>{
   let result;
   try{
     await pencil?.flush();
     if(!alive())return;
     result=await deleteRound(d,target,session,{index,signal:lifetime.signal,
       confirm:last=>alive()&&confirmRoundRemoval(paperDisplayTitle(d),label,last,lifetime.signal)});
   }catch(error){
     const reason=error.name==='QuotaExceededError'?'저장 공간을 확보한 뒤 다시 시도해 주세요.':error.message;
     throw Error(label+' 삭제를 완료하지 못했어요. '+(reason||'시험지를 다시 열어 주세요.'),{cause:error});
   }
   if(!result||!alive())return;
   session=result.session;recommendationKey=null;
   context.onSelectRound?.();await panel(result.archive);
   if(alive())notice(label+' 기록을 삭제했어요.'+(result.cleared?'':' 기기의 타이머와 필기 위치 정리를 확인하지 못했어요.'),result.cleared?'status':'error');
 }),lifetime.signal);
 on('sessions',e=>gradeAction(async()=>{
   const next=e.target.value;
   try{
     await pencil?.flush();if(!alive())return;
     await saveDoc((x,v)=>{
       if(!paperRounds(v,id).some(a=>a.id===next))throw Error('풀이 회차를 다시 선택하세요.');
       x.session=next;
     });
   }catch(error){
     e.target.value=session;throw error;
   }
   if(!alive())return;
   session=next;context.onSelectRound?.();await panel();
 }),'change');
 async function newRound(selection){
   reading++;
   await pencil?.flush();const next=crypto.randomUUID();
   await saveDoc((x,v)=>{
     // A second tab may have started the same retake while the PDF opened.
     if(selection&&(!alive()||!selection.matches(v)))throw selection.stale;
     v.sessions.push({id:next,doc:id,date:new Date().toISOString()});x.session=next;
   });
   session=next;context.onSelectRound?.();await panel();return shownAttempt;
 }
 on('newSession',()=>gradeAction(newRound));
 on('prev',()=>go(page-1));on('next',()=>go(page+1));on('pg',e=>go(e.target.value),'change');on('original',()=>download(blob,d.filename||d.title+'.pdf'));
 on('rn',e=>{regionN=Math.max(1,Math.min(d.count,+e.target.value||1));overlay()},'change');on('auto',scan);
 function drawing(active,range=null){if(active&&pencil?.active)pencil.end();edit=active;sharedRange=range;$('.paper').classList.toggle('edit',active);$('#drag').textContent=active?'그리기 종료':'영역 그리기'}
 on('drag',()=>drawing(!edit));
 on('shared-drag',()=>{
   const first=Number($('#shared-first').value),last=Number($('#shared-last').value);
   if(!Number.isInteger(first)||!Number.isInteger(last)||first<1||last<first||last>d.count)throw Error('공통 지문을 사용할 문항 범위를 확인하세요.');
   drawing(true,{first,last});$('.sheet').scrollIntoView({block:'center'});notice('원본 위에 공통 지문 영역을 그리세요.');
 });
 async function addPassage(area,{first,last}){
   await saveDoc((x,v)=>{
     const map=savedRegions(x,v),questions=new Map(v.questions.filter(q=>q.doc===id).map(q=>[q.number,q]));
     for(let n=first;n<=last;n++){
       const row=map[n]||automatic?.[n]&&structuredClone(automatic[n])||{regions:[],text:''};
       row.regions=[...row.regions.filter(r=>!(r.shared&&r.page===area.page&&Math.abs(r.x-area.x)<.00001&&Math.abs(r.y-area.y)<.00001&&Math.abs(r.w-area.w)<.00001&&Math.abs(r.h-area.h)<.00001)),{...area,shared:true}];
       row.reviewed=true;map[n]=row;
       if(questions.has(n))Object.assign(questions.get(n),row);
     }
     x.detected=map;detected={...automatic,...map};
   });
   if(alive()){drawing(false);overlay();notice(first+'~'+last+'번에 공통 지문을 연결했습니다.')}
 }
 on('whole',()=>updateRegions(rs=>rs.push({page,x:0,y:0,w:1,h:1})));on('undoReg',()=>updateRegions(rs=>rs.pop()));on('resetReg',()=>updateRegions(rs=>rs.splice(0)));
 const paper=$('.paper');let destroyed;
 function teardown(){
   if(destroyed)return destroyed;
   if(positionDirty)guard(persist)();clearTimeout(saveTimer);lifetime.abort();rendering?.abort();dropPrevious();
   if(!context.files)files.retire();
   const canvas=paper.querySelector('canvas');if(canvas)files.leaveFrame(canvas);
   context.signal?.removeEventListener('abort',teardown);
   destroyed=close();return destroyed;
 }
 context.signal?.addEventListener('abort',teardown,{once:true});
 let start;function point(e){const r=paper.getBoundingClientRect();return [Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))]}
 paper.onpointerdown=e=>{if(edit){paper.setPointerCapture(e.pointerId);start=point(e)}};paper.onpointercancel=()=>start=null;paper.onpointerup=guard(async e=>{if(!start)return;const end=point(e),[a,b]=start;start=null;const [x,y]=end,w=Math.abs(x-a),h=Math.abs(y-b);if(w>.01&&h>.01){
   const area={page,x:Math.min(a,x),y:Math.min(b,y),w,h};
   if(sharedRange)await addPassage(area,sharedRange);else await updateRegions(rs=>rs.push(area));
 }});
 on('find-number',async()=>{
   const hits=$('#number-hits'),button=$('#find-number');button.disabled=true;hits.textContent='PDF 텍스트에서 문항 번호를 찾는 중…';
   try{
     const wanted=new RegExp('^\\s*(?:문(?:제)?\\s*)?'+Number(questionNumber)+'\\s*(?:번(?:\\s|$)|[.．)](?:\\s|[^0-9]|$))'),pages=[];
     for(let n=1;n<=pdf.numPages&&alive()&&!lifetime.signal.aborted;n++){
       const p=await pdf.getPage(n);
       try{if((await textContent(p)).items.some(item=>wanted.test(item.str||'')))pages.push(n)}finally{p.cleanup()}
     }
     if(!alive())return;
     hits.innerHTML=pages.length?'<p>문항 번호가 발견된 페이지</p>'+pages.map(n=>'<button data-hit="'+n+'">'+n+'쪽</button>').join(''):'텍스트에서 번호를 확인하지 못했습니다. 페이지 번호로 이동하세요.';
     hits.onclick=guard(e=>{const b=e.target.closest('[data-hit]');if(b)return go(+b.dataset.hit)});
   }finally{button.disabled=false}
 });
 if(isPaper){
   pencil=pencilReader({
     app,work:workspace,pdf,doc:d,paper,view:sheet,signal:lifetime.signal,baseDoc,
     pad:{file:blob,newRound,recommended:context.recommended,page:()=>page,initial:questionNumber||0,title:paperDisplayTitle(d),
       roundName:()=>$('#sessions').selectedOptions[0]?.textContent||'',
       explain:()=>resource(owner,'notes',questionNumber||1)},
     detected:()=>detected,painted:()=>painted,go,reload:panel,events:()=>baseline.size>0,
     release:()=>{$('.paper-duration',column).hidden=false;gradingPanel.classList.remove('ink-complete');refreshGrades()},
     stopEditor:()=>{if(edit)drawing(false);regionTools.open=false;showMark=false;overlay()},
     refine:guard(async()=>{if(alive()&&page===painted&&renderWidth()>paper.querySelector('canvas').width+80)await draw(true)}),
     getMinutes:()=>duration,showGrades:()=>{
       if(files.wide){files.wide=false;layout();fitWidth()}
       gradingPanel.open=true;
       gradingPanel.scrollIntoView({block:'nearest'});
     }
   });
   $('#rn').value=regionN;$('#mark-number').value=regionN;await panel(s);
 }
 await draw();
 if(!alive()){await teardown();return}
 pageWidth=sheet.clientWidth;readOffset();
 if(typeof ResizeObserver!=='undefined'){
   const observer=new ResizeObserver(fitWidth);observer.observe(sheet);
   lifetime.signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
 }
 sheet.addEventListener('scroll',()=>{readOffset();moved()},{passive:true,signal:lifetime.signal});
 window.addEventListener('scroll',moved,{passive:true,signal:lifetime.signal});
 window.addEventListener('pagehide',guard(persist),{signal:lifetime.signal});
 // Queue the recent-list write in visit order without blocking the first tap.
 void guard(viewed)(d,group?.paper?.id||context.anchor);
 if(isPaper&&!d.scanned&&!d.analysisState&&alive())guard(scan)();
 if(isPaper&&context.recommended&&alive()){
   // The recommendation itself is the launch action. Keep drafts intact
   // and start a clean round only after an explicit re-test selection.
   const retry=context.recommended==='retake',selection=context.selection;
   context.onRecommendOpen?.();
   const stale=await guard(async()=>{
     if(selection&&(shownAttempt?.id!==selection.attempt||!selection.matches(await state())))return true;
     if(!alive())return;
     if(retry){
       if(!(shownAttempt?.grading?shownAttempt.grading.confirmed:shownAttempt?.solvedAt))return true;
       try{await newRound(selection)}
       catch(error){if(error===selection?.stale)return true;throw error}
       if(shownAttempt?.id!==session)return true;
     }
     if(alive()&&onPad)await pencil.openPad();
   })();
   if(stale&&selection){await teardown();throw selection.stale}
 }
 return teardown
}
