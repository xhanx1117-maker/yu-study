import {guideLinks,bindGuides} from './guide-ui.js';
import {bindReadingTools} from './option-guide-ui.js';
import {bookThemeText,esc} from './ui.js';
import {topicLabel} from './b5-types.js';
import {icon} from './interface.js';
import {bookletLabel} from './exam-identity.js';
import {paperDisplayTitle} from './library-labels.js';
import {practiceQuestion,practicePrompt} from './practice-paper.js';
import {paperKey,versionOf} from './practice-versions.js';
import {markedPrompt} from './lesson-text.js';
import {mountLesson} from './lesson-reader.js';
import {gradedKorean} from './korean-lesson.js';
import {mountNoteLesson} from './note-lesson.js';
import {readingHtml,originalQuestionHtml,paintReadingOriginal} from './question-reading.js';
import {compareChoices,separateChoices,scanChoices} from './choice-compare.js';
import {withScannedOriginal} from './reading-scans.js';
import {showMyChoice} from './review-place.js';

function createdOriginal(doc,number,q,latest){
  const text=q.practice?practicePrompt(q):q.prompt;
  const choices=q.inline?[]:q.choices;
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

function sourceLine(row,item,created,sibling){
  const {doc,number}=row;
  const meta=created?.practice?created.kind:[paperDisplayTitle(doc),bookletLabel(doc.form),row.direct?'':'원문 '+number+'번'].filter(Boolean).join(' · ');
  return '<div class="lesson-source"><div class="mock-source"><h3><b>'+esc(item.label)+'</b></h3>'+
    (meta?'<span>'+(created?.practice?' ':' · ')+esc(meta)+'</span>':'')+'</div>'+
    (item.mark?'<em class="review-mark" data-mark="'+(item.mark==='오답'?'wrong':'flag')+'">'+esc(item.markLabel||item.mark)+'</em>':'')+
    (created?.practice?'<span class="read-round">제'+doc.practicePaper.round+'회</span>':'')+
    (sibling?'<button data-to="'+sibling.serial+'">같은 지문 '+sibling.number+'번'+icon('chevron',15)+'</button>':'')+'</div>';
}

function sourceText(row){
  const {parts,notes,text,number}=row;
  if(parts?.some(Boolean))return originalQuestionHtml(parts,notes,row.direct&&row.visual?number:null,row);
  const parsed=text&&separateChoices(text,notes);
  if(parsed)return originalQuestionHtml(['',parsed.body,'',...parsed.choices],notes,null,row);
  const saved=notes.find(n=>n.originalChoices?.some(Boolean))?.originalChoices;
  if(saved)return originalQuestionHtml(['',text||'','',...saved],notes,null,row);
  return text?'<p class="source-plain">'+esc(text)+'</p>':'';
}

const missingOriginal='이 문항의 원문을 찾지 못했어요. 문제지에서 확인해 주세요.';

// Render only the original for an ungraded practice run. The same verified
// prompt, numbered options and original scans are used by showRow below.
export async function practiceOriginal(problem,row,signal,fallback){
  let original=sourceText(row);
  const photo=row.notes.some(n=>n.personalExplanation&&n.sourceFileHash&&n.originalRegions?.length);
  const printed=!!(row.parts?.slice(0,3).some(Boolean)||row.text?.trim());
  const needsOriginal=row.visual||!printed||!original.includes('<li value=');
  if(needsOriginal&&!row.crop&&!photo&&row.doc.hash){
    problem.textContent='원문을 불러오는 중…';
    try{
      const {findOriginal,originalChoices}=await import('./reading-origin.js');
      const record=await findOriginal(row,signal);
      if(!problem.isConnected||signal.aborted)return;
      if(record){
        row={...row,crop:{doc:row.doc,question:{number:row.number,regions:record.regions}}};
        const parsed=!row.parts?.some(Boolean)&&originalChoices(row,record);
        if(parsed)original=originalQuestionHtml(['',parsed.body,'',...parsed.choices],row.notes,null,row);
      }
    }catch{signal.throwIfAborted()}
  }
  if(!problem.isConnected||signal.aborted)return;
  problem.innerHTML=original;
  const choices=problem.querySelectorAll('.question-read li');
  for(const li of choices){
    const button=document.createElement('button');
    button.type='button';button.dataset.pick=li.value;
    button.setAttribute('aria-label',li.value+'번 '+li.textContent);
    button.append(...li.childNodes);
    li.append(button);
  }
  if(row.crop||photo)showOriginal(problem,row,original,photo,signal,!!(row.visual||!choices.length||!problem.querySelector('.source-block')||!printed));
  else if(needsOriginal)fallback();
  return choices.length;
}

// Preserve the same buttons (including any active highlight, grade and
// keyboard focus) if the missing local PDF finishes loading after a tap.
async function recoverOriginal(problem,row,signal){
  const status=document.createElement('p');
  status.className='sub';status.setAttribute('role','status');
  status.textContent='문제지에서 원문을 찾고 있어요.';
  problem.append(status);
  try{
    const {findOriginal,originalChoices}=await import('./reading-origin.js');
    if(signal.aborted||!status.isConnected)return;
    const record=await findOriginal(row,signal);
    if(!record||signal.aborted||!status.isConnected)return;
    const group=problem.querySelector('.scan-choices');
    const buttons=group?.querySelectorAll('button[data-pair]');
    const parsed=buttons&&originalChoices(row,record);
    const paired=parsed&&buttons.length===parsed.choices.length;
    if(paired){
      group.className='review-original';
      const intro=document.createElement('p');intro.textContent=parsed.body;
      group.querySelector('small').replaceWith(intro);
      buttons.forEach((button,i)=>{
        button.className='review-choice';
        button.innerHTML='<b>'+('①②③④⑤'[i])+'</b><span>'+esc(parsed.choices[i])+'</span>';
        button.dispatchEvent(new Event('choice-ready'));
      });
    }
    const crop={doc:row.doc,question:{number:row.number,regions:record.regions}};
    showOriginal(problem,{...row,crop},paired,false,signal,!paired);
    if(group&&!paired)problem.append(group);
    status.remove();
  }catch{
    // A missing file or PDF renderer must leave the answer and notes usable.
  }finally{
    if(status.isConnected&&!signal.aborted){
      status.textContent=missingOriginal;
      if(row.direct){
        const open=document.createElement('button');
        open.dataset.originalNumber=row.number;open.textContent='원본 문제지 열기';
        status.after(open);
      }
    }
  }
}

// Only paint the current question. Keep a selectable transcription in place
// when the PDF loads, so the two sides never lose their option pairing.
function showOriginal(problem,row,original,photo,signal,open=!original||!row.parts?.some(Boolean)||row.visual||photo){
  const graphic=photo?'<div class="crops" data-reading-original>원문을 불러오는 중…</div>':
    row.crop?'<div class="crops" data-paper-crop>원문을 불러오는 중…</div>':'';
  if(!graphic){
    if(!original)problem.insertAdjacentHTML('beforeend','<p>'+missingOriginal+'</p>');
    return;
  }
  const details=document.createElement('details');
  details.className='source-picture reading-original';
  details.innerHTML='<summary>'+(photo?'원본 지문·그림':'인쇄한 원문 보기')+'</summary>'+graphic;
  problem.append(details);
  const paint=async()=>{
    if(!details.isConnected||!details.open)return;
    details.ontoggle=null;
    if(photo)return paintReadingOriginal(details,row.notes);
    const box=details.querySelector('[data-paper-crop]');
    try{
      const [{renderRegions},{originalPaint}]=await Promise.all([import('./notebook-detail.js'),import('./reading-origin.js')]);
      if(!box.isConnected||signal?.aborted)return;
      const source=signal&&await originalPaint(row.crop.doc.hash,signal);
      if(!box.isConnected||source?.signal.aborted)return;
      await renderRegions(box,row.crop,1550,true,source);
      if(box.isConnected&&!signal?.aborted)problem.dispatchEvent(new Event('original-ready'));
    }catch{if(box.isConnected)box.textContent='원본을 표시할 수 없어요. 문제지에서 확인해 주세요.'}
  };
  details.ontoggle=paint;
  if(open){details.open=true;void paint()}
}

import {showScopeButton} from './question-scope-ui.js';
export function showRow(problem,solution,row,latest,item,sibling,prefs,archive,pick,ink){
  row=withScannedOriginal(row);
  const {doc,number,parts,notes,text,warning,topics=[]}=row;
  const created=!doc.deleted&&practiceQuestion(doc,number);
  const practice=created?.practice;
  const original=created?createdOriginal(doc,number,created,latest):sourceText(row);
  const links=guideLinks(topics);
  const labels=row.labels||(!links?topics.map(t=>bookThemeText(t,topicLabel(t))):[]);
  const guide=links||labels.length?'<div class="read-guide">'+links+
    (labels.length?'<span class="section-meta">'+labels.join(' · ')+'</span>':'')+'</div>':'';
  problem.innerHTML=sourceLine(row,item,created,sibling)+guide+original;
  if(!created)showScopeButton(problem,row,archive);
  if(!created){
    const photo=notes.some(n=>n.personalExplanation&&n.sourceFileHash&&n.originalRegions?.length);
    if(!original&&!photo&&!row.crop&&doc.hash&&prefs.signal)void recoverOriginal(problem,row,prefs.signal);
    else showOriginal(problem,row,original,photo,prefs.signal);
    if(!problem.querySelector('.question-read li'))scanChoices(problem,notes);
  }
  const warningHtml=[warning,row.keyHint].filter(Boolean).map(line=>'<p class="reading-warning">'+esc(line)+'</p>').join('');
  const onStep=bindGuides(problem,archive,topics);
  const wrong=item.mark==='오답',miss=wrong&&Number.isInteger(pick)?pick:undefined;
  const reference=row.reference?'<p class="sub">'+esc(row.reference)+'</p>':'';
  if(practice){
    const own=notes.filter(n=>n.id!=='practice-note-'+doc.id+'#'+number);
    const extra=(own.length?'<h4>함께 보관한 해설</h4>'+
      readingHtml(row.answer,own,row.emptyState,{parts,text,original:false}):'')+reference;
    mountLesson(problem,solution,created,doc.practiceLessons?.cards[number-1],prefs,warningHtml,extra,onStep,
      {topic:topics[0],subject:doc.subject,pick:miss,reviewed:gradedKorean(row,item.gradedMark,archive,ink?.paper)});
  }else{
    const info=created?[...created.sources,created.asOf&&'기준일 '+created.asOf].filter(Boolean):[];
    const sources=info.length?'<h4>자료와 기준일</h4>'+info.map(line=>'<p>'+esc(line)+'</p>').join(''):'';
    mountNoteLesson(solution,row,prefs,warningHtml,reference+sources,miss);
  }
  if(item.mark)showMyChoice(solution,pick,wrong);
  compareChoices(problem,solution,row,pick,wrong?'wrong':item.mark?'flag':'');
  if(ink&&(ink.paper||ink.topic)&&prefs.signal&&!doc.deleted&&doc.hash){
    const anchor=problem.querySelector('.read-guide')||problem.querySelector('.lesson-source');
    void import('./ink-review.js').then(({reviewInk})=>reviewInk(anchor,row,prefs,archive,ink)).catch(()=>{});
  }
  return bindReadingTools(solution,archive,row);
}
