import {pairStatus,pairSubjects} from './subject-grading.js';
import {practiceShelf,revisionNotice} from './practice-shelf.js';
import {practiceQuestion,practiceEditions,practicePrompt} from './practice-paper.js';
import {sessionNumbering,sheetPosition} from './session-format.js';
import {priorPrint} from './printed-ui.js';
import {printKey,editionHint,queueReceipts} from './printed-state.js';
import {printOriginal} from './original-print.js';
import {storedPrintCopy} from './round-header.js';
import {lifetime} from './practice-dialog.js';
import {markedPrompt} from './lesson-text.js';
import {policySubject,reviewInfo,setQuestionReview} from './source-review.js';
import {state,get,hash,entries,change} from './db.js';
import {esc,guard,modal} from './ui.js';
import {resourcesFor} from './resource-store.js';
import {materialIndex,lawFlags} from './materials.js';
import {roundOutcome} from './mock-session.js';
import {roundFolders,storedRounds} from './mock-rounds.js';
import {icon} from './interface.js';
import {subjects,themes} from './model.js';
import {bankQuestions} from './official-bank.js';
import {officialSharedPrompt,hasPrompt,readingParts} from './official-shared-prompts.js';
import {answerHeading,explanationView} from './explanation-presentation.js';
import {localAnswers,questionAnswer} from './reading-answers.js';
import {studyDay} from './study-events.js';

function folderBar(folders,selected){
  if(folders.size<2)return '';
  return '<div class="round-folders" role="group" aria-label="모의고사 과목 폴더">'+
    [...folders].map(([name,{rounds,editions}])=>'<button data-folder="'+esc(name)+'" aria-pressed="'+(name===selected)+'">'+
      '<span>'+esc(name||'전체')+'</span><small>'+(rounds.length+editions.length)+'</small></button>').join('')+'</div>';
}

function roundButton(r,i){
  const last=r.sheet?.attempts.at(-1);
  const status=!r.sheet?.numbering?'':last?.gradedSubject?pairStatus(r.sheet):last?.confirmed?Math.round(1000*(1-last.wrong.length/r.count))/10+'점':last?'채점 중':'채점 전';
  const subject=r.sheet?.numbering===sessionNumbering?'네 과목':r.subjects.join('·')||'과목 미분류';
  // Compact generated labels here only. The saved and printed title stays unchanged.
  const dated=r.sheet?.numbering&&r.title.match(/^(\d{4}-\d\d-\d\d) · (.+)$/u);
  const name=dated?dated[2].replace(' '+r.count+'문항 · ',' · ').replace(/ · 기출 재구성$/u,''):r.title;
  const info=[subject,r.round,r.kind,r.volume?r.volume+'권':'',...r.grades,
    r.count===null?'문항 수 미확인':r.count+'문항',r.level,dated?dated[1]:studyDay(r.created)].filter(v=>v&&!name.includes(v));
  return '<button class="round-book" data-round="'+i+'">'+
    '<span><strong>'+esc(name)+'</strong><small>'+esc(info.join(' · '))+'</small></span>'+
    (status?'<b'+(last?.confirmed?' class="scored"':'')+'>'+status+'</b>':'')+icon('chevron',14)+'</button>';
}
const option=value=>'<option>'+esc(value)+'</option>';

export async function importMockDrafts(file){
  if(file.size>6000000)throw Error('원고 JSON 크기를 확인하세요.');
  const raw=await file.text(),data=JSON.parse(raw);
  if(data?.format!=='yu-study-response'||data.version!==1||!Array.isArray(data.items)||!data.items.length||
    data.items.length>300||data.items.some(n=>n?.kind!=='mockQuestion'||!Array.isArray(n.questionIds)||!n.questionIds.length||n.questionIds.length>300))
    throw Error('신규·변형 문항 원고 형식을 확인하세요.');
  const ids=new Set(data.items.flatMap(n=>n.questionIds)),s=await state();
  const papers=new Map((s.officialPapers||[]).map(p=>[p.id,p])),groups=new Map();
  for(const id of ids){
    const m=typeof id==='string'&&/^(PRB-[A-F0-9]{16})-Q([1-9]\d*)$/u.exec(id),paper=m&&papers.get(m[1]);
    if(!paper)throw Error('기기에 연결된 출제 참고 문항을 찾을 수 없습니다.');
    if(!groups.has(paper))groups.set(paper,new Set());groups.get(paper).add(id);
  }
  const {officialSource,openExchange}=await import('./exchange-ui.js'),sources=[];
  for(const [p,wanted] of groups){
    for(const q of await bankQuestions(p))if(wanted.has(q.id))sources.push(officialSource(p,q));
  }
  if(sources.length!==ids.size)throw Error('원고의 출제 참고 문항 번호를 확인하세요.');
  const {parseResponse}=await import('./study-exchange.js'),notes=parseResponse(raw,sources);
  const noteIds=await Promise.all(notes.map(note=>hash(new Blob([JSON.stringify(note)]))));
  const key=await hash(new Blob([JSON.stringify(noteIds)]));
  await openExchange(sources,'mockQuestion',raw);
  return {key:'mock-draft-batch:'+key,title:file.name.replace(/\.json$/iu,''),noteIds};
}

export async function showDraftBatches(box,notes,print){
  const groups=await entries('mock-draft-batch:'),byId=new Map((notes||[]).filter(n=>n.kind==='mockQuestion'&&!n.hiddenAt).map(n=>[n.id,n]));
  if(!box.isConnected)return;
  box.replaceChildren();
  for(const group of groups){
    const ordered=group.noteIds.map(id=>byId.get(id));
    if(!ordered.length||ordered.some(n=>!n))continue;
    const verified=ordered.filter(n=>n.verified).length;
    const row=document.createElement('div');row.className='row';
    const title=document.createElement('span');title.textContent=group.title+' · 검토 '+verified+'/'+ordered.length;
    const button=document.createElement('button');button.textContent='가져온 순서로 회차 구성';button.disabled=verified!==ordered.length;
    button.onclick=guard(async()=>{
      button.disabled=true;
      try{
        const current=await state(),live=new Map(current.studyNotes.map(n=>[n.id,n]));
        const selected=group.noteIds.map(id=>{
          const note=live.get(id);if(!note||note.hiddenAt||!note.verified)throw Error('원고의 검토 상태를 확인하세요.');
          return {note,p:{subject:note.subjects[0],title:note.title},number:1,id};
        });
        await print(selected,()=>box.isConnected,title,group.title,{preserveSources:true});
      }finally{button.disabled=false;title.textContent=group.title+' · 검토 '+verified+'/'+ordered.length}
    });
    row.append(title,button);box.append(row);
  }
}

async function sheetPreview(round,archive){
  const panel=modal('<h2>'+esc(round.title)+'</h2><p class="sub" role="status">시험지 준비 중…</p><div class="row" hidden><button data-prev>이전 쪽</button><span data-page></span><button data-next>다음 쪽</button><button data-print>인쇄</button></div><canvas class="round-pdf" aria-label="저장한 시험지" hidden></canvas>');
  const signal=lifetime(panel),status=panel.querySelector('[role=status]');
  const progress=(label,n,total)=>{status.textContent=label+(total?' · '+n+' / '+total:'')};
  let blob,pdf,fallback='';
  const {openPdf,paint}=await import('./pdf.js');
  try{
    const original=await get('files',round.sheet.hash);
    if(!original)throw Error('보관한 PDF가 없습니다.');
    blob=await storedPrintCopy(original,round.sheet,new Map(archive.documents.map(d=>[d.id,d])),signal,
      {archive,progress,onFallback:message=>{fallback=message}});
    pdf=await openPdf(blob,undefined,signal);
  }catch(error){
    if(!signal.aborted)status.textContent=error.message||'시험지를 열 수 없어요.';
    return;
  }
  if(signal.aborted){await pdf.destroy();return}
  signal.addEventListener('abort',()=>void pdf.destroy(),{once:true});
  status.textContent=fallback;status.hidden=!fallback;
  panel.querySelector('.row').hidden=false;panel.querySelector('canvas').hidden=false;
  for(const answersOnly of [true,false]){
    const opener=document.createElement('button');
    opener.dataset[answersOnly?'storedKey':'storedReading']='';
    opener.textContent=answersOnly?'정답표':'문항 해설';
    panel.querySelector('[data-print]').before(opener);
    opener.onclick=guard(async()=>{
      const {openMockReading}=await import('./mock-reading.js');
      if(!signal.aborted)openMockReading(archive,round.sheet,{owner:panel,opener,answersOnly});
    });
  }
  let page=1;
  async function draw(){
    const prev=panel.querySelector('[data-prev]'),next=panel.querySelector('[data-next]');
    prev.disabled=next.disabled=true;
    panel.querySelector('[data-page]').textContent=page+' / '+pdf.numPages+'쪽';
    try{await paint(pdf,page,panel.querySelector('canvas'),Math.min(1700,Math.max(800,panel.clientWidth*2)),null,signal)}
    catch(error){if(!signal.aborted)throw error}
    prev.disabled=page===1;next.disabled=page===pdf.numPages;
  }
  panel.querySelector('[data-prev]').onclick=guard(async()=>{page--;await draw()});
  panel.querySelector('[data-next]').onclick=guard(async()=>{page++;await draw()});
  const sources=new Set(round.sheet.refs.map(r=>r.doc));
  const edition=editionHint(archive.documents,archive.documents.filter(d=>sources.has(d.id)));
  priorPrint(panel.querySelector('[data-print]'),printKey(round.sheet),edition,signal);
  panel.querySelector('[data-print]').onclick=guard(async()=>{
    return printOriginal({title:round.title,count:round.count},blob,null,{...round.sheet,subjects:round.subjects},undefined,{edition});
  });
  await draw();
}

export function roundShelf(box,openReader,openPractice){
  let selectedSubject='',selectedLevel='',activeId='',generation=0;
  let archive,resources,materials,folders,themeMap,limit=24;
  const remembered=new Map();
  const available=()=>box.isConnected&&!box.hidden;
  async function refresh(){
    const turn=++generation,s=await state(),index=await resourcesFor(s);
    if(turn!==generation||!available())return;
    archive=s;resources=index;materials=materialIndex(s.documents);
    themeMap=new Map(themes({schemaVersion:1,books:s.books,guide:true}).map(t=>[t.id,t]));
    const rounds=storedRounds(s,index);
    folders=roundFolders(subjects,rounds,openPractice?practiceEditions(s,queueReceipts(s)):[]);
    const selected=rounds.find(r=>r.id===activeId);
    if(selected)detail(selected);else list();
  }
  function list(returnTo){
    activeId='';generation++;
    if(!folders.has(selectedSubject))selectedSubject='';
    const {rounds,editions}=folders.get(selectedSubject);
    const levels=[...new Set(rounds.map(r=>r.level).filter(Boolean))];
    if(!levels.includes(selectedLevel))selectedLevel='';
    const visible=selectedLevel?rounds.filter(r=>r.level===selectedLevel):rounds;
    const levelMenu=levels.length?'<select data-level aria-label="문항별 평가 난도"><option value="">전체 난도</option>'+levels.map(option).join('')+'</select>':'';
    box.innerHTML=folderBar(folders,selectedSubject)+
      (editions.length?'<section class="practice-shelf"></section>':'')+
      (rounds.length?'<div class="round-filters"><h3>보관한 문제지 <span>'+visible.length+'개</span></h3>'+levelMenu+'</div>'+
        '<div class="round-shelf">'+visible.slice(0,limit).map(roundButton).join('')+'</div>':
        editions.length?'':'<p class="quiet">보관한 문제지가 없습니다. 기출을 구성하고 A4 미리보기에서 보관할 수 있습니다.</p>');
    if(visible.length>limit){
      const more=document.createElement('button');
      more.dataset.moreRounds='';more.textContent='회차 더 보기 · '+(visible.length-limit)+'회';
      more.onclick=()=>{
        const next=limit;limit+=24;list();
        box.querySelector('[data-round="'+next+'"]')?.focus({preventScroll:true});
      };
      box.append(more);
    }
    if(editions.length){
      if(!remembered.has(selectedSubject))remembered.set(selectedSubject,{});
      practiceShelf(box.querySelector('.practice-shelf'),archive,editions,openPractice,refresh,openReader,remembered.get(selectedSubject),selectedSubject);
    }
    const level=box.querySelector('[data-level]');
    if(level){
      level.value=selectedLevel;
      level.onchange=()=>{selectedLevel=level.value;limit=24;list();box.querySelector('[data-level]').focus({preventScroll:true})};
    }
    box.onchange=null;
    box.onclick=guard(e=>{
      const b=e.target.closest('button');
      if(b?.hasAttribute('data-folder')&&b.dataset.folder!==selectedSubject){
        selectedSubject=b.dataset.folder;selectedLevel='';limit=24;list();
        box.querySelector('[data-folder][aria-pressed=true]').focus({preventScroll:true});
      }else if(b?.hasAttribute('data-round'))detail(visible[Number(b.dataset.round)]);
    });
    if(returnTo)box.querySelector('[data-round="'+visible.indexOf(returnTo)+'"]')?.focus();
  }
  const labelFor=(round,serial)=>sheetPosition(round.sheet,serial)?.label||serial+'번';
  function report(round){
    if(round.sheet?.attempts.at(-1)?.gradedSubject)return pairSubjects.map(name=>{
      const attempts=round.sheet.attempts.filter(a=>a.gradedSubject===name);
      return attempts.length?gradeReport({...round,sheet:{...round.sheet,attempts}},name):'';
    }).join('');
    return gradeReport(round);
  }
  function gradeReport(round,name=''){
    const result=roundOutcome(round);
    if(!result)return '';
    const {score,first,subjects,attempt,wrong,flags}=result;
    const title=score===null?'표시만 저장':(first!==null?'첫 채점 '+first+'점 → ':'')+(round.sheet.numbering&&subjects.length>1?'평균 ':'')+score+'점';
    return '<section class="exam-report"><div class="exam-heading"><h3>'+(name?name+' ':'')+attempt+'회차 채점</h3><strong>'+title+'</strong></div>'+
      '<div class="exam-results">'+subjects.map(s=>'<div><strong>'+esc(s.subject)+'</strong><b>'+
        (score===null?'오답 '+s.wrong.length+'개':(s.total-s.wrong.length)+' / '+s.total+' 정답')+'</b>'+
        (score!==null||s.flags||s.minutes?'<small>'+[score!==null?Math.round(1000*(1-s.wrong.length/s.total))/10+'점':'',s.flags?'△ '+s.flags+'개':'',s.minutes?s.minutes+'분':''].filter(Boolean).join(' · ')+'</small>':'')+'</div>').join('')+'</div>'+
      (wrong.length?'<div class="row exam-links"><strong>오답</strong>'+
        wrong.map(n=>'<button data-miss="'+n+'">'+labelFor(round,n)+'</button>').join('')+'</div>':'')+
      (flags.length?'<div class="row exam-links"><strong>△ 헷갈림</strong>'+
        flags.map(n=>'<button data-doubt="'+n+'">'+labelFor(round,n)+'</button>').join('')+'</div>':'')+
      (wrong.length||flags.length?'<button data-round-review="'+name+'">오답·△ 해설 모아보기</button>':'')+'</section>';
  }
  function detail(round){
    activeId=round.id;generation++;
    const topicNames=[...new Set(round.rows.flatMap(row=>row.themeIds).map(id=>themeMap.get(id)?.title).filter(Boolean))];
    const session=Boolean(round.sheet?.numbering);
    const coverage=round.count?'<p>문항 해설 '+round.explanations+'/'+round.count+(round.rated?' · 난도 평가 '+round.rated+'/'+round.count+(round.level?' ('+esc(round.level)+')':''):'')+'</p>':'';
    box.innerHTML='<button data-list>‹ 회차 목록</button><section class="round-detail"><h2>'+esc(round.title)+'</h2>'+
      (session?'':'<p>'+
      esc([round.kind,round.subjects.join(' · '),round.round,round.volume?round.volume+'권':'',round.count===null?'문항 수 미확인':round.count+'문항',round.created?studyDay(round.created):''].filter(Boolean).join(' · '))+
      '</p>')+(round.target?'<p>대상 시험 · '+esc(round.target)+'</p>':'')+
      (session||round.sources.length||topicNames.length?'<details class="round-references"><summary>출제 범위와 교재 테마</summary>'+
        (round.sources.length?'<p>수록 시험 · '+esc(round.sources.join(', '))+'</p>':'')+
        (topicNames.length?'<p>교재 테마 · '+esc(topicNames.join(', '))+'</p>':'')+(session?coverage:'')+'</details>':'')+
      (session?'':coverage)+
      '<div class="row"><button data-paper>시험지 열람·인쇄</button>'+(session?'<button data-round-reading>문항 해설</button>':'')+'<button data-grade'+(session?' class="primary"':'')+'>채점·오답 기록</button></div>'+
      report(round)+(round.rows.length?'<label>문항 미리보기 <select data-number>'+round.rows.map((_,i)=>'<option value="'+i+'">'+labelFor(round,i+1)+'</option>').join('')+'</select></label><div data-question aria-live="polite"></div>':'')+'</section>';
    if(round.sheet)revisionNotice(box.querySelector('[data-grade]').parentElement,round.sheet,archive,new Map(archive.documents.map(d=>[d.id,d])));
    const slice=box.querySelector('[data-question]'),number=box.querySelector('[data-number]');
    async function showNumber(){
      const turn=++generation,row=round.rows[Number(number.value)],d=row.source,n=row.ref.number;
      if(!d||d.deleted){slice.textContent='원본이 휴지통에 있거나 연결되지 않았습니다.';return}
      slice.textContent='문항을 여는 중…';
      const q=row.paper?(await bankQuestions(row.paper)).find(q=>q.number===n):null;
      const notes=[...(resources.notesFor(d).get(n)?.values()||[])],generated=practiceQuestion(d,n);
      const local=!q?.answer&&!generated?await localAnswers(d,materials.groupFor(d.id)).catch(()=>new Map()):new Map();
      if(turn!==generation||!available())return;
      const key=questionAnswer(q,local.get(n),new Set(row.question?.solution?.answer?[row.question.solution.answer]:[]),generated,notes);
      let prompt=generated?.practice?practicePrompt(generated):q?.parts.slice(0,3).filter(Boolean).join('\n')||row.question?.text||d.detected?.[n]?.text||'원본 시험지에서 확인할 수 있습니다.';
      if(!generated&&policySubject(d.subject)){
        const at=k=>officialSharedPrompt(d,k)||officialSharedPrompt(row.paper,k);
        const lead=at(n),next=at(n+1);
        if(lead&&!hasPrompt(prompt,lead))prompt=lead+'\n'+prompt;
        // Earlier OCR can append the next group's heading to the prior body.
        if(next&&!lead&&hasPrompt(prompt,next)){
          const header=/(?:※\s*)?(?:문\s*)?\[\s*(?:문\s*)?(\d+)\s*\.?\s*[~∼–—-]?\s*문\s*\d+\s*\.?\s*\]/u.exec(prompt);
          if(header&&+header[1]===n+1&&hasPrompt(prompt.slice(header.index),next))prompt=prompt.slice(0,header.index).trimEnd();
        }
      }
      const choices=generated?.practice?(generated.inline?[]:generated.choices):readingParts(d,n,q?.parts,row.paper?.pdfHash)?.slice(3).filter(Boolean)||[];
      const explanations=notes.map(note=>{
        const v=explanationView(note);
        return '<h4>'+esc(v.title)+'</h4>'+(v.body?'<p>'+esc(v.body)+'</p>':'')+v.options.map(o=>'<p>'+o.number+'번 '+esc(o.ox)+' · '+esc(o.reason)+'</p>').join('');
      }).join('')+(!notes.length&&row.question?.solution?.text?.trim()?'<p>'+esc(row.question.solution.text)+'</p>':'')+(generated&&!generated.practice?'<p>'+esc(generated.solution)+'</p>'+generated.optionReasons.map((r,i)=>'<p>'+(i+1)+'번 · '+esc(r)+'</p>').join(''):'');
      slice.innerHTML='<p class="quiet">'+esc(d.title)+' · 원문 '+n+'번</p><p class="round-stem">'+markedPrompt(prompt,generated?.practice?generated.underlines:undefined)+'</p>'+
        (choices.length?'<ol>'+choices.map(c=>'<li>'+esc(c)+'</li>').join('')+'</ol>':'')+
        '<details class="round-explanation"><summary>정답·해설</summary><p>'+esc([answerHeading(key?.status),key?.answer].filter(Boolean).join(' · ')||'정답 미확인')+'</p>'+
        (explanations?'<button data-enlarge aria-pressed="false">해설 글자 확대</button><div class="round-note">'+explanations+'</div>':'<p>문항 해설 미등록</p>')+
        (generated?.practice?'':'<button data-original-note>원본의 정답·해설 열기</button>')+'</details><button data-source>원문 위치 열기</button>';
      if(policySubject(d.subject)){
        const source=d.id+'#'+n,archive=await state();
        if(turn!==generation||!available())return;
        const record=archive.questions.find(t=>t.id===source);
        let flag=record?.lawReview||'';
        slice.insertAdjacentHTML('beforeend','<details class="source-check"><summary></summary>'+
          '<label>이 문항의 법령·제도 검토<select data-law><option value="">시험지 표시 따르기</option>'+lawFlags.map(option).join('')+'</select></label>'+
          '<small>직접 확인한 내용만 표시하세요. 검토가 필요하거나 정답이 바뀐 문항은 다음 실전 구성에서 기본으로 제외해요. 기존 정답과 채점은 유지돼요.</small></details>');
        const select=slice.querySelector('[data-law]'),label=slice.querySelector('.source-check summary');
        const update=q=>{select.value=flag;label.textContent='내 검토 표시 · '+reviewInfo(q,d).label};
        update(record);
        select.onchange=guard(async()=>{
          const value=select.value;select.disabled=true;
          try{
            let next;
            await change(s=>{setQuestionReview(s,d,n,flag,value);next=s.questions.find(t=>t.id===source)});
            flag=value;update(next);
          }finally{select.disabled=false;select.value=flag}
        });
      }
    }
    box.onchange=guard(e=>{if(e.target===number)return showNumber()});
    box.onclick=guard(async e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.hasAttribute('data-list'))return list(round);
      if((b.hasAttribute('data-miss')||b.hasAttribute('data-doubt'))&&number){
        number.value=String(Number(b.dataset.miss||b.dataset.doubt)-1);
        await showNumber();
        if(available()){number.focus({preventScroll:true});number.scrollIntoView({block:'center'})}
        return;
      }
      if(b.hasAttribute('data-paper'))return round.sheet?sheetPreview(round,archive):openReader(round.doc.id);
      if(b.hasAttribute('data-round-reading')){
        const {openMockReading}=await import('./mock-reading.js');
        if(available())openMockReading(archive,round.sheet,{opener:b,start:Number(number?.value||0)+1});
        return;
      }
      if(b.hasAttribute('data-round-review')){
        const {reviewSheet}=await import('./practice-review-ui.js');
        if(available())return reviewSheet(archive,round.sheet,round.sheet.attempts.findLast(a=>(a.gradedSubject||'')===b.dataset.roundReview));
        return;
      }
      if(b.hasAttribute('data-grade')){
        if(round.doc)return openReader(round.doc.id);
        const {openSheet}=await import('./worksheet-ui.js');return openSheet(round.sheet.id,refresh);
      }
      if(b.hasAttribute('data-enlarge')){
        const larger=b.getAttribute('aria-pressed')!=='true';b.setAttribute('aria-pressed',String(larger));
        b.textContent=larger?'기본 글자 크기':'해설 글자 확대';slice.querySelector('.round-note').classList.toggle('large',larger);return;
      }
      const row=number&&round.rows[Number(number.value)];if(!row?.source)return;
      if(b.hasAttribute('data-source'))return openReader(row.source.id,null,row.ref.number);
      if(b.hasAttribute('data-original-note'))return (await import('./resource-ui.js')).showResource(row.source,'notes',openReader,row.ref.number);
    });
    if(slice)guard(showNumber)();
  }
  return {refresh,reset(){remembered.clear();selectedSubject='';selectedLevel='';activeId='';limit=24},hide(){generation++}};
}
