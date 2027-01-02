import {reflect} from './answer-reflection.js';
import {confidenceRows} from './answer-review.js';
import {guard,notice} from './ui.js';
import {state,change} from './db.js';
import {paperBoard} from './ipad-host.js';
import {analysisArchive} from './analysis-policy.js';

function verified(input,archive){
  if(!archive)return [];
  const current=analysisArchive(archive);
  return confidenceRows({...input,archive:current});
}

// A post-exam flag is a reason to practise. It is never fed back into
// either the submitted choices or the historical pre-answer doubt rate.
export function focusOrder(rows,archive,subject,history=new Map()){
  const sure=new Set((archive.answerReflections||[]).filter(r=>r.sure).map(r=>r.id));
  const priority=r=>r.wrong?(history.get(r.id)==='repeat'?-1:sure.has(r.id)?0:r.doubt?2:1):3;
  return rows.filter(r=>r.subject===subject&&(r.wrong||r.doubt)&&history.get(r.id)!=='recovered')
    .sort((a,b)=>priority(a)-priority(b)||a.serial-b.serial);
}
export function focusRefs(ordered,items){
  const byId=new Map(items.map(item=>[item.doc.id+'#'+item.number,item]));
  return ordered.filter(row=>{
    const current=byId.get(row.doc+'#'+row.number);
    return current&&current.answers.length===row.keys.length&&row.keys.every(k=>current.answers.includes(k));
  }).slice(0,8).map(({doc,number})=>({doc,number}));
}

async function readHistory(input,active){
  if(!input.record?.practiceTrace)return new Map();
  try{
    const [{practiceHistory},{loadReviewRecord}]=await Promise.all([import('./practice-history.js'),import('./answer-review.js')]);
    return await practiceHistory(input,loadReviewRecord,active);
  }catch{return new Map()}
}

export function dueExtras(schedule,primary,subject){
  const extras=[],used=new Set();
  if(!schedule||!primary.length||primary.length>=8)return extras;
  const identities=({doc,number})=>{
    const d=schedule.docs.get(doc);
    if(!d)return [doc+'#'+number];
    const body=schedule.bodyOf(d,number),passage=schedule.passageOf(d,number);
    return [doc+'#'+number,'key:'+schedule.keyFor(d,number),body&&'body:'+body,passage&&'passage:'+passage].filter(Boolean);
  };
  for(const r of primary)for(const id of identities(r))used.add(id);
  for(const {latest:r,last,overdue} of schedule.due){
    if(!(last<schedule.today&&overdue>=0)||r.kind!=='grade'||!r.session||
       schedule.docs.get(r.doc)?.subject!==subject||!(r.correct===false||r.uncertain||r.sample?.doubt))continue;
    const ids=identities(r);
    if(ids.some(id=>used.has(id)))continue;
    for(const id of ids)used.add(id);
    extras.push({doc:r.doc,number:r.number});
    if(extras.length>=Math.min(3,primary.length,8-primary.length))break;
  }
  return extras;
}

const refKey=r=>r.doc+'#'+r.number;
export function openFocus(rows,title,primary,source){
  const ids=new Set(primary.map(refKey));
  return rows.find(({sheet,attempt})=>{
    if(attempt.confirmed||!attempt.board||sheet.title!==title||sheet.attempts.at(-1)?.id!==attempt.id)return false;
    const saved=new Set(sheet.refs.map(refKey));
    if(saved.size!==sheet.refs.length||saved.size>8||saved.size<ids.size)return false;
    return (ids.size===saved.size||sheet.parentPaper===source&&!!source)&&primary.every(r=>saved.has(refKey(r)));
  });
}

async function practise(button,input,subject,refresh){
  const [{readDrills},{openQuestionGroup,recentPapers,launchSheet},archive]=await Promise.all([
    import('./drill-preflight.js'),import('./workbook-ui.js'),state()]);
  if(!button.isConnected)return;
  const history=await readHistory({...input,archive},()=>button.isConnected);
  if(!button.isConnected)return;
  const ordered=focusOrder(verified(input,archive),archive,subject,history);
  if(!ordered.length)return notice('다시 확인할 문항이 없어요. 회차와 최근 기록을 확인해 주세요.');
  const refs=ordered.map(({doc,number})=>({doc,number}));
  const [{items}]=await readDrills(archive,[refs],{origin:'next',card:true});
  const next=focusRefs(ordered,items);
  if(!button.isConnected)return;
  if(!next.length)return notice('이 회차에 추천 범위와 정답을 확인한 연습 문항이 없어요.');
  const title=subject+' · 오늘 집중훈련';
  const source=input.attempt.id;
  const existing=openFocus(recentPapers(archive,subject,'diagnosis'),title,next,source);
  if(existing)return launchSheet(button,{id:existing.sheet.id,attemptId:existing.attempt.id,leave:async()=>refresh?.()});
  let refsToOpen=next;
  if(next.length<8){
    try{
      const {focusCalendar}=await import('./next-paper-ui.js');
      const extras=dueExtras(await focusCalendar(archive,subject,button),next,subject);
      if(button.isConnected&&extras.length){
        const [{items:combined}]=await readDrills(archive,[[...next,...extras]],{origin:'next',card:true});
        const available=new Set(combined.map(r=>r.doc.id+'#'+r.number));
        if(next.every(r=>available.has(refKey(r))))refsToOpen=next.concat(extras.filter(r=>available.has(refKey(r))));
      }
    }catch{/* An unavailable calendar must never prevent verified practice. */}
  }
  if(button.isConnected)return openQuestionGroup(button,refsToOpen,title,refresh,'diagnosis',source);
}

// The reader can switch subjects without unmounting. An earlier page-zero
// lookup must not attach the previous subject's action to the current view.
const readerVisits=new WeakMap();
export async function readerFocus(view,signal,input){
  const visit={};
  readerVisits.set(view,visit);
  view.querySelector('[data-reader-focus]')?.remove();
  if(!paperBoard||signal.aborted||!input?.attempt)return;
  const {loadReviewRecord}=await import('./answer-review.js');
  const record=await loadReviewRecord(input);
  if(!record||signal.aborted||!view.isConnected||readerVisits.get(view)!==visit)return;
  const source={...input,record};
  const rows=verified(source,input.archive).filter(r=>r.wrong||r.doubt);
  const names=new Set(rows.map(r=>r.subject));
  if(names.size!==1)return;
  const subject=rows[0].subject,button=document.createElement('button');
  button.type='button';button.dataset.readerFocus='';
  button.textContent='집중훈련';
  button.setAttribute('aria-label',subject+' 오늘 집중훈련');
  button.onclick=guard(async()=>{
    if(button.hasAttribute('aria-busy')||signal.aborted||readerVisits.get(view)!==visit)return;
    button.setAttribute('aria-busy','true');
    try{await practise(button,source,subject)}finally{button.removeAttribute('aria-busy')}
  });
  view.querySelector('.mock-head [data-note-size]')?.before(button);
}

export function confidenceView(input,open,refresh){
  const rows=verified(input,input.archive);
  const relevant=rows.filter(r=>r.wrong||r.doubt);
  if(!relevant.length)return;
  const line=document.createElement('details');
  line.className='confidence-review';
  const summary=document.createElement('summary');
  const flagged=relevant.filter(r=>r.doubt).length;
  const unmarked=relevant.filter(r=>r.wrong&&!r.doubt).length;
  summary.textContent='실전 판단 · '+[flagged&&'△ '+flagged,unmarked&&'표시 없는 오답 '+unmarked].filter(Boolean).join(' · ');
  line.append(summary);
  const hint=document.createElement('p');
  hint.textContent='실전 답과 표시를 확인한 문항만 보여요. 확신하고 틀렸다면 직접 표시하세요. 점수는 그대로예요.';
  line.append(hint);
  const list=document.createElement('div');
  list.className='judgment-list';
  const reflections=new Map((input.archive.answerReflections||[]).map(r=>[r.id,r]));
  const labels=new Map();
  for(const r of relevant){
    const slot=document.createElement('div'),jump=document.createElement('button');
    const kind=r.doubt?r.wrong?'△ 오답':'△ 정답':'표시 없는 오답';
    const compare=typeof r.retryCorrect==='boolean'?' → 재풀이 '+(r.retryCorrect?'정답':'오답'):'';
    jump.type='button';jump.textContent=r.label+' · '+kind+compare+'  ›';
    jump.setAttribute('aria-label',r.label+' '+kind+compare+' 해설 열기');
    labels.set(r.id,jump);
    jump.onclick=guard(()=>{if(jump.isConnected)return open(r.serial,jump)});
    slot.append(jump);
    if(r.wrong&&!r.doubt){
      const flag=document.createElement('button');
      flag.type='button';flag.className='reflect-sure';
      const update=()=>{
        const on=!!reflections.get(r.id)?.sure;
        flag.textContent=on?'✓ 확신했음':'확신했음';
        flag.setAttribute('aria-pressed',String(on));
        flag.setAttribute('aria-label',r.label+' 확신했음');
      };
      update();
      flag.onclick=guard(async()=>{
        if(flag.disabled||!flag.isConnected)return;
        flag.disabled=true;
        try{
          let saved;
          await change(s=>{
            if(!verified(input,s).some(row=>row.id===r.id&&row.wrong&&!row.doubt))throw Error('회차를 다시 열어 주세요.');
            saved=reflect(s,r.id,reflections.get(r.id)?.revision);
          });
          reflections.set(r.id,saved);
          input.archive.answerReflections=[...(input.archive.answerReflections||[]).filter(x=>x.id!==r.id),saved];
          update();
        }finally{flag.disabled=false}
      });
      slot.append(flag);
    }
    list.append(slot);
  }
  line.append(list);
  const launches=new Map();
  let run=0;
  line.addEventListener('toggle',async()=>{
    const token=++run;
    const active=()=>line.isConnected&&line.open&&token===run;
    if(!active()||!input.record?.practiceTrace)return;
    const history=await readHistory(input,active);
    if(!active())return;
    for(const [id,jump] of labels){
      const outcome=history.get(id);
      jump.querySelector('small')?.remove();
      if(!outcome)continue;
      const tag=document.createElement('small');
      tag.textContent=outcome==='repeat'?'다른 날에도 오답':'다른 날 같은 문제 정답';
      jump.append(tag);
      jump.setAttribute('aria-label',jump.textContent+' 해설 열기');
    }
    for(const [name,b] of launches)b.hidden=!focusOrder(relevant,input.archive,name,history).length;
  });
  if(paperBoard){
    hint.textContent+=' 집중훈련에는 복습할 때가 된 같은 과목 문항이 최대 3개 더 들어가요.';
    const subjects=[...new Set(relevant.map(r=>r.subject))];
    let opening=false;
    for(const subject of subjects){
      const b=document.createElement('button');
      launches.set(subject,b);
      b.type='button';b.className='launch-focus';
      b.textContent=(subjects.length>1?subject+' · ':'')+'오늘 집중훈련';
      b.onclick=guard(async()=>{
        if(opening)return;
        opening=true;
        try{await practise(b,input,subject,refresh)}finally{opening=false}
      });
      line.append(b);
    }
  }
  return line;
}
