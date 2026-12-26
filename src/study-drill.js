import {renderRecent,statusLine,recentPapers} from './workbook-ui.js';
import {entries,hash,state,transaction} from './db.js';
import {esc,guard,notice} from './ui.js';
import {drillPrefix} from './ink-records.js';
import {resourcesFor} from './resource-store.js';
import {sheetReadings} from './sheet-readings.js';
import {practiceEntry,practiceDraft,restorePractice} from './topic-practice.js';
import {savePractice} from './topic-practice-store.js';
import {practiceRun} from './topic-practice-run.js';
import {paperDisplayTitle} from './library-labels.js';
import {reviewInfo,policySubject} from './source-review.js';
import {openMockReading} from './mock-reading.js';
import {paceBreakdown} from './analysis-controls.js';
import {registerBankPaper} from './official-bank.js';

function normalize(ref){
  if(!ref)return;
  if(typeof ref==='object')return {doc:ref.doc?.id||ref.doc,number:ref.number};
  const i=ref.lastIndexOf('#');
  return {doc:ref.slice(0,i),number:Number(ref.slice(i+1))};
}
function originals(items){
  return {byKey:new Map(items.map(r=>[r.key,r])),byStable:new Map(items.map(r=>[r.stable,r]))};
}
function signature(draft){return JSON.stringify(draft.refs.map(r=>r.stable))}
async function unfinished(s,subject,origin){
  const all=await entries(drillPrefix),done=new Set((s.worksheets||[]).map(w=>w.practiceRunId));
  return all.filter(d=>(!subject||d.subject===subject)&&(!origin||origin===d.origin)&&!done.has(d.token));
}

// Each drill has its own token. It cannot overwrite a themed exercise or
// force the reader to discard another unfinished set to change subjects.
export async function resumeDrills(container,{subject,origin,archive,openReader,refresh}){
  if(!container)return;
  const drafts=await unfinished(archive,subject,origin);
  if(!container.isConnected)return;
  const recent=document.createElement('div');
  renderRecent(recent,archive,{subject,origin,refresh});
  container.innerHTML=drafts.map((d,i)=>'<div class="drill-resume"><div><b>'+esc(d.title||d.subject)+'</b>'+
    '<small>응답 '+Object.values(d.marks).filter(m=>m.choice).length+' / '+d.refs.length+'</small></div>'+
    '<button data-resume-drill="'+i+'">이어 풀기</button><button data-forget-drill="'+i+'">지우기</button></div>').join('');
  if(!recent.hidden)container.prepend(recent);
  container.onclick=guard(async e=>{
    const b=e.target.closest('button');
    if(!b)return;
    e.stopPropagation();
    const draft=drafts[Number(b.dataset.resumeDrill??b.dataset.forgetDrill)];
    if(!draft)return;
    if(b.hasAttribute('data-forget-drill')){
      if(!confirm('이 이어 풀기의 미제출 답안과 필기를 지울까요? 기존 점수와 원본은 유지돼요.'))return;
      await savePractice(draft,draft.revision,'discard');
      b.closest('.drill-resume')?.remove();
      return;
    }
    b.disabled=true;
    try{await startDrill({draft,opener:b,archive,refresh,openReader,origin:draft.origin})}
    finally{b.disabled=false}
  });
}

export async function startDrill({refs,draft,archive,opener,title,refresh,openReader,origin,onStart,onUnavailable,offerNext=false}){
  const app=opener?.closest('#app');
  if(!app||!opener.isConnected||app.querySelector('.study-drill'))return;
  const savedY=window.scrollY;
  const resources=await resourcesFor(archive);
  const docs=new Map([...archive.documents,...resources.virtual].map(d=>[d.id,d]));
  const byStable=new Map();
  for(const d of docs.values())if(!d.deleted)byStable.set(resources.paperFor(d)?.id||d.id,d);
  const files=await transaction(['files'],'readonly',({files},read,done)=>read(files.getAllKeys(),k=>done(new Set(k))));
  const original=draft?draft.refs.map(r=>{
    const id=normalize(r.key),stable=normalize(r.stable);
    const d=docs.get(id.doc);
    return d&&!d.deleted?id:{doc:byStable.get(stable.doc)?.id,number:stable.number};
  }):refs.map(normalize);
  const candidates=original.filter(({doc,number})=>{
    const d=docs.get(doc);
    return d&&!d.deleted&&files.has(d.hash)&&number>=1&&number<=d.count;
  });
  const requested=new Set(candidates.map(r=>r.doc+'#'+r.number));
  if(requested.size!==candidates.length)throw Error('같은 문항을 두 번 넣을 수 없어요. 목록을 새로 열어 주세요.');
  if(!opener.isConnected)return;
  const rows=await sheetReadings(archive,{refs:candidates},{bulkCards:true});
  const items=[],seen=new Set();
  for(const row of rows){
    const {doc}=row,paper=resources.paperFor(doc),subject=doc.subject;
    if(policySubject(subject)&&reviewInfo(row.question,doc).blocked)continue;
    const item=practiceEntry(row,{doc,paper,subject,title:paperDisplayTitle(doc,paper),year:doc.year,
      form:doc.form||paper?.form||'',agency:doc.exam||paper?.exam||'',sourceId:paper?.id||doc.id});
    if(!item.answers.length||item.textOnly||item.conflict||seen.has(item.stable)||item.distinct&&seen.has(item.distinct))continue;
    seen.add(item.stable);if(item.distinct)seen.add(item.distinct);
    items.push(item);
  }
  if(!opener.isConnected)return;
  if(!items.length){
    if(!draft&&onUnavailable)return onUnavailable();
    return notice('채점할 원문이나 확정 정답이 없어요. 원본 시험지에서 확인해 주세요.','error');
  }
  const subject=items[0].subject;
  if(items.some(r=>r.subject!==subject))throw Error('한 과목씩 풀 수 있어요.');
  const seed={...practiceDraft(subject,items),origin,title};
  if(!draft){
    const existing=await unfinished(archive,subject,origin);
    draft=existing.find(d=>signature(d)===signature(seed));
  }
  if(draft){
    const restored=restorePractice(draft,originals(items),subject);
    if(!restored||restored.length!==items.length)throw Error('열었던 문항이나 정답표가 바뀌었어요. 이전 답안은 보관했어요.');
  }else{
    draft=seed;
    const same=recentPapers(archive,subject,origin).find(({sheet,attempt})=>!attempt.confirmed&&sheet.practiceRunId&&
      sheet.refs.length===items.length&&sheet.refs.every((r,i)=>r.number===items[i].number&&r.doc===items[i].doc.id));
    if(same)draft.token=same.sheet.practiceRunId;
  }
  const appTitle=draft.title||title||subject;
  const sheetId=await hash(new Blob(['topic practice 1',draft.token]));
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
  function commit({sheet,archive:updated}){
    const attempt=sheet.attempts.at(-1),n=sheet.refs.length;
    host.removeAttribute('aria-busy');
    host.innerHTML='<div class="tp-run-bar"><button data-return>‹ 돌아가기</button><h2>'+esc(appTitle)+'</h2></div>'+
      '<div class="tp-finish"><h2>'+ (n-attempt.wrong.length)+' / '+n+' 정답</h2>'+
      '<p>'+statusLine(sheet,attempt)+'</p>'+
      paceBreakdown(attempt.pace)+'<div class="tp-actions"><button data-drill-read>문항 해설'+
      '</button><button '+(offerNext?'':'class="primary" ')+'data-drill-next>'+(origin==='next'?'다음 추천 보기':'진단 다시 보기')+'</button>'+
      (offerNext?'<button class="primary" data-continue-plan>다음 순서 풀기</button>':'')+'</div></div>';
    if(offerNext)host.querySelector('[data-continue-plan]').onclick=()=>leave(true);
    host.querySelector('[data-drill-read]').onclick=e=>openMockReading(updated,sheet,
      {opener:e.currentTarget,attempt,start:1});
    host.querySelector('[data-return]').onclick=host.querySelector('[data-drill-next]').onclick=leave;
    window.scrollTo(0,0);
  }
  const runner=practiceRun(host,archive,items,draft,{leave,commit,original:async r=>{
    const id=r.doc.bankOnly?await registerBankPaper(r.paper):r.doc.id;
    if(section.isConnected)return openReader(id,undefined,r.number);
  }});
  section.focus({preventScroll:true});
}
