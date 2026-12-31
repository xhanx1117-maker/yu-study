import {blankSubject,languagePair,pairSubjects,pairStatus,pendingSubject,subjectStatus,gradeCount} from './subject-grading.js';
import {readingBookletRows} from './reading-booklet.js';
import {readingParts} from './official-shared-prompts.js';
import {topicResolver} from './guide-catalog.js';
import {themes} from './model.js';
import {quickMarks} from './quick-marks.js';
import {addReviewList} from './guide-ui.js';
import {answerChanges} from './answer-review-ui.js';
import {revisionNotice} from './practice-shelf.js';
import {practiceQuestion} from './practice-paper.js';
import {sheetPosition,readingPosition,checkSessionOrder,keyRows,gradeCheck,sessionFormats} from './session-format.js';
import {state,change,get,hash} from './db.js';
import {download} from './download.js';
import {$,esc,modal,guard,notice,markModalSaved,mayLeaveModal} from './ui.js';
import {bankQuestions} from './official-bank.js';
import {keepWorksheet,markWorksheet,releaseBlankSubject} from './worksheet-model.js';
import {canRemoveTraining,removeTraining} from './training-removal.js';
import {materialIndex} from './materials.js';
import {bookletLabel} from './exam-identity.js';
import {resourcesFor} from './resource-store.js';
import {priorPrint} from './printed-ui.js';
import {printKey} from './printed-state.js';
import {logOutput} from './output-log.js';
import {studyDay} from './study-events.js';
import {explanationBlocks,answerNumbers,compactMultiple} from './explanation-presentation.js';
import {localAnswers,readingAnswer} from './reading-answers.js';
import {worksheetDraft,worksheetOmissions} from './grade-drafts.js';
import {markFeedback} from './motion.js';
import {gradeModeButtons,updateGradeMode} from './grade-ui.js';
import {roundAnalysis} from './analysis-controls.js';
import {policyKey,worksheetChoiceCount} from './analysis-policy.js';
import {offerKoreanDrillCopy} from './korean-drill-ui.js';
import {lifetime} from './practice-dialog.js';
import {boardEnabled,launchSheet,openSubset} from './workbook-ui.js';
import {sheetCode} from './paper-code.js';

export async function storeWorksheet(title,file,refs,origin,daily=false,numbering,fromSearch=false,layout){
  const key=await hash(file),identity=origin?[key,refs,origin.planId,origin.volumeNumber]:daily?[key,refs,'daily',studyDay(new Date())]:[key,refs];
  if(numbering)identity.push(numbering);
  const id=await hash(new Blob([JSON.stringify(identity)]));
  let kept=id;const writes=[];
  await change(s=>{
    const prior=origin&&(s.worksheets||[]).find(w=>w.planId===origin.planId&&w.volumeNumber===origin.volumeNumber);
    if(prior){
      if(JSON.stringify(refs)!==JSON.stringify(prior.refs))throw Error('저장한 권의 원문 순서가 달라졌습니다.');
      kept=prior.id;return;
    }
    if(numbering){
      const subjects=new Map(s.documents.map(d=>[d.id,d.subject]));
      checkSessionOrder(numbering,refs.map(r=>subjects.get(r.doc)));
    }
    const saved=keepWorksheet(s,{id,title,hash:key,refs,...(numbering?{numbering}:{}),created:new Date().toISOString(),attempts:[],...origin,...(daily?{daily:true}:{}),...(fromSearch?{fromSearch:true}:{})});
    if(layout&&!saved.inkPaper)saved.inkPaper={hash:key,layout};
    writes.push([key,file]);
  },writes);
  return kept;
}

const savedClock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const savedAt=sheet=>studyDay(sheet.created)+(sheet.training?' '+savedClock.format(new Date(sheet.created)):'');
function savedSheets(list,docs){
  return list.map((w,i)=>{
    const last=w.attempts.at(-1);
    const state=last?.gradedSubject?pairStatus(w):!last?'채점 시작':last.confirmed?
      w.attempts.length+'회 · '+Math.round(1000*(1-last.wrong.length/w.refs.length))/10+'점':
      w.attempts.length+(last.board?'회 · 이어 풀기':'회 · 이어서 채점');
    return '<button class="bank-row saved-sheet" data-sheet="'+i+'"><strong>'+esc(w.title)+'</strong><small>'+
      savedAt(w)+' · '+w.refs.length+'문항 · '+sheetCode(w,docs)+'</small><span>'+state+'</span></button>';
  }).join('');
}
export async function openPaperCode(code,refresh,current){
  const s=await state();
  if(!current())return;
  const docs=new Map(s.documents.map(d=>[d.id,d]));
  const list=(s.worksheets||[]).filter(w=>sheetCode(w,docs)===code).sort((a,b)=>b.created.localeCompare(a.created));
  if(!list.length)return notice('이 기기에 '+code+' 시험지가 없어요. 번호와 보관 여부를 확인해 주세요.');
  if(list.length===1)return openSheet(list[0].id,refresh,undefined,current);
  const panel=modal('<h2>'+esc(code)+' · 시험지 선택</h2><div class="bank-list">'+savedSheets(list,docs)+'</div>');
  panel.querySelectorAll('[data-sheet]').forEach(b=>b.onclick=guard(()=>openSheet(list[Number(b.dataset.sheet)].id,refresh,undefined,()=>panel.isConnected&&current())));
}
export function listWorksheets(app,s,refresh){
  const list=[...(s.worksheets||[])].sort((a,b)=>b.created.localeCompare(a.created));
  const rows=savedSheets(list,new Map(s.documents.map(d=>[d.id,d])));
  app.insertAdjacentHTML('beforeend',rows?
    '<section class="stored-sheets"><h2>보관한 문제지</h2><div class="bank-list">'+rows+'</div></section>':
    '<section class="study-empty"><h2>아직 보관한 문제지가 없어요</h2><p>A4 미리보기에서 ‘재출력·채점용으로 보관’을 누르면 출력 번호 그대로 채점할 수 있어요.</p></section>');
  app.querySelectorAll('[data-sheet]').forEach(b=>b.onclick=guard(()=>openSheet(list[Number(b.dataset.sheet)].id,refresh)));
}

export async function companionEntries(s,sheet,docs,type,marks,reviewRows){
  const selected=marks&&new Map(marks.map(m=>[m.serial,m]));
  // The dialog already resolved the whole source group before filtering.
  // Standalone callers must use that same resolver, even for a single copy.
  const review=!!selected&&type!=='정답표';
  if(review&&!reviewRows){
    const {markedRows}=await import('./choice-index.js');
    const attempt={wrong:[],uncertain:[]};
    for(const m of selected.values())(m.mark==='wrong'?attempt.wrong:attempt.uncertain).push(m.serial);
    reviewRows=new Map((await markedRows(s,sheet,attempt)).map(row=>[row.serial,row]));
  }
  const resources=await resourcesFor(s),cache=new Map(),links=materialIndex(s.documents),qs=new Map(s.questions.map(q=>[q.id,q]));
  const entries=[],mappedByDoc=new Map();
  const topics=marks&&topicResolver(s,resources,themes({schemaVersion:1,books:s.books}),{local:qs});
  for(const [i,r] of sheet.refs.entries()){
    const mark=selected?.get(i+1);
    if(selected&&!mark)continue;
    const d=docs.get(r.doc);if(!d)throw Error('문항의 원본 자료를 찾을 수 없습니다.');
    const row=review?reviewRows.get(i+1):null;
    if(review&&(row?.serial!==i+1||d.id!==r.doc||row.doc?.id!==r.doc||row.number!==r.number||
      row.doc.hash!==d.hash||row.doc.subject!==d.subject||!row.answer))
      throw Error('문항의 원본과 해설을 다시 확인해 주세요.');
    const p=resources.paperFor(d);
    if(p&&!row&&!cache.has(p.id)){
      const rows=await bankQuestions(p,{verifyReading:!!marks,notes:s.studyNotes});
      cache.set(p.id,new Map((marks?readingBookletRows(rows):rows).map(q=>[q.number,q])));
    }
    const official=row?{parts:row.parts}:cache.get(p?.id)?.get(r.number),lines=[];
    const sourceKey=row?.answer??official;
    let original,digit,reading;
    if(sourceKey?.status==='공개 정답'&&!sourceKey.warnings?.length)digit=sourceKey.answer;
    const created=practiceQuestion(d,r.number),group=links.groupFor(d.id),question=qs.get(d.id+'#'+r.number);
    if(created)digit=created.answer;
    const key=group?.answers[0];
    if(type==='정답표'&&(sheet.numbering||sheet.training)&&!official?.answer&&!created){
      if(!mappedByDoc.has(d.id))mappedByDoc.set(d.id,await localAnswers(d,group).catch(()=>new Map()));
      const mapped=mappedByDoc.get(d.id).get(r.number);
      if(mapped){
        if(mapped.status==='공식 최종 정답')digit=mapped.answer;
        lines.push([mapped.status,mapped.answer+'번',mapped.source].filter(Boolean).join(' · '));
      }
    }
    if(type==='정답표'){
      if(!lines.length){
        if(created?.practice)lines.push('창작 모의고사 정답 '+created.answer+'번');
        else if(created?.drill)lines.push('약점 훈련 정답 '+created.answer+'번');
        else if(created)lines.push('ChatGPT '+created.variant+' · 사용자 검토 정답 '+created.answer+'번');
        else if(official?.answer&&official.status!=='미확보')lines.push([official.status,official.answer,official.source,...official.warnings].filter(Boolean).join(' · '));
        else lines.push('정답 미등록'+(key||p?.answerHash?' · 연결 정답 원본 확인 · '+(key?.title||p.title)+' · 원문 '+r.number+'번':''));
      }
    }
    else{
      if(created&&!created.practice)lines.push(created.drill?'약점 훈련 · 파일에 담긴 풀이':'ChatGPT '+created.variant+' · 사용자 검토 완료',created.solution,...created.optionReasons.map((r,i)=>(i+1)+'번 근거 · '+r),...created.sources,...(created.asOf?['기준일 '+created.asOf]:[]));
      const notes=resources.notesFor(d).get(r.number);
      if(!row&&notes?.size&&!created&&!official?.answer&&!mappedByDoc.has(d.id))mappedByDoc.set(d.id,await localAnswers(d,group).catch(()=>new Map()));
      // Never merge a disputed answer with an individual note's number.
      // The same status also suppresses answer-based notebook references.
      const held=row?.answer.status==='검토 필요';
      const resolved=held?{status:'검토 필요'}:row?.answer??
        readingAnswer(official,mappedByDoc.get(d.id)?.get(r.number),question?.solution?.answer,created);
      const pending=()=>({kind:'answer',label:'검토 필요',text:'검토 필요',value:'',numbers:[]});
      for(const n of notes?.values()||[]){
        if(n.originalRegions?.length)original=n;
        const blocks=explanationBlocks(n,{...official,...resolved,parts:readingParts(d,r.number,official?.parts,p?.pdfHash)});
        lines.push(...(held?blocks.map(b=>b.kind==='answer'?pending():b):blocks));
      }
      const hasText=Boolean(lines.length);
      if(held&&!hasText)lines.push(pending());
      else if(mark&&!hasText&&resolved?.answer)lines.push({kind:'answer',text:[resolved.status,resolved.answer].filter(Boolean).join(' · ')});
      const source=question?.solution?.doc&&docs.get(question.solution.doc);
      const reference=source?'연결한 해설 원본 · '+source.title+' · '+question.solution.page+'쪽':
        !hasText&&group?.solutions.length?'연결 해설 원본 · '+group.solutions.map(v=>v.title).join(' / ')+' · 원문 '+r.number+'번':'';
      const empty=reference||question?.solution?.text?.trim()||'저장한 문항 해설 없음';
      if(reference||!hasText)lines.push(empty);
      // Preserve structured notes and answer evidence for the screen. The PDF
      // still needs the full choice text and the original ordered blocks.
      if(mark)reading={answer:resolved,notes:Array.from(notes?.values()||[]),reference,empty,warning:row.warning};
    }
    const label=readingPosition(sheet,i+1).label;
    const slot=mark?(mark.mark==='wrong'?'오답':'△')+' · '+(mark.heading||label):label;
    const practice=type!=='정답표'&&created?.practice&&resources.notesFor(d).get(r.number)?.size===1&&
      resources.notesFor(d).get(r.number).has('practice-note-'+d.id+'#'+r.number)&&!question?.solution?.doc?
      {question:created,heading:sheet.numbering||mark?.heading?slot:slot+' · '+d.subject+' 원문 '+r.number+'번',subject:d.subject}:null;
    const detail=mark?{mark,doc:d,number:r.number,official,created,question,reading,paperHash:p?.pdfHash,topics:topics(d,r.number,question,p?.id)}:undefined;
    entries.push({detail,practice,heading:slot+' · '+[d.title,bookletLabel(d.form),'원문 '+r.number+'번'].filter(Boolean).join(' · '),original,lines,digit});
  }
  return entries;
}

// Keep a verified pair readable on the marking grid as well.
function gradingKey({answer,entry}){
  if(answer!=='*')return answer;
  const numbers=answerNumbers(entry.digit);
  return numbers.length>1&&numbers.every(n=>/^[1-5]$/.test(n))?compactMultiple(numbers):'확인';
}

// The displayed number can restart. data-serial and all saved marks never do.
function sheetMarks(sheet,docs,wrong,activeSubject){
  const sections=[];
  for(const [i,r] of sheet.refs.entries()){
    const d=docs.get(r.doc),position=sheetPosition(sheet,i+1),subject=position?.subject||d?.subject||'미분류';
    if(activeSubject&&activeSubject!==subject)continue;
    if(sections.at(-1)?.subject!==subject)sections.push({subject,buttons:[]});
    const label=[d?.title,bookletLabel(d?.form)].filter(Boolean).join(' · ')+' · 원문 '+r.number+'번';
    sections.at(-1).buttons.push({label,n:i+1,number:position?.number||i+1});
  }
  const compact=Boolean(sheet.numbering||sheet.training)||sections.length>1&&sections.length<=6&&sheet.refs.length>=20;
  const button=({label,n,number})=>'<button data-serial="'+n+'" aria-pressed="'+wrong.has(n)+'" title="'+esc(label)+'"><b>'+number+'번</b>'+
    (compact?'':'<small>'+esc(label)+'</small>')+'</button>';
  if(!compact)return '<div class="sheet-marks">'+sections.flatMap(s=>s.buttons.map(button)).join('')+'</div>';
  return '<div class="sheet-sections">'+sections.map(s=>'<div data-mark-group role="group" aria-label="'+esc(s.subject)+'"><div class="sheet-group-title"><b>'+esc(s.subject)+
    '</b><small></small></div><div class="sheet-marks">'+s.buttons.map(button).join('')+'</div></div>').join('')+'</div>';
}

export async function openSheet(id,refresh=()=>{},selectedId,isCurrent=()=>true,requestedSubject,showManual=false){
  const s=await state();
  if(!isCurrent())return;
  const sheet=s.worksheets?.find(w=>w.id===id),docs=new Map(s.documents.map(d=>[d.id,d]));
  if(!sheet)throw Error('보관한 문제지를 찾을 수 없습니다. 목록을 다시 확인하세요.');
  const resources=await resourcesFor(s);
  if(!isCurrent())return;
  const guide=topicResolver(s,resources,themes({schemaVersion:1,books:s.books}));
  const pair=languagePair(sheet),selected=sheet.attempts.find(a=>a.id===selectedId);
  // Old joint results stay accessible from the history picker. New attempts
  // and unsaved marks belong solely to the subject visible on screen.
  const subject=pair?(selected?selected.gradedSubject:requestedSubject||pendingSubject(sheet)||sheet.attempts.at(-1)?.gradedSubject||'국어'):undefined;
  const attempts=pair?sheet.attempts.filter(a=>a.gradedSubject===subject):sheet.attempts;
  const draftSheet=subject?{...sheet,id:id+'/'+subject,attempts}:sheet;
  const total=gradeCount(sheet,{gradedSubject:subject});
  const tabs=pair?'<div class="grade-subjects" role="group" aria-label="채점 과목">'+pairSubjects.map(name=>
    '<button data-grade-subject="'+name+'" aria-pressed="'+(subject===name)+'">'+name+' <small>'+subjectStatus(sheet,name)+'</small></button>').join('')+'</div>':'';
  const legacy=subject?sheet.attempts.filter(a=>!a.gradedSubject).map((a,i)=>
    '<option value="'+esc(a.id)+'">기존 통합 '+(i+1)+'회 · '+studyDay(a.created)+'</option>').join(''):'';
  const edits=worksheetDraft(draftSheet,selectedId),{previous,wrong,uncertain,minutes,dirty}=edits;
  const subjects=subject?[subject]:sheet.training?[sheet.training]:sessionFormats.find(f=>f.numbering===sheet.numbering)?.subjects;
  const timing=subjects?'<details class="sheet-timing"><summary>풀이 시간 <span></span></summary><div>'+
    subjects.map(name=>'<label>'+name+'<input type="text" inputmode="numeric" maxlength="3" autocomplete="off" placeholder="—" data-minutes="'+name+'" value="'+(minutes[name]||'')+'">분</label>').join('')+
    '</div></details>':'';
  const attempt=previous?.id||crypto.randomUUID();
  const complete=Boolean(previous?.confirmed);
  const correct=total-(previous?.wrong.length||0);
  const canWrite=boardEnabled(sheet);
  const paperLabel=complete?'필기 보기':previous?.board?'이어 풀기':'필기 풀이';
  const pdfLabel=sheet.topicPractice?'답안지 PDF':canWrite?'PDF 저장':'문제지 PDF';
  const omitted=worksheetOmissions(sheet,previous),blanks=omitted.length;
  const score=complete?(pair&&!subject?'기존 통합 채점 · ':'채점 완료 · ')+correct+' / '+total+' · '+Math.round(1000*correct/total)/10+'점'+
    (blanks?' · 오답 '+previous.wrong.length+' (미응답 '+blanks+' 포함)':''):
    previous?.board?'풀이 중 · '+total+'문항':previous?'표시 저장됨 · 이어서 채점하세요.':canWrite?total+'문항':'출력 번호로 채점 · △는 정답에 포함';
  let mode='wrong';
  const companions='<button id="sheet-answer-table">정답표</button><button id="sheet-reading">문항 해설</button>';
  const panel=modal('<h2>'+esc(sheet.title)+'</h2>'+tabs+'<div class="row sheet-files">'+
    (canWrite?'<button id="sheet-pencil" class="primary">'+paperLabel+'</button>'+companions+'<button id="sheet-pdf">'+pdfLabel+'</button>':
    '<button id="sheet-pdf">'+pdfLabel+'</button>'+companions)+'</div>'+
    '<label>풀이 회차<select id="sheet-attempt">'+attempts.map((a,i)=>'<option '+(a.id===attempt?'selected':'')+' value="'+esc(a.id)+'">'+(i+1)+'회 · '+studyDay(a.created)+'</option>').join('')+
    (pair&&!subject?'':'<option value="new" '+(!previous?'selected':'')+'>새 회차</option>')+legacy+'</select></label><p id="sheet-score" class="sub">'+score+'</p>'+
    '<div class="sheet-mode-bar">'+gradeModeButtons()+(sheet.numbering||sheet.training?'<button id="sheet-key-toggle" aria-pressed="false">정답 보기</button>':'')+'</div>'+sheetMarks(sheet,docs,wrong,subject)+timing+
    '<div class="sheet-save"><strong id="sheet-checked" role="status"></strong><div class="row"><button id="sheet-partial">표시만 저장</button><button id="sheet-confirm" class="primary">전체 채점 완료</button></div></div>',{isDirty:dirty,onDiscard:edits.forget});
  panel.classList.add('sheet-grading');
  if(sheet.numbering||sheet.training)panel.classList.add('session-grading');
  revisionNotice(panel.querySelector('.sheet-files'),sheet,s,docs);
  offerKoreanDrillCopy(panel,sheet,docs);
  const answerToggle=$('#sheet-key-toggle',panel),painters=[];
  let answerRows,showAnswers=false;
  const finishButton=$('#sheet-confirm',panel),partialButton=$('#sheet-partial',panel);
  partialButton.hidden=complete;
  if(subject)finishButton.textContent=subject+(complete?' 수정 저장':' 채점 완료');
  else if(complete)finishButton.textContent='수정한 채점 저장';
  const drawDetails=quickMarks($('.sheet-save',panel),{
    marked:()=>({wrong,doubts:uncertain}),
    describe:n=>{
      const r=sheet.refs[n-1],doc=docs.get(r.doc),slot=readingPosition(sheet,n);
      // Retain the original four-button editor for standalone mocks and
      // drills. Their format is not evidence about a legacy topic output.
      const four=!sheet.topicPractice&&!sheet.topicPicks&&sheet.practiceOrigin!=='theme'&&
        (doc?.practicePaper||doc?.generatedItem?.drill);
      const count=worksheetChoiceCount(sheet,previous,n)??(four?4:5);
      return {label:slot.label,subject:doc?.subject,count,topic:guide(doc,r.number)[0]};
    },
    get:n=>edits.details[n],
    set:(n,v)=>{edits.details[n]=v;edits.remember();update()}
  });
  const active=()=>panel.isConnected&&$('#modal').open;
  let reading=0;
  function readingRequest(){
    const request=++reading;
    return ()=>request===reading&&active()&&!panel.hidden&&!panel.inert;
  }
  // The old panel is still connected while the next grade or board loads.
  async function transition(load){
    if(!active()||panel.inert)return;
    reading++;
    panel.inert=true;
    try{
      if(showAnswers)displayKey(false);
      await load();
    }finally{
      panel.inert=false;
      if(active())$('#sheet-attempt',panel).value=previous?.id||'new';
    }
  }
  const switchGrade=(next,group,manual)=>transition(()=>openSheet(id,refresh,next,active,group,manual));
  const showChanges=complete&&previous.board?answerChanges($('#sheet-score',panel),
    {archive:s,sheet,attempt:previous,subject},async(serial,opener)=>{
      const current=readingRequest();
      const {openMockReading}=await import('./mock-reading.js');
      if(current()&&!dirty()&&$('#sheet-attempt',panel).value===attempt)
        openMockReading(s,sheet,{owner:panel,opener,start:serial,attempt:previous});
    },refresh):null;
  if(canWrite){
    const start=$('#sheet-pencil',panel);
    const paperActions=document.createElement('div');
    paperActions.className='paper-again sheet-board-actions';
    const canUndo=previous?.board&&previous.boardPicks||sheet.topicPicks?.attempt===previous?.id&&!!previous;
    paperActions.innerHTML=(complete?'<button data-again>다시 풀기</button>':'')+
      (omitted.length?'<button data-omit>미응답 '+omitted.length+'문항 풀기</button>':'')+
      (complete&&canUndo?'<button data-ungrade>채점 취소</button>':'')+
      '<button data-toggle-grid aria-expanded="false">종이 시험지 채점</button>';
    $('#sheet-score',panel).after(paperActions);
    const expand=$('[data-toggle-grid]',paperActions);
    function manual(on){
      panel.classList.toggle('paper-summary',!on);
      expand.setAttribute('aria-expanded',String(on));
      expand.textContent=on?'접기':'종이 시험지 채점';
    }
    manual(showManual||dirty()||!!previous&&!previous.board&&!sheet.topicPractice&&!complete);
    // Do not turn blank spaces on a partially answered PencilKit attempt
    // into correct answers via the paper-only wrong-answer grid.
    if(previous?.board&&!dirty()){
      expand.textContent='종이 시험지 새 회차 채점';
      expand.onclick=guard(()=>switchGrade('new',subject,true));
    }else expand.onclick=()=>manual(dirty()||panel.classList.contains('paper-summary'));
    async function launch(b,mode){
      if(!active()||panel.inert)return;
      if(dirty())return notice('종이 시험지에 표시한 내용을 먼저 저장해 주세요.');
      if(mode==='omissions'){
        return transition(()=>openSubset(b,sheet,previous,omitted.map(n=>sheet.refs[n-1]),refresh));
      }
      const which=mode==='new'||!previous?'new':attempt;
      await transition(()=>launchSheet(b,{id,attemptId:which,subject,undo:mode==='undo',leave:async result=>{
        if(!active())return;
        await refresh();
        if(active())await openSheet(id,refresh,result.attempt?.id,active,subject);
      }}));
    }
    start.onclick=guard(()=>launch(start));
    for(const [selector,mode] of [['[data-again]','new'],['[data-omit]','omissions'],['[data-ungrade]','undo']]){
      const b=$(selector,paperActions);
      if(b)b.onclick=guard(()=>launch(b,mode));
    }
  }
  const blank=!previous?.board&&blankSubject(sheet,previous);
  const release=blank&&document.createElement('button');
  if(release){
    release.textContent=blank+' 미채점으로 변경';
    release.onclick=guard(async()=>{
      if(panel.inert||dirty()||!confirm('이 통합 기록에서 '+blank+' 100점을 미채점으로 돌릴까요? 다른 과목의 점수와 오답은 그대로 유지돼요.'))return;
      panel.inert=true;
      try{
        await change(current=>releaseBlankSubject(current,id,attempt,previous.revision,blank));
        markModalSaved();await refresh();
        if(active())await openSheet(id,refresh,undefined,active,blank);
      }finally{panel.inert=false}
    });
    $('.sheet-save',panel).before(release);
  }
  let remove;
  if(canRemoveTraining(s,sheet)){
    const row=document.createElement('div');row.className='row';
    remove=document.createElement('button');remove.id='sheet-delete';remove.className='danger';remove.textContent='훈련지 삭제';
    const label=document.createElement('small');label.textContent=savedAt(sheet)+' · '+sheet.refs.length+'문항 · '+sheetCode(sheet,docs);
    row.append(remove,label);$('.sheet-save',panel).before(row);
    remove.onclick=guard(async()=>{
      if(panel.inert||!active()||dirty())return;
      if(!confirm(sheet.title+' · '+label.textContent+'\n이 훈련지와 해당 출력 기록을 삭제할까요?\n원본 문항과 다른 풀이 기록은 유지돼요. 삭제 후에는 되돌릴 수 없어요.'))return;
      panel.inert=true;panel.setAttribute('aria-busy','true');
      try{
        await removeTraining(sheet);edits.forget();
        if(!active())return;
        $('#modal').close();
        window.dispatchEvent(new Event('yu-output-saved'));
        await refresh();notice('채점 전 훈련지를 삭제했어요.');
      }finally{panel.inert=false;panel.setAttribute('aria-busy','false')}
    });
  }
  const groups=new Map();
  for(const group of panel.querySelectorAll('[data-mark-group]')){
    groups.set(group,{text:group.querySelector('small'),count:group.querySelectorAll('[data-serial]').length,wrong:0,flags:0});
  }
  function groupSummary(group,done){
    const score=done&&(sheet.numbering||sheet.training)?Math.round(1000*(1-group.wrong/group.count))/10+'점 · ':'';
    const text=score+'오답 '+group.wrong+'개'+(group.flags?' · △ '+group.flags+'개':'');
    if(group.text.textContent!==text)group.text.textContent=text;
  }
  function update(){
    updateGradeMode(panel,mode,wrong.size,uncertain.size);
    if(subjects){
      const times=subjects.filter(name=>minutes[name]).map(name=>name+' '+minutes[name]+'분');
      const sum=Object.values(minutes).reduce((a,b)=>a+b,0);
      $('.sheet-timing span',panel).textContent=times.length?times.join(' · ')+(times.length===subjects.length&&times.length>1?' · 총 '+sum+'분':''):'선택';
    }
    const edited=dirty();
    const range=panel.querySelector('.grade-review-actions [data-review-guides]');
    if(range)range.disabled=edited;
    if(remove)remove.disabled=edited;
    if(release)release.hidden=edited;
    const done=complete&&!edited;
    showChanges?.(done&&!showAnswers);
    for(const group of groups.values())groupSummary(group,done);
    finishButton.disabled=done;
    partialButton.disabled=!edited;
    finishButton.parentElement.hidden=done;
    panel.classList.toggle('sheet-complete',done);
    $('#sheet-checked',panel).textContent=done?score:'오답 '+wrong.size+'개 선택'+(uncertain.size?' · △ '+uncertain.size+'개':'')+(edited?' · 저장 전':'');
    const caption=edited?(complete?'저장하면 이번 회차 점수가 바뀔 수 있어요.':'△는 헷갈린 정답이에요.'):score;
    $('#sheet-score',panel).textContent=showAnswers?'아래쪽 굵은 숫자가 정답이에요.'+
      (answerRows.some(key=>key==='확인'||key==='복수')?' ‘확인’과 ‘복수’의 자세한 내용은 문항 해설에 있어요.':''):caption;
  }
  for(const input of panel.querySelectorAll('[data-minutes]'))input.oninput=()=>{
    const value=input.value.normalize('NFKC').replace(/[^0-9]/g,'').replace(/^0+/,'');
    input.value=value;
    if(value)minutes[input.dataset.minutes]=Number(value);else delete minutes[input.dataset.minutes];
    edits.remember();update();
  };
  if(dirty())notice('이 탭에서 저장 전 표시를 복구했어요. 확인한 뒤 저장하세요.');
  for(const b of panel.querySelectorAll('[data-grade-subject]'))b.onclick=guard(async()=>{
    if(b.dataset.gradeSubject===subject||!mayLeaveModal())return;
    await switchGrade(undefined,b.dataset.gradeSubject);
  });
  $('#sheet-attempt',panel).onchange=guard(async e=>{
    if(!mayLeaveModal()){e.target.value=previous?.id||'new';return}
    await switchGrade(e.target.value,subject);
  });
  panel.querySelectorAll('[data-grade-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.gradeMode;update()});
  panel.querySelectorAll('[data-serial]').forEach(b=>{
    const n=Number(b.dataset.serial),group=groups.get(b.closest('[data-mark-group]'));
    const position=sheetPosition(sheet,n),display=position?.number||n;
    if(group){
      if(wrong.has(n))group.wrong++;
      if(uncertain.has(n))group.flags++;
    }
    const paint=()=>{
      b.classList.toggle('uncertain',uncertain.has(n));
      b.setAttribute('aria-pressed',String(wrong.has(n)||uncertain.has(n)));
      const key=showAnswers?answerRows[n-1]:'';
      const hint=key==='확인'?' 정답 확인 필요':key==='복수'?' 복수 정답':key?' 정답 '+key.replace('·','번, ')+'번':'';
      b.setAttribute('aria-label',(position?.label||n+'번')+(wrong.has(n)?' 오답':uncertain.has(n)?' 헷갈린 정답':'')+hint+' · '+b.title);
      const badge=b.querySelector('.sheet-key');
      if(key&&!badge){
        const el=document.createElement('span');el.className='sheet-key';el.textContent=key;
        el.toggleAttribute('data-wide',key.length>1);b.append(el);
      }else if(!key)badge?.remove();
      $('b',b).textContent=(uncertain.has(n)?'△ ':wrong.has(n)?'× ':'')+display+(group?'':'번');
    };
    paint();if(answerToggle)painters.push(paint);
    b.onclick=()=>{
      const wasWrong=wrong.has(n),wasFlag=uncertain.has(n);
      const target=mode==='wrong'?wrong:uncertain;
      if(target.has(n))target.delete(n);
      else{wrong.delete(n);uncertain.delete(n);target.add(n)}
      if(group){
        group.wrong+=Number(wrong.has(n))-Number(wasWrong);
        group.flags+=Number(uncertain.has(n))-Number(wasFlag);
      }
      if(wrong.has(n)&&edits.details[n]?.reason==='추측 정답')edits.details[n]={...edits.details[n],reason:''};
      edits.remember();drawDetails(n);paint();markFeedback(b);update();
    };
  });
  update();
  if(answerToggle)answerToggle.onclick=guard(async()=>{
    const current=readingRequest();
    if(!answerRows){
      answerToggle.disabled=true;answerToggle.textContent='확인 중…';
      try{
        const entries=await companionEntries(s,sheet,docs,'정답표');
        if(!current())return;
        answerRows=sheet.training?entries.map(entry=>gradingKey({entry,answer:/^[1-5]$/.test(entry.digit)?String(entry.digit):'*'})):
          keyRows(sheet,entries).map(gradingKey);
      }finally{answerToggle.disabled=false;answerToggle.textContent='정답 보기'}
    }
    displayKey(!showAnswers);
  });
  function displayKey(show){
    showAnswers=show;
    answerToggle.setAttribute('aria-pressed',String(showAnswers));
    answerToggle.textContent=showAnswers?'정답 숨기기':'정답 보기';
    panel.classList.toggle('show-sheet-key',showAnswers);
    for(const paint of painters)paint();
    update();
  }
  const exportButton=$('#sheet-pdf',panel);
  let exportSignal;
  priorPrint(exportButton,printKey(sheet));
  exportButton.onclick=guard(async()=>{
    if(exportButton.disabled)return;
    const signal=exportSignal??=lifetime(panel);
    exportButton.disabled=true;exportButton.textContent='준비 중…';
    const progress=(_,n,total)=>{if(total)exportButton.textContent='준비 '+n+' / '+total};
    try{
      const f=await get('files',sheet.hash);
      if(!f)throw Error('보관한 PDF가 없습니다.');
      const {storedPrintCopy}=await import('./round-header.js');
      const file=await storedPrintCopy(f,sheet,docs,signal,{archive:s,progress,onFallback:notice});
      if(signal.aborted||!active()||panel.hidden)return;
      download(file,sheet.title+'.pdf');
      await logOutput('문제지',sheet.refs.length,sheet.refs.map(r=>docs.get(r.doc)?.subject),undefined,{title:sheet.title,sheetIds:[sheet.id]});
    }catch(error){if(!signal.aborted)throw error}
    finally{exportButton.disabled=false;exportButton.textContent=pdfLabel;priorPrint(exportButton,printKey(sheet))}
  });
  for(const id of ['sheet-answer-table','sheet-reading']){
    const opener=$('#'+id,panel);
    opener.onclick=guard(async()=>{
      const current=readingRequest();
      const {openMockReading}=await import('./mock-reading.js');
      if(current())openMockReading(s,sheet,{owner:panel,opener,start:canWrite?1:undefined,answersOnly:id==='sheet-answer-table',
        attempt:{id:attempt,boardPicks:previous?.boardPicks,gradedSubject:subject,revision:previous?.revision,
          wrong:[...wrong],uncertain:[...uncertain],details:edits.details,confirmed:complete&&!dirty()}});
    });
  }
  // The collapsed iPad result hides everything after the board actions.
  // Keep saved review links outside the paper-only marking grid.
  const actions=panel.querySelector('.sheet-board-actions')||panel.querySelector('.sheet-mode-bar');
  if(previous&&(previous.wrong.length||previous.uncertain?.length)){
    const explain=document.createElement('button');explain.dataset.sheetReview='';
    explain.textContent='오답·△ 해설 모아보기　'+(previous.wrong.length+(previous.uncertain?.length||0));
    explain.onclick=guard(async()=>{
      if(dirty()){notice('변경한 표시를 먼저 저장하세요.');return}
      const current=readingRequest();
      const {reviewSheet}=await import('./practice-review-ui.js');
      if(current()&&!dirty())return reviewSheet(s,sheet,previous,undefined,explain);
    });
    const group=document.createElement('div');group.className='grade-review-actions';
    group.append(explain);
    const marked=[...previous.wrong,...(previous.uncertain||[])].map(n=>sheet.refs[n-1]).filter(Boolean);
    addReviewList(group,s,marked.map(r=>guide(docs.get(r.doc),r.number)),{attempt:previous,sheet});
    if(complete)actions.before(group);
    else panel.querySelector('.sheet-save').before(group);
    if(dirty())group.querySelector('[data-review-guides]')?.setAttribute('disabled','');
  }
  if(complete){
    const key=policyKey(attempt,true);
    actions.before(roundAnalysis({id:key,policy:s.studyModes?.find(m=>m.id===key),subject,run:transition,
      active:()=>active()&&!panel.hidden&&!dirty()&&$('#sheet-attempt',panel).value===attempt,
      refresh:async()=>{
        await refresh();
        if(active())await openSheet(id,refresh,attempt,active,subject,!panel.classList.contains('paper-summary'));
      }}));
  }
  if(previous?.wrong.length){
    const again=document.createElement('button');again.textContent='이 회차 오답만 다시 출력 ('+previous.wrong.length+'문항)';panel.append(again);
    again.onclick=guard(async()=>{
      if(dirty()){notice('변경한 표시를 먼저 저장하세요.');return}
      const selected=previous.wrong.map(n=>sheet.refs[n-1]).map(ref=>({...ref,docId:ref.doc,p:docs.get(ref.doc)}));
      if(selected.some(r=>!r.p||r.p.deleted))throw Error('휴지통에 있는 원본을 복구해 주세요.');
      const {printable}=await import('./mock-ui.js');
      await printable(selected,active,again,sheet.title+' · 회차 오답',{preserveSources:true});
    });
  }
  const save=async finish=>{
    if(panel.inert)return;
    if(!finish&&(complete||!dirty()))return;
    if(complete&&!dirty())return;
    if(finish&&!confirm((complete?'이번 회차의 채점 기록을 수정할까요?\n':'')+(subject?subject+' '+total+'문항만 채점합니다.\n':gradeCheck(sheet,wrong,uncertain,minutes))+'오답 '+wrong.size+'문항, 정답 '+(total-wrong.size)+'문항'+(uncertain.size?'(△ '+uncertain.size+'개 포함)':'')+'으로 확정할까요?'))return;
    panel.inert=true;panel.setAttribute('aria-busy','true');
    try{
      await change(current=>{
        edits.prepareSave(current.worksheets);
        markWorksheet(current,id,attempt,previous?.revision||'',[...wrong],finish,[...uncertain],subjects?minutes:undefined,edits.details,subject);
      });
      edits.saved();
      if(!active())return;
      markModalSaved();await refresh();
      if(!active())return;
      await openSheet(id,refresh,attempt,active);
      if($('#modal').open&&$('#sheet-confirm'))notice('원본 문항에 채점 결과를 저장했습니다.');
    }finally{panel.inert=false;panel.setAttribute('aria-busy','false')}
  };
  $('#sheet-partial',panel).onclick=guard(()=>save(false));$('#sheet-confirm',panel).onclick=guard(()=>save(true));
}
