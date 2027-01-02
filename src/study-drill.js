import {addResultReview,renderRecent,statusLine,recentPapers} from './workbook-ui.js';
import {entries,hash} from './db.js';
import {esc,guard,notice} from './ui.js';
import {drillPrefix} from './ink-records.js';
import {readDrills,recheckDrill} from './drill-preflight.js';
import {practiceDraft,practiceRef,restorePractice} from './topic-practice.js';
import {savePractice} from './topic-practice-store.js';
import {practiceRun} from './topic-practice-run.js';
import {openMockReading} from './mock-reading.js';
import {paceBreakdown} from './analysis-controls.js';
import {analysisArchive} from './analysis-policy.js';
import {registerBankPaper} from './official-bank.js';

function originals(items){
  return {byKey:new Map(items.map(r=>[r.key,r])),byStable:new Map(items.map(r=>[r.stable,r]))};
}
function signature(draft){return JSON.stringify(draft.refs.map(r=>r.stable))}
async function unfinished(s,subject,origin){
  const all=await entries(drillPrefix),done=new Set((s.worksheets||[]).map(w=>w.practiceRunId));
  return all.filter(d=>(!subject||d.subject===subject)&&(!origin||origin===d.origin)&&!done.has(d.token));
}

function pendingPaper(archive,subject,origin,refs){
  const candidates=origin==='next'?analysisArchive(archive):archive;
  return recentPapers(candidates,subject,origin).find(({sheet,attempt})=>!attempt.confirmed&&sheet.practiceRunId&&
    (origin!=='next'||attempt.board&&!attempt.gradedSubject&&!attempt.wrong.length&&!attempt.uncertain?.length)&&
    sheet.refs.length===refs.length&&sheet.refs.every((r,i)=>r.number===refs[i].number&&r.doc===refs[i].doc));
}

function sameRound(a,b){
  return !!a&&a.attempt.id===b.attempt.id&&a.attempt.revision===b.attempt.revision&&
    a.sheet.id===b.sheet.id&&a.sheet.practiceRunId===b.sheet.practiceRunId&&a.sheet.hash===b.sheet.hash;
}

// Match the automatic opener, including its draft precedence. The explicit
// list may instead lead with a different (even analysis-excluded) attempt.
function reviewTarget(archive,subject,drafts,{refs,index}){
  if(drafts.length){
    const docs=new Map([...archive.documents,...index.virtual].map(d=>[d.id,d]));
    if(refs.some(r=>docs.get(r.doc)?.subject!==subject))return;
    const stable=JSON.stringify(refs.map(r=>(index.paperFor(docs.get(r.doc))?.id||r.doc)+'#'+r.number));
    const draft=drafts.find(d=>signature(d)===stable);
    if(draft){
      if(draft.token&&draft.revision&&draft.refs.every((r,i)=>r.key===refs[i].doc+'#'+refs[i].number))return {draft};
      return;
    }
  }
  const pending=recentPapers(archive,subject,'next').find(r=>!r.attempt.confirmed);
  if(!pending?.sheet.id||!pending.attempt.id||!pending.attempt.revision)return;
  const paper=pendingPaper(archive,subject,'next',refs);
  if(paper?.attempt===pending.attempt&&paper.sheet.id===pending.sheet.id)return {paper};
}

// Each drill has its own token. It cannot overwrite a themed exercise or
// force the reader to discard another unfinished set to change subjects.
export async function resumeDrills(container,{subject,origin,archive,openReader,refresh,review}){
  if(!container)return;
  const drafts=await unfinished(archive,subject,origin);
  if(!container.isConnected)return;
  const recent=document.createElement('div');
  renderRecent(recent,archive,{subject,origin,refresh,includeFocus:!drafts.length});
  container.innerHTML=drafts.map((d,i)=>{
    const title=d.title||d.subject;
    const label=origin==='next'?'문항별 풀이'+(drafts.length>1?' '+(i+1):''):'';
    const name=action=>label?' aria-label="'+esc([action,title,label].join(', '))+'"':'';
    return '<div class="drill-resume"><div><b>'+esc(title)+'</b>'+
      '<small>'+(label?label+' · ':'')+'응답 '+Object.values(d.marks).filter(m=>m.choice).length+' / '+d.refs.length+'</small></div>'+
      '<button data-resume-drill="'+i+'"'+name('이어 풀기')+'>이어 풀기</button><button data-forget-drill="'+i+'"'+name('지우기')+'>지우기</button></div>';
  }).join('');
  if(!recent.hidden)container.prepend(recent);
  let target;
  container.onclick=guard(async e=>{
    const b=e.target.closest('button');
    if(!b)return;
    e.stopPropagation();
    const draft=drafts[Number(b.dataset.resumeDrill??b.dataset.forgetDrill)];
    if(!draft)return;
    if(b.hasAttribute('data-forget-drill')){
      const row=b.closest('.drill-resume');
      if(row.querySelector('[data-resume-drill]').disabled)return;
      if(!confirm('이 이어 풀기의 미제출 답안과 필기를 지울까요? 기존 점수와 원본은 유지돼요.'))return;
      row.inert=true;
      try{await savePractice(draft,draft.revision,'discard')}
      finally{row.inert=false}
      row.remove();
      if(target?.draft===draft&&container.isConnected)await refresh({keepSubject:true});
      return;
    }
    b.disabled=true;
    try{await startDrill({draft,opener:b,archive,refresh,openReader,origin:draft.origin})}
    finally{b.disabled=false}
  });
  if(review&&origin==='next')target=reviewTarget(archive,subject,drafts,review);
  if(target){
    const button=target.paper?recent.querySelector('[data-paper-do="resume"]'):
      container.querySelector('[data-resume-drill="'+drafts.indexOf(target.draft)+'"]');
    if(button)return {...target,button};
  }
}

export async function startDrill({refs,preview,draft,archive,opener,title,refresh,openReader,origin,onStart,onUnavailable,offerNext=false,expected}){
  const app=opener?.closest('#app');
  if(!app||!opener.isConnected||app.querySelector('.study-drill'))return;
  const savedY=window.scrollY;
  const displayed=archive;
  const checked=preview?await recheckDrill(preview):(await readDrills(archive,[refs],{origin,draft}))[0];
  if(!opener.isConnected||app.querySelector('.study-drill'))return;
  if(!checked){
    await refresh?.();
    return notice('문항이나 채점 근거가 바뀌었어요. 새 추천을 확인해 주세요.');
  }
  const {original,items}=checked;
  if(preview)archive=checked.archive;
  if(!items.length){
    if(!draft&&onUnavailable)return onUnavailable();
    return notice('채점할 원문이나 확정 정답이 없어요. 원본 시험지에서 확인해 주세요.','error');
  }
  const subject=items[0].subject;
  if(items.some(r=>r.subject!==subject))throw Error('한 과목씩 풀 수 있어요.');
  const seed={...practiceDraft(subject,items),origin,title};
  let resumePaper;
  if(!draft){
    const existing=await unfinished(archive,subject,origin);
    draft=existing.find(d=>signature(d)===signature(seed));
  }
  if(expected){
    const prior=expected.draft;
    const valid=prior?draft?.token===prior.token&&draft.revision===prior.revision:
      !draft&&sameRound(pendingPaper(archive,subject,origin,preview.refs),expected.paper);
    if(!valid){
      await refresh({keepSubject:true});
      return notice('풀이 기록이 바뀌었어요. 다시 선택해 주세요.');
    }
  }
  if(draft){
    const restored=restorePractice(draft,originals(items),subject);
    if(!restored||restored.length!==items.length)throw Error('열었던 문항이나 정답표가 바뀌었어요. 이전 답안은 보관했어요.');
  }else{
    draft=seed;
    // Match the recommendation's visible rounds. Explicit resume buttons still use the full archive.
    const same=pendingPaper(displayed,subject,origin,items.map(practiceRef));
    if(origin==='next')resumePaper=same;
    else if(same)draft.token=same.sheet.practiceRunId;
  }
  const appTitle=draft.title||title||subject;
  const sheetId=resumePaper?.sheet.id??await hash(new Blob(['topic practice 1',draft.token]));
  if(!opener.isConnected||app.querySelector('.study-drill'))return;
  if(items.length<original.length)notice('원본·정답이 확인된 '+items.length+'문항만 열었어요. 중복과 검토 대상은 뺐어요.');
  if(onStart)await onStart(sheetId,items);
  if(!opener.isConnected)return;
  const section=document.createElement('section');
  section.className='tp study-drill';section.tabIndex=-1;
  section.innerHTML='<div class="tp-run"></div>';
  app.append(section);window.scrollTo(0,0);
  const host=section.firstElementChild;
  const watch=new MutationObserver(()=>{
    if(!opener.isConnected||!section.isConnected){
      watch.disconnect();runner.teardown();section.remove();
    }
  });
  watch.observe(app,{childList:true,subtree:true});
  const leave=guard(async next=>{
    watch.disconnect();section.remove();
    if(!opener.isConnected)return;
    await refresh?.(next===true);
    if(next===true)return;
    if(opener.isConnected)opener.focus({preventScroll:true});
    window.scrollTo(0,savedY);
  });
  function commit({sheet,archive:updated,attempt=sheet.attempts.at(-1)}){
    const n=sheet.refs.length;
    host.removeAttribute('aria-busy');
    host.innerHTML='<div class="tp-run-bar"><button data-return>‹ 돌아가기</button><h2>'+esc(appTitle)+'</h2></div>'+
      '<div class="tp-finish"><h2>'+ (n-attempt.wrong.length)+' / '+n+' 정답</h2>'+
      '<p>'+statusLine(sheet,attempt)+'</p>'+
      paceBreakdown(attempt.pace,{sheet,result:attempt})+'<div class="tp-actions"><button data-drill-read>문항 해설'+
      '</button><button '+(offerNext?'':'class="primary" ')+'data-drill-next>'+(origin==='next'?'다음 추천 보기':'진단 다시 보기')+'</button>'+
      (offerNext?'<button class="primary" data-continue-plan>다음 순서 풀기</button>':'')+'</div></div>';
    addResultReview(host,sheet,attempt);
    if(offerNext)host.querySelector('[data-continue-plan]').onclick=()=>leave(true);
    host.querySelector('[data-drill-read]').onclick=e=>openMockReading(updated,sheet,
      {opener:e.currentTarget,attempt,start:1});
    host.querySelector('[data-return]').onclick=host.querySelector('[data-drill-next]').onclick=leave;
    window.scrollTo(0,0);
  }
  const runner=practiceRun(host,archive,items,draft,{leave,commit,resumePaper,original:async r=>{
    const id=r.doc.bankOnly?await registerBankPaper(r.paper):r.doc.id;
    if(section.isConnected)return openReader(id,undefined,r.number);
  }});
  section.focus({preventScroll:true});
}
