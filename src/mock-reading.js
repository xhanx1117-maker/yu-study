import {latestGrade,pairSubjects,covers} from './subject-grading.js';
import {guideLinks,bindGuides} from './guide-ui.js';
import {bindReadingTools} from './option-guide-ui.js';
import {topicLabel} from './b5-types.js';
import {esc,modal} from './ui.js';
import {icon} from './interface.js';
import {bookletLabel} from './exam-identity.js';
import {practiceQuestion} from './practice-paper.js';
import {selectedFormat} from './session-format.js';
import {latestPractice} from './practice-versions.js';
import {lifetime,changePage} from './practice-dialog.js';
import {bindReadingKeys} from './reading-keys.js';
import {reviewOriginal} from './practice-review-ui.js';
import {compareChoices,separateChoices,scanChoices} from './choice-compare.js';
import {finishButton,reviewPlace,showMyChoice} from './review-place.js';
import {readingNavigation,shelfMarks,keyDisplay} from './reading-navigation.js';
import {mountLesson} from './lesson-reader.js';
import {sheetReadings} from './sheet-readings.js';
import {readingHtml,originalQuestionHtml,paintReadingOriginal} from './question-reading.js';

// A shelf selection is a read-only view, not a printed paper or an attempt.
export function readEdition(archive,edition,opener,subjects=[...edition.papers.keys()]){
  const format=selectedFormat(subjects);
  if(!format||!opener.isConnected||subjects.some(s=>!edition.papers.has(s)))return;
  const refs=format.subjects.flatMap(s=>{
    const d=edition.papers.get(s);
    return d.practicePaper.questions.map(({number})=>({doc:d.id,number}));
  });
  openMockReading(archive,{refs,numbering:format.numbering,title:edition.title},{opener,attempt:shelfMarks(archive,refs)});
}

export function readSinglePaper(archive,doc,opener,owner,start){
  if(!doc.practicePaper||doc.deleted)return;
  const {numbering}=selectedFormat([doc.subject]);
  const refs=doc.practicePaper.questions.map(({number})=>({doc:doc.id,number}));
  openMockReading(archive,{refs,numbering,title:doc.title},{opener,owner,start,attempt:shelfMarks(archive,refs)});
}

function showRow(problem,solution,row,latest,item,sibling,prefs,archive){
  const {doc,number,parts,notes,text,warning}=row;
  const created=!doc.deleted&&practiceQuestion(doc,number);
  const practice=created?.practice;
  const photo=notes.some(n=>n.personalExplanation&&n.sourceFileHash&&n.originalRegions?.length);
  const parsed=!created&&!parts?.some(Boolean)&&text&&separateChoices(text,notes);
  const original=created?reviewOriginal({detail:{doc,number,created}},latest):
    parts?.some(Boolean)?originalQuestionHtml(parts,notes,null,row):
      parsed?originalQuestionHtml(['',parsed.body,'',...parsed.choices],notes,null,row):text?'<p>'+esc(text)+'</p>':'';
  const graphic=photo?'<div class="crops" data-reading-original>원문을 불러오는 중…</div>':
    !created&&row.crop?'<div class="crops" data-paper-crop></div>':'';
  const source=practice?'<div class="lesson-source"><b>'+esc(item.label)+'</b><span>'+esc(created.kind)+'</span>'+
    (item.mark?'<em>'+item.mark+'</em>':'')+'<span class="read-round">제'+doc.practicePaper.round+'회</span>'+
    (sibling?'<button data-to="'+sibling.serial+'">같은 지문 '+sibling.number+'번'+icon('chevron',15)+'</button>':'')+'</div>':
    '<div class="mock-source"><b>'+esc(item.label)+'</b> · '+
      esc([doc.title,bookletLabel(doc.form),'원문 '+number+'번'].filter(Boolean).join(' · '))+'</div>';
  const topics=row.topics||[];
  const guide=topics.length?'<div class="read-guide">'+(guideLinks(topics)||esc(topics.map(topicLabel).join('　·　')))+'</div>':'';
  problem.innerHTML=source+guide+(original||graphic?'':'<p>이 문항의 원문을 찾지 못했어요.</p>')+original+
    (graphic&&original&&!photo?'<details class="source-picture"><summary>인쇄한 원문 보기</summary>'+graphic+'</details>':graphic);
  if(photo)void paintReadingOriginal(problem,notes);
  else if(graphic){
    const box=problem.querySelector('[data-paper-crop]'),details=box.closest('details');
    let started=false;
    const paint=async()=>{
      if(!box.isConnected||started)return;
      started=true;
      try{
        const {renderRegions}=await import('./notebook-detail.js');
        if(box.isConnected)await renderRegions(box,row.crop);
      }catch{box.textContent='원본을 표시할 수 없어요. 문제지에서 확인해 주세요.'}
    };
    if(details)details.ontoggle=()=>{if(details.open)void paint()};
    else void paint();
  }
  const own=practice?notes.filter(n=>n.id!=='practice-note-'+doc.id+'#'+number):notes;
  const warningHtml=warning?'<p class="reading-warning">'+esc(warning)+'</p>':'';
  const extra=!practice||own.length?(practice?'<h4>함께 보관한 해설</h4>':'')+
    readingHtml(row.answer,own,row.emptyState,{parts,text,original:false}):'';
  const onStep=bindGuides(problem,archive,topics);
  if(practice)mountLesson(problem,solution,created,doc.practiceLessons?.cards[number-1],prefs,warningHtml,extra,onStep);
  else solution.innerHTML=warningHtml+extra;
  if(!created&&!problem.querySelector('.question-read li'))scanChoices(problem,notes);
  bindReadingTools(solution,archive,row);
}

// Preserve a live grading draft or print canvas by mounting a sibling in the
// same dialog. The reader's controls never participate in that form's values.
export function openMockReading(archive,sheet,{opener,owner,start,answersOnly=false,resume=false,attempt}={}){
  if(!sheet.refs.length||!opener?.isConnected)return;
  const standalone=!owner;
  if(standalone){
    if(document.querySelector('#modal[open]'))return;
    owner=modal('');
  }
  const dialog=owner.closest('dialog'),panel=owner.closest('.modal-panel');
  if(!dialog?.open||owner.hidden||panel.querySelector('.mock-reading'))return;
  const previous={scroll:panel.scrollTop,presentation:dialog.dataset.presentation,label:dialog.getAttribute('aria-labelledby')};
  // The round reader can switch subjects. The grading reader stays on the
  // selected attempt, including unsaved marks. Never mix their bookmarks.
  const browse=!attempt&&sheet.attempts?.at(-1)?.gradedSubject;
  const gradeFor=name=>browse?latestGrade(sheet,name):attempt;
  attempt??=sheet.attempts?.at(-1);
  const placeFor=a=>!answersOnly&&sheet.id?reviewPlace(sheet,a,'filter'):null;
  let place=placeFor(attempt);
  const last=start==null&&place?place.read(resume):null;
  const marks=browse?{wrong:[],uncertain:[]}:attempt;
  if(browse)for(const name of pairSubjects){
    const a=gradeFor(name);
    for(const kind of ['wrong','uncertain'])for(const n of a?.[kind]||[])
      if(covers(sheet,{gradedSubject:name},n))marks[kind].push(n);
  }
  const nav=readingNavigation(sheet,marks,start??last?.serial);
  if(last)nav.scope(last.mode);
  const subjects=nav.subjects;
  const view=document.createElement('div');
  view.className='mock-reading practice-dialog';
  if(answersOnly)view.dataset.fromKey='';
  if(!standalone)view.dataset.readingLayer='';
  const title=standalone?'돌아가기':owner.classList.contains('sheet-grading')?'채점':opener.closest('.batch-grades')?'회차 목록':
    opener.hasAttribute('data-practice-reading')?'돌아가기':'미리보기';
  const tabsHtml=sheet.batchSize?'<select data-read-round aria-label="복습 회차">'+subjects.map(s=>
    '<option>'+esc(s)+'</option>').join('')+'</select>':
    subjects.length>1?'<div class="read-subjects" role="group" aria-label="과목 선택">'+subjects.map(s=>
    '<button data-read-subject="'+esc(s)+'">'+esc(s)+'</button>').join('')+'</div>':'';
  view.innerHTML='<div class="mock-head"><button data-review-back>'+icon('back',18)+'<span>'+title+'</span></button>'+
    '<h2 tabindex="-1" id="mock-read-title">문항 해설</h2>'+
    '<button data-note-size aria-pressed="false">글자 확대</button></div>'+
    '<div class="mock-tools">'+tabsHtml+
    '<div class="key-caption" hidden><span>'+esc(sheet.title||'')+'</span><span data-key-count></span></div>'+
    '<button data-key-toggle aria-controls="mock-answers"><span>정답표</span>'+icon('chevron',15)+'</button>'+
    '<span data-read-tally></span><select data-read-filter aria-label="해설 범위"></select>'+
    '<div class="read-navigation"><button data-review-prev aria-label="이전 문항">'+icon('back')+'</button>'+
    '<select data-review-number aria-label="문항 선택"></select><button data-review-next aria-label="다음 문항">'+icon('chevron')+'</button></div>'+
    '<button data-read-jump>해설로</button></div>'+
    '<div class="read-key-area"><div id="mock-answers" role="group"></div>'+
    '<div class="read-track" aria-hidden="true"><i></i></div></div>'+
    '<div class="key-help" hidden><span>번호를 누르면 문항 해설이 열려요.</span><span data-key-legend></span></div>'+
    '<div class="review-page">'+
    '<div class="review-problem" tabindex="0" role="region" aria-label="문제"></div>'+
    '<div class="review-solution" tabindex="0" role="region" aria-label="정답과 해설"></div></div>'+
    '<span role="status" class="visually-hidden" data-read-current></span>';
  owner.hidden=true;panel.append(view);panel.scrollTop=0;
  dialog.dataset.presentation='document';dialog.setAttribute('aria-labelledby','mock-read-title');
  const abort=new AbortController(),{signal}=abort;
  const find=s=>view.querySelector(s),prev=find('[data-review-prev]'),next=find('[data-review-next]'),
    select=find('[data-review-number]'),size=find('[data-note-size]'),page=find('.review-page'),
    problem=find('.review-problem'),solution=find('.review-solution'),filter=find('[data-read-filter]'),jump=find('[data-read-jump]');
  const latest=latestPractice(archive.documents),rows=new Map();
  const tabs=[...view.querySelectorAll('[data-read-subject]')];
  function release(){
    for(const c of view.querySelectorAll('canvas'))c.width=c.height=1;
  }
  function leave(){
    if(signal.aborted)return;
    abort.abort();release();view.remove();
    if(!owner.isConnected)return;
    if(standalone){if(dialog.open)dialog.close()}
    else{
      owner.hidden=false;dialog.dataset.presentation=previous.presentation;
      if(previous.label)dialog.setAttribute('aria-labelledby',previous.label);
      else dialog.removeAttribute('aria-labelledby');
      panel.scrollTop=previous.scroll;
    }
    if(opener.isConnected)opener.focus({preventScroll:true});
  }
  const back=find('[data-review-back]'),heading=find('h2'),round=find('[data-read-round]');
  let overview=answersOnly;
  back.onclick=()=>{
    if(!answersOnly||overview){leave();return}
    overview=true;
    release();problem.replaceChildren();solution.replaceChildren();
    presentation();
    key.querySelector('[aria-current]')?.focus({preventScroll:true});
    keepAnswerVisible();
  };
  lifetime(owner,signal).addEventListener('abort',leave,{once:true,signal});
  const key=find('#mock-answers'),toggle=find('[data-key-toggle]'),tally=find('[data-read-tally]');
  const small=matchMedia('(max-width: 640px), (max-height: 580px)');
  const prefs={english:true,onTab:tab=>{prefs.tab=tab;place?.tab(tab)}};
  let autoFold=true;
  function keepAnswerVisible(){
    if(key.hidden||key.scrollHeight<=key.clientHeight)return;
    const active=key.querySelector('[aria-current]');
    if(!active)return;
    const item=active.getBoundingClientRect(),box=key.getBoundingClientRect();
    if(item.top<box.top+3)key.scrollTop+=item.top-box.top-4;
    else if(item.bottom>box.bottom-3)key.scrollTop+=item.bottom-box.bottom+4;
  }
  function fold(closed){
    if(overview)closed=false;
    key.hidden=closed;
    if(answersOnly)toggle.querySelector('span').textContent=closed?'표 펼치기':'표 접기';
    toggle.setAttribute('aria-expanded',String(!closed));
    if(!closed)keepAnswerVisible();
  }
  function presentation(){
    view.toggleAttribute('data-overview',overview);
    page.hidden=overview;
    size.hidden=overview;
    find('.key-caption').hidden=find('.key-help').hidden=!overview;
    heading.textContent=overview?'정답표':'문항 해설';
    back.querySelector('span').textContent=answersOnly&&!overview?'정답표':title;
    autoFold=true;
    fold(small.matches);
  }
  presentation();
  small.addEventListener('change',()=>{if(autoFold||answersOnly)fold(small.matches)},{signal});
  toggle.onclick=()=>{autoFold=false;fold(!key.hidden)};
  function paint(){
    if(overview)return;
    const {item,items}=nav.view(),row=rows.get(item.serial);
    release();
    if(row){
      const q=row.doc.practicePaper?.questions[row.number-1],stem=row.doc.practiceLessons?.cards[row.number-1]?.stem;
      // A booklet can reuse a short instruction above several unrelated items.
      const shared=q?.passage&&!(stem?stem.at===0:/^[^\n]{1,100}것은\?$/u.test(q.passage))&&q.passage;
      const sibling=shared&&items.find(r=>r.serial!==item.serial&&r.ref.doc===row.doc.id&&
        row.doc.practicePaper.questions[r.ref.number-1]?.passage===shared);
      try{
        showRow(problem,solution,row,latest,item,sibling,prefs,archive);
        const pick=gradeFor(item.subject)?.details?.[item.serial]?.choice;
        if(item.mark)showMyChoice(solution,pick,item.mark==='오답');
        compareChoices(problem,solution,row,pick,item.mark==='오답'?'wrong':item.mark?'flag':'');
      }
      catch{problem.textContent=item.label;solution.textContent='이 문항의 해설을 표시하지 못했어요.'}
    }else{
      problem.textContent=item.label+' 원문을 불러오는 중…';
      solution.textContent='해설을 불러오는 중…';
    }
    page.scrollTop=problem.scrollTop=solution.scrollTop=0;
    jump.textContent='해설로';
    finish();
  }
  function finish(){
    solution.querySelector('.finish-review')?.remove();
    if(place&&rows.has(nav.view().item.serial))finishButton(solution,place,next.disabled,leave);
  }
  function fillButton(button,item){
    const {symbol,description,check}=keyDisplay(rows.get(item.serial));
    button.lastElementChild.textContent=symbol;
    button.toggleAttribute('data-numeric-key',/^[1-9]$/.test(symbol));
    button.toggleAttribute('data-key-pair',symbol.includes('·'));
    button.toggleAttribute('data-check',Boolean(check));
    button.toggleAttribute('data-missing',symbol==='–');
    button.setAttribute('aria-label',[item.label,description,item.mark].filter(Boolean).join(' · '));
  }
  function legend(){
    if(!answersOnly)return;
    const lines=[];
    if(key.querySelector('[data-check]'))lines.push('확인 · 정답 검토 필요');
    if(key.querySelector('[data-missing]'))lines.push('– 정답 미등록');
    find('[data-key-legend]').textContent=lines.join('　');
  }
  function keyGrid({subject,items}){
    key.setAttribute('aria-label',(subject?subject+' ':'')+'정답표');
    key.style.setProperty('--key-count',Math.min(items.length,25));
    key.innerHTML=items.map(r=>'<button data-to="'+r.serial+'" data-mark="'+r.mark+'"><span>'+
      (r.mark?'<i aria-hidden="true">'+(r.mark==='오답'?'●':'△')+'</i>':'')+r.number+'</span><b></b></button>').join('');
    for(const [i,button] of [...key.children].entries())fillButton(button,items[i]);
    find('[data-key-count]').textContent=items.length+'문항';
    legend();
  }
  function refresh(before){
    const state=nav.view(),{list,index,item,items,filter:mode,subject,wrong,flags}=state;
    if(browse&&before?.subject!==subject)place=placeFor(gradeFor(subject));
    if(place)prefs.tab=place.write(item.serial,mode==='오답'?'wrong':mode==='△'?'flag':'',mode);
    const switched=before?.subject!==subject;
    if(switched){
      if(round)round.value=subject;
      for(const tab of tabs)tab.setAttribute('aria-pressed',String(tab.dataset.readSubject===subject));
      const prefix=subject?subject+' ':'';
      filter.setAttribute('aria-label',prefix+'해설 범위');
      filter.innerHTML='<option value="">전체 '+items.length+'</option>'+
        (wrong?'<option value="오답">오답 '+wrong+'</option>':'')+(flags?'<option value="△">△ '+flags+'</option>':'');
      filter.hidden=!wrong&&!flags;
      select.setAttribute('aria-label',prefix+'문항 선택');
      tally.textContent=gradeFor(subject)?.confirmed?(items.length-wrong)+' / '+items.length+' 정답':'';
      keyGrid(state);
      key.scrollTop=0;
      if(before)changePage(key,Math.sign(item.serial-before.item.serial));
    }
    if(switched||mode!==before.filter){
      filter.value=mode;
      select.innerHTML=list.map(v=>'<option value="'+v.serial+'">'+esc(v.label)+(v.mark?' · '+v.mark:'')+'</option>').join('');
    }
    select.value=String(item.serial);
    prev.disabled=index===0;next.disabled=index===list.length-1;
    const active=key.querySelector('[data-to="'+item.serial+'"]');
    key.querySelector('[aria-current]')?.removeAttribute('aria-current');
    if(!overview)active.setAttribute('aria-current','true');
    keepAnswerVisible();
    for(const b of key.children)b.toggleAttribute('data-outside',Boolean(mode&&b.dataset.mark!==mode));
    find('.read-track i').style.transform='scaleX('+((index+1)/list.length)+')';
    find('[data-read-current]').textContent=overview?[subject,items.length+'문항'].filter(Boolean).join(' · '):
      [item.label,item.mark,(index+1)+' / '+list.length].filter(Boolean).join(' · ');
    if(!overview&&item.serial===before?.item.serial&&mode!==before.filter)finish();
    if(!overview&&item.serial!==before?.item.serial){
      paint();
      if(before)changePage(page,Math.sign(item.serial-before.item.serial));
    }
  }
  function go(serial){
    const before=nav.view();
    nav.select(serial);refresh(before);
  }
  function switchGroup(name){
    const before=nav.view();
    nav.subject(name);refresh(before);
  }
  for(const tab of tabs)tab.onclick=()=>switchGroup(tab.dataset.readSubject);
  if(round)round.onchange=()=>switchGroup(round.value);
  filter.onchange=()=>{const before=nav.view();nav.scope(filter.value);refresh(before)};
  select.onchange=()=>go(Number(select.value));
  function move(by){
    const {list,index}=nav.view();
    if(list[index+by])go(list[index+by].serial);
  }
  prev.onclick=()=>move(-1);
  next.onclick=()=>move(1);
  view.addEventListener('click',e=>{
    const link=e.target.closest('[data-to]');
    if(!link)return;
    if(overview){
      overview=false;
      presentation();
      nav.select(Number(link.dataset.to));
      refresh();
      heading.focus({preventScroll:true});
      return;
    }
    if(small.matches){fold(true);autoFold=true}
    go(Number(link.dataset.to));
    if(!link.isConnected||key.hidden)heading.focus({preventScroll:true});
  });
  size.onclick=()=>{
    const big=view.classList.toggle('larger');
    size.setAttribute('aria-pressed',String(big));size.textContent=big?'기본 크기':'글자 확대';
  };
  const inSolution=()=>page.scrollTop>0&&(page.scrollTop+page.clientHeight>=page.scrollHeight-2||
    solution.getBoundingClientRect().top<page.getBoundingClientRect().top+page.clientHeight*.47);
  function updateJump(){
    const label=inSolution()?'문제로':'해설로';
    if(jump.textContent!==label)jump.textContent=label;
    jump.disabled=page.scrollHeight<=page.clientHeight+1;
  }
  page.onscroll=updateJump;
  const resize=new ResizeObserver(entries=>{
    updateJump();
    if(entries.some(e=>e.target===key))keepAnswerVisible();
  });
  for(const node of [key,page,problem,solution])resize.observe(node);
  signal.addEventListener('abort',()=>resize.disconnect(),{once:true});
  jump.onclick=()=>{
    const top=inSolution()?0:solution.getBoundingClientRect().top-page.getBoundingClientRect().top+page.scrollTop;
    page.scrollTo({top,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  };
  bindReadingKeys(view,signal,move,()=>!overview);
  refresh();find('h2').focus({preventScroll:true});
  sheetReadings(archive,sheet,{signal,onRows:batch=>{
    if(signal.aborted)return;
    const {item,items}=nav.view();
    for(const row of batch){
      rows.set(row.serial,row);
      // A subject or round is a contiguous block of printed serials.
      const idx=row.serial-items[0].serial;
      if(items[idx])fillButton(key.children[idx],items[idx]);
    }
    legend();
    if(batch.some(r=>r.serial===item.serial))paint();
  }}).catch(()=>{
    if(signal.aborted)return;
    const missing=!rows.has(nav.view().item.serial);
    for(const item of nav.all)if(!rows.has(item.serial))rows.set(item.serial,{...item,number:sheet.refs[item.serial-1].number,doc:{title:item.label},notes:[],answer:{},emptyState:'자료를 읽지 못했어요.'});
    const {items}=nav.view();
    for(const [i,item] of items.entries())fillButton(key.children[i],item);
    legend();
    if(missing)paint();
  });
}
