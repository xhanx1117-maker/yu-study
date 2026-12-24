import {esc} from './ui.js';
import {icon} from './interface.js';
import {readingContent,optionList,ruleUpdate} from './question-reading.js';
import {lessonPanels,openerLine,rejection} from './lesson-reader.js';

// Saved notes do not have a lesson card. Respect explicit headings without
// interpreting prose as steps or inferring any new evidence from a verdict.
export function noteSections(subject,reading,extra=''){
  const language=['국어','영어','언어논리'].includes(subject);
  const labels={core:language?'핵심 풀이':'핵심 해설',choices:'선지 분석',syntax:'구문·어휘',translation:'전체 해석',
    law:subject==='행정법'?'판례·법령':subject==='행정학'?'관련 개념':'출제 당시',detail:'자세히'};
  const content={core:'',choices:'',syntax:'',translation:'',law:'',detail:''};
  const {views,combined}=reading;
  const hasChoices=views.some(v=>v.options.length);
  for(const [i,v] of views.entries()){
    const title='<h3>'+esc(v.title)+'</h3>';
    const name=views.length>1?title:'';
    const body=v.body.split(/^(빠른 풀이|자세히 보기|헷갈릴 때|전체 해석|구문·어휘|구문|표현|다음에 떠올릴 한 줄)\r?$/mu);
    let core=body[0].trim();
    for(let p=1;p<body.length;p+=2){
      const heading=body[p],text=body[p+1].trim();
      const part=heading==='전체 해석'?'translation':['구문','표현','구문·어휘'].includes(heading)?'syntax':
        heading==='빠른 풀이'?'core':'detail';
      if(!text||part==='core'||(subject!=='영어'&&['syntax','translation'].includes(part))){
        core=[core,heading,text].filter(Boolean).join('\n');
      }else content[part]+=name+'<h4>'+esc(heading)+'</h4><p>'+esc(text)+'</p>';
    }
    content.core+=(i?title:'')+(core?'<p class="reading-reason">'+esc(core)+'</p>':'')+ruleUpdate(v);
    // The order and number of these articles must match row.notes, including
    // those without options. OX bookmarks and verified pages use the index.
    if(hasChoices)content.choices+='<article class="reading-note explanation-note">'+
      (v.options.length?name+optionList(v,combined):'')+'</article>';
    if(v.law.length)content.law+=name+'<div class="reading-law">'+v.law.map(line=>{
      const index=line.indexOf(' · ');
      if(index<0)return '<p>'+esc(line)+'</p>';
      return '<h4>'+esc(line.slice(0,index))+'</h4><p>'+esc(line.slice(index+3))+'</p>';
    }).join('')+'</div>';
    if(v.takeaway){
      const tab=subject==='행정학'?'law':'detail';
      content[tab]+=name+'<div class="lesson-tip"><b>핵심 정리</b>'+esc(v.takeaway)+'</div>';
    }
  }
  content.detail+=extra;
  if(hasChoices)content.core+='<button class="lesson-link" data-lesson-go="choices">선지 비교하기'+icon('chevron',16)+'</button>';
  return {labels,content};
}

export function mountNoteLesson(solution,row,prefs,warning,extra,pick){
  const {doc,notes,answer,parts,text,emptyState}=row;
  const v=readingContent(answer,notes,{parts,text});
  const {labels,content}=noteSections(doc.subject,v,extra);
  const header='<div class="review-answer reading-answer" data-key-grade="'+(v.final?'final':'other')+'">'+
    '<b class="answer-badge">'+esc(v.heading)+(v.answer?' '+v.answer+(v.numbers.length?'번':''):'')+'</b>'+
    (v.views.length?'<div class="reading-concept"><h3>'+esc(v.views[0].title)+'</h3></div>':'')+'</div>'+
    (v.combinations.length?'<p class="reading-final-combination">'+v.combinations.map(esc).join(' / ')+'</p>':'')+
    warning+v.warnings;
  if(!content.core)content.core='<p class="sub">'+esc(v.views.length?'':emptyState)+'</p>';
  if(['국어','영어'].includes(doc.subject)){
    const cue=v.views.length?openerLine(row.topics?.[0],doc.subject):'';
    const options=v.views.flatMap(view=>view.options.filter(o=>o.number===pick));
    if(!warning&&!v.warnings&&options.length===1&&v.numbers.length&&!v.numbers.map(Number).includes(pick)){
      const trap=rejection(pick,options[0].reason,true);
      content.core=content.core.replace('<button class="lesson-link"',()=>trap+'<button class="lesson-link"');
    }
    content.core=cue+content.core;
  }
  const {tabs,area,select:activate}=lessonPanels(solution,labels,content,prefs,'saved',header);
  for(const button of tabs.children)button.onclick=()=>activate(button.dataset.lesson);
  const trap=area.querySelector('[data-reject]');
  if(trap)trap.onclick=()=>{
    activate('choices');
    const li=area.querySelector('.reading-options li[data-option="'+trap.dataset.reject+'"]');
    if(!li)return;
    li.closest('details').open=true;
    const pair=li.querySelector('.pair-toggle,.option-toggle');
    if(pair){pair.focus({preventScroll:true});pair.click()}
    else li.scrollIntoView({block:'nearest'});
  };
  const link=area.querySelector('[data-lesson-go]');
  if(link)link.onclick=()=>{activate('choices');tabs.querySelector('[aria-pressed=true]').focus({preventScroll:true})};
}
