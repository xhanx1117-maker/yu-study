import {esc,guard} from './ui.js';
import {icon} from './interface.js';
import {paperDrafts} from './grade-drafts.js';

const digits='①②③④⑤';
const choice=n=>Number.isInteger(n)&&n>0&&n<=digits.length?digits[n-1]:'';
const outcome=row=>row.outcome==='lost'?'바꿔 틀림':row.outcome==='gained'?'바꿔 맞힘':'';
const valid=row=>Number.isInteger(row?.serial)&&row.serial>0&&typeof row.label==='string'&&row.label&&outcome(row)&&
  choice(row.first)&&choice(row.final)&&row.first!==row.final;
const direction=row=>choice(row.first)+' → '+choice(row.final);

// A jump uses the printed serial, never a panel index or the source number.
function matches({doc,sheet,subject,attempt},row){
  if(!valid(row))return false;
  const result=doc?attempt.grading:attempt;
  if(!result.confirmed||result.wrong.includes(row.serial)!==(row.outcome==='lost'))return false;
  if(doc)return row.doc===doc.id&&row.sourceNumber===row.serial&&row.serial<=doc.count;
  const ref=sheet.refs[row.serial-1];
  return ref&&ref.doc===row.doc&&ref.number===row.sourceNumber&&(!subject||row.subject===subject);
}

function render(rows,open){
  const box=document.createElement('div');
  box.className='answer-changes';
  box.setAttribute('role','group');
  box.setAttribute('aria-label','답 변경');
  box.innerHTML='<div class="answer-changes-title"><b>답 변경</b><span>처음 → 최종</span><span>해설</span></div>';
  const list=document.createElement('div');
  for(const row of rows){
    const b=document.createElement('button');
    b.type='button';
    b.dataset.changeOutcome=row.outcome;
    b.setAttribute('aria-label',row.label+' 처음 '+row.first+'번에서 최종 '+row.final+'번으로 '+outcome(row)+' · 해설 열기');
    b.innerHTML='<span>'+esc(row.label)+'</span><strong>'+direction(row)+'</strong>'+
      '<span>'+outcome(row)+'</span>'+icon('chevron',14);
    b.onclick=guard(()=>{if(b.isConnected)return open(row.serial,b)});
    list.append(b);
  }
  box.append(list);
  return box;
}

// The native reader supplies one verified change for the currently graded
// local number. A source question can appear in several different attempts.
export function showPadChange(solution,n,{answerChange:change,row,mark,manual,archive},scope){
  if(!scope||!valid(change)||manual||change.local!==n||change.doc!==row.doc.id||change.sourceNumber!==row.number||
      !mark.keys?.length||change.final!==mark.choice||!!mark.wrong!==(change.outcome==='lost'))return;
  // A locked original can still be opened while its paper grade is being edited.
  const attempt=archive.sessions.find(a=>a.id===scope&&a.doc===row.doc.id);
  if(attempt&&paperDrafts.read(row.doc,attempt))return;
  const line=document.createElement('div');
  line.className='answer-change-note';
  line.dataset.changeOutcome=change.outcome;
  line.innerHTML='<span>'+esc(change.label)+' 답 변경</span><strong>'+direction(change)+'</strong>'+
    '<span>'+outcome(change)+'</span>';
  solution.prepend(line);
}

// Keep a pending lookup local to one result. No placeholder, including while
// editing, after a round switch, or if the optional evidence cannot be read.
export function answerChanges(anchor,source,open,refresh){
  let visible=false,loaded=false,box,confidence;
  function attach(){
    if(!visible||!anchor.isConnected)return;
    if(confidence&&!confidence.isConnected)anchor.after(confidence);
    if(box&&!box.isConnected)anchor.after(box);
  }
  async function load(){
    let rows,record;
    try{
      const {loadReviewRecord,answerReview}=await import('./answer-review.js');
      if(!visible||!anchor.isConnected){loaded=false;return}
      record=await loadReviewRecord(source);
      ({rows}=answerReview({...source,record}));
    }catch{return}
    if(!anchor.isConnected)return;
    if(rows?.length&&rows.every(row=>matches(source,row)))box=render(rows,open);
    attach();
    if(!record)return;
    try{
      const {confidenceView}=await import('./confidence-view.js');
      confidence=confidenceView({...source,record},open,refresh);
      if(box&&confidence&&visible&&box.isConnected)box.after(confidence);
      else attach();
    }catch{} // Optional review must never block the regular grading panel.
  }
  return show=>{
    visible=show;
    if(!show){box?.remove();confidence?.remove();return}
    attach();
    if(!loaded){loaded=true;void load()}
  };
}
