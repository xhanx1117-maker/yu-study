import {esc,guard,modal} from './ui.js';
import {addReviewList} from './guide-ui.js';
import {markedRows} from './choice-index.js';
import {latestPractice} from './practice-versions.js';
import {selectedMarks} from './practice-learning.js';
import {companionEntries} from './worksheet-ui.js';
import {download} from './download.js';
import {logOutput} from './output-log.js';
import {lifetime,changePage} from './practice-dialog.js';
import {finishButton,reviewPlace} from './review-place.js';
import {readingFrame} from './reading-frame.js';
import {practiceInkSource} from './ink-records.js';
import {showRow} from './reading-page.js';
import {reviewItems,siblingQuestion} from './reading-position.js';

function markList(attempt,sheet){
  return selectedMarks(sheet,attempt).map(m=>sheet.reviewHeadings?{...m,heading:sheet.reviewHeadings[m.serial-1]}:m);
}

export async function reviewSheet(archive,sheet,attempt,back){
  const marked=markList(attempt,sheet);
  const place=reviewPlace(sheet,attempt);
  if(!marked.length)throw Error('저장된 오답과 △가 없어요.');
  const docs=new Map(archive.documents.map(d=>[d.id,d])),latest=latestPractice(archive.documents);
  const count=marked.filter(m=>m.mark==='wrong').length;
  const panel=modal(''),signal=lifetime(panel);
  panel.classList.add('review-split');
  const controls='<div class="review-filters" role="group" aria-label="해설 범위">'+
    [['both','전체',marked.length],['wrong','오답',count],['flag','△',marked.length-count]].map(([id,label,n])=>
      '<button data-review-filter="'+id+'" aria-pressed="'+(id==='both')+'" '+(!n?'disabled':'')+'>'+label+' '+n+'</button>').join('')+
    '</div><span class="review-paging"><span role="status"></span></span>';
  const rows=new Map();
  const frame=readingFrame(panel,signal,{headingText:'오답·△ 해설',controls,rows,go,move,
    actions:'<button data-review-pdf disabled>해설 PDF</button>',
    tabsHtml:'<select data-review-subject aria-label="복습 과목" hidden></select>'});
  const {find,problem,solution,key,page,next,select}=frame;
  const group=find('[data-review-subject]'),status=find('.review-paging [role=status]'),print=find('[data-review-pdf]');
  const prefs={signal,english:true,onTab:tab=>{prefs.tab=tab;place.tab(tab)}};
  let mode='both',index=0,printing=false,items=[],currentGroup;
  const selected=()=>marked.filter(m=>mode==='both'||m.mark===mode);
  const filtered=()=>[...panel.querySelectorAll('[data-review-filter]')];
  const active=()=>!signal.aborted&&panel.isConnected;
  function reviewRange(){
    const scope=selected();
    items=reviewItems(sheet,scope,rows);
    const subjects=[...new Set(items.map(v=>v.subject))];
    group.hidden=subjects.length<2;
    group.innerHTML=subjects.map(name=>'<option>'+esc(name)+'</option>').join('');
    currentGroup=undefined;
    const range=items.map(item=>({...rows.get(item.serial),label:item.label}));
    addReviewList(find('.mock-head'),archive,range.map(r=>r.topics||[]),{attempt,rows:range});
  }
  function draw(direction=0){
    const item=items[index];
    if(!active()||!item)return;
    const row=rows.get(item.serial),wrong=item.mark==='오답';
    frame.release();
    place.write(item.serial,wrong?'wrong':'flag',mode);
    if(prefs.tab)place.tab(prefs.tab);
    status.textContent=(index+1)+' / '+items.length;
    print.disabled=printing;
    for(const b of filtered())b.setAttribute('aria-pressed',String(mode===b.dataset.reviewFilter));
    // Next/previous traverse the marked paper in print order. The answer
    // strip and picker follow only the subject currently on screen.
    if(currentGroup!==item.subject){
      const within=items.filter(v=>v.subject===item.subject);
      group.value=currentGroup=item.subject;
      frame.keyGrid({subject:item.subject,items:within});
      key.scrollTop=0;
      select.setAttribute('aria-label',[item.subject,'문항 선택'].filter(Boolean).join(' '));
      select.innerHTML=within.map(v=>'<option value="'+v.serial+'">'+esc(v.label)+' · '+v.mark+'</option>').join('');
    }
    frame.mark(item,index,items.length);
    const pick=attempt.details?.[item.serial]?.choice;
    const ink=sheet.paperAttempt?{paper:sheet.paperAttempt}:practiceInkSource(sheet,attempt,item.serial);
    showRow(problem,solution,row,latest,item,siblingQuestion(row,items,item.serial),prefs,archive,pick,ink);
    finishButton(solution,place,next.disabled,()=>panel.closest('dialog').close());
    page.scrollTop=problem.scrollTop=solution.scrollTop=0;
    if(direction)changePage(page,direction);
  }
  function go(serial){
    const target=items.findIndex(v=>v.serial===serial);
    if(target<0||target===index)return;
    const direction=Math.sign(target-index);
    index=target;draw(direction);
  }
  function move(by){if(items[index+by])go(items[index+by].serial)}
  group.onchange=()=>{
    go(items.find(v=>v.subject===group.value)?.serial);
    frame.heading.focus({preventScroll:true});
  };
  frame.back.onclick=back?guard(back):()=>panel.closest('dialog').close();
  for(const b of filtered())b.onclick=()=>{
    if(!rows.size||mode===b.dataset.reviewFilter)return;
    const current=selected()[index];
    mode=b.dataset.reviewFilter;index=Math.max(0,selected().indexOf(current));
    find('[data-review-guides]')?.remove();
    reviewRange();
    draw();
  };
  print.onclick=guard(async()=>{
    if(printing||!rows.size)return;
    const scope=selected();
    const title=sheet.title+' · '+({both:'오답·△',wrong:'오답',flag:'△'})[mode]+' 해설 '+scope.length+'문항';
    print.disabled=printing=true;print.textContent='준비 중…';
    try{
      const items=await companionEntries(archive,sheet,docs,'문항별 해설',scope);
      if(!active())return;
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
    // The same source, verified answer and page lookup as the full reader.
    // Only build printable blocks if the user actually asks for a PDF.
    const entries=await markedRows(archive,sheet,attempt,signal);
    if(!active())return;
    for(const entry of entries)rows.set(entry.serial,entry);
    const last=place.read();
    prefs.tab=last?.tab;
    if(last){
      mode=last.mode;
      index=selected().findIndex(m=>m.serial===last.serial);
      if(index<0){mode='both';index=0}
    }
    reviewRange();
    draw();
  }catch(error){
    if(active()){status.textContent='열기 실패';throw error}
  }
}
