import {$,esc,guard,notice} from './ui.js';
import {subjects,themes} from './model.js';
import {topicLevels} from './topic-model.js';
import {resourcesFor} from './resource-store.js';
import {icon} from './interface.js';
import {mountCollection} from './collection-ui.js';
import {localPractice} from './local-practice.js';
import {state,get,putMeta} from './db.js';
import {selectMock} from './mock-model.js';
import {selectGenerated} from './generated-model.js';
import {registerBankPapers,bankQuestions} from './official-bank.js';
import {openPrint} from './print-ui.js';
import {openPdf,detect} from './pdf.js';
import {mountSession} from './mock-session-ui.js';
import {formatsFor} from './session-format.js';
import {regionRecord,cropProblem} from './region-records.js';
import {bookletLabel} from './exam-identity.js';
import {notebookIndex} from './notebook-model.js';
import {roundShelf,showDraftBatches} from './mock-rounds-ui.js';
import {inMockExamRange,isLanguage,mockSourceCaption} from './mock-source-scope.js';

export async function printable(questions,active,status,customTitle,options={}){
  const {signal,preserveSources,origin,onStored}=options;
  const current=()=>{signal?.throwIfAborted();return active()};
  if(!current())return;
  const papers=[...new Map(questions.filter(r=>!r.note&&!r.docId).map(r=>[r.p.id,r.p])).values()];
  const ids=await registerBankPapers(papers,signal);
  const generated=questions.filter(r=>r.note);
  if(generated.length){
    const {registerGenerated}=await import('./generated-source.js');
    for(const item of generated){if(!current())return;status.textContent=item.note.title+' · 검토한 문항 준비 중';ids.set(item.note.id,await registerGenerated(item.note))}
  }
  const docId=item=>item.docId||ids.get(item.note?.id||item.p.id);
  const s=await state(),index=notebookIndex(s),known=new Map(s.questions.map(q=>[q.id,q])),byDoc=new Map();
  for(const item of questions){
    const id=docId(item);if(!byDoc.has(id))byDoc.set(id,[]);byDoc.get(id).push(item.number);
  }
  const alternateFiles=new Set();
  function printQuestion(id,number){
    const q=known.get(id+'#'+number)||{id:id+'#'+number,doc:id,number,regions:[],secondary:[],status:'미복습'};
    return alternateFiles.has(id)?{...q,regions:[],reviewed:undefined,regionVersion:undefined,text:''}:q;
  }
  const available=preserveSources?new Set(await (await import('./collection-store.js')).fileKeys()):null;
  for(const [id,numbers] of byDoc){
    if(!current())return;
    const doc=index.docs.get(id);
    if(!doc||doc.deleted)throw Error('원본이 휴지통에 있거나 누락되었습니다.');
    if(available&&!available.has(doc.hash)){
      const original=questions.find(item=>docId(item)===id)?.p;
      if(!original?.pdfHash||!available.has(original.pdfHash))throw Error(doc.title+' · 원본 PDF가 없습니다.');
      alternateFiles.add(id);doc.hash=original.pdfHash;doc.detected={};
    }
    const cacheKey='auto-regions:'+id+':'+doc.hash;
    const cached=await get('meta',cacheKey);if(cached)doc.detected={...cached,...doc.detected};
    if(numbers.every(n=>regionRecord(doc,printQuestion(id,n)).regions?.length))continue;
    status.textContent=doc.title+' · 원본에서 문항 위치 확인 중…';
    const file=await get('files',doc.hash);if(!file)throw Error(doc.title+' · 원본 PDF가 없습니다.');
    const pdf=await openPdf(file);let auto;
    try{auto=await detect(pdf,doc.count,{signal,progress:(_label,k,total)=>{if(current())status.textContent=doc.title+' · 영역 확인 '+k+' / '+total}})}finally{await pdf.destroy()}
    if(!current())return;
    doc.detected={...auto,...doc.detected};
    await putMeta(cacheKey,{...cached,...auto});
  }
  if(!current())return;
  const rows=questions.map(item=>{
    const doc=index.docs.get(docId(item)),id=doc.id+'#'+item.number;
    const q=printQuestion(doc.id,item.number);
    if(options.blindMock&&cropProblem(doc,item.number,regionRecord(doc,q)))
      throw Error(doc.title+' · '+item.number+'번의 인쇄 영역을 확인해 주세요.');
    const row=index.byId.get(id)||{id,doc,question:q,linked:[],events:[],count:0,latest:''};
    return {...row,question:q,passageLength:item.passageLength,linked:item.themeIds?item.themeIds.map(t=>index.themeMap.get(t)).filter(Boolean):row.linked,
      ...(item.occurrence?{printOccurrence:item.occurrence,wrongDay:item.wrongDay,wrongSession:item.wrongSession}:{})};
  });
  const type=generated.length===questions.length?'검토한 신규·변형':generated.length?'기출·신규 혼합':'기출 재구성';
  const reconstructed=!!(options.numbering||options.reconstructed||options.subjectPages&&!generated.length);
  openPrint({...s,printSettings:{...s.printSettings,serial:true}},rows,{themeIds:[],preserveSources,numbering:options.numbering,subjectPages:options.subjectPages,reconstructed,topicPaper:options.topicPaper},{origin,onStored,onGraded:options.onGraded,keepOnOutput:options.keepOnOutput,blindMock:options.blindMock,title:customTitle||[...new Set(questions.map(i=>i.p.subject))].join('·')+' '+type+' 모의고사'});
}

export async function storedRegions(doc){
  const cache='auto-regions:'+doc.id+':'+doc.hash;
  const known=Object.keys(doc.detected||{}).length;
  if(known>=doc.count&&!doc.externalRegions)return doc.detected;
  const cached=await get('meta',cache);if(cached||known)return {...cached,...doc.detected};
  if(doc.scanned||doc.fileMissing)return {};
  const file=await get('files',doc.hash);if(!file)return {};
  const pdf=await openPdf(file);try{const areas=await detect(pdf,doc.count);await putMeta(cache,areas);return areas}finally{await pdf.destroy()}
}
export function mountMock(app,s,seed,openReader,workspace){
  const formats=formatsFor(subjects),enabled=formats.length>0;
  app.innerHTML='<div class="toolbar"><h1>실전 동형 모의고사</h1><button id="mock-draft-pick" aria-label="개인 모의고사·신규 원고 가져오기">모의고사 가져오기</button><input type="file" id="mock-draft-file" accept="application/json,.json" hidden></div>'+
    '<div class="collection-modes round-modes" role="group" aria-label="모의고사">'+(enabled?'<button data-workspace="session">과목별 실전</button>':'')+'<button data-workspace="shelf">회차 목록</button><button data-workspace="all" aria-label="테마별 전 문항 모음">테마별 모음</button><button data-workspace="mock" aria-label="문항 수 지정 모의고사">문항 수 지정</button><button data-workspace="legacy" aria-label="실전 유형·전과목">실전 유형</button></div><div id="session-workspace" hidden></div><div id="round-workspace" hidden></div><div id="collection-workspace"></div><div id="legacy-workspace" hidden></div><div id="mock-drafts"></div><div id="mock-batches"></div>';
  const reviewSlot=app.querySelector('#mock-drafts'),batchBox=app.querySelector('#mock-batches');
  function drawDrafts(notes){
    guard(()=>showDraftBatches(batchBox,notes,printable))();
    reviewSlot.replaceChildren();
    const drafts=(notes||[]).filter(note=>note.kind==='mockQuestion'&&!note.drill&&!note.hiddenAt);
    if(!drafts.length)return;
    const review=document.createElement('details');
    review.className='box';
    const summary=document.createElement('summary');
    summary.textContent='신규·변형 문항 검토 ('+drafts.length+')';
    review.append(summary);
    for(const draft of drafts){
      const button=document.createElement('button');
      const label=()=>{button.textContent=draft.title+' · '+(draft.verified?'검토 완료':'검토 필요')};
      label();
      button.onclick=guard(async()=>{
        const {openNoteEditor}=await import('./exchange-ui.js');
        openNoteEditor(draft,async()=>{
          const notes=(await state()).studyNotes,current=notes.find(note=>note.id===draft.id);
          if(current){Object.assign(draft,current);label();await showDraftBatches(batchBox,notes,printable)}
        });
      });
      review.append(button);
    }
    reviewSlot.append(review);
  }
  drawDrafts(s.studyNotes);
  const file=app.querySelector('#mock-draft-file');
  app.querySelector('#mock-draft-pick').onclick=()=>file.click();
  const fileJob=new AbortController();
  file.onchange=guard(async()=>{
    const selected=file.files?.[0];file.value='';if(!selected)return;
    const pick=app.querySelector('#mock-draft-pick');
    pick.disabled=true;pick.textContent='파일 확인 중…';
    let imported;
    try{
      const {readPractice}=await import('./practice-import.js');
      imported=await readPractice(selected,subjects,{signal:fileJob.signal,
        progress:(i,n)=>{pick.textContent=n>1?'파일 확인 '+i+' / '+n:'파일 확인 중…'}});
    }catch(error){
      if(fileJob.signal.aborted)return;
      throw error;
    }finally{pick.disabled=false;pick.textContent='모의고사 가져오기'}
    if(!pick.isConnected||imported?.cancelled)return;
    if(imported){
      const current=await state();if(!pick.isConnected)return;
      shelf.reset();
      if(imported.editions.length>1||imported.revised){
        await loadEdition(current,null);
        notice([imported.editions.length+'회분',imported.added?'보관 '+imported.added+'개':'이미 보관한 회차예요.',
          imported.revised?'수정판 '+imported.revised+'개':'',imported.lessons?'문항 해설 '+imported.lessons+'과목 적용':'',
          imported.existing&&imported.added?'기존 '+imported.existing+'개 유지':''].filter(Boolean).join(' · '));
        return;
      }
      await loadEdition(current,imported);
      if(imported.lessons)notice(imported.title+' · '+imported.lessons+'과목 문항 해설 적용 완료'+
        (imported.existing?' · 기존 기록 유지':''));
      else notice(imported.added?imported.title+' · '+imported.subjects.join('·')+' 보관 완료':'이미 보관한 회차예요. 기록은 그대로 유지했어요.');
      return;
    }
    const {importMockDrafts}=await import('./mock-rounds-ui.js');
    const group=await importMockDrafts(selected);
    const dialog=document.querySelector('#modal');
    dialog.addEventListener('close',guard(async()=>{
      const notes=(await state()).studyNotes||[],saved=new Set(notes.map(n=>n.id));
      if(group.noteIds.every(id=>saved.has(id)))await putMeta(group.key,group);
      if(reviewSlot.isConnected)drawDrafts(notes);
    }),{once:true});
  });
  const primary=app.querySelector('#collection-workspace'),legacy=app.querySelector('#legacy-workspace'),panel=app.querySelector('#round-workspace');
  const modes=[...app.querySelectorAll('[data-workspace]')],shelf=roundShelf(panel,openReader,enabled?loadEdition:null);
  const quick=app.querySelector('#session-workspace');
  let collection,cancelPreparation,cancelSession;
  async function loadEdition(archive,edition){
    s=archive;
    cancelSession?.();cancelSession=null;quick.replaceChildren();
    await select(edition?'session':'shelf',edition);
  }
  function activate(mode){
    primary.hidden=mode!=='all'&&mode!=='mock';legacy.hidden=mode!=='legacy';panel.hidden=mode!=='shelf';
    if(panel.hidden)shelf.hide();
    quick.hidden=mode!=='session';
    if(quick.hidden)cancelSession?.();
    modes.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.workspace===mode)));
  }
  async function select(mode,imported){
    if(mode==='session'&&enabled){
      cancelPreparation?.();activate(mode);
      if(cancelSession)await cancelSession.refresh();
      else cancelSession=mountSession(quick,formats,printable,()=>{shelf.reset();return select('shelf')},s,imported);
      return;
    }
    if(mode==='shelf'){cancelPreparation?.();activate(mode);return shelf.refresh()}
    if(mode==='legacy'){if(!legacy.firstChild)cancelPreparation=mountLegacy(legacy,s);activate(mode);return}
    cancelPreparation?.();
    if(!collection)collection=mountCollection(primary,s,seed,activate,openReader);
    if(mode)collection.mode(mode);
  }
  modes.forEach(b=>b.onclick=guard(()=>select(b.dataset.workspace)));
  const hasRounds=s.worksheets?.length||s.documents.some(d=>!d.deleted&&d.type==='모의고사'&&!d.generatedItem&&!d.libraryHidden);
  const previous=modes.some(b=>b.dataset.workspace===workspace)?workspace:null;
  const landing=hasRounds?'shelf':enabled?'session':null;
  guard(()=>select(seed?null:previous||landing))();
  return ()=>{fileJob.abort();shelf.hide();cancelSession?.();cancelPreparation?.();collection?.dispose()};
}

function mountLegacy(app,s){
  const catalog=[...(s.officialPapers||[]),...s.documents.filter(d=>!d.deleted)].filter(p=>inMockExamRange(p));
  const styles=['자유 구성','국가직형','지방직형','약점집중형','고난도 만점대비형','최근 기출 경향형','미풀이 우선형'];
  const years=[...new Set(catalog.map(p=>p.year).filter(Boolean))].sort().reverse(),max=years[0]||String(new Date().getFullYear());
  const opts=(selected)=>years.map(y=>'<option '+(y===selected?'selected':'')+'>'+y+'</option>').join('');
  const exams=[...new Set(catalog.map(p=>p.exam).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'));
  app.innerHTML='<h2 class="mock-caption">실전 유형·전과목 구성</h2><p class="sub">'+esc(mockSourceCaption)+'</p>'+
    '<div class="mock-styles" aria-label="모의고사 유형">'+styles.map((v,i)=>'<button data-mock-style="'+i+'" aria-pressed="'+(!i)+'">'+v+'</button>').join('')+'</div><form id="mock-form"><div class="bank-filters"><label>과목<select id="mock-sub">'+subjects.map(v=>'<option>'+v+'</option>').join('')+'<option value="all">네 과목</option></select></label>'+
    '<label>과목당 문항 수<input id="mock-n" type="number" min="1" max="50" value="25"></label><label>구성<select id="mock-kind"><option value="official">공식 기출 재구성</option><option value="local">등록한 PDF 재구성</option><option value="generated">검토한 신규·변형</option><option value="mixed">기출·신규 혼합</option></select></label><label id="mock-mix-label" hidden>과목당 신규·변형 수<input id="mock-mix" type="number" min="1" max="49" value="5"></label><label>기출 시험<select id="mock-exam"><option value="">출제 범위 전체</option>'+exams.map(v=>'<option>'+esc(v)+'</option>').join('')+'</select></label></div>'+
    '<details class="box"><summary>선별 조건</summary><div class="bank-filters"><label>시작 연도<select id="mock-from">'+opts(years.find(y=>Number(y)<=Number(max)-4)||years.at(-1))+'</select></label><label>끝 연도<select id="mock-to">'+opts(max)+'</select></label>'+
    '<label>문항·선지·세부 개념<input type="search" id="mock-query" placeholder="예: 공정력"></label><label>교재 테마<select id="mock-theme"><option value="">전체</option>'+
    themes({schemaVersion:1,books:s.books,guide:true}).filter(t=>t.enabled).map(t=>'<option value="'+esc(t.id)+'">'+esc(t.subject+' · '+t.number+' '+t.title)+'</option>').join('')+
    '</select></label><label>내가 평가한 난이도<select id="mock-level"><option value="">전체</option>'+topicLevels.map(v=>'<option>'+v+'</option>').join('')+'</select></label></div>'+
    '<label class="tick"><input type="checkbox" id="mock-weight" checked>선택 기간의 테마별 기출 비중 반영</label><label class="tick"><input type="checkbox" id="mock-unseen" checked>풀이 기록이 없는 문항</label><label class="tick"><input type="checkbox" id="mock-recent" checked>최근 30일 보관한 문제지 제외</label></details>'+
    '<p id="custom-scope" class="sub" hidden></p><button class="primary mock-submit">문항 선별 '+icon('arrow',15)+'</button></form><p id="mock-status" role="status">'+(years.length?'':'문제은행의 기출과 검토한 신규 문항으로 구성할 수 있습니다.')+'</p><div id="mock-list"></div>';
  const form=$('#mock-form'),status=$('#mock-status'),list=$('#mock-list');
  const active=()=>form.isConnected&&!app.hidden;
  let preparation;
  const cancelPreparation=()=>preparation?.abort();
  if(!s.officialPapers?.length&&s.documents.length)$('#mock-kind').value='local';
  $('#mock-sub').value=subjects.includes('행정법')?'행정법':subjects[0];
  let epoch=0;
  let style=0;
  app.querySelectorAll('[data-mock-style]').forEach(b=>b.onclick=()=>{
    style=+b.dataset.mockStyle;app.querySelectorAll('[data-mock-style]').forEach(x=>x.setAttribute('aria-pressed',String(b===x)));
    const family=['','국가직','지방직'][style];
    $('#mock-exam').value=family?exams.find(x=>x===family+' 9급')||'':'';
    $('#mock-level').value=style===4?'고난도':'';$('#mock-unseen').checked=style===6;$('#mock-weight').checked=style===5;
    form.dispatchEvent(new Event('input'));
  });
  $('#mock-kind').onchange=()=>{$('#mock-mix-label').hidden=$('#mock-kind').value!=='mixed'};
  function scopeHint(){
    const hint=$('#custom-scope'),which=$('#mock-sub').value;
    const language=which==='all'?subjects.some(isLanguage):isLanguage(which);
    hint.hidden=!language||$('#mock-kind').value==='generated';
    if(hint.hidden)return;
    const from=$('#mock-from').value,to=$('#mock-to').value;
    hint.textContent='국어·영어도 여기서 고른 시험과 연도'+(from&&to?'('+from+'~'+to+'년)':'')+'를 따릅니다.'+
      ' 2025년 이후 국가직·지방직 9급 기출만 쓰려면 과목별 실전에서 국어나 영어를 선택하세요.';
  }
  scopeHint();
  form.oninput=()=>{cancelPreparation();epoch++;list.innerHTML='';status.textContent='';scopeHint()};
  form.onsubmit=guard(async e=>{
    e.preventDefault();cancelPreparation();const token=++epoch,which=$('#mock-sub').value,requested=which==='all'?subjects:[which],per=Number($('#mock-n').value);
    list.innerHTML='';
    const resources=await resourcesFor(s);if(!active()||token!==epoch)return;
    const filters={resources,mockExamOnly:true,subjects:requested,exam:$('#mock-exam').value,from:$('#mock-from').value,to:$('#mock-to').value,per,
      unseen:$('#mock-unseen').checked,excludePrinted:$('#mock-recent').checked,query:$('#mock-query').value,theme:$('#mock-theme').value,difficulty:$('#mock-level').value,weightTopics:$('#mock-weight').checked};
    if((style===1||style===2)&&!filters.exam)filters.examFamily=style===1?'국가직':'지방직';
    if(style===3){
      const {recommendationData}=await import('./recommendation-focus.js');
      const plan=recommendationData(s,resources);
      filters.weakTopics=new Set(requested.flatMap(sub=>plan(sub,new Date()).ranked
        .filter(t=>t.theme||t.concept).slice(0,4).flatMap(t=>[t.theme,t.concept]).filter(Boolean)));
    }
    const kind=$('#mock-kind').value,mix=kind==='mixed'?Number($('#mock-mix').value):kind==='generated'?per:0;
    if(!Number.isInteger(mix)||mix<0||kind==='mixed'&&(mix<1||mix>=per))throw Error('혼합 구성의 신규 문항 수는 전체보다 작아야 합니다.');
    const localProgress=(i,n)=>{if(!active()||token!==epoch)throw new DOMException('선별을 취소했습니다.','AbortError');status.textContent=i+' / '+n+'개 자료 확인 중'};
    const official=kind==='local'?await localPractice(s,filters,storedRegions,localProgress):per>mix?await selectMock(s,{...filters,per:per-mix},async p=>{
      if(!active()||token!==epoch)throw new DOMException('선별을 취소했습니다.','AbortError');return bankQuestions(p);
    },(n,total)=>{status.textContent=n+' / '+total+'책형 확인 중…'}).catch(err=>{if(err.name==='AbortError')return {selected:[],counts:{}};throw err}):{selected:[]};
    if(!active()||token!==epoch)return;
    const generated=mix?selectGenerated(await state(),{...filters,per:mix}):{selected:[]},selected=requested.flatMap(sub=>[...official.selected,...generated.selected].filter(r=>r.p.subject===sub));
    const summary=requested.map(sub=>sub+' '+selected.filter(r=>r.p.subject===sub).length+' / '+per+'문항').join(' · ');
    status.textContent=summary;
    if(!selected.length){list.innerHTML='<p class="empty">조건에 맞는 문항이 없습니다.</p>';return}
    list.innerHTML='<button id="mock-print" class="primary">선별한 '+selected.length+'문항 A4 미리보기</button> <button id="mock-cancel" hidden>준비 취소</button><details class="box"><summary>문항과 선정 근거</summary><p>'+(kind==='local'?'등록한 PDF에서 인쇄할 영역을 확인한 문항입니다. 정답·해설 보유 여부는 원본별로 다릅니다.':'기출은 원본과 공개 정답이 있는 책형, 신규·변형은 선지별 근거를 검토한 문항에서 선별했습니다.')+'</p>'+
      selected.map((r,i)=>'<p>'+(i+1)+'. '+esc(r.p.title)+' · '+(r.note?'ChatGPT '+esc(r.note.variant||'신규')+' · 사용자 검토':(r.p.form?esc(bookletLabel(r.p.form))+' ':'')+r.number+'번')+'</p>').join('')+'</details>';
    if(official.trend?.length){
      const labels=new Map(themes({schemaVersion:1,books:s.books,guide:true}).map(t=>[t.id,t.title]));
      list.insertAdjacentHTML('beforeend','<details class="box"><summary>선택 기간의 기출 경향</summary><p class="sub">원본 PDF가 있는 책형에서 중복 문항을 합산했습니다. 분류 비중은 직접 연결한 테마·개념을 기준으로 합니다.</p>'+
        official.trend.map(g=>'<h3>'+esc(g.subject)+'</h3><p>고유 '+g.total+'문항 · 테마·개념 분류 '+g.classified+' / '+g.total+'문항</p><p>지문 평균 '+(g.withStem?Math.round(g.stemLength/g.withStem)+'자 ('+g.withStem+'문항)':'자료 없음')+
          ' · 선지 평균 '+(g.withChoices?(g.choiceCount/g.withChoices).toFixed(1)+'개 ('+g.withChoices+'문항)':'자료 없음')+'</p>'+
          [...g.topics].sort((a,b)=>b[1]-a[1]).slice(0,6).map(([id,n])=>'<p>'+esc(labels.get(id)||id)+' · '+n+'문항 ('+Math.round(n*100/g.total)+'%)</p>').join('')).join('')+'</details>');
    }
    const stop=$('#mock-cancel');stop.onclick=cancelPreparation;
    $('#mock-print').onclick=guard(async e=>{
      const button=e.currentTarget,job=new AbortController();preparation=job;
      button.disabled=true;stop.hidden=false;status.textContent=summary+' · 원본 준비 중…';
      try{
        await printable(selected,()=>active()&&token===epoch,status,undefined,{signal:job.signal,preserveSources:true,subjectPages:true});
        if(token===epoch)status.textContent=summary;
      }catch(error){
        if(token===epoch)status.textContent=summary+' · '+(job.signal.aborted?'미리보기 준비를 취소했습니다.':error.message);
      }finally{
        if(preparation===job)preparation=null;
        button.disabled=false;stop.hidden=true;
      }
    });
  });
  return cancelPreparation;
}
