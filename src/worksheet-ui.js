import {revisionNotice} from './practice-shelf.js';
import {practiceQuestion} from './practice-paper.js';
import {sheetPosition,checkSessionOrder,keyRows,gradeCheck,sessionFormats} from './session-format.js';
import {state,change,get,hash} from './db.js';
import {download} from './download.js';
import {$,esc,modal,guard,notice,markModalSaved,mayLeaveModal} from './ui.js';
import {bankQuestions} from './official-bank.js';
import {keepWorksheet,markWorksheet,isSearchWorksheet} from './worksheet-model.js';
import {materialIndex,answerLabel} from './materials.js';
import {answerLines} from './answer-lines.js';
import {bookletLabel} from './exam-identity.js';
import {resourcesFor} from './resource-store.js';
import {logOutput} from './output-log.js';
import {studyDay} from './study-events.js';
import {explanationBlocks,answerNumbers,compactMultiple} from './explanation-presentation.js';
import {localAnswers,readingAnswer} from './reading-answers.js';
import {worksheetDraft} from './grade-drafts.js';
import {markFeedback} from './motion.js';
import {gradeModeButtons,updateGradeMode} from './grade-ui.js';

export async function storeWorksheet(title,file,refs,origin,daily=false,numbering,fromSearch=false){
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
    keepWorksheet(s,{id,title,hash:key,refs,...(numbering?{numbering}:{}),created:new Date().toISOString(),attempts:[],...origin,...(daily?{daily:true}:{}),...(fromSearch?{fromSearch:true}:{})});
    writes.push([key,file]);
  },writes);
  return kept;
}

export function listWorksheets(app,s,refresh){
  const list=[...(s.worksheets||[])].sort((a,b)=>b.created.localeCompare(a.created));
  const rows=list.map((w,i)=>{
    const last=w.attempts.at(-1);
    const state=!last?'채점 시작':last.confirmed?
      w.attempts.length+'회 · '+Math.round(1000*(1-last.wrong.length/w.refs.length))/10+'점':
      w.attempts.length+'회 · 이어서 채점';
    return '<button class="bank-row saved-sheet" data-sheet="'+i+'"><strong>'+esc(w.title)+'</strong><small>'+
      studyDay(w.created)+' · '+w.refs.length+'문항</small><span>'+state+'</span></button>';
  }).join('');
  app.insertAdjacentHTML('beforeend',rows?
    '<section class="stored-sheets"><h2>보관한 문제지</h2><div class="bank-list">'+rows+'</div></section>':
    '<section class="study-empty"><h2>아직 보관한 문제지가 없어요</h2><p>A4 미리보기에서 ‘재출력·채점용으로 보관’을 누르면 출력 번호 그대로 채점할 수 있어요.</p></section>');
  app.querySelectorAll('[data-sheet]').forEach(b=>b.onclick=guard(()=>openSheet(list[Number(b.dataset.sheet)].id,refresh)));
}

export async function companionEntries(s,sheet,docs,type,marks){
  const selected=marks&&new Map(marks.map(m=>[m.serial,m]));
  const resources=await resourcesFor(s),cache=new Map(),keys=new Map(),links=materialIndex(s.documents),qs=new Map(s.questions.map(q=>[q.id,q]));
  const entries=[],mappedByDoc=new Map();
  for(const [i,r] of sheet.refs.entries()){
    const mark=selected?.get(i+1);
    if(selected&&!mark)continue;
    const d=docs.get(r.doc);if(!d)throw Error('문항의 원본 자료를 찾을 수 없습니다.');
    const p=resources.paperFor(d);
    if(p&&!cache.has(p.id))cache.set(p.id,new Map((await bankQuestions(p)).map(q=>[q.number,q])));
    const official=cache.get(p?.id)?.get(r.number),lines=[];
    let original,digit;
    if(official?.status==='공개 정답'&&!official.warnings?.length)digit=official.answer;
    const created=practiceQuestion(d,r.number),group=links.groupFor(d.id),question=qs.get(d.id+'#'+r.number);
    if(created?.practice)digit=created.answer;
    const key=group?.answers[0];
    if(type==='정답표'&&sheet.numbering&&!official?.answer&&!created){
      if(!mappedByDoc.has(d.id))mappedByDoc.set(d.id,await localAnswers(d,group).catch(()=>new Map()));
      const mapped=mappedByDoc.get(d.id).get(r.number);
      if(mapped){
        if(mapped.status==='공식 최종 정답')digit=mapped.answer;
        lines.push([mapped.status,mapped.answer+'번',mapped.source].filter(Boolean).join(' · '));
      }
    }
    if(type==='정답표'&&!sheet.numbering&&!official?.answer&&!created&&key&&!key.combined&&(key.forms?.length||0)<2&&key.subject===d.subject){
      const cacheKey=key.hash+'|'+d.count;
      if(!keys.has(cacheKey)){
        const file=await get('files',key.hash);
        try{keys.set(cacheKey,file?await answerLines(file,d.count):new Map())}catch{keys.set(cacheKey,new Map())}
      }
      const answer=keys.get(cacheKey).get(r.number);
      if(answer)lines.push(answer+'번 · '+answerLabel(key)+' · '+key.title);
    }
    if(type==='정답표'){
      if(!lines.length){
        if(created?.practice)lines.push('창작 모의고사 정답 '+created.answer+'번');
        else if(created)lines.push('ChatGPT '+created.variant+' · 사용자 검토 정답 '+created.answer+'번');
        else if(official?.answer&&official.status!=='미확보')lines.push([official.status,official.answer,official.source,...official.warnings].filter(Boolean).join(' · '));
        else lines.push('정답 미등록'+(key||p?.answerHash?' · 연결 정답 원본 확인 · '+(key?.title||p.title)+' · 원문 '+r.number+'번':''));
      }
    }
    else{
      if(created&&!created.practice)lines.push('ChatGPT '+created.variant+' · 사용자 검토 완료',created.solution,...created.optionReasons.map((r,i)=>(i+1)+'번 근거 · '+r),...created.sources,...(created.asOf?['기준일 '+created.asOf]:[]));
      const notes=resources.notesFor(d).get(r.number);
      if((notes?.size||mark)&&!created&&!official?.answer&&!mappedByDoc.has(d.id))mappedByDoc.set(d.id,await localAnswers(d,group).catch(()=>new Map()));
      const resolved=readingAnswer(official,mappedByDoc.get(d.id)?.get(r.number),question?.solution?.answer,created);
      for(const n of notes?.values()||[]){
        if(n.originalRegions?.length)original=n;
        lines.push(...explanationBlocks(n,{...official,...resolved}));
      }
      const hasText=Boolean(lines.length);
      if(mark&&!hasText&&resolved?.answer)lines.push({kind:'answer',text:[resolved.status,resolved.answer].filter(Boolean).join(' · ')});
      const source=question?.solution?.doc&&docs.get(question.solution.doc);
      if(source)lines.push('연결한 해설 원본 · '+source.title+' · '+question.solution.page+'쪽');
      else if(!hasText&&group?.solutions.length)lines.push('연결 해설 원본 · '+group.solutions.map(v=>v.title).join(' / ')+' · 원문 '+r.number+'번');
      else if(!hasText&&question?.solution?.text?.trim())lines.push(question.solution.text.trim());
      else if(!hasText)lines.push('저장한 문항 해설 없음');
    }
    const label=sheet.batchSize?'제'+(Math.floor(i/sheet.batchSize)+1)+'회 '+(i%sheet.batchSize+1)+'번':
      sheetPosition(sheet,i+1)?.label||(i+1)+'번';
    const slot=mark?(mark.mark==='wrong'?'오답':'△')+' · '+(mark.heading||label):label;
    const practice=type!=='정답표'&&created?.practice&&resources.notesFor(d).get(r.number)?.size===1&&
      resources.notesFor(d).get(r.number).has('practice-note-'+d.id+'#'+r.number)&&!question?.solution?.doc?
      {question:created,heading:sheet.numbering||mark?.heading?slot:slot+' · '+d.subject+' 원문 '+r.number+'번',subject:d.subject}:null;
    const detail=mark?{mark,doc:d,number:r.number,official,created,question}:undefined;
    entries.push({detail,practice,heading:slot+' · '+[d.title,bookletLabel(d.form),'원문 '+r.number+'번'].filter(Boolean).join(' · '),original,lines,digit});
  }
  return entries;
}

export async function companion(s,sheet,docs,type){
  const entries=await companionEntries(s,sheet,docs,type);
  const title=type==='정답표'?sheet.title+' — '+type:'Yu: study 개인 학습 해설 · '+sheet.title;
  const file=type==='정답표'&&sheet.numbering?
    await (await import('./session-key.js')).sessionKey(sheet,title,entries):
    await (await import('./handout.js')).handout(title,entries);
  download(file,file.name);await logOutput(type,sheet.refs.length,sheet.refs.map(r=>docs.get(r.doc)?.subject),undefined,
    {title,sheetIds:sheet.id?[sheet.id]:sheet.sheetIds,sourceKeys:sheet.refs.map(r=>r.doc+'#'+r.number)});
}

// A verified multiple key can be read here without opening the PDF appendix.
function gradingKey({answer,entry}){
  if(answer!=='*')return answer;
  const numbers=answerNumbers(entry.digit);
  return numbers.length>1&&numbers.every(n=>/^[1-5]$/.test(n))?compactMultiple(numbers):'확인';
}

// The displayed number can restart. data-serial and all saved marks never do.
function sheetMarks(sheet,docs,wrong){
  const sections=[];
  for(const [i,r] of sheet.refs.entries()){
    const d=docs.get(r.doc),position=sheetPosition(sheet,i+1),subject=position?.subject||d?.subject||'미분류';
    if(sections.at(-1)?.subject!==subject)sections.push({subject,buttons:[]});
    const label=[d?.title,bookletLabel(d?.form)].filter(Boolean).join(' · ')+' · 원문 '+r.number+'번';
    sections.at(-1).buttons.push({label,n:i+1,number:position?.number||i+1});
  }
  const compact=Boolean(sheet.numbering)||sections.length>1&&sections.length<=6&&sheet.refs.length>=20;
  const button=({label,n,number})=>'<button data-serial="'+n+'" aria-pressed="'+wrong.has(n)+'" title="'+esc(label)+'"><b>'+number+'번</b>'+
    (compact?'':'<small>'+esc(label)+'</small>')+'</button>';
  if(!compact)return '<div class="sheet-marks">'+sections.flatMap(s=>s.buttons.map(button)).join('')+'</div>';
  return '<div class="sheet-sections">'+sections.map(s=>'<div data-mark-group role="group" aria-label="'+esc(s.subject)+'"><div class="sheet-group-title"><b>'+esc(s.subject)+
    '</b><small></small></div><div class="sheet-marks">'+s.buttons.map(button).join('')+'</div></div>').join('')+'</div>';
}

export async function openSheet(id,refresh=()=>{},selectedId,isCurrent=()=>true){
  const s=await state();
  if(!isCurrent())return;
  const sheet=s.worksheets?.find(w=>w.id===id),docs=new Map(s.documents.map(d=>[d.id,d]));
  if(!sheet)throw Error('보관한 문제지를 찾을 수 없습니다. 목록을 다시 확인하세요.');
  const edits=worksheetDraft(sheet,selectedId),{previous,wrong,uncertain,minutes,dirty}=edits;
  const subjects=sessionFormats.find(f=>f.numbering===sheet.numbering)?.subjects;
  const timing=subjects?'<details class="sheet-timing"><summary>풀이 시간 <span></span></summary><div>'+
    subjects.map(name=>'<label>'+name+'<input type="text" inputmode="numeric" maxlength="3" autocomplete="off" placeholder="—" data-minutes="'+name+'" value="'+(minutes[name]||'')+'">분</label>').join('')+
    '</div></details>':'';
  const attempt=previous?.id||crypto.randomUUID();
  const complete=Boolean(previous?.confirmed);
  const correct=sheet.refs.length-(previous?.wrong.length||0);
  const score=complete?'채점 완료 · '+correct+' / '+sheet.refs.length+' · '+Math.round(1000*correct/sheet.refs.length)/10+'점':
    previous?'표시 저장됨 · 이어서 채점하세요.':'출력 번호로 채점 · △는 정답에 포함';
  let mode='wrong';
  const search=isSearchWorksheet(sheet);
  const downloads='<button id="sheet-answers">정답표 PDF</button><button id="sheet-notes">해설 PDF</button>';
  const reader='<button id="sheet-reading">문항 해설</button>';
  const companions=search?reader:sheet.numbering?reader+
    '<details class="mock-exports"><summary>PDF 더보기</summary><div class="row">'+downloads+'</div></details>':downloads;
  const panel=modal('<h2>'+esc(sheet.title)+'</h2><div class="row sheet-files"><button id="sheet-pdf">문제지 PDF</button>'+companions+'</div>'+
    '<label>풀이 회차<select id="sheet-attempt">'+sheet.attempts.map((a,i)=>'<option '+(a.id===attempt?'selected':'')+' value="'+esc(a.id)+'">'+(i+1)+'회 · '+studyDay(a.created)+'</option>').join('')+
    '<option value="new" '+(!previous?'selected':'')+'>새 회차</option></select></label><p id="sheet-score" class="sub">'+score+'</p>'+
    '<div class="sheet-mode-bar">'+gradeModeButtons()+(sheet.numbering?'<button id="sheet-key-toggle" aria-pressed="false">정답 보기</button>':'')+'</div>'+sheetMarks(sheet,docs,wrong)+timing+
    '<div class="sheet-save"><strong id="sheet-checked" role="status"></strong><div class="row"><button id="sheet-partial">표시만 저장</button><button id="sheet-confirm" class="primary">전체 채점 완료</button></div></div>',{isDirty:dirty,onDiscard:edits.forget});
  panel.classList.add('sheet-grading');
  if(sheet.numbering)panel.classList.add('session-grading');
  revisionNotice(panel.querySelector('.sheet-files'),sheet,s,docs);
  const answerToggle=$('#sheet-key-toggle',panel),painters=[];
  let answerRows,showAnswers=false;
  const finishButton=$('#sheet-confirm',panel),partialButton=$('#sheet-partial',panel);
  partialButton.hidden=complete;
  if(complete)finishButton.textContent='수정한 채점 저장';
  const active=()=>panel.isConnected&&$('#modal').open;
  const groups=new Map();
  for(const group of panel.querySelectorAll('[data-mark-group]')){
    groups.set(group,{text:group.querySelector('small'),count:group.querySelectorAll('[data-serial]').length,wrong:0,flags:0});
  }
  function groupSummary(group,done){
    const score=done&&sheet.numbering?Math.round(1000*(1-group.wrong/group.count))/10+'점 · ':'';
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
    const done=complete&&!edited;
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
  $('#sheet-attempt',panel).onchange=guard(async e=>{
    if(!mayLeaveModal()){e.target.value=previous?.id||'new';return}
    const requested=e.target.value;
    await openSheet(id,refresh,requested,()=>active()&&e.target.value===requested);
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
      edits.remember();paint();markFeedback(b);update();
    };
  });
  update();
  if(answerToggle)answerToggle.onclick=guard(async()=>{
    if(!answerRows){
      answerToggle.disabled=true;answerToggle.textContent='확인 중…';
      try{
        const entries=await companionEntries(s,sheet,docs,'정답표');
        if(!active())return;
        answerRows=keyRows(sheet,entries).map(gradingKey);
      }finally{answerToggle.disabled=false;answerToggle.textContent='정답 보기'}
    }
    showAnswers=!showAnswers;
    answerToggle.setAttribute('aria-pressed',String(showAnswers));
    answerToggle.textContent=showAnswers?'정답 숨기기':'정답 보기';
    panel.classList.toggle('show-sheet-key',showAnswers);
    for(const paint of painters)paint();
    update();
  });
  $('#sheet-pdf',panel).onclick=guard(async()=>{
    const f=await get('files',sheet.hash);
    if(!f)throw Error('보관한 PDF가 없습니다.');
    const {storedPrintCopy}=await import('./round-header.js');
    const file=await storedPrintCopy(f,sheet,docs);
    if(!active())return;
    download(file,sheet.title+'.pdf');
    await logOutput('문제지',sheet.refs.length,sheet.refs.map(r=>docs.get(r.doc)?.subject),undefined,{title:sheet.title,sheetIds:[sheet.id]});
  });
  if(search){
    $('#sheet-reading',panel).onclick=guard(async()=>{
      const {openSheetReader}=await import('./sheet-reader.js');
      if(active())openSheetReader(panel,$('#sheet-reading',panel),s,sheet);
    });
  }else{
    if(sheet.numbering)$('#sheet-reading',panel).onclick=guard(async()=>{
      const {openMockReading}=await import('./mock-reading.js');
      if(active())openMockReading(s,sheet,{owner:panel,opener:$('#sheet-reading',panel),attempt:{wrong,uncertain,confirmed:complete&&!dirty()}});
    });
    function exportPdf(type){
      const menu=$('.mock-exports',panel);
      if(menu){menu.open=false;menu.querySelector('summary').focus({preventScroll:true})}
      return companion(s,sheet,docs,type);
    }
    $('#sheet-answers',panel).onclick=guard(()=>exportPdf('정답표'));
    $('#sheet-notes',panel).onclick=guard(()=>exportPdf('문항별 해설'));
  }
  if(previous&&(previous.wrong.length||previous.uncertain?.length)){
    const explain=document.createElement('button');explain.dataset.sheetReview='';
    explain.textContent='오답·△ 해설 모아보기　'+(previous.wrong.length+(previous.uncertain?.length||0));
    explain.onclick=guard(async()=>{
      if(dirty()){notice('변경한 표시를 먼저 저장하세요.');return}
      const {reviewSheet}=await import('./practice-review-ui.js');
      if(active()&&!dirty())return reviewSheet(s,sheet,previous,()=>openSheet(id,refresh,attempt));
    });
    panel.querySelector('.sheet-save').before(explain);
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
    if(finish&&!confirm((complete?'이번 회차의 채점 기록을 수정할까요?\n':'')+gradeCheck(sheet,wrong,uncertain,minutes)+'오답 '+wrong.size+'문항, 정답 '+(sheet.refs.length-wrong.size)+'문항'+(uncertain.size?'(△ '+uncertain.size+'개 포함)':'')+'으로 확정할까요?'))return;
    panel.inert=true;panel.setAttribute('aria-busy','true');
    try{
      await change(current=>{markWorksheet(current,id,attempt,previous?.revision||'',[...wrong],finish,[...uncertain],subjects?minutes:undefined)});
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
