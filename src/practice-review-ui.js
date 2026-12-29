import {esc,guard,modal} from './ui.js';
import {addReviewList} from './guide-ui.js';
import {markedRows} from './choice-index.js';
import {latestPractice} from './practice-versions.js';
import {selectedMarks} from './practice-learning.js';
import {blankPositions,paperOmissions} from './analysis-policy.js';
import {onPad} from './ipad-host.js';
import {companionEntries} from './worksheet-ui.js';
import {download} from './download.js';
import {logOutput} from './output-log.js';
import {lifetime,changePage} from './practice-dialog.js';
import {finishButton,reviewPlace} from './review-place.js';
import {readingFrame} from './reading-frame.js';
import {practiceInkSource} from './ink-records.js';
import {showRow} from './reading-page.js';
import {reviewItems,siblingQuestion} from './reading-position.js';
import {showConfirmedKey} from './worksheet-confirmed-keys.js';

function markList(attempt,sheet){
  return selectedMarks(sheet,attempt).map(m=>sheet.reviewHeadings?{...m,heading:sheet.reviewHeadings[m.serial-1]}:m);
}

// Keep the selected subject, attempt and scroll position alive under the reader.
// On iPad the dialog close control also goes back one layer, as in openMockReading.
function reviewPanel(opener){
  if(!opener){
    const panel=modal('');
    return {panel,signal:lifetime(panel),leave:()=>panel.closest('dialog').close()};
  }
  const owner=opener.closest('.sheet-grading'),dialog=owner?.closest('dialog'),host=owner?.closest('.modal-panel');
  if(!dialog?.open||!host||owner.hidden||owner.inert||host.querySelector('.mock-reading'))return;
  const {scrollTop}=host,{presentation}=dialog.dataset,label=dialog.getAttribute('aria-labelledby');
  const panel=document.createElement('div');
  if(onPad)panel.dataset.readingLayer='';
  owner.hidden=true;host.append(panel);host.scrollTop=0;
  const controller=new AbortController(),{signal}=controller;
  function leave(){
    if(signal.aborted)return;
    controller.abort();panel.remove();
    if(!owner.isConnected||!dialog.open)return;
    owner.hidden=false;dialog.dataset.presentation=presentation;
    if(label)dialog.setAttribute('aria-labelledby',label);
    else dialog.removeAttribute('aria-labelledby');
    host.scrollTop=scrollTop;
    opener.focus({preventScroll:true});
  }
  lifetime(owner,signal).addEventListener('abort',leave,{once:true,signal});
  return {panel,signal,leave};
}

export async function reviewSheet(archive,sheet,attempt,back,opener){
  const marked=markList(attempt,sheet);
  const place=reviewPlace(sheet,attempt);
  if(!marked.length)throw Error('저장된 오답과 △가 없어요.');
  const docs=new Map(archive.documents.map(d=>[d.id,d])),latest=latestPractice(archive.documents);
  const count=marked.filter(m=>m.mark==='wrong').length;
  const view=reviewPanel(opener);
  if(!view)return;
  const {panel,signal,leave}=view;
  const omissions=sheet.paperAttempt?paperOmissions(attempt,sheet.refs.length):blankPositions(sheet,attempt);
  panel.classList.add('review-split');
  const controls='<div class="review-filters" role="group" aria-label="해설 범위">'+
    [['both','전체',marked.length],['wrong','오답',count],['flag','△',marked.length-count]].map(([id,label,n])=>
      '<button data-review-filter="'+id+'" aria-pressed="'+(id==='both')+'" '+(!n?'disabled':'')+'>'+label+' '+n+'</button>').join('')+
    '</div><span class="review-paging"><span role="status"></span></span>';
  const rows=new Map();
  const frame=readingFrame(panel,signal,{headingText:'오답·△ 해설',controls,rows,go,move,
    title:opener?'채점':'돌아가기',
    actions:'<button data-review-pdf disabled>해설 PDF</button>',
    tabsHtml:'<select data-review-subject aria-label="복습 과목" hidden></select>'});
  const {find,problem,solution,key,page,next,select}=frame;
  const group=find('[data-review-subject]'),status=find('.review-paging [role=status]'),print=find('[data-review-pdf]');
  const prefs={signal,english:true,onTab:tab=>{prefs.tab=tab;place.tab(tab)}};
  let mode='both',index=0,printing=false,items=[],currentGroup;
  const selected=()=>marked.filter(m=>mode==='both'||m.mark===mode);
  const filtered=()=>[...panel.querySelectorAll('[data-review-filter]')];
  const active=()=>!signal.aborted&&panel.isConnected&&panel.closest('dialog').open;
  function reviewRange(){
    const scope=selected();
    items=reviewItems(sheet,scope,rows);
    // An omission is still wrong for grading, ordering, filters and bookmarks.
    for(const item of items)if(omissions?.has(item.serial))item.markLabel='미응답';
    const subjects=[...new Set(items.map(v=>v.subject))];
    group.hidden=subjects.length<2;
    group.innerHTML=subjects.map(name=>'<option>'+esc(name)+'</option>').join('');
    currentGroup=undefined;
    const range=items.map(item=>({...rows.get(item.serial),label:item.label}));
    addReviewList(find('.mock-head'),archive,range.map(r=>r.topics||[]),{attempt,rows:range});
  }
  let displayed,paired;
  function draw(direction=0){
    const item=items[index];
    if(!active()||!item)return;
    const row=rows.get(item.serial),wrong=item.mark==='오답';
    const sibling=siblingQuestion(row,items,item.serial);
    // A range change can keep the same lesson, including its pending ink and selected option.
    const keep=!direction&&displayed?.serial===item.serial&&displayed.subject===item.subject&&
      displayed.label===item.label&&displayed.mark===item.mark&&displayed.markLabel===item.markLabel&&
      paired===sibling?.serial;
    if(!keep){displayed=undefined;frame.release()}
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
      select.innerHTML=within.map(v=>'<option value="'+v.serial+'">'+esc(v.label)+' · '+(v.markLabel||v.mark)+'</option>').join('');
    }
    frame.mark(item,index,items.length);
    if(keep){
      const finish=solution.querySelector('.finish-review');
      if(!next.disabled)finish?.remove();
      else if(!finish)finishButton(solution,place,true,leave);
      return;
    }
    const pick=attempt.details?.[item.serial]?.choice;
    const ink=sheet.paperAttempt?{paper:sheet.paperAttempt}:practiceInkSource(sheet,attempt,item.serial);
    const gradedMark=attempt.confirmed?ink?.mark:undefined;
    showRow(problem,solution,row,latest,{...item,gradedMark},sibling,prefs,archive,pick,ink);
    void showConfirmedKey(solution,archive,sheet,attempt,item,row,signal);
    finishButton(solution,place,next.disabled,leave);
    displayed=item;paired=sibling?.serial;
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
  frame.back.onclick=back?guard(back):leave;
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
      const items=await companionEntries(archive,sheet,docs,'문항별 해설',scope,rows);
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
