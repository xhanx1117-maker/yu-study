import {esc,modal} from './ui.js';
import {icon} from './interface.js';
import {practiceQuestion} from './practice-paper.js';
import {selectedFormat,sheetPosition} from './session-format.js';
import {latestPractice} from './practice-versions.js';
import {lifetime,changePage} from './practice-dialog.js';
import {reviewOriginal,practiceExplanation} from './practice-review-ui.js';
import {sheetReadings,sheetLabel} from './sheet-readings.js';
import {readingHtml,originalQuestionHtml,paintReadingOriginal} from './question-reading.js';

// A shelf selection is a read-only view, not a printed paper or an attempt.
export function readEdition(archive,edition,opener,subjects=[...edition.papers.keys()]){
  const format=selectedFormat(subjects);
  if(!format||!opener.isConnected||subjects.some(s=>!edition.papers.has(s)))return;
  const refs=format.subjects.flatMap(s=>{
    const d=edition.papers.get(s);
    return d.practicePaper.questions.map(({number})=>({doc:d.id,number}));
  });
  const graded=archive.worksheets?.findLast(w=>w.numbering===format.numbering&&w.attempts.length&&
    w.refs.length===refs.length&&w.refs.every((r,i)=>r.doc===refs[i].doc&&r.number===refs[i].number));
  openMockReading(archive,graded||{refs,numbering:format.numbering,title:edition.title},{opener});
}

function showRow(problem,solution,row,latest){
  const {doc,number,parts,notes,text,warning}=row;
  const created=!doc.deleted&&practiceQuestion(doc,number);
  const practice=created?.practice;
  const photo=notes.some(n=>n.personalExplanation&&n.sourceFileHash&&n.originalRegions?.length);
  const original=created?reviewOriginal({detail:{doc,number,created}},latest):
    parts?.some(Boolean)?originalQuestionHtml(parts,notes):text?'<p>'+esc(text)+'</p>':'';
  const graphic=photo?'<div class="crops" data-reading-original>원문을 불러오는 중…</div>':
    !created&&row.crop?'<div class="crops" data-paper-crop></div>':'';
  problem.innerHTML='<div class="mock-source">'+esc(doc.title)+(practice?'':' · 원문 '+number+'번')+'</div>'+
    (original||graphic?'':'<p>이 문항의 원문을 찾지 못했어요.</p>')+original+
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
  solution.innerHTML=(warning?'<p class="reading-warning">'+esc(warning)+'</p>':'')+
    (practice?practiceExplanation(created):'')+
    (!practice||own.length?(practice?'<h4>함께 보관한 해설</h4>':'')+
      readingHtml(row.answer,own,row.emptyState,{parts,text,original:false}):'');
}

// Preserve a live grading draft or print canvas by mounting a sibling in the
// same dialog. The reader's controls never participate in that form's values.
export function openMockReading(archive,sheet,{opener,owner,start=1,attempt=sheet.attempts?.at(-1)}={}){
  if(!sheet.refs.length||!opener?.isConnected)return;
  const standalone=!owner;
  if(standalone){
    if(document.querySelector('#modal[open]'))return;
    owner=modal('');
  }
  const dialog=owner.closest('dialog'),panel=owner.closest('.modal-panel');
  if(!dialog?.open||owner.hidden||panel.querySelector('.mock-reading'))return;
  const previous={scroll:panel.scrollTop,presentation:dialog.dataset.presentation,label:dialog.getAttribute('aria-labelledby')};
  const wrong=new Set(attempt?.wrong),flags=new Set(attempt?.uncertain);
  const all=sheet.refs.map((r,i)=>{
    const serial=i+1,position=sheetPosition(sheet,serial);
    return {serial,label:sheetLabel(sheet,serial),subject:position?.subject,mark:wrong.has(serial)?'오답':flags.has(serial)?'△':''};
  });
  const subjects=[...new Set(all.map(r=>r.subject).filter(Boolean))];
  const view=document.createElement('div');
  view.className='mock-reading practice-dialog';
  if(!standalone)view.dataset.readingLayer='';
  const title=standalone?'돌아가기':opener.id==='sheet-reading'?'채점':opener.hasAttribute('data-batch-reading')?'회차 목록':'미리보기';
  view.innerHTML='<div class="mock-head"><button data-review-back>'+icon('back',18)+title+'</button>'+
    '<h2 tabindex="-1" id="mock-read-title">문항 해설</h2>'+
    '<button data-note-size aria-pressed="false">글자 확대</button></div>'+
    '<div class="mock-tools">'+(subjects.length>1?'<div class="read-subjects" role="group" aria-label="과목 선택">'+subjects.map(s=>
      '<button data-read-subject="'+esc(s)+'">'+esc(s)+'</button>').join('')+'</div>':'')+
    (wrong.size+flags.size?'<select data-read-filter aria-label="해설 범위"><option value="">전체 '+all.length+'</option>'+
      (wrong.size?'<option value="오답">오답 '+wrong.size+'</option>':'')+(flags.size?'<option value="△">△ '+flags.size+'</option>':'')+'</select>':'')+
    '<div class="read-navigation"><button data-review-prev aria-label="이전 문항">'+icon('back')+'</button>'+
    '<select data-review-number aria-label="문항 선택"></select><button data-review-next aria-label="다음 문항">'+icon('chevron')+'</button></div>'+
    '<button data-read-jump>해설로</button></div>'+
    '<div class="read-track" aria-hidden="true"><i></i></div><div class="review-page">'+
    '<div class="review-problem" tabindex="0" role="region" aria-label="문제"></div>'+
    '<div class="review-solution" tabindex="0" role="region" aria-label="정답과 해설"></div></div>'+
    '<span role="status" class="visually-hidden" data-read-current></span>';
  owner.hidden=true;panel.append(view);panel.scrollTop=0;
  dialog.dataset.presentation='document';dialog.setAttribute('aria-labelledby','mock-read-title');
  const abort=new AbortController(),{signal}=abort;
  const find=s=>view.querySelector(s),prev=find('[data-review-prev]'),next=find('[data-review-next]'),
    select=find('[data-review-number]'),size=find('[data-note-size]'),page=find('.review-page'),
    problem=find('.review-problem'),solution=find('.review-solution'),filter=find('[data-read-filter]'),jump=find('[data-read-jump]');
  const latest=latestPractice(archive.documents),rows=new Map(),remember=new Map();
  const tabs=[...view.querySelectorAll('[data-read-subject]')];
  let list=all,index=0;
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
  find('[data-review-back]').onclick=leave;
  lifetime(owner,signal).addEventListener('abort',leave,{once:true,signal});
  function paint(){
    const item=list[index],row=rows.get(item.serial);
    release();
    if(row){
      try{showRow(problem,solution,row,latest)}
      catch{problem.textContent=item.label;solution.textContent='이 문항의 해설을 표시하지 못했어요.'}
    }else{
      problem.textContent=item.label+' 원문을 불러오는 중…';
      solution.textContent='해설을 불러오는 중…';
    }
    page.scrollTop=problem.scrollTop=solution.scrollTop=0;
    jump.textContent='해설로';
  }
  function go(serial,animate=true){
    const to=list.findIndex(v=>v.serial===serial);
    if(to<0)return;
    const direction=Math.sign(to-index);
    index=to;
    const item=list[index];
    remember.set(item.subject,serial);
    select.value=String(serial);
    prev.disabled=index===0;next.disabled=index===list.length-1;
    for(const tab of tabs){
      tab.disabled=!list.some(r=>r.subject===tab.dataset.readSubject);
      tab.setAttribute('aria-pressed',String(item.subject===tab.dataset.readSubject));
    }
    find('.read-track i').style.transform='scaleX('+((index+1)/list.length)+')';
    find('[data-read-current]').textContent=item.label+' · '+(index+1)+' / '+list.length;
    paint();
    if(direction&&animate)changePage(page,direction);
  }
  function menu(serial){
    list=filter?.value?all.filter(v=>v.mark===filter.value):all;
    select.innerHTML=list.map(v=>'<option value="'+v.serial+'">'+esc(v.label)+(v.mark?' · '+v.mark:'')+'</option>').join('');
    go(list.some(v=>v.serial===serial)?serial:list[0].serial,false);
  }
  for(const tab of tabs)tab.onclick=()=>{
    const choices=list.filter(r=>r.subject===tab.dataset.readSubject);
    if(choices.length)go(choices.find(v=>v.serial===remember.get(v.subject))?.serial||choices[0].serial);
  };
  if(filter)filter.onchange=()=>menu(list[index].serial);
  select.onchange=()=>go(Number(select.value));
  prev.onclick=()=>go(list[index-1]?.serial);
  next.onclick=()=>go(list[index+1]?.serial);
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
  const resize=new ResizeObserver(updateJump);
  for(const node of [page,problem,solution])resize.observe(node);
  signal.addEventListener('abort',()=>resize.disconnect(),{once:true});
  jump.onclick=()=>{
    const top=inSolution()?0:solution.getBoundingClientRect().top-page.getBoundingClientRect().top+page.scrollTop;
    page.scrollTo({top,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  };
  window.addEventListener('keydown',e=>{
    if(!dialog.open||e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.shiftKey||e.metaKey||e.target.closest?.('select,input,textarea'))return;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();(e.key==='ArrowLeft'?prev:next).click();
    }
  },{signal});
  menu(start);find('h2').focus({preventScroll:true});
  sheetReadings(archive,sheet,{signal,onRows:batch=>{
    if(signal.aborted)return;
    for(const row of batch)rows.set(row.serial,row);
    if(batch.some(r=>r.serial===list[index].serial))paint();
  }}).catch(()=>{
    if(signal.aborted)return;
    for(const item of all)if(!rows.has(item.serial))rows.set(item.serial,{...item,number:sheet.refs[item.serial-1].number,doc:{title:item.label},notes:[],answer:{},emptyState:'자료를 읽지 못했어요.'});
    paint();
  });
}
