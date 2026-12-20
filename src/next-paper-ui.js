import {originalKey,printMarks,recentPrint} from './printed-state.js';
import {automaticBooklets} from './automatic-booklet-store.js';
import {bookletGroups} from './booklet-views.js';
import {practiceAlternatives,reservePapers} from './recommendation-ranking.js';
import {feedbackRecords,logRecommendation,clearFeedback} from './recommendation-store.js';
import {comparison,recommendationCard,reservePanel,feedbackPanel} from './recommendation-card.js';
import {recommendationData} from './recommendation-focus.js';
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
  const slot='next-paper:question-profile:v4:'+key;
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
export async function mountNextPage(app,s,restoredSubject,open,back,restore={},remember,active=()=>true,bring){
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
  for(const a of s.sessions){
    const d=docs.get(a.doc);
    if(!d||a.kind==='worksheet'||!(a.grading?a.grading.confirmed:a.solvedAt))continue;
    const at=a.solvedAt||a.grading?.updated||a.date||'';
    if(!latest.has(d.subject)||latest.get(d.subject).at<at)latest.set(d.subject,{d,at});
  }
  const recent=[...latest.values()].sort((a,b)=>b.at.localeCompare(a.at))[0]?.d.subject;
  const available=new Set([...docs.values(),...index.virtual].filter(d=>!d.libraryHidden&&!isPsatVerbal(d)&&d.hash).map(d=>d.subject));
  const priority=restoredSubject||recent?null:analysis('',new Date(),restore.focus?.range).focus?.subject;
  const first=subjects.includes(restoredSubject)?restoredSubject:
    [recent,priority,...subjects].find(sub=>subjects.includes(sub)&&available.has(sub))||subjects[0];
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
        updated=>{s=updated;analysis=null});
    }
    finally{slot.removeAttribute('aria-busy')}
  }
  app.querySelector('#next-back').onclick=back;
  tabs.onclick=guard(e=>{const b=e.target.closest('[data-next-subject]');if(b&&b.getAttribute('aria-pressed')!=='true')return pick(b.dataset.nextSubject)});
  await pick(first);
}

export async function mountNext(box,s,source,open,archive=null,restore={},remember,analysis,onGrade){
  const deferKey='next-paper:deferred:'+source.subject;
  const [index,keys,current,deferred,records]=await Promise.all([resourcesFor(s),
    transaction(['files'],'readonly',({files},read,done)=>read(files.getAllKeys(),done)),archive||state(),get('meta',deferKey),feedbackRecords(source.subject)]);
  if(!box.isConnected)return;
  const papers=[...s.documents,...index.virtual],files=new Set(keys),groups=materialIndex(papers);
  const [{profiles,unavailable},automatic]=await Promise.all([questionProfiles(s,source.subject,files,box),
    automaticBooklets(s,{subject:source.subject,active:()=>box.isConnected}).catch(()=>[])]);
  const booklets=bookletGroups(papers.map(d=>({d})),s,index,new Map(),automatic);
  if(!box.isConnected)return;
  const now=new Date(),range=restore.focus?.range;
  const plan=(analysis||recommendationData(s,index))(source.subject,now,range);
  const preference='yu-next-paper-expanded',rotated=new Set(restore.rotated||(deferred?.day===studyDay(now)?deferred.ids:[])),rankings=new Map();
  let prefs=current.nextPaperPreferences||[],expanded=localStorage.getItem(preference)==='1',managing=false,busy=false;
  let mode=restore.mode||'weak',more=Boolean(restore.more),topic=restore.focus?.topic;
  let includeReserved=Boolean(restore.includeReserved),reservedId=restore.reservedId,feedback;
  const snapshot=()=>({focus:{topic,range},mode,more,rotated:[...rotated],includeReserved,reservedId});
  remember?.(snapshot);
  async function refresh(){
    const updated=await state();
    if(!box.isConnected)return;
    onGrade?.(updated);
    await mountNext(box,updated,source,open,updated,snapshot(),remember,undefined,onGrade);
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

  async function draw(){
    if(!box.isConnected)return;
    const focusKey=mode==='weak'&&topic?.key||'';
    function getRows(kind,focusKey){
      const key=kind+':'+expanded+':'+focusKey;
      if(!rankings.has(key))rankings.set(key,nextPapers({...s,nextPaperPreferences:prefs},source,papers,files,index,
        {expanded,profiles,mode:kind,booklets,now,plan,focusKey,records,onFeedback:data=>{feedback=data}}));
      return rankings.get(key);
    }
    const sought=getRows(mode,focusKey),fallback=mode==='challenge'&&!sought.length;
    const pool=fallback?getRows('weak',''):sought;
    const reserve=mode==='weak'&&!focusKey?reservePapers(pool,now):{reserved:[],available:pool};
    const rows=includeReserved?pool:reserve.available;
    const challenge=mode==='challenge'&&!fallback;
    const byId=new Map(rows.map(r=>[r.id,r]));
    const pending=rows.filter(r=>!rotated.has(r.id));
    const ranked=[...(challenge||focusKey?pending:practiceAlternatives(pending)),...[...rotated].map(id=>byId.get(id)).filter(Boolean)];
    const pin=includeReserved&&reserve.reserved.find(r=>r.id===reservedId);
    if(pin)ranked.unshift(...ranked.splice(ranked.indexOf(pin),1));
    const excluded=prefs.filter(r=>r.mode!=='available'&&r.subject===source.subject);
    const receipts=printMarks();
    const cards=ranked.slice(0,more?3:1).map((item,i)=>{
      const {d,notes}=item,group=groups.groupFor(d.id),p=index.paperFor(d),title=paperDisplayTitle(d,p);
      const details=[!title.includes(item.heldYear)&&item.heldYear+'년 시행',bookletLabel(d.form),d.round&&'제'+d.round+'회',d.date,
        p?.answerHash&&files.has(p.answerHash)||group?.answers.some(a=>files.has(a.hash))||index.hasManualAnswers(d)||index.hasNoteAnswers(d)?'정답 자료 보유':'정답 보유 미확인',
        notes?'해설 '+notes+'문항':group?.solutions.length?'해설 PDF 보유':'해설 미등록'].filter(Boolean);
      return recommendationCard(item,i,challenge,fallback,plan,title,details.join(' · '),
        Boolean(remember),recentPrint(receipts,[originalKey(d)]));
    }).join('');
    const manager=!excluded.length?'':'<details data-manager '+(managing?'open':'')+'><summary>제외한 시험 관리 · '+excluded.length+'개</summary>'+
      excluded.map((r,i)=>'<div class="row"><span>'+esc(r.title)+' · '+(r.mode==='solved'?'이미 푼 시험':'추천 제외')+'</span><button data-restore="'+i+'">제외 해제</button></div>').join('')+'</details>';
    const emptyHint=excluded.length?'아래에서 제외한 시험을 확인할 수 있어요.':expanded?'자료실에 미풀이 문제지 원본을 추가해 주세요.':'‘그 외 시험도 포함’을 선택해 추천 범위를 넓혀 보세요.';
    const modeControl='<label><span class="sr-only">추천 기준</span><select data-next-mode><option value="weak">약점 보완</option><option value="challenge" '+(mode==='challenge'?'selected':'')+'>고난도 도전</option></select></label>';
    const period=range?(range[0]||'처음')+' ~ '+range[1]:'최근 30일 오답 · 90일 반복 오답과 △';
    const unavailableUrgent=mode==='weak'&&ranked.length&&ranked[0].priorityTotal&&!rows.some(item=>item.priorityHits.length);
    const hint=unavailableUrgent?'<p class="unmet-priority">현재 범위에 집중 보완 주제를 직접 다루는 미풀이 문항이 없어요. '+
      (expanded?'아래에서 다른 연습 기회를 확인하세요.':'‘그 외 시험도 포함’을 선택하면 범위를 넓혀 찾을 수 있어요.')+'</p>':'';
    const guidance=mode==='weak'?'<div class="practice-scope"><div><span>'+esc(period)+'</span>'+
      (topic?'<b>진단에서 선택한 약점 · '+esc(topic.label)+'</b>':plan.active.size?'<b>오답 복습 대상 '+plan.active.size+'문항</b>':ranked[0]?.checks.length?'<b>새 문제로 확인</b>':ranked[0]?.gaps.length?'<b>풀이 기록 없는 주제 확인</b>':'<b>시험 유형 우선</b>')+
      '</div>'+(topic?'<button data-unfocus>조건 해제</button>':'')+'</div>':
      '<div class="practice-scope"><div><b>'+(fallback?'난도 근거 부족':ranked[0].challengeTier===1?'개인별 도전':'고난도 도전')+'</b><span>'+
      (fallback?'확인된 도전 문항이 없어요.'+(rows.length?' 풀 수 있는 일반 기출을 보여드려요.':''):ranked[0].challengeTier===1?'남은 오답과 같은 주제 · 난도 미확인':'평가 기록 · 구조 추정 · 개인 도전 순으로 선정')+
      '</span></div><button data-weak>약점 보완</button></div>';
    box.innerHTML='<div class="practice-options"><div><h3>'+esc(source.subject)+' · 다음 시험지 <small>2015~2026</small></h3><small class="sub">'+(expanded?'확장 범위 · 타 급수와 국회직·군무원·소방 포함':'기본 범위 · 국가직·지방직·서울시 9급')+'</small></div>'+modeControl+'<label><input type="checkbox" data-scope '+(expanded?'checked':'')+'> 그 외 시험도 포함</label></div>'+
      guidance+hint+(more&&ranked.length>1?comparison(ranked.slice(0,3),index,challenge):'')+(cards||'<p class="sub" role="status">'+(
        topic&&mode==='weak'?'이 약점과 연결된 새 문항을 찾지 못했어요. 조건을 해제하면 같은 과목의 다른 시험지를 볼 수 있어요.':
        '현재 범위에서 추천할 '+esc(source.subject)+' 미풀이 원본이 없습니다. '+emptyHint)+'</p>')+
      (unavailable?'<p class="sub">문항 원문을 분석할 수 없는 시험지 '+unavailable+'개</p>':'')+
      (ranked.length>1?'<div class="row"><button data-swap>다른 시험 추천</button><button data-more aria-expanded="'+more+'">'+(more?'비교 접기':'추천 '+Math.min(3,ranked.length)+'개 비교')+'</button></div>':'')+
      '<div class="next-tools">'+reservePanel(reserve.reserved,index,includeReserved,reserve.days)+
      feedbackPanel(feedback,records.length)+manager+'</div>';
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
    box.onclick=guard(async e=>{
      const b=e.target.closest('button');if(!b||busy)return;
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
      if(b.hasAttribute('data-pick-print'))return printSelection(ranked[Number(b.dataset.pickPrint)],b);
      if(b.hasAttribute('data-unfocus')){topic=null;more=false;rotated.clear();await draw();return}
      if(b.hasAttribute('data-weak')){mode='weak';more=false;rotated.clear();await draw();return}
      if(b.hasAttribute('data-jump')){
        const target=box.querySelector('[data-pick="'+Number(b.dataset.jump)+'"]');
        target?.focus({preventScroll:true});target?.scrollIntoView({block:'center'});return;
      }
      if(b.hasAttribute('data-more')){
        more=!more;await draw();
        (box.querySelector('.paper-compare')||box.querySelector('article'))?.scrollIntoView({block:'nearest'});return;
      }
      if(b.hasAttribute('data-swap')){
        // Commit today's order before exposing the new card. A reload right
        // after a swap must not race a pending IndexedDB write.
        busy=true;box.inert=true;
        try{
          reservedId=undefined;
          rotated.delete(ranked[0].id);rotated.add(ranked[0].id);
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
          prefs=next;reservedId=undefined;rankings.clear();rotated.clear();if(restoring)managing=true;
          await draw();
        }finally{busy=false;box.inert=false}
        return;
      }
      const item=ranked[Number(b.dataset.open??b.dataset.pdf??b.dataset.printPaper)];
      if(!item)return;
      if(b.hasAttribute('data-open')){
        const id=item.d.bankOnly?await registerBankPaper(index.paperFor(item.d)):item.d.id;
        if(!b.isConnected)return;
        await record(item,'open');
        if(b.isConnected)return open(id);
        return;
      }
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
  }
  await draw();
}
