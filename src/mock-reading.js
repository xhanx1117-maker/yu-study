import {latestGrade,pairSubjects,covers} from './subject-grading.js';
import {readingFrame} from './reading-frame.js';
import {practiceInkSource} from './ink-records.js';
import {showRow} from './reading-page.js';
import {siblingQuestion} from './reading-position.js';
import {esc,modal} from './ui.js';
import {selectedFormat} from './session-format.js';
import {latestPractice} from './practice-versions.js';
import {lifetime,changePage} from './practice-dialog.js';
import {finishButton,reviewPlace} from './review-place.js';
import {readingNavigation,shelfMarks} from './reading-navigation.js';
import {sheetReadings} from './sheet-readings.js';
import {showConfirmedKey} from './worksheet-confirmed-keys.js';

// A shelf selection is a read-only view, not a printed paper or an attempt.
export function readEdition(archive,edition,opener,subjects=[...edition.papers.keys()]){
  const format=selectedFormat(subjects);
  if(!format||!opener.isConnected||subjects.some(s=>!edition.papers.has(s)))return;
  const refs=format.subjects.flatMap(s=>{
    const d=edition.papers.get(s);
    return d.practicePaper.questions.map(({number})=>({doc:d.id,number}));
  });
  const inkSources=[];
  openMockReading(archive,{refs,numbering:format.numbering,title:edition.title,inkSources},{opener,attempt:shelfMarks(archive,refs,inkSources)});
}

export function readSinglePaper(archive,doc,opener,owner,start){
  if(!doc.practicePaper||doc.deleted)return;
  const {numbering}=selectedFormat([doc.subject]);
  const refs=doc.practicePaper.questions.map(({number})=>({doc:doc.id,number}));
  const inkSources=[];
  openMockReading(archive,{refs,numbering,title:doc.title,inkSources},{opener,owner,start,attempt:shelfMarks(archive,refs,inkSources)});
}

// Preserve a live grading draft or print canvas by mounting a sibling in the
// same dialog. The reader's controls never participate in that form's values.
export function openMockReading(archive,sheet,{opener,owner,start,answersOnly=false,resume=false,attempt,onRead}={}){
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
  const selectedAttempt=attempt;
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
  owner.hidden=true;panel.append(view);panel.scrollTop=0;
  const abort=new AbortController(),{signal}=abort;
  const latest=latestPractice(archive.documents),rows=new Map();
  const frame=readingFrame(view,signal,{title,tabsHtml,caption:sheet.title,answersOnly,move,go,rows,
    controls:'<select data-read-filter aria-label="해설 범위"></select>'});
  const {find,back,select,key,heading,problem,solution,page,next,jump,release,tally,keepAnswerVisible,keyGrid,fillButton,legend}=frame;
  const tabs=[...view.querySelectorAll('[data-read-subject]')],round=find('[data-read-round]'),filter=find('[data-read-filter]');
  const prefs={signal,english:true,tab:last?.tab,onTab:tab=>{prefs.tab=tab;place?.tab(tab)}};
  function leave(){
    if(signal.aborted)return;
    abort.abort();view.remove();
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
  back.onclick=()=>{
    if(!answersOnly||frame.overview){leave();return}
    release();problem.replaceChildren();solution.replaceChildren();
    frame.presentation(true);
    key.querySelector('[aria-current]')?.focus({preventScroll:true});
    keepAnswerVisible();
  };
  lifetime(owner,signal).addEventListener('abort',leave,{once:true,signal});
  function paint(){
    if(frame.overview)return;
    const {item,items}=nav.view(),row=rows.get(item.serial);
    release();
    if(row){
      const sibling=siblingQuestion(row,items,item.serial);
      try{
        const current=gradeFor(item.subject);
        const ink=sheet.inkSources?.[item.serial-1]||practiceInkSource(sheet,current,item.serial);
        const pick=current?.details?.[item.serial]?.choice||ink?.mark?.choice;
        const gradedMark=current?.confirmed&&covers(sheet,current,item.serial)?ink?.mark:undefined;
        showRow(problem,solution,row,latest,{...item,gradedMark},sibling,prefs,archive,pick,ink);
        void showConfirmedKey(solution,archive,sheet,selectedAttempt,item,row,signal);
        onRead?.(item.serial);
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
  function refresh(before){
    const state=nav.view(),{list,index,item,items,filter:mode,subject,wrong,flags}=state;
    if(browse&&before?.subject!==subject)place=placeFor(gradeFor(subject));
    if(place){
      const saved=place.write(item.serial,mode==='오답'?'wrong':mode==='△'?'flag':'',mode);
      if(saved&&prefs.tab)place.tab(prefs.tab);
    }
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
      if(sheet.id&&!answersOnly){
        const grade=gradeFor(subject);
        const name=archive.documents.find(d=>d.id===item.ref.doc)?.subject;
        import('./confidence-view.js').then(({readerFocus})=>{
          if(!signal.aborted&&nav.view().subject===subject)
            return readerFocus(view,signal,{archive,sheet,attempt:grade,subject:name});
        }).catch(()=>{});
      }
      keyGrid(state);
      key.scrollTop=0;
      if(before)changePage(key,Math.sign(item.serial-before.item.serial));
    }
    if(switched||mode!==before.filter){
      filter.value=mode;
      select.innerHTML=list.map(v=>'<option value="'+v.serial+'">'+esc(v.label)+(v.mark?' · '+v.mark:'')+'</option>').join('');
    }
    const overview=frame.overview;
    frame.mark(item,index,list.length);
    for(const b of key.children)b.toggleAttribute('data-outside',Boolean(mode&&b.dataset.mark!==mode));
    if(overview)find('[data-read-current]').textContent=[subject,items.length+'문항'].filter(Boolean).join(' · ');
    if(!overview&&item.serial===before?.item.serial&&mode!==before.filter)finish();
    if(!overview&&item.serial!==before?.item.serial){
      paint();
      if(before)changePage(page,Math.sign(item.serial-before.item.serial));
    }
  }
  function go(serial,fromOverview){
    const before=fromOverview?undefined:nav.view();
    nav.select(serial);refresh(before);
  }
  function switchGroup(name){
    const before=nav.view();
    nav.subject(name);refresh(before);
  }
  for(const tab of tabs)tab.onclick=()=>switchGroup(tab.dataset.readSubject);
  if(round)round.onchange=()=>switchGroup(round.value);
  filter.onchange=()=>{const before=nav.view();nav.scope(filter.value);refresh(before)};
  function move(by){
    const {list,index}=nav.view();
    if(list[index+by])go(list[index+by].serial);
  }
  refresh();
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
