import {automaticBooklets} from './automatic-booklet-store.js';
import {bookletGroups} from './booklet-views.js';
import {paperEvidence} from './practice-panel.js';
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

const profileCache=new Map();
async function loadProfiles(p,key){
  const slot='next-paper:question-profile:v3:'+key;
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
const challengeNames=['난도 미확인','개인 도전','구조 추정','고난도 평가'];
function reason(item,mode,plan){
  if(mode==='challenge'){
    if(item.challengeTier===1)return '전에 틀린 주제를 새 문제로 연습할 수 있어요. 문항 난도는 확인되지 않았어요.';
    return item.challengeReason+' · '+(item.challengeTier===3?'직접 평가를 우선했어요.':'문항 구조로 추정했어요.');
  }
  if(item.priorityHits.length){
    const n=item.links.filter(link=>link.urgent).length;
    return '집중 보완 주제 '+item.priorityHits.length+'개를 새 문제 '+n+'개로 다시 확인할 수 있어요.';
  }
  if(item.directCount)return '복습할 주제 '+item.directCount+'개를 새 문제로 연습할 수 있어요.';
  if(item.matches)return '보조 테마나 발문에서 연결된 문제예요. 관련 문항의 근거를 확인해 보세요.';
  const why=plan.active.size?'이 시험지는 확인된 약점과 직접 연결되지 않아요. ':'';
  if(item.balance)return why+'최근 한쪽에 집중된 국가직·지방직 기출을 번갈아 연습할 수 있어요.';
  return why+(item.targetMatch?'목표 시험과 같은 종류의 기출을 골랐어요.':'현재 범위에서 다음에 풀 수 있는 기출을 골랐어요.');
}

function reviewGuide(item,challenge){
  if(challenge)return '';
  const labels=item.priorityHits.length?item.priorityHits.map(t=>t.label):
    [...new Set(item.links.filter(t=>t.direct).map(t=>t.label))];
  if(!labels.length)return '';
  const caption=item.priorityHits.length?'집중 보완':'복습 주제';
  return '<div class="review-themes"><small>'+caption+'</small><div>'+
    labels.slice(0,2).map(t=>'<strong>'+esc(t)+'</strong>').join('')+
    (labels.length>2?'<small>외 '+(labels.length-2)+'개</small>':'')+'</div></div>';
}
function paperFacts(item,challenge){
  const total=item.d.count;
  const n=challenge?item.challengeCount:item.matches,kind=challenge?'도전 문항':'약점 관련';
  const fit=item.fit;
  const stats=n?'<span>'+kind+' <b>'+n+' / '+total+'문항 · '+Math.round(n*100/total)+'%</b></span>':'';
  const overlap=fit?'<span>목표 기출 테마 일치 <b>'+fit.percent+'%</b></span>':'';
  const urgency=!challenge&&item.priorityTotal?'<span>집중 보완 <b>'+item.priorityHits.length+' / '+item.priorityTotal+'주제</b></span>':'';
  return (stats||overlap||urgency?'<div class="paper-facts">'+stats+urgency+overlap+'</div>':'')+
    (fit?'<details class="fit-notes"><summary>테마 일치율 기준</summary><p>'+esc(fit.name)+' 기출 '+fit.years.length+'회('+fit.years.join(' · ')+')와 이 시험지의 분류된 '+fit.tagged+'문항을 비교했습니다. 같은 주 테마가 차지하는 비율 중 겹치는 부분의 합입니다. 시험별 분류율 70% 이상, 5문항 이상일 때만 계산합니다.</p></details>':'');
}
function challengeEvidence(item){
  return '<details class="practice-details"><summary>도전 문항과 판단 근거</summary><ul>'+
    item.challenges.map(r=>'<li><b>'+r.number+'번</b><span>'+esc(r.label||r.reason)+'</span><small>'+esc(r.kind)+(r.label?' · '+esc(r.reason):'')+'</small></li>').join('')+
    '</ul><p>평가 기록은 직접 지정한 난도입니다. 구조 추정은 발문과 지문의 조건을, 개인 도전은 아직 남은 오답 주제를 봅니다.</p>'+
    (item.previouslySeen?'<p>이미 푼 문항과 중복 문항은 개수에서 제외했습니다. PDF는 원본 전체로 출력합니다.</p>':'')+'</details>';
}
function comparison(items,index,challenge){
  const row=(a,b,c,d)=>'<span>'+a+'</span><span>'+b+'</span><span>'+c+'</span><span>'+d+'</span>';
  return '<section class="paper-compare" aria-label="추천 시험지 비교"><div>'+row('시험지',challenge?'도전':'약점 관련','테마 일치','해설')+'</div>'+
    items.map((item,i)=>{
      const d=item.d,n=challenge?item.challengeCount:item.matches;
      const focus=challenge?challengeNames[item.challengeTier]:
        (item.priorityTotal?'집중 보완 '+item.priorityHits.length+'/'+item.priorityTotal+'주제 · ':'')+'직접 관련 '+item.directCount+'주제';
      const detail=challenge||item.matches||item.priorityTotal?'<small>'+focus+'</small>':'';
      return '<button data-jump="'+i+'">'+row('<b>'+(i+1)+'.</b> '+esc(paperDisplayTitle(d,index.paperFor(d)))+detail,n+'/'+d.count,
        item.fit?item.fit.percent+'%':'—',item.notes+'개')+'</button>';
    }).join('')+'<small>전체 문항 중 '+(challenge?'도전할':'약점과 관련된')+' 미풀이 문항을 셌어요. 해설은 텍스트가 연결된 문항 수예요. 테마 자료가 부족하면 ‘—’로 표시해요.</small></section>';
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
  const analysis=recommendationData(s,index);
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
    try{await mountNext(slot,s,latest.get(subject)?.d||{subject},open,current,settings,remember,analysis)}
    finally{slot.removeAttribute('aria-busy')}
  }
  app.querySelector('#next-back').onclick=back;
  tabs.onclick=guard(e=>{const b=e.target.closest('[data-next-subject]');if(b&&b.getAttribute('aria-pressed')!=='true')return pick(b.dataset.nextSubject)});
  await pick(first);
}

export async function mountNext(box,s,source,open,archive=null,restore={},remember,analysis){
  const deferKey='next-paper:deferred:'+source.subject;
  const [index,keys,current,deferred]=await Promise.all([resourcesFor(s),
    transaction(['files'],'readonly',({files},read,done)=>read(files.getAllKeys(),done)),archive||state(),get('meta',deferKey)]);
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
  remember?.(()=>({focus:{topic,range},mode,more,rotated:[...rotated]}));

  async function draw(){
    if(!box.isConnected)return;
    const focusKey=mode==='weak'&&topic?.key||'';
    function getRows(kind,focusKey){
      const key=kind+':'+expanded+':'+focusKey;
      if(!rankings.has(key))rankings.set(key,nextPapers({...s,nextPaperPreferences:prefs},source,papers,files,index,
        {expanded,profiles,mode:kind,booklets,now,plan,focusKey}));
      return rankings.get(key);
    }
    const sought=getRows(mode,focusKey),fallback=mode==='challenge'&&!sought.length;
    const rows=fallback?getRows('weak',''):sought;
    const challenge=mode==='challenge'&&!fallback;
    const byId=new Map(rows.map(r=>[r.id,r]));
    const ranked=[...rows.filter(r=>!rotated.has(r.id)),...[...rotated].map(id=>byId.get(id)).filter(Boolean)];
    const excluded=prefs.filter(r=>r.mode!=='available'&&r.subject===source.subject);
    const cards=ranked.slice(0,more?3:1).map((item,i)=>{
      const {d,status,notes}=item,group=groups.groupFor(d.id),p=index.paperFor(d);
      const details=[item.heldYear+'년 시행',bookletLabel(d.form),d.round&&'제'+d.round+'회',d.date,d.count+'문항',
        p?.answerHash&&files.has(p.answerHash)||group?.answers.some(a=>files.has(a.hash))||index.hasManualAnswers(d)||index.hasNoteAnswers(d)?'정답 자료 보유':'정답 보유 미확인',
        notes?'텍스트 해설 '+notes+'문항':group?.solutions.length?'해설 PDF 보유':'텍스트 해설 미등록'].filter(Boolean);
      const label=fallback?'일반 기출 대안':challenge?challengeNames[item.challengeTier]:(i?'대안 '+i:'주추천');
      return '<article class="reading-note practice-panel" data-pick="'+i+'" tabindex="-1"><div class="practice-kicker"><b>'+label+' · '+esc(status)+'</b>'+
        (item.goal?'<span>목표 · '+esc(item.goal)+'</span>':'')+'</div><h3>'+esc(paperDisplayTitle(d,p))+'</h3>'+
        paperFacts(item,challenge)+reviewGuide(item,challenge)+'<p>'+esc(reason(item,challenge?'challenge':'weak',plan))+'</p><p class="practice-meta">'+esc(details.join(' · '))+'</p>'+
        (item.checkLaw?'<p class="law-reminder">'+item.heldYear+'년 기출입니다. 복습할 때 해설에서 출제 당시와 현재의 법령·판례 차이를 확인하세요.</p>':'')+
        '<div class="row practice-actions"><button data-open="'+i+'">시험지 열기</button><button class="primary" data-pdf="'+i+'">인쇄용 원본 PDF 저장</button></div>'+
        (item.coachTitle?'<p class="practice-meta">저장한 학습 계획 · '+esc(item.coachTitle)+'</p>':'')+
        (challenge?challengeEvidence(item):paperEvidence(item))+
        '<details><summary>추천 조정</summary><div class="row"><button data-solved="'+i+'">이 시험은 이미 풀었어요</button><button data-skip="'+i+'">이번 추천에서 제외</button></div></details></article>';
    }).join('');
    const manager='<details data-manager '+(managing?'open':'')+'><summary>제외한 시험 관리 · '+excluded.length+'개</summary>'+
      (excluded.length?excluded.map((r,i)=>'<div class="row"><span>'+esc(r.title)+' · '+(r.mode==='solved'?'이미 푼 시험':'추천 제외')+'</span><button data-restore="'+i+'">제외 해제</button></div>').join(''):'<p class="sub">제외한 시험이 없습니다.</p>')+'</details>';
    const emptyHint=excluded.length?'아래에서 제외한 시험을 확인할 수 있어요.':expanded?'자료실에 미풀이 문제지 원본을 추가해 주세요.':'‘그 외 시험도 포함’을 선택해 추천 범위를 넓혀 보세요.';
    const modeControl='<label><span class="sr-only">추천 기준</span><select data-next-mode><option value="weak">약점 보완</option><option value="challenge" '+(mode==='challenge'?'selected':'')+'>고난도 도전</option></select></label>';
    const period=range?(range[0]||'처음')+' ~ '+range[1]:'최근 30일 오답 · 90일 내 반복 오답';
    const unavailableUrgent=mode==='weak'&&ranked.length&&ranked[0].priorityTotal&&!rows.some(item=>item.priorityHits.length);
    const hint=unavailableUrgent?'<p class="unmet-priority">현재 범위에 집중 보완 주제를 직접 다루는 미풀이 문항이 없어요. '+
      (expanded?'아래에서 다른 연습 기회를 확인하세요.':'‘그 외 시험도 포함’을 선택하면 범위를 넓혀 찾을 수 있어요.')+'</p>':'';
    const guidance=mode==='weak'?'<div class="practice-scope"><div><span>'+esc(period)+'</span>'+
      (topic?'<b>진단에서 선택한 약점 · '+esc(topic.label)+'</b>':plan.active.size?'<b>재확인 '+plan.active.size+'문항</b>':'<b>시험 유형 우선</b>')+
      '</div>'+(topic?'<button data-unfocus>조건 해제</button>':'')+'</div>':
      '<div class="practice-scope"><div><b>'+(fallback?'난도 근거 부족':ranked[0].challengeTier===1?'개인별 도전':'고난도 도전')+'</b><span>'+
      (fallback?'확인된 도전 문항이 없어요.'+(rows.length?' 풀 수 있는 일반 기출을 보여드려요.':''):ranked[0].challengeTier===1?'남은 오답과 같은 주제 · 난도 미확인':'평가 기록 · 구조 추정 · 개인 도전 순으로 선정')+
      '</span></div><button data-weak>약점 보완</button></div>';
    box.innerHTML='<div class="practice-options"><div><h3>'+esc(source.subject)+' · 다음 시험지 <small>2015~2026</small></h3><small class="sub">'+(expanded?'확장 범위 · 타 급수와 국회직·군무원·소방 포함':'기본 범위 · 국가직·지방직·서울시 9급')+'</small></div>'+modeControl+'<label><input type="checkbox" data-scope '+(expanded?'checked':'')+'> 그 외 시험도 포함</label></div>'+
      guidance+hint+(more&&ranked.length>1?comparison(ranked.slice(0,3),index,challenge):'')+(cards||'<p class="sub" role="status">'+(
        topic&&mode==='weak'?'이 약점과 연결된 새 문항을 찾지 못했어요. 조건을 해제하면 같은 과목의 다른 시험지를 볼 수 있어요.':
        '현재 범위에서 추천할 '+esc(source.subject)+' 미풀이 원본이 없습니다. '+emptyHint)+'</p>')+
      (unavailable?'<p class="sub">문항 원문을 분석할 수 없는 시험지 '+unavailable+'개</p>':'')+
      (ranked.length>1?'<div class="row"><button data-swap>다른 시험 추천</button><button data-more aria-expanded="'+more+'">'+(more?'비교 접기':'추천 '+Math.min(3,ranked.length)+'개 비교')+'</button></div>':'')+manager;
    box.querySelector('[data-manager]').ontoggle=e=>{if(e.target.isConnected)managing=e.target.open};
    box.onchange=guard(async e=>{
      if(e.target.matches('[data-next-mode]')){
        mode=e.target.value;more=false;rotated.clear();await draw();return;
      }
      if(!e.target.matches('[data-scope]'))return;
      expanded=e.target.checked;localStorage.setItem(preference,expanded?'1':'0');more=false;rotated.clear();await draw();
    });
    box.onclick=guard(async e=>{
      const b=e.target.closest('button');if(!b||busy)return;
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
          prefs=next;rankings.clear();rotated.clear();if(restoring)managing=true;
          await draw();
        }finally{busy=false;box.inert=false}
        return;
      }
      const item=ranked[Number(b.dataset.open??b.dataset.pdf)];
      if(!item)return;
      if(b.hasAttribute('data-open'))return open(item.d.bankOnly?await registerBankPaper(index.paperFor(item.d)):item.d.id);
      const blob=await get('files',item.d.hash);if(!blob)throw Error('원본 PDF를 찾을 수 없습니다.');
      download(blob,item.d.filename||item.d.title+'.pdf');
    });
  }
  await draw();
}
