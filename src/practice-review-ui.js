import {esc,guard,modal} from './ui.js';
import {get} from './db.js';
import {practicePrompt} from './practice-paper.js';
import {paperKey,versionOf,latestPractice} from './practice-versions.js';
import {selectedMarks} from './practice-learning.js';
import {companionEntries} from './worksheet-ui.js';
import {download} from './download.js';
import {logOutput} from './output-log.js';
import {regionRecord} from './region-records.js';
import {lifetime,changePage} from './practice-dialog.js';

export function markedPrompt(text,ranges=[]){
  let html='',offset=0;
  for(const [from,to] of ranges){
    html+=esc(text.slice(offset,from))+'<u>'+esc(text.slice(from,to))+'</u>';
    offset=to;
  }
  return html+esc(text.slice(offset));
}

function lesson(text){
  // Only exact, standalone captions in the manuscript become section titles.
  const parts=text.split(/^(빠른 풀이|자세히 보기|헷갈릴 때|전체 해석|구문|표현|다음에 떠올릴 한 줄)\r?$/mu);
  let html=parts[0].trim()?'<p>'+esc(parts[0].trim())+'</p>':'';
  for(let i=1;i<parts.length;i+=2){
    const label=parts[i],body=parts[i+1].trim();
    const content=body.split(/\r?\n\r?\n/).map(t=>'<p>'+esc(t)+'</p>').join('');
    if(['전체 해석','구문','표현'].includes(label)){
      html+='<details class="translation-block"><summary>'+label+'</summary>'+content+'</details>';
    }else{
      html+='<section class="lesson-block'+(label==='다음에 떠올릴 한 줄'?' takeaway':'')+'"><h4>'+label+'</h4>'+content+'</section>';
    }
  }
  return html;
}

export function practiceExplanation(q){
  return '<div class="review-answer"><b>정답 '+esc(q.answer)+'번</b><span>'+esc(q.kind)+'</span></div>'+
    lesson(q.solution)+'<h4 class="reason-head">선지별 해설</h4>'+q.optionReasons.map((reason,i)=>{
      const key=String(i+1)===q.answer;
      return '<div class="review-reason'+(key?' is-key':'')+'"><b aria-label="'+(i+1)+'번 '+(key?'정답':'오답')+'">'+
        (i+1)+'</b><span>'+esc(reason)+'</span></div>';
    }).join('');
}

function explanation(entry){
  const q=entry.practice?.question;
  if(q)return practiceExplanation(q);
  return entry.lines.map(block=>{
    if(!block)return '';
    const kind=typeof block==='string'?'body':block.kind;
    return '<p class="note-'+esc(kind)+'">'+esc(typeof block==='string'?block:block.text)+'</p>';
  }).join('');
}

async function crops(host,hash,regions,signal){
  const [{openPdf,paint},blob]=await Promise.all([import('./pdf.js'),get('files',hash)]);
  if(!blob||signal.aborted)return;
  const pdf=await openPdf(blob,undefined,signal);
  try{
    const group=document.createElement('div');
    for(const r of regions){
      signal.throwIfAborted();
      const c=document.createElement('canvas');
      await paint(pdf,r.page,c,Math.min(1300,Math.max(720,host.clientWidth*2)),r,signal,'display',2200000);
      group.append(c);
    }
    if(!signal.aborted)host.replaceChildren(group);
  }finally{await pdf.destroy()}
}

export function reviewOriginal(entry,latest){
  const {doc,created:q,number,official,question:local}=entry.detail;
  const text=q?.practice?practicePrompt(q):official?.parts?.slice(0,3).filter(Boolean).join('\n')||
    q?.prompt||local?.text||doc.detected?.[number]?.text||'원문을 확인해 주세요.';
  const choices=q?.inline?[]:q?.choices||official?.parts?.slice(3).filter(Boolean)||[];
  const current=doc.practicePaper&&latest.get(paperKey(doc.practicePaper))?.practicePaper;
  const previous=current&&versionOf(current)>versionOf(doc.practicePaper);
  const change=previous&&current.corrections?.find(c=>c.number===number);
  const message=previous?'<div class="review-version">인쇄 당시 판본입니다. 최신 '+versionOf(current)+'판'+
    (change?' 정오표 · '+esc(change.note):'은 창작 서재에서 확인하세요.')+'</div>':'';
  return message+'<div class="review-original"><p>'+markedPrompt(text,q?.practice?q.underlines:undefined)+'</p>'+
    choices.map((option,i)=>'<div class="review-choice"><b>'+('①②③④⑤'[i]||i+1)+'</b><span>'+esc(option)+'</span></div>').join('')+'</div>';
}

function markList(attempt,sheet){
  return selectedMarks(sheet,attempt).map(m=>sheet.reviewHeadings?{...m,heading:sheet.reviewHeadings[m.serial-1]}:m);
}

export async function reviewSheet(archive,sheet,attempt,back){
  const marked=markList(attempt,sheet);
  if(!marked.length)throw Error('저장된 오답과 △가 없어요.');
  const docs=new Map(archive.documents.map(d=>[d.id,d])),latest=latestPractice(archive.documents);
  const count=marked.filter(m=>m.mark==='wrong').length;
  const panel=modal('<div class="review-top"><h2>오답·△ 해설</h2>'+
    (back?'<button data-review-back>‹ 돌아가기</button>':'')+
    '<button data-note-size aria-pressed="false">글자 확대</button><button data-review-pdf disabled>해설 PDF</button></div>'+
    '<div class="review-controls"><div role="group" aria-label="해설 범위">'+
    [['both','전체',marked.length],['wrong','오답',count],['flag','△',marked.length-count]].map(([id,label,n])=>
      '<button data-review-filter="'+id+'" aria-pressed="'+(id==='both')+'" '+(!n?'disabled':'')+'>'+label+' '+n+'</button>').join('')+
    '</div><div class="review-paging"><button data-review-prev disabled>‹ 이전</button><span role="status"></span><button data-review-next disabled>다음 ›</button></div></div>'+
    '<div class="review-page"><div class="review-problem"></div><div class="review-solution"></div></div>');
  panel.classList.add('practice-dialog','review-split');
  panel.closest('dialog').dataset.presentation='document';
  const signal=lifetime(panel),find=k=>panel.querySelector(k),status=find('[role=status]'),prev=find('[data-review-prev]'),
    next=find('[data-review-next]'),print=find('[data-review-pdf]'),size=find('[data-note-size]'),page=find('.review-page');
  let mode='both',entries=[],index=0,controller,printing=false;
  const selected=()=>entries.filter(e=>mode==='both'||e.detail.mark.mark===mode);
  const filtered=()=>[...panel.querySelectorAll('[data-review-filter]')];
  const active=()=>!signal.aborted&&panel.isConnected;
  function draw(direction=0){
    const items=selected(),entry=items[index];
    if(!active()||!entry)return;
    controller?.abort();controller=new AbortController();
    const view=controller.signal;
    const {doc,mark,number,created,question:local}=entry.detail;
    status.textContent=(index+1)+' / '+items.length;
    prev.disabled=index===0;next.disabled=index===items.length-1;
    print.disabled=printing;
    for(const b of filtered())b.setAttribute('aria-pressed',String(mode===b.dataset.reviewFilter));
    const problem=find('.review-problem'),solution=find('.review-solution');
    problem.innerHTML='<h3><span>'+(mark.mark==='wrong'?'오답':'△ 정답')+'</span> '+esc(mark.heading||mark.label)+'</h3>'+
      '<small>'+esc(doc.title)+' · 원문 '+number+'번</small>'+reviewOriginal(entry,latest);
    solution.innerHTML=explanation(entry);
    const position=regionRecord(doc,local||{number});
    if(!created&&position?.regions?.length){
      const target=problem.querySelector('.review-original');
      void crops(target,doc.hash,position.regions,view).catch(()=>{ /* Text remains usable. */ });
    }
    if(entry.original?.originalRegions?.length&&entry.original.sourceFileHash){
      const host=document.createElement('div');solution.append(host);
      void crops(host,entry.original.sourceFileHash,entry.original.originalRegions,view).catch(()=>{});
    }
    page.scrollTop=problem.scrollTop=solution.scrollTop=0;
    if(direction)changePage(page,direction);
  }
  signal.addEventListener('abort',()=>controller?.abort(),{once:true});
  if(back)find('[data-review-back]').onclick=guard(back);
  size.onclick=()=>{
    const large=panel.classList.toggle('larger');
    size.setAttribute('aria-pressed',String(large));size.textContent=large?'기본 크기':'글자 확대';
  };
  for(const b of filtered())b.onclick=()=>{
    if(!entries.length||mode===b.dataset.reviewFilter)return;
    mode=b.dataset.reviewFilter;index=0;draw();
  };
  prev.onclick=()=>{if(index>0){index--;draw(-1)}};
  next.onclick=()=>{if(index+1<selected().length){index++;draw(1)}};
  // Disabling the last paging button can move keyboard focus back to the
  // document in WebKit. Keep arrows local to this live review, even then.
  const dialog=panel.closest('dialog');
  window.addEventListener('keydown',e=>{
    if(!active()||!dialog.open||e.defaultPrevented||e.isComposing||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return;
    if(e.target?.isContentEditable||e.target?.closest?.('input,textarea,select'))return;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();(e.key==='ArrowLeft'?prev:next).click();
    }
  },{signal});
  print.onclick=guard(async()=>{
    if(printing||!entries.length)return;
    const items=selected();
    const title=sheet.title+' · '+({both:'오답·△',wrong:'오답',flag:'△'})[mode]+' 해설 '+items.length+'문항';
    print.disabled=printing=true;print.textContent='준비 중…';
    try{
      const {handout}=await import('./handout.js');
      const file=await handout(title,items);
      if(!active())return;
      download(file,file.name);
      await logOutput('문항별 해설',items.length,items.map(e=>e.detail.doc.subject),undefined,{title});
    }finally{printing=print.disabled=false;print.textContent='해설 PDF'}
  });
  status.textContent='확인 중…';
  try{
    entries=await companionEntries(archive,sheet,docs,'문항별 해설',marked);
    draw();
  }catch(error){
    if(active()){status.textContent='열기 실패';throw error}
  }
}
