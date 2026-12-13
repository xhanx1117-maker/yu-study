import {$,esc,guard} from './ui.js';
import {icon} from './interface.js';
import {lifetime} from './practice-dialog.js';
import {sheetLabel,sheetReadings} from './sheet-readings.js';
import {bookletLabel} from './exam-identity.js';
import {readingHtml,paintReadingOriginal,originalQuestionHtml} from './question-reading.js';
import {displayedAnswer,answerWarnings} from './explanation-presentation.js';
import {resourceAnswerCell} from './resource-answer-grid.js';
import {bindReadingPosition} from './reading-position.js';

function renderItem(section,row){
  const {serial,label,doc,number,answer,notes,emptyState,parts,text,warning}=row;
  const source=[doc.title,bookletLabel(doc.form),'원문 '+number+'번'].filter(Boolean).join(' · ');
  const hasPicture=notes.some(n=>n.personalExplanation&&n.sourceFileHash&&n.originalRegions?.length);
  const original=parts?.some(Boolean)||text||hasPicture||row.crop;
  section.innerHTML='<h3>'+esc(label)+'</h3><p class="section-meta">'+esc(source)+'</p>'+
    (warning?'<p class="sub reading-warning">'+esc(warning)+'</p>':'')+
    readingHtml(answer,notes,emptyState,{parts,text,originalContent:original?'<div data-source-slot></div>':null});
  const details=$('.reading-original',section);
  if(details)details.ontoggle=guard(async()=>{
    if(!details.isConnected)return;
    if(!details.open){
      for(const canvas of details.querySelectorAll('canvas'))canvas.width=canvas.height=1;
      for(const child of details.querySelectorAll('[data-source-slot],[data-reading-original]'))
        child.replaceWith(child.cloneNode(false));
      return;
    }
    const slot=$('[data-source-slot]',details);
    if(parts?.some(Boolean))slot.innerHTML=originalQuestionHtml(parts,notes);
    else if(text)slot.textContent=text;
    else if(row.crop&&!hasPicture){
      const {renderRegions}=await import('./notebook-detail.js');
      if(!slot.isConnected)return;
      slot.className='crops';
      try{await renderRegions(slot,row.crop)}catch{slot.textContent='문제지 PDF에서 원문을 확인해 주세요.'}
    }
    if(hasPicture)await paintReadingOriginal(details,notes);
  });
  const {value,label:status}=displayedAnswer(answer,notes);
  const check=warning||answerWarnings(answer,notes,{screen:true}).length;
  const cell=document.createElement('template');
  cell.innerHTML=resourceAnswerCell(serial,{answer:value,status},label);
  const button=cell.content.firstElementChild;
  button.dataset.sheetJump=serial;
  if(check){
    button.dataset.check='';
    button.setAttribute('aria-label',button.getAttribute('aria-label')+' · 확인 필요');
  }
  return button;
}

// Keep the working preview or grading form mounted. A reader never changes the
// selected attempt, form values, preview URL or stored marks.
export function openSheetReader(owner,opener,archive,sheet){
  const scroller=owner.closest('.modal-panel'),dialog=owner.closest('dialog');
  if(!dialog?.open||owner.hidden||!sheet.refs.length)return;
  const prior={scroll:scroller.scrollTop,presentation:dialog.dataset.presentation,label:dialog.getAttribute('aria-labelledby')};
  const view=document.createElement('div'),count=sheet.refs.length;
  const labels=sheet.refs.map((_,i)=>sheetLabel(sheet,i+1));
  const back=opener.id==='proof-reading'?'미리보기':'채점';
  view.className='sheet-reader';
  view.innerHTML='<div class="resource-navigation sheet-reader-nav">'+
    '<button data-sheet-back>'+icon('back',18)+back+'</button><button data-sheet-top>정답표</button>'+
    '<button data-sheet-prev aria-label="이전 문항">'+icon('back')+'</button>'+
    '<select aria-label="출력 번호">'+labels.map((label,i)=>'<option value="'+(i+1)+'">'+esc(label)+'</option>').join('')+'</select>'+
    '<button data-sheet-next aria-label="다음 문항">'+icon('chevron')+'</button></div>'+
    '<h2 id="sheet-reader-title" tabindex="-1">문항 해설</h2><p class="section-meta">'+esc(sheet.title)+' · '+count+'문항</p>'+
    '<p class="sub" data-sheet-progress role="status"></p>'+
    '<div class="answer-grid resource-key" role="group" aria-label="출력 번호 정답표">'+
      labels.map(label=>'<button disabled><small>'+esc(label)+'</small><strong>…</strong></button>').join('')+'</div>'+
    '<p class="sub" data-sheet-hint>번호를 누르면 해당 문항 해설로 이동해요.</p>'+
    labels.map((label,i)=>'<section class="resource-question" data-sheet-item="'+(i+1)+'" data-reading-number="'+(i+1)+'"><h3>'+esc(label)+'</h3></section>').join('');
  owner.hidden=true;
  dialog.dataset.presentation='document';
  dialog.setAttribute('aria-labelledby','sheet-reader-title');
  scroller.append(view);scroller.scrollTop=0;
  const life=new AbortController(),{signal}=life;
  const title=$('h2',view),select=$('select',view),status=$('[data-sheet-progress]',view),grid=$('.answer-grid',view);
  const prev=$('[data-sheet-prev]',view),next=$('[data-sheet-next]',view);
  const items=Array.from(view.querySelectorAll('[data-sheet-item]'));
  const jump=bindReadingPosition(view,select,n=>{prev.disabled=n<=1;next.disabled=n>=count});
  title.focus({preventScroll:true});
  prev.onclick=()=>jump(Number(select.value)-1);
  next.onclick=()=>jump(Number(select.value)+1);
  $('[data-sheet-top]',view).onclick=()=>{scroller.scrollTop=0;title.focus({preventScroll:true})};
  grid.onclick=e=>{
    const button=e.target.closest('[data-sheet-jump]');
    if(button)jump(Number(button.dataset.sheetJump));
  };
  function close(e){
    e?.preventDefault();e?.stopImmediatePropagation();
    if(signal.aborted)return;
    life.abort();view.remove();
    if(!owner.isConnected)return;
    owner.hidden=false;dialog.dataset.presentation=prior.presentation;
    if(prior.label)dialog.setAttribute('aria-labelledby',prior.label);else dialog.removeAttribute('aria-labelledby');
    scroller.scrollTop=prior.scroll;
    if(dialog.open)opener.focus({preventScroll:true});
  }
  $('[data-sheet-back]',view).onclick=close;
  dialog.addEventListener('cancel',close,{capture:true,signal});
  $('form',scroller).addEventListener('submit',close,{capture:true,signal});
  lifetime(owner,signal).addEventListener('abort',()=>close(),{once:true,signal});

  let received=0,withNotes=0;
  status.textContent='문항 해설을 확인하고 있어요…';
  function onRows(rows){
    if(signal.aborted)return;
    for(const row of rows){
      const index=row.serial-1;
      const button=renderItem(items[index],row);
      grid.children[index].replaceWith(button);
      if(row.notes.length)withNotes++;
      received++;
    }
    status.textContent=received<count?'문항 확인 중 · '+received+' / '+count:
      '해설 '+withNotes+'문항'+(count>withNotes?' · 해설 미등록 '+(count-withNotes)+'문항':'');
  }
  sheetReadings(archive,sheet,{signal,onRows}).then(()=>{
    if(signal.aborted)return;
    const hint=$('[data-sheet-hint]',view);
    if(grid.querySelector('[data-check]'))hint.append('  * 표시 문항은 정답과 자료 연결을 확인해 주세요.');
    if(grid.querySelector('.key-unavailable'))hint.append('  — 표시는 정답 미확인 문항이에요.');
  }).catch(()=>{
    if(!signal.aborted)status.textContent='일부 문항을 읽지 못했어요. 돌아가서 문항 해설을 다시 열어 주세요.';
  });
}
