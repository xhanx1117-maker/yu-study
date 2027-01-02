import {gradeStamp,subjectRotation} from './next-memory.js';
import {revisitPool} from './next-revisit.js';
import {repeatedTiming} from './daily-study.js';
import {b5ById} from './b5-types.js';
import {guidePage,pageLabel} from './guide-catalog.js';
import {secondsText} from './pace-model.js';
import {setRule} from './question-scope.js';
import {recommendedOrder,revisitCard} from './next-revisit-ui.js';
import {originalAction,cardState,restoreCards,emphasizeAction} from './next-paper-display.js';
import {loadScheduler} from './recall-store.js';
import {analysisArchive} from './analysis-policy.js';
import {originalKey,printMarks,recentPrint} from './printed-state.js';
import {automaticBooklets} from './automatic-booklet-store.js';
import {bookletGroups} from './booklet-views.js';
import {goals,practiceAlternatives,reservePapers} from './recommendation-ranking.js';
import {feedbackRecords,logRecommendation,clearFeedback} from './recommendation-store.js';
import {comparison,recommendationCard,reservePanel,feedbackPanel} from './recommendation-card.js';
import {recommendationData,withDecisionEvidence} from './recommendation-focus.js';
import {studyDay} from './study-events.js';
import {subjects} from './model.js';
import {isPsatVerbal} from './psat-scope.js';
import {transaction,get,change,state,digestBytes,putMeta} from './db.js';
import {resourcesFor} from './resource-store.js';
import {nextPapers,recommendationQuestion} from './next-paper.js';
import {setNextPreference} from './next-paper-preferences.js';
import {bankQuestions,registerBankPaper} from './official-bank.js';
import {esc,guard,notice} from './ui.js';
import {download} from './backup.js';
import {materialIndex,materialKind} from './materials.js';
import {paperDisplayTitle} from './library-labels.js';
import {bookletLabel} from './exam-identity.js';
import {printOriginal} from './original-print.js';

const profileCache=new Map();
async function loadProfiles(p,key){
  const slot='next-paper:question-profile:v6:'+key;
  const saved=await get('meta',slot);
  if(Array.isArray(saved)&&saved.length===p.available)return saved;
  const encoder=new TextEncoder();
  const rows=await Promise.all((await bankQuestions(p)).map(async q=>{
    const row=recommendationQuestion(p.subject,q);
    if(row.content)row.content=await digestBytes(encoder.encode(row.content));
    return row;
  }));
  // The original questions remain usable even with insufficient space for a derived index.
  try{await putMeta(slot,rows)}catch(error){if(error?.name!=='QuotaExceededError')throw error}
  return rows;
}
// Called only after the user chooses to start a short practice from a grade.
// Reuse the recommendation calendar, scope and edition rules, not its fresh
// transfer questions or full-paper retakes.
export async function focusCalendar(s,subject,button){
  const [index,keys,automatic,lib]=await Promise.all([resourcesFor(s),
    transaction(['files'],'readonly',({files},read,done)=>read(files.getAllKeys(),done)),
    automaticBooklets(s,{subject,active:()=>button.isConnected}),loadScheduler()]);
  if(!button.isConnected)return;
  const files=new Set(keys),papers=[...s.documents,...index.virtual];
  const {profiles,unavailable}=await questionProfiles(s,subject,files,button);
  if(!button.isConnected||unavailable)return;
  const now=new Date(),booklets=bookletGroups(papers.map(d=>({d})),s,index,new Map(),automatic);
  const plan=recommendationData(s,index)(subject,now,undefined,profiles);
  const expanded=localStorage.getItem('yu-next-paper-expanded')==='1';
  return revisitPool({archive:s,subject,plan,papers,files,index,profiles,booklets,now,lib,expanded});
}

async function questionProfiles(s,subject,files,box){
  const profiles=new Map(),papers=(s.officialPapers||[]).filter(p=>p.subject===subject&&!isPsatVerbal(p)&&files.has(p.contentHash));
  let unavailable=0;
  for(let i=0;i<papers.length&&box.isConnected;i+=8){
    await Promise.all(papers.slice(i,i+8).map(async p=>{
      const key=[p.id,p.contentHash,p.pdfHash,p.answerHash].join('|');
      let result=profileCache.get(key);
      if(!result){
        result=loadProfiles(p,key);
        profileCache.set(key,result);
        if(profileCache.size>384)profileCache.delete(profileCache.keys().next().value);
      }
      try{profiles.set(p.id,await result)}
      catch{profileCache.delete(key);unavailable++}
    }));
  }
  return {profiles,unavailable};
}
export async function mountNextPage(app,s,restoredSubject,open,back,restore={},remember,active=()=>true,bring,launch){
  const index=await resourcesFor(s);
  if(!active())return;
  if(bring&&!index.virtual.length&&!s.documents.some(d=>!d.deleted&&materialKind(d)==='문제지')){
    app.innerHTML='<div class="toolbar"><h1>다음 시험지 추천</h1><button id="next-back">‹ 뒤로</button></div>'+
      '<div id="next-results"><section class="study-empty"><h2>먼저 시험지를 가져오세요</h2>'+
      '<p>아직 풀지 않은 시험지를 과목별로 골라 드려요. 오답을 기록하면 약점과 관련된 시험지를 먼저 볼 수 있어요.</p>'+
      '<button id="next-bring" class="primary">시험지 가져오기</button></section></div>';
    app.querySelector('#next-back').onclick=back;
    app.querySelector('#next-bring').onclick=guard(bring);
    return;
  }
  let analysis=recommendationData(s,index);
  const docs=new Map(s.documents.filter(d=>!d.deleted&&!d.libraryHidden&&!isPsatVerbal(d)&&materialKind(d)==='문제지').map(d=>[d.id,d]));
  const latest=new Map();
  for(const a of analysisArchive(s).sessions){
    const d=docs.get(a.doc);
    if(!d||a.kind==='worksheet'||!(a.grading?a.grading.confirmed:a.solvedAt))continue;
    const at=a.solvedAt||a.grading?.updated||a.date||'';
    if(!latest.has(d.subject)||latest.get(d.subject).at<at)latest.set(d.subject,{d,at});
  }
  const recent=[...latest.values()].sort((a,b)=>b.at.localeCompare(a.at))[0]?.d.subject;
  const available=new Set([...docs.values(),...index.virtual].filter(d=>!d.libraryHidden&&!isPsatVerbal(d)&&d.hash).map(d=>d.subject));
  if(restore.stamp&&restore.stamp!==gradeStamp(s)&&restore.mode==='auto'){
    restoredSubject=undefined;restore={};
  }
  const manual=subjects.includes(restoredSubject),now=new Date();
  const plan=manual?null:analysis('',now,restore.focus?.range);
  const order=manual?[restoredSubject]:subjectRotation([recent,...subjects].filter(sub=>subjects.includes(sub)&&available.has(sub)),
    plan.observations(),plan,studyDay(now));
  if(!order.length)order.push(subjects[0]);
  const cycle={
    bring,
    launch:launch||((id)=>open(id)),
    restart:updated=>mountNextPage(app,updated,undefined,open,back,{},remember,active,bring,launch)
  };
  app.innerHTML='<div class="toolbar"><h1>다음 시험지 추천</h1><button id="next-back">‹ 뒤로</button></div>'+
    '<div class="subject-tabs" aria-label="추천 과목">'+subjects.map(sub=>'<button data-next-subject="'+sub+'">'+sub+'</button>').join('')+'</div><div id="next-results"></div>';
  const tabs=app.querySelector('.subject-tabs'),results=app.querySelector('#next-results');
  let firstPick=true;
  async function pick(subject){
    const current=firstPick?s:null,settings=firstPick?restore:{};firstPick=false;
    for(const button of tabs.children)button.setAttribute('aria-pressed',String(button.dataset.nextSubject===subject));
    const slot=document.createElement('div');results.replaceChildren(slot);
    slot.innerHTML='<p class="sub" role="status">추천할 시험지를 찾는 중…</p>';
    slot.setAttribute('aria-busy','true');
    try{
      await mountNext(slot,s,latest.get(subject)?.d||{subject},open,current,settings,remember,analysis,
        updated=>{s=updated;analysis=null},cycle);
      return !slot.isConnected||!!slot.querySelector('article,[data-resume-drill],[data-paper-do="resume"]');
    }
    finally{slot.removeAttribute('aria-busy')}
  }
  app.querySelector('#next-back').onclick=back;
  tabs.onclick=guard(e=>{const b=e.target.closest('[data-next-subject]');if(b&&b.getAttribute('aria-pressed')!=='true')return pick(b.dataset.nextSubject)});
  for(const sub of order){if(!active()||await pick(sub))break}
}

// The grade history alone cannot identify an ungraded round. Keep the
// displayed identity across logging, reader preparation and the retake write.
function originalSelection(archive,{id,hash,subject,count,session}){
  function stamp(s){
    const docs=s.documents.filter(d=>d.id===id),d=docs[0];
    if(docs.length!==1||d.deleted||d.libraryHidden||d.hash!==hash||d.subject!==subject||
       d.count!==count||d.session!==session||materialKind(d)!=='문제지')return;
    if(!session)return s.sessions.some(a=>a.doc===id&&a.kind!=='worksheet')?undefined:'unassigned';
    const rows=s.sessions.filter(a=>a.id===session),a=rows[0];
    if(rows.length!==1||a.doc!==id||a.kind==='worksheet')return;
    const g=a.grading;
    return JSON.stringify([a.date,a.solvedAt,!!g,g?.confirmed,g?.revision,g?.updated,g?.total]);
  }
  const shown=stamp(archive);
  const stale=Error('시험지나 풀이 회차가 바뀌었어요. 추천에서 다시 선택해 주세요.');
  return {attempt:session,stale,matches:s=>shown!==undefined&&stamp(s)===shown};
}

const nextVisits=new WeakMap();

// Keep the saved row and its live response count. Use the recommendation's
// preflight on the shared button, leaving other attempts and drafts alone.
function combineReview(card,target,openReview){
  const {button}=target,row=button.closest('.drill-resume');
  const heading=card.querySelector('h3'),start=card.querySelector('[data-start-revisit]');
  const title=row.querySelector('b').textContent;
  // A separately named workbook keeps the review's verified size and time.
  if((target.paper?.sheet.title||target.draft?.title)!==heading.textContent)button.textContent=start.textContent;
  heading.textContent=title;
  heading.after(row.querySelector('small'));
  button.dataset.startRevisit='';
  button.onclick=guard(e=>{e.stopPropagation();return openReview(button,target)});
  start.replaceWith(button);
  const forget=row.querySelector('[data-forget-drill]');
  if(forget)button.after(forget);
  row.firstElementChild.replaceChildren(card);
}

export async function mountNext(box,s,source,open,archive=null,restore={},remember,analysis,onGrade,cycle){
  const visitToken={};
  nextVisits.set(box,visitToken);
  const activeVisit=()=>box.isConnected&&nextVisits.get(box)===visitToken;
  const deferKey='next-paper:deferred:'+source.subject;
  const [index,keys,current,deferred,records]=await Promise.all([resourcesFor(s),
    transaction(['files'],'readonly',({files},read,done)=>read(files.getAllKeys(),done)),archive||state(),get('meta',deferKey),feedbackRecords(source.subject)]);
  if(!activeVisit())return;
  const papers=[...s.documents,...index.virtual],files=new Set(keys),groups=materialIndex(papers);
  const [{profiles,unavailable},automatic,lib]=await Promise.all([questionProfiles(s,source.subject,files,box),
    automaticBooklets(s,{subject:source.subject,active:()=>box.isConnected}).catch(()=>[]),cycle?loadScheduler().catch(()=>null):null]);
  const booklets=bookletGroups(papers.map(d=>({d})),s,index,new Map(),automatic);
  if(!activeVisit())return;
  const now=new Date(),range=restore.focus?.range;
  const base=(analysis||recommendationData(s,index))(source.subject,now,range,profiles);
  const stamp=gradeStamp(s);
  const plan=current!==s&&gradeStamp(current)!==stamp?base:
    await withDecisionEvidence(s,base,source.subject,{active:activeVisit});
  if(!activeVisit())return;
  const preference='yu-next-paper-expanded',rotated=new Set(restore.rotated||(deferred?.day===studyDay(now)?deferred.ids:[])),rankings=new Map();
  let prefs=current.nextPaperPreferences||[],expanded=localStorage.getItem(preference)==='1',managing=false,busy=false;
  let mode=Object.hasOwn(goals,restore.mode)?restore.mode:restore.focus?.topic?'weak':'auto',more=Boolean(restore.more),topic=restore.focus?.topic;
  let includeReserved=Boolean(restore.includeReserved),reservedId=restore.reservedId,feedback;
  let schedule,visitKey,checking,cardKeys=[],timing,opened=restore.opened;
  const snapshot=()=>({stamp,focus:{topic,range},mode,more,rotated:[...rotated],includeReserved,reservedId,
    opened:cardState(box,cardKeys)});
  remember?.(snapshot);
  async function refresh({keepSubject=false}={}){
    // A closed drill exposes the previous recommendation while its new
    // grade is loading. Do not let a fast second tap reopen that old set.
    box.inert=true;box.setAttribute('aria-busy','true');
    try{
      const updated=await state();
      if(!box.isConnected)return;
      if(!keepSubject&&cycle&&mode==='auto'&&gradeStamp(updated)!==stamp){
        window.scrollTo(0,0);return await cycle.restart(updated);
      }
      onGrade?.(updated);
      await mountNext(box,updated,source,open,updated,snapshot(),remember,undefined,onGrade,cycle);
    }finally{box.inert=false;box.removeAttribute('aria-busy')}
  }
  function record(item,action,sheetId){
    return Promise.resolve(logRecommendation(item,action,sheetId)).then(async()=>{
      if(!box.isConnected)return;
      const fresh=await feedbackRecords(source.subject);
      records.splice(0,records.length,...fresh);
      rankings.clear();
      if(box.isConnected&&!box.querySelector('.next-feedback')){
        box.querySelector('.next-tools')?.insertAdjacentHTML('beforeend',feedbackPanel(feedback,records.length));
      }
    }).catch(()=>{
      if(box.isConnected)notice('추천 이력만 저장하지 못했어요. 문제와 채점은 정상적으로 이용할 수 있어요.');
    });
  }
  async function printSelection(item,button){
    const progress=button.closest('article').querySelector('.next-progress');
    const controller=new AbortController(),{signal}=controller;
    const stop=()=>{if(!progress.isConnected)controller.abort()};
    const watch=new MutationObserver(stop);
    watch.observe(document.body,{subtree:true,childList:true});
    busy=true;button.disabled=true;progress.textContent='추천 문항을 준비하는 중…';
    try{
      const {recheckDrill}=await import('./drill-preflight.js');
      if(!await recheckDrill(item.preview)){
        if(!button.isConnected)return;
        await refresh();
        return notice('문항이나 채점 근거가 바뀌었어요. 새 추천을 확인해 주세요.');
      }
      const {printSearchQuestions}=await import('./library-search-print.js');
      stop();signal.throwIfAborted();
      const doc=item.d,paper=index.paperFor(doc);
      const hits=item.quick.map(number=>({key:doc.id+'#'+number,doc,paper,titleDoc:doc,number}));
      await printSearchQuestions(hits,'',signal,text=>{progress.textContent=text},open,{
        title:'추천 문항 · '+paperDisplayTitle(doc,paper),onGraded:refresh,
        onStored:id=>record(item,'subset',id)
      });
    }catch(error){if(!signal.aborted)throw error}
    finally{watch.disconnect();busy=false;button.disabled=false;progress.textContent=''}
  }

  async function draw(comparing=false,short=false){
    if(!box.isConnected)return;
    checking?.abort();
    checking=new AbortController();
    const {signal}=checking;
    const focusKey=mode==='weak'&&topic?.key||'';
    function getRows(kind,focusKey){
      const key=kind+':'+expanded+':'+focusKey;
      if(!rankings.has(key))rankings.set(key,nextPapers({...s,nextPaperPreferences:prefs},source,papers,files,index,
        {expanded,profiles,mode:kind,booklets,now,plan,focusKey,records,onFeedback:data=>{feedback=data}}));
      return rankings.get(key);
    }
    const sought=getRows(mode,focusKey),fallback=['challenge','gap','exam'].includes(mode)&&!sought.length;
    const pool=fallback?getRows('weak',''):sought;
    const strategy=pool[0]?.strategy||'weak';
    const reserve=strategy==='weak'&&!focusKey?reservePapers(pool,now):{reserved:[],available:pool};
    const rows=includeReserved?pool:reserve.available;
    const challenge=strategy==='challenge'&&!fallback;
    const mix=cycle&&mode==='auto'&&!topic&&!includeReserved;
    if(mix&&(!schedule||visitKey!==expanded)){
      schedule=revisitPool({archive:{...s,nextPaperPreferences:prefs},subject:source.subject,plan,papers,files,index,profiles,booklets,now,lib,expanded});
      timing=repeatedTiming(schedule,plan.pace,plan.from,source.subject);
      visitKey=expanded;
    }
    const papersOnly=strategy==='weak'&&!focusKey?practiceAlternatives(rows):rows;
    const order=recommendedOrder(mix?schedule:null,papersOnly,rotated);
    // A temporary preview must not count as skipping the recommended paper.
    const at=order.findIndex(r=>r.type==='review');
    if(short&&at>0)order.unshift(...order.splice(at,1));
    const ranked=order.filter(r=>!r.type);
    const pin=includeReserved&&reserve.reserved.find(r=>r.id===reservedId);
    if(pin)ranked.unshift(...ranked.splice(ranked.indexOf(pin),1));
    if(order[0]?.type==='review'||!order[0]?.type&&remember){
      const {prepareCards}=await import('./drill-preflight.js');
      if(signal.aborted||!box.isConnected)return;
      try{
        await prepareCards(s,order,ranked,{index,files,prefs,schedule,signal,pace:plan.pace,limit:remember?(more?3:1):0});
      }catch(e){if(!signal.aborted)throw e}
      if(signal.aborted||!box.isConnected)return;
    }
    const visit=order[0]?.type?order[0]:null;
    const quick=mix&&!more&&order.slice(1).some(row=>row.type==='review'&&row.refs?.length);
    const recall=mix&&!more&&['행정학','행정법'].includes(source.subject);
    const speed=mix&&!more&&timing;
    const lesson=speed&&guidePage(b5ById.get(speed.id));
    const jump=lesson&&lesson.subject===source.subject;
    const steps=[
      quick?'<button type="button" data-day-review>짧은 복습</button>':
        short&&at>0?'<button type="button" data-day-main>추천으로 돌아가기</button>':'',
      recall?'<button type="button" data-day-recall>오늘의 암기</button>':''
    ].join('');
    const today=(steps?'<div class="day-options" role="group" aria-label="오늘의 학습">'+steps+'</div>':'')+
      (speed?'<div class="day-timing"><b>시간 점검</b> '+esc(speed.title)+' · 정답 중 오래 걸린 '+speed.count+
        '문항의 중앙값 '+secondsText(speed.seconds)+
        (jump?' <button type="button" data-day-guide>풀이법 '+pageLabel(lesson)+'</button>':'')+'</div>':'');
    const visible=visit?[visit]:ranked.slice(0,more?3:1);
    const selections=cycle?visible.map(({d})=>d&&!d.bankOnly?originalSelection(current,d):null):[];
    const actions=cycle?await Promise.all(visible.map(item=>originalAction(current,item.d))):[];
    if(signal.aborted||!activeVisit())return;
    const previous=comparing?cardState(box,cardKeys):undefined;
    cardKeys=visible.map(item=>JSON.stringify([item.id,item.d?.id,item.d?.hash]));
    const excluded=prefs.filter(r=>r.mode!=='available'&&r.subject===source.subject);
    const hidden=(current.questionPreferences||[]).filter(r=>r.subject===source.subject&&r.mode==='skip');
    const questionList=hidden.length?'<details class="question-exclusions"><summary>직접 제외한 문항 · '+hidden.length+'개</summary>'+
      hidden.map((r,i)=>'<div class="row"><span>'+esc(r.title)+'</span><button data-include-question="'+i+'">다시 포함</button></div>').join('')+'</details>':'';
    const receipts=printMarks();
    const cards=visit?revisitCard(visit,source.subject,index,plan.pace,actions[0]):visible.map((item,i)=>{
      const {d,notes}=item,group=groups.groupFor(d.id),p=index.paperFor(d),title=paperDisplayTitle(d,p);
      const details=[!title.includes(item.heldYear)&&item.heldYear+'년 시행',bookletLabel(d.form),d.round&&'제'+d.round+'회',d.date,
        p?.answerHash&&files.has(p.answerHash)||group?.answers.some(a=>files.has(a.hash))||index.hasManualAnswers(d)||index.hasNoteAnswers(d)?'정답 자료 보유':'정답 보유 미확인',
        notes?'해설 '+notes+'문항':group?.solutions.length?'해설 PDF 보유':'해설 미등록'].filter(Boolean);
      return recommendationCard(item,i,challenge,fallback,plan,title,details.join(' · '),
        Boolean(remember),recentPrint(receipts,[originalKey(d)]),{progress:actions[i]?.progress,single:cycle&&visible.length===1});
    }).join('');
    const manager=!excluded.length?'':'<details data-manager '+(managing?'open':'')+'><summary>제외한 시험 관리 · '+excluded.length+'개</summary>'+
      excluded.map((r,i)=>'<div class="row"><span>'+esc(r.title)+' · '+(r.mode==='solved'?'이미 푼 시험':r.mode==='reserved'?'실전용 보관':'추천 제외')+'</span><button data-restore="'+i+'">제외 해제</button></div>').join('')+'</details>';
    const emptyHint=excluded.length?'아래에서 제외한 시험을 확인해 보세요.':expanded?'다른 과목을 선택하거나 시험지를 추가해 보세요.':'‘그 외 시험도 포함’으로 범위를 넓혀 보세요.';
    const modeControl='<label><span class="sr-only">추천 기준</span><select data-next-mode>'+
      Object.entries(goals).map(([id,name])=>'<option value="'+id+'" '+(mode===id?'selected':'')+'>'+name+'</option>').join('')+'</select></label>';
    const period=range?(range[0]||'처음')+' ~ '+range[1]:'최근 30일 오답 · 90일 반복 오답과 △';
    const unavailableUrgent=strategy==='weak'&&ranked.length&&ranked[0].priorityTotal&&!rows.some(item=>item.priorityHits.length);
    const hint=unavailableUrgent?'<p class="unmet-priority">현재 범위에 집중 보완 주제를 직접 다루는 미풀이 문항이 없어요. '+
      (expanded?'아래에서 다른 연습 기회를 확인하세요.':'‘그 외 시험도 포함’을 선택하면 범위를 넓혀 찾을 수 있어요.')+'</p>':'';
    const top=ranked[0];
    const headline=visit?'자동 추천':fallback?({exam:'온전히 남은 9급 원본이 없어요',gap:'반복 출제된 미학습 주제가 없어요',challenge:'난도 근거 부족'})[mode]:
      focusKey?'진단에서 선택한 약점 · '+topic.label:challenge&&top?.challengeTier===1?'개인별 도전':
      (mode==='auto'?'자동 · ':'')+goals[strategy]+(strategy==='weak'&&plan.active.size?' · 복습 대상 '+plan.active.size+'문항':'');
    const hintText=visit?'':fallback?(mode==='challenge'?'확인된 도전 문항이 없어요. ':'')+(top?'다른 기출을 대신 골랐어요.':''):
      top?.why||(strategy==='weak'?period:strategy==='exam'?'미풀이 국가직·지방직 9급 원본 우선':
      strategy==='gap'?'최근 다른 기출 2회 이상에서 나온 미학습 주제':
      top?.challengeTier===1?'남은 오답과 같은 주제 · 난도 미확인':'직접 평가와 문항 구조를 참고했어요.');
    const guidance=visit||(mode==='auto'&&(!top||actions[0]?.progress))?'':'<div class="practice-scope"><div><b>'+esc(headline)+'</b><span>'+esc(hintText)+'</span></div>'+
      (focusKey?'<button data-unfocus>조건 해제</button>':mode!=='auto'&&mode!=='weak'?'<button data-weak>약점 보완</button>':'')+'</div>';
    const periodLabel=visit?'':' <small>2015~'+studyDay(now).slice(0,4)+'</small>';
    const scopeLabel=visit?.type==='review'?'복습 시기가 된 문항 우선':visit?'지난 채점 결과와 풀이 간격 기준':
      expanded?'확장 범위 · 타 급수와 국회직·군무원·소방 포함':'기본 범위 · 국가직·지방직·서울시 9급';
    box.innerHTML='<div class="practice-options"><div><h3>'+esc(source.subject)+' · 다음 시험지'+periodLabel+'</h3><small class="sub">'+scopeLabel+'</small></div>'+modeControl+'<label><input type="checkbox" data-scope '+(expanded?'checked':'')+'> 그 외 시험도 포함</label></div>'+
      '<div data-drill-drafts></div>'+guidance+(visit?'':hint)+(!visit&&more&&ranked.length>1?comparison(visible,index,challenge,actions):'')+(cards||'<p class="sub" role="status">'+(
        topic&&mode==='weak'?'이 약점과 연결된 새 문항을 찾지 못했어요. 조건을 해제하면 같은 과목의 다른 시험지를 볼 수 있어요.':
        mix&&schedule?.future?'다음 복습은 '+esc(schedule.future.slice(5).replace('-', '월 '))+'일이에요. '+emptyHint:
        '현재 범위에서 추천할 '+esc(source.subject)+' 미풀이 원본이 없습니다. '+emptyHint)+'</p>')+
      (!cards&&cycle?.bring&&!focusKey?'<button id="next-bring">시험지 가져오기</button>':'')+
      (unavailable?'<p class="sub">문항 원문을 분석할 수 없는 시험지 '+unavailable+'개</p>':'')+
      (order.length>1?'<div class="row"><button data-swap>'+(visit?'다른 추천 보기':'다른 시험 추천')+'</button>'+
        (!visit&&ranked.length>1?'<button data-more aria-expanded="'+more+'">'+(more?'비교 접기':'추천 '+Math.min(3,ranked.length)+'개 비교')+'</button>':'')+'</div>':'')+
      today+'<div class="next-tools">'+reservePanel(reserve.reserved,index,includeReserved,reserve.days)+
      feedbackPanel(feedback,records.length)+manager+questionList+'</div>';
    if(comparing)restoreCards(box,cardKeys,previous);
    const managerPanel=box.querySelector('[data-manager]');
    if(managerPanel)managerPanel.ontoggle=e=>{if(e.target.isConnected)managing=e.target.open};
    else managing=false;
    box.onchange=guard(async e=>{
      reservedId=undefined;
      if(e.target.matches('[data-next-mode]')){
        mode=e.target.value;more=false;rotated.clear();await draw();return;
      }
      if(!e.target.matches('[data-scope]'))return;
      expanded=e.target.checked;localStorage.setItem(preference,expanded?'1':'0');more=false;rotated.clear();await draw();
    });
    async function launchOriginal(button,item,i,revisit=false){
      busy=true;
      const active=()=>activeVisit()&&!signal.aborted&&button.isConnected;
      try{
        const d=item.d,id=d.bankOnly?await registerBankPaper(index.paperFor(d)):d.id;
        if(!active())return;
        let selection=selections[i];
        if(cycle){
          const live=await state();
          if(!active())return;
          if(d.bankOnly){
            const registered=live.documents.find(x=>x.id===id);
            selection=originalSelection(live,{...d,id,session:registered?.session});
          }
          if(!selection.matches(live)){
            notice(selection.stale.message);
            return await refresh({keepSubject:true});
          }
        }
        if(!revisit)await record(item,'open');
        if(!active())return;
        return cycle?cycle.launch(id,revisit&&!!actions[i]?.retry,selection):open(id);
      }finally{busy=false}
    }
    async function openReview(b,expected){
      if(busy||signal.aborted||!activeVisit())return;
      const progress=b.closest('article').querySelector('.next-progress');
      busy=true;b.disabled=true;progress.textContent='문항과 정답표 확인 중…';
      try{
        const {startDrill}=await import('./study-drill.js');
        if(!b.isConnected||signal.aborted||!activeVisit())return;
        await startDrill({refs:visit.refs,preview:visit.preview,archive:s,opener:b,title:source.subject+' · 기억 점검',
          refresh,openReader:open,origin:'next',expected});
      }finally{busy=false;b.disabled=false;progress.textContent=''}
    }
    box.onclick=guard(async e=>{
      const b=e.target.closest('button');if(!b||busy||signal.aborted)return;
      if(b.id==='next-bring')return cycle.bring();
      if(jump&&b.hasAttribute('data-day-guide')){
        const {openGuide}=await import('./guide-ui.js');
        if(!signal.aborted&&activeVisit()&&b.isConnected)await openGuide(current,lesson,b);
        return;
      }
      if(b.hasAttribute('data-day-recall')){
        const {openRecall}=await import('./recall-ui.js');
        if(!signal.aborted&&activeVisit()&&b.isConnected)await openRecall(b,{subject:source.subject});
        return;
      }
      if(b.hasAttribute('data-day-review')||b.hasAttribute('data-day-main')){
        const show=b.hasAttribute('data-day-review');
        await draw(false,show);
        if(activeVisit()){
          const first=box.querySelector('article');
          if(show&&!box.querySelector('[data-revisit="review"]'))notice('지금 꺼낼 수 있는 복습 문항이 없어요.');
          first?.scrollIntoView({block:'nearest'});
          first?.querySelector('button:not([disabled])')?.focus({preventScroll:true});
        }
        return;
      }
      if(b.hasAttribute('data-include-question')){
        const row=hidden[Number(b.dataset.includeQuestion)];
        if(!row)return;
        busy=true;b.disabled=true;
        try{
          await change(v=>{setRule(v,row,'available',row.revision)});
          if(activeVisit())await refresh({keepSubject:true});
        }finally{busy=false;b.disabled=false}
        return;
      }
      if(b.hasAttribute('data-include-reserved')||b.hasAttribute('data-reserved')){
        reservedId=reserve.reserved[Number(b.dataset.reserved)]?.id;
        includeReserved=Boolean(reservedId)||!includeReserved;
        more=false;rotated.clear();await draw();
        const card=box.querySelector('article');
        card?.focus({preventScroll:true});card?.scrollIntoView({block:'nearest'});return;
      }
      if(b.hasAttribute('data-clear-feedback')){
        if(!confirm('이 기기의 '+source.subject+' 추천 이력을 초기화할까요? 성적과 풀이 기록은 유지됩니다.'))return;
        await clearFeedback(source.subject);records.length=0;rankings.clear();await draw();return;
      }
      if(b.hasAttribute('data-start-revisit')&&visit){
        if(visit.type==='retake')return launchOriginal(b,visit,0,true);
        return openReview(b);
      }
      if(b.hasAttribute('data-quick-run')){
        const item=ranked[Number(b.dataset.quickRun)];
        if(!item?.quick.length)return;
        const progress=b.closest('article').querySelector('.next-progress');
        busy=true;b.disabled=true;progress.textContent='문항과 정답표 확인 중…';
        try{
          const {startDrill}=await import('./study-drill.js');
          if(!b.isConnected)return;
          await startDrill({refs:item.preview.refs,preview:item.preview,archive:s,opener:b,title:'추천 문항 · '+paperDisplayTitle(item.d,index.paperFor(item.d)),
            refresh,openReader:open,origin:'next',onStart:(id,items)=>record({...item,quick:items.map(r=>r.number)},'subset',id)});
        }finally{busy=false;b.disabled=false;progress.textContent=''}
        return;
      }
      if(b.hasAttribute('data-pick-print'))return printSelection(ranked[Number(b.dataset.pickPrint)],b);
      if(b.hasAttribute('data-unfocus')){topic=null;more=false;rotated.clear();await draw();return}
      if(b.hasAttribute('data-weak')){
        // Reflect the shortcut as promptly as a direct change of the select.
        // draw() invalidates the previous card before awaiting its replacement.
        const selector=box.querySelector('[data-next-mode]');
        if(selector)selector.value='weak';
        mode='weak';more=false;rotated.clear();await draw();return;
      }
      if(b.hasAttribute('data-jump')){
        const target=box.querySelector('[data-pick="'+Number(b.dataset.jump)+'"]');
        target?.focus({preventScroll:true});target?.scrollIntoView({block:'center'});return;
      }
      if(b.hasAttribute('data-more')){
        more=!more;await draw(true);
        (box.querySelector('.paper-compare')||box.querySelector('article'))?.scrollIntoView({block:'nearest'});return;
      }
      if(b.hasAttribute('data-swap')){
        // Commit today's order before exposing the new card. A reload right
        // after a swap must not race a pending IndexedDB write.
        busy=true;box.inert=true;
        try{
          reservedId=undefined;
          rotated.delete(order[0].id);rotated.add(order[0].id);more=false;
          try{await putMeta(deferKey,{day:studyDay(new Date()),ids:[...rotated]})}
          catch{if(box.isConnected)notice('추천 순서를 저장할 수 없어 이 화면에서만 변경했어요.')}
          await draw();
        }finally{busy=false;box.inert=false}
        if(box.isConnected)box.querySelector('[data-swap]')?.focus({preventScroll:true});
        return;
      }
      if(b.hasAttribute('data-restore')||b.hasAttribute('data-solved')||b.hasAttribute('data-skip')){
        const restoring=b.hasAttribute('data-restore'),item=ranked[Number(b.dataset.solved??b.dataset.skip)];
        const entry=restoring?excluded[Number(b.dataset.restore)]:{id:item.id,keys:item.keys,subject:source.subject,title:paperDisplayTitle(item.d)};
        const mode=restoring?'available':b.hasAttribute('data-solved')?'solved':'skip';
        busy=true;box.inert=true;
        try{
          let next;
          await change(v=>{setNextPreference(v,entry,mode);next=v.nextPaperPreferences});
          prefs=next;schedule=undefined;reservedId=undefined;rankings.clear();rotated.clear();if(restoring)managing=true;
          await draw();
        }finally{busy=false;box.inert=false}
        return;
      }
      const item=ranked[Number(b.dataset.open??b.dataset.pdf??b.dataset.printPaper)];
      if(!item)return;
      if(b.hasAttribute('data-open'))return launchOriginal(b,item,Number(b.dataset.open));
      if(b.hasAttribute('data-print-paper')){
        busy=true;b.disabled=true;
        try{
          const doc=item.d,paper=index.paperFor(doc);
          const blob=await get('files',doc.hash);
          if(!b.isConnected)return;
          if(!blob)throw Error('원본 PDF를 찾을 수 없습니다.');
          await printOriginal(doc,blob,undefined,undefined,doc.session,{
            title:paperDisplayTitle(doc,paper),
            onOutput:method=>record(item,method==='pdf-export'?'save':'print'),
            onPrintMark:()=>{
              const label=b.closest('[data-pick]')?.querySelector('[data-receipt]');
              const receipt=recentPrint(printMarks(),[originalKey(doc)]);
              if(label)label.textContent=receipt?' · '+receipt:'';
            },
            resolve:doc.bankOnly?async()=>{
              const id=await registerBankPaper(paper);
              return (await state()).documents.find(d=>d.id===id);
            }:undefined
          });
        }finally{busy=false;b.disabled=false}
        return;
      }
      const blob=await get('files',item.d.hash);if(!blob)throw Error('원본 PDF를 찾을 수 없습니다.');
      if(!b.isConnected)return;
      download(blob,item.d.filename||item.d.title+'.pdf');
      await record(item,'save');
    });
    const slot=box.querySelector('[data-drill-drafts]');
    // Bind the new controls immediately, then wait for the resume rows
    // before subject fallback and scroll restoration use the result.
    const review=visit?.type==='review'&&visit.preview&&{refs:visit.preview.refs,index};
    const start=review&&remember&&box.querySelector('[data-start-revisit]');
    // Do not replace an opener while its preflight is in flight.
    if(start)start.disabled=true;
    const target=remember&&await import('./study-drill.js').then(({resumeDrills})=>resumeDrills(slot,
      {subject:source.subject,origin:'next',archive:s,openReader:open,refresh,review})).catch(()=>{});
    if(signal.aborted||!activeVisit()||!slot.isConnected)return;
    if(target)combineReview(box.querySelector('[data-revisit="review"]'),target,openReview);
    else if(start)start.disabled=false;
    if(cycle)emphasizeAction(box,slot);
    restoreCards(box,cardKeys,opened);opened=undefined;
  }
  await draw();
}
