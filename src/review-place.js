import {projectId} from './project-context.js';
import {readingPosition} from './session-format.js';
import {uncertainNumbers} from './paper-grading.js';

// Short-lived positions for switching readers, and just one local bookmark
// for Home. A bookmark has no text, answers, PDF data or personal grading.
const places=new Map();
export const reviewStorage='yu-study:review:v1:'+projectId;
const tabs=['core','choices','syntax','translation','law','detail'];
const recordKey=(sheet,a,scope)=>JSON.stringify([scope,sheet.id||'',sheet.id?'':sheet.refs[0]?.doc,a.id,a.revision||'']);
export function bookmark(){
  try{
    const v=JSON.parse(localStorage.getItem(reviewStorage));
    if(v&&typeof v.key==='string'&&typeof v.revision==='string'&&v.revision&&
      ['review','filter'].includes(v.scope)&&Number.isInteger(v.serial)&&v.serial>0&&tabs.includes(v.tab))return v;
  }catch{}
}
export function finishReview(saved){
  if(!saved)return;
  // An older view must not clear another window's newer location.
  const here=value=>value?.key===saved.key&&value.serial===saved.serial&&value.mode===saved.mode&&value.tab===saved.tab;
  if(here(places.get(saved.key)))places.delete(saved.key);
  try{if(here(bookmark()))localStorage.removeItem(reviewStorage)}catch{}
}

export function forgetPaperReview(id){
  const matches=v=>v&&!v.sheet&&v.attempt===id;
  for(const [key,value] of places)if(matches(value))places.delete(key);
  const saved=bookmark();if(matches(saved))finishReview(saved);
}

function valid(saved,sheet,attempt,scope,key){
  if(!key||saved?.key!==key||saved.scope!==scope)return;
  const ref=sheet.refs[saved.serial-1];
  if(!ref||ref.doc!==saved.doc||ref.number!==saved.number)return;
  const includes=values=>new Set(values).has(saved.serial);
  const mark=includes(attempt.wrong)?'wrong':includes(attempt.uncertain)?'flag':'';
  if(!mark||saved.mark!==mark)return;
  if(scope==='review'?saved.mode!=='both'&&saved.mode!==mark:saved.mode!==(mark==='wrong'?'오답':'△'))return;
  return saved;
}

export function reviewPlace(sheet,attempt,scope='review'){
  const id=sheet.id||sheet.refs[0]?.doc;
  const key=attempt?.id&&id?recordKey(sheet,attempt,scope):null;
  const keep=key&&attempt.confirmed&&attempt.revision&&(sheet.id||sheet.reviewHeadings);
  let saved;
  function save(value){
    saved=value;
    places.delete(key);
    places.set(key,value);
    if(places.size>32)places.delete(places.keys().next().value);
    if(keep)try{localStorage.setItem(reviewStorage,JSON.stringify(value))}catch{}
  }
  return {
    read(resume=false){
      if(!key)return;
      // A normal answer-key opening respects the current full-paper view.
      // Only the explicit Home shortcut restores a persisted single filter.
      const prior=(keep&&(resume||scope==='review')&&bookmark())||null;
      saved=valid(prior?.key===key?prior:places.get(key),sheet,attempt,scope,key);
      return saved;
    },
    write(serial,mark,mode){
      if(!key)return;
      const ref=sheet.refs[serial-1];
      if(!ref||!mark){
        // Looking at an unfiltered key or another subject is not completion.
        saved=undefined;places.delete(key);
        return;
      }
      const tab=saved?.serial===serial?saved.tab:'core';
      save({key,scope,sheet:sheet.id,attempt:attempt.id,revision:attempt.revision,serial,mode,mark,doc:ref.doc,number:ref.number,tab});
      return tab;
    },
    tab(tab){if(saved&&saved.tab!==tab&&tabs.includes(tab))save({...saved,tab})},
    finish(){finishReview(saved);saved=undefined},
    get resumable(){return Boolean(keep&&saved)}
  };
}

export function paperReview(doc,a){
  const refs=Array.from({length:doc.count},(_,i)=>({doc:doc.id,number:i+1}));
  return {
    sheet:{title:doc.title,refs,paperAttempt:a.id,reviewHeadings:refs.map(r=>doc.subject+' '+r.number+'번')},
    attempt:{id:a.id,...a.grading,uncertain:[...uncertainNumbers(a)]}
  };
}

// Always resolve against *today's* visible documents and the exact revision.
// Never guess a replacement by title, subject, or a re-used print number.
export function resumeReview(s,docs,saved=bookmark()){
  if(!saved)return;
  const {scope,serial}=saved;
  let sheet,attempt;
  if(saved.sheet){
    sheet=s.worksheets?.find(w=>w.id===saved.sheet);
    attempt=sheet?.attempts?.find(a=>a.id===saved.attempt);
  }else if(scope==='review'){
    const doc=docs.find(d=>d.id===saved.doc);
    const source=s.sessions?.find(a=>a.id===saved.attempt&&a.doc===doc?.id&&a.kind!=='worksheet');
    if(!doc||!source?.grading?.confirmed||source.grading.total!==doc.count)return;
    ({sheet,attempt}=paperReview(doc,source));
  }
  if(!attempt?.confirmed||!attempt.revision||attempt.revision!==saved.revision||
    !valid(saved,sheet,attempt,scope,recordKey(sheet,attempt,scope)))return;
  const visible=new Set(docs.map(d=>d.id));
  if(sheet.refs.some(ref=>!visible.has(ref.doc)))return;
  const target=readingPosition(sheet,serial);
  const label=sheet.reviewHeadings?.[serial-1]||target.label;
  const wrong=new Set(attempt.wrong),flags=new Set(attempt.uncertain);
  const range=sheet.refs.map((_,i)=>i+1).filter(n=>{
    if(scope==='filter'&&readingPosition(sheet,n).subject!==target.subject)return false;
    const mark=wrong.has(n)?'wrong':flags.has(n)?'flag':'';
    return mark&&(saved.mode==='both'||mark===saved.mark);
  });
  return {sheet,attempt,label,saved,scope,index:range.indexOf(serial)+1,count:range.length};
}

export function finishButton(solution,place,last,leave){
  if(!place?.resumable||!last)return;
  const button=document.createElement('button');
  button.type='button';button.className='finish-review';
  button.textContent='복습 마침';
  button.onclick=()=>{place.finish();leave()};
  solution.append(button);
}

export function showMyChoice(solution,choice,wrong){
  if(!Number.isInteger(choice)||choice<1||choice>10)return;
  const answer=solution.querySelector('.lesson-content .review-answer>b, .reading-answer .correct-number:last-of-type');
  if(!answer)return;
  const badge=document.createElement('span');
  badge.className='review-pick';
  badge.dataset.result=wrong?'wrong':'flag';
  badge.textContent='내 답 '+choice+'번';
  answer.after(badge);
}
