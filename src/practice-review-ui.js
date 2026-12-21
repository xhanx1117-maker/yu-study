import {bookThemeText,esc,guard,modal} from './ui.js';
import {get} from './db.js';
import {guideLinks,bindGuides,addReviewList} from './guide-ui.js';
import {bindReadingTools} from './option-guide-ui.js';
import {topicLabel} from './b5-types.js';
import {readingRegions} from './admin-form.js';
import {readingParts} from './official-shared-prompts.js';
import {readingHtml} from './question-reading.js';
import {generatedNote} from './sheet-readings.js';
import {practicePrompt} from './practice-paper.js';
import {mountLesson} from './lesson-reader.js';
import {markedPrompt} from './lesson-text.js';
import {paperKey,versionOf,latestPractice} from './practice-versions.js';
import {selectedMarks} from './practice-learning.js';
import {companionEntries} from './worksheet-ui.js';
import {download} from './download.js';
import {logOutput} from './output-log.js';
import {regionRecord} from './region-records.js';
import {lifetime,changePage} from './practice-dialog.js';
import {bindReadingKeys} from './reading-keys.js';
import {compareChoices,separateChoices,scanChoices} from './choice-compare.js';
import {finishButton,reviewPlace,showMyChoice} from './review-place.js';

function explanation({reading,created,official,doc,number,question}){
  // The built-in mock lesson already displays its own solution and choices.
  const notes=created?.practice?reading.notes.filter(n=>n.id!=='practice-note-'+doc.id+'#'+number):[...reading.notes];
  const reference=reading.reference?'<p class="sub">'+esc(reading.reference)+'</p>':'';
  if(created?.practice&&!notes.length)return reference;
  let sources='';
  if(created&&!created.practice){
    notes.push(generatedNote(created));
    const info=[...created.sources,created.asOf&&'기준일 '+created.asOf].filter(Boolean);
    if(info.length)sources='<details class="review-sources"><summary>자료와 기준일</summary>'+
      info.map(line=>'<p>'+esc(line)+'</p>').join('')+'</details>';
  }
  const text=question?.text||doc.detected?.[number]?.text||'';
  return readingHtml(reading.answer,notes,reading.empty,{original:false,parts:official?.parts,text})+
    (notes.length?reference:'')+sources;
}

async function crops(host,hash,regions,signal){
  const [{openPdf,paint},blob]=await Promise.all([import('./pdf.js'),get('files',hash)]);
  if(signal.aborted)return;
  if(!blob)throw Error('보관한 원본 PDF를 확인해 주세요.');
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
  const display=readingParts(doc,number,official?.parts,entry.detail.paperHash);
  let text=q?.practice?practicePrompt(q):display?.slice(0,3).filter(Boolean).join('\n')||
    q?.prompt||local?.text||doc.detected?.[number]?.text||'원문을 확인해 주세요.';
  // Some scanned papers store the only transcription with the explanation.
  // Keep all choice numbers in place when a single slot is missing.
  const saved=entry.original?.originalChoices||[],bank=display?.slice(3)||[];
  let choices=q?.inline?[]:q?.choices||Array.from({length:Math.max(saved.length,bank.length)},(_,i)=>bank[i]||saved[i]);
  if(!q&&!bank.some(Boolean)){
    const parsed=separateChoices(text,entry.detail.reading?.notes||[]);
    if(parsed){text=parsed.body;choices=parsed.choices}
  }
  const current=doc.practicePaper&&latest.get(paperKey(doc.practicePaper))?.practicePaper;
  const previous=current&&versionOf(current)>versionOf(doc.practicePaper);
  const change=previous&&current.corrections?.find(c=>c.number===number);
  const message=previous?'<div class="review-version">인쇄 당시 판본입니다. 최신 '+versionOf(current)+'판'+
    (change?' 정오표 · '+esc(change.note):'은 창작 서재에서 확인하세요.')+'</div>':'';
  return message+'<div class="review-original"><p>'+markedPrompt(text,q?.practice?q.underlines:undefined)+'</p>'+
    choices.map((option,i)=>{
      if(!option)return '';
      const text='<b>'+('①②③④⑤'[i]||i+1)+'</b><span>'+esc(option)+'</span>';
      return q?.practice?'<button class="review-choice" data-analyze="'+(i+1)+'">'+text+'</button>':'<div class="review-choice" data-pair="'+(i+1)+'">'+text+'</div>';
    }).join('')+'</div>';
}

function markList(attempt,sheet){
  return selectedMarks(sheet,attempt).map(m=>sheet.reviewHeadings?{...m,heading:sheet.reviewHeadings[m.serial-1]}:m);
}

export async function reviewSheet(archive,sheet,attempt,back){
  const marked=markList(attempt,sheet);
  const place=reviewPlace(sheet,attempt);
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
    '<div class="review-page"><div class="review-problem" tabindex="0" role="region" aria-label="문제"></div>'+
    '<div class="review-solution" tabindex="0" role="region" aria-label="정답과 해설"></div></div>');
  panel.classList.add('practice-dialog','review-split');
  panel.closest('dialog').dataset.presentation='document';
  const signal=lifetime(panel),find=k=>panel.querySelector(k),status=find('[role=status]'),prev=find('[data-review-prev]'),
    next=find('[data-review-next]'),print=find('[data-review-pdf]'),size=find('[data-note-size]'),page=find('.review-page');
  const prefs={english:true,onTab:place.tab};
  let mode='both',entries=[],index=0,controller,printing=false;
  const selected=()=>entries.filter(e=>mode==='both'||e.detail.mark.mark===mode);
  const filtered=()=>[...panel.querySelectorAll('[data-review-filter]')];
  const active=()=>!signal.aborted&&panel.isConnected;
  function reviewRange(){
    const rows=selected().map(({detail:d})=>({...d,...d.reading,serial:d.mark.serial,label:d.mark.heading||d.mark.label}));
    addReviewList(find('.review-top'),archive,rows.map(r=>r.topics),{attempt,rows});
  }
  function draw(direction=0){
    const items=selected(),entry=items[index];
    if(!active()||!entry)return;
    controller?.abort();controller=new AbortController();
    const view=controller.signal;
    const {doc,mark,number,created,question:local,official}=entry.detail;
    prefs.tab=place.write(mark.serial,mark.mark,mode);
    status.textContent=(index+1)+' / '+items.length;
    prev.disabled=index===0;next.disabled=index===items.length-1;
    print.disabled=printing;
    for(const b of filtered())b.setAttribute('aria-pressed',String(mode===b.dataset.reviewFilter));
    const problem=find('.review-problem'),solution=find('.review-solution');
    const {reading,topics}=entry.detail,topic=topics[0],links=guideLinks(topics);
    problem.innerHTML='<h3><span class="review-mark" data-mark="'+mark.mark+'">'+(mark.mark==='wrong'?'오답':'△ 정답')+'</span> '+
      esc(mark.heading||mark.label)+(topic&&!links?' <span class="review-topic">'+bookThemeText(topic,topicLabel(topic))+'</span>':'')+'</h3>'+links+
      '<small>'+esc(doc.title)+' · 원문 '+number+'번</small>'+reviewOriginal(entry,latest);
    const html=explanation(entry.detail);
    const onStep=bindGuides(problem,archive,topics);
    if(created?.practice)mountLesson(problem,solution,created,doc.practiceLessons?.cards[number-1],prefs,'',html,onStep);
    else solution.innerHTML=html;
    const pick=attempt.details?.[mark.serial]?.choice;
    showMyChoice(solution,pick,mark.mark==='wrong');
    const position=regionRecord(doc,local||{number});
    if(!created&&position?.regions?.length){
      for(const el of problem.querySelectorAll('[data-pair]'))el.removeAttribute('data-pair');
      scanChoices(problem,reading.notes);
    }
    compareChoices(problem,solution,reading,pick,mark.mark);
    bindReadingTools(solution,archive,{doc,number,question:local,topics,paperHash:entry.detail.paperHash,answer:reading.answer,notes:reading.notes,parts:official?.parts,text:local?.text||doc.detected?.[number]?.text||''});
    if(!created&&position?.regions?.length){
      const target=problem.querySelector('.review-original');
      void crops(target,doc.hash,readingRegions(doc,number,position.regions),view).catch(()=>{ /* Text remains usable. */ });
    }
    if(entry.original?.originalRegions?.length&&entry.original.sourceFileHash){
      const extra=document.createElement('details');
      extra.className='source-picture';
      extra.innerHTML='<summary>원본 지문·그림</summary><div>원본을 불러오는 중…</div>';
      const host=extra.lastElementChild;
      extra.ontoggle=()=>{
        if(!extra.open||view.aborted)return;
        extra.ontoggle=null;
        void crops(host,entry.original.sourceFileHash,entry.original.originalRegions,view).catch(()=>{
          if(!view.aborted)host.textContent='보관한 원본 PDF를 확인해 주세요.';
        });
      };
      problem.append(extra);
      extra.open=!position?.regions?.length;
    }
    finishButton(solution,place,next.disabled,()=>panel.closest('dialog').close());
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
    const current=selected()[index];
    mode=b.dataset.reviewFilter;index=Math.max(0,selected().indexOf(current));
    find('[data-review-guides]')?.remove();
    reviewRange();
    draw();
  };
  prev.onclick=()=>{if(index>0){index--;draw(-1)}};
  next.onclick=()=>{if(index+1<selected().length){index++;draw(1)}};
  bindReadingKeys(panel,signal,by=>(by<0?prev:next).click());
  print.onclick=guard(async()=>{
    if(printing||!entries.length)return;
    const items=selected();
    const title=sheet.title+' · '+({both:'오답·△',wrong:'오답',flag:'△'})[mode]+' 해설 '+items.length+'문항';
    print.disabled=printing=true;print.textContent='준비 중…';
    try{
      const {handout}=await import('./handout.js');
      const {handoutReferences}=await import('./choice-index.js');
      let printable;
      try{printable=await handoutReferences(archive,items,attempt,signal)}
      catch(error){if(signal.aborted)return;throw error}
      const file=await handout(title,printable);
      if(!active())return;
      download(file,file.name);
      await logOutput('문항별 해설',items.length,items.map(e=>e.detail.doc.subject),undefined,
        {title,sheetIds:sheet.id?[sheet.id]:undefined,sourceKeys:items.map(e=>e.detail.doc.id+'#'+e.detail.number)});
    }finally{printing=print.disabled=false;print.textContent='해설 PDF'}
  });
  status.textContent='확인 중…';
  try{
    entries=await companionEntries(archive,sheet,docs,'문항별 해설',marked);
    if(!active())return;
    const last=place.read();
    if(last){
      mode=last.mode;
      index=selected().findIndex(e=>e.detail.mark.serial===last.serial);
      if(index<0){mode='both';index=0}
    }
    reviewRange();
    draw();
  }catch(error){
    if(active()){status.textContent='열기 실패';throw error}
  }
}
