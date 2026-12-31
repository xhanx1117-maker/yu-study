import {studyDay,validDay} from './study-events.js';
import {versioned} from './replica.js';

export const recallKey='recall:v1';
export const subjects=['행정법','행정학'];
export const ratingNames=['','다시','어려움','알맞음','쉬움'];
export const modes={today:'오늘의 복습',due:'예정된 복습',all:'전체 학습',missed:'오답 학습',random:'무작위 학습',preview:'미리 풀기'};
export const defaults={limits:{행정법:10,행정학:10},retention:90};
export const newDeck=()=>({schema:1,cards:[],revision:'',run:null});
export const live=c=>!!c&&!c.removed&&!c.hold;
export const samePaper=r=>r&&JSON.stringify([r.hash,r.number]);
export const uncertainPick='△';
export const again=c=>c?.log?.reduce((n,a)=>n+Number(a[1]===1),0)||0;
const isMiss=a=>a?.[1]===1&&a[2]!==uncertainPick;
export const misses=c=>c?.log?.reduce((n,a)=>n+Number(isMiss(a)),0)||0;
export const latestMiss=c=>isMiss(c?.log?.at(-1));

// A recovered card retains its full FSRS history. Require confident recall
// on three distinct study days after the last miss, not one-minute retries.
export function recovered(c){
  let lastDay='',days=0;
  for(let i=(c?.log?.length||0)-1;i>=0;i--){
    const a=c.log[i];
    if(isMiss(a))return false;
    if(a[1]<3||c.kind==='ox'&&a[2]!==c.verdict){days=0;lastDay='';continue}
    const day=studyDay(a[0]);
    if(day!==lastDay&&++days===3)return true;
    lastDay=day;
  }
  return false;
}
export const freshRevision=previous=>({revision:crypto.randomUUID(),
  parents:previous?.revision?[...(previous.parents||[]),previous.revision]:[]});
export const cardTypes={ox:'기출 선지 OX',short:'단답형',cloze:'빈칸형'};
export const normalize=v=>v.normalize('NFC').trim().replace(/\s+/gu,' ');

export function parseDraft(input){
  const {subject,kind}=input,front=input.front?.trim(),extra=input.extra?.trim()||'';
  let answer=input.answer?.trim();
  if(!subjects.includes(subject)||!['short','cloze'].includes(kind)||!front||front.length>750||extra.length>1200)
    throw Error('과목과 질문을 확인해 주세요.');
  const blanks=[...front.matchAll(/\[\[([^\[\]\n]+)\]\]/gu)];
  if(kind==='cloze'){
    const rest=front.replace(/\[\[([^\[\]\n]+)\]\]/gu,'');
    if(!rest.trim()||!blanks.length||blanks.length>5||blanks.some(m=>!m[1].trim())||/\[\[|\]\]/u.test(rest))
      throw Error('문장 안에서 가릴 말을 [[ ]]로 묶어 주세요. 빈칸은 다섯 개까지 만들 수 있어요.');
    answer=blanks.map(m=>m[1].trim()).join(' · ');
  }
  if(!answer||answer.length>750)throw Error('정답을 입력해 주세요.');
  if(input.topic&&!validTopic(subject,input.topic))throw Error('선택한 과목의 테마를 확인해 주세요.');
  return {subject,kind,front,answer,extra,topic:input.topic||''};
}
export function validTopic(subject,id){
  if(typeof id!=='string')return false;
  const law=subject===subjects[0];
  const number=Number(id?.split('-')[1]);
  return subjects.includes(subject)&&Number.isInteger(number)&&number>=1&&number<=(law?81:171)&&
    id===(law?'AL-':'PA-')+String(number).padStart(law?2:3,'0');
}

const natural=(n,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const stamp=n=>natural(n,253402268399999)&&n>0;
const token=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);
const version=v=>token(v.revision)&&Array.isArray(v.parents)&&v.parents.every(token)&&!v.parents.includes(v.revision);
const fail=()=>{throw Error('암기 카드나 복습 기록이 손상되어 불러올 수 없어요.')};
function validateSchedule(c){
  const {schedule:s,log}=c;
  if(!Array.isArray(log)||log.some((entry,i)=>!Array.isArray(entry)||!stamp(entry[0])||
    i&&entry[0]<log[i-1][0]||![1,2,3,4].includes(entry[1])||entry.length>3||
    entry.length===3&&(c.kind!=='ox'||!['O','X',uncertainPick].includes(entry[2])||
      entry[2]!==c.verdict&&entry[1]!==1)))fail();
  if(!log.length){if(s!=null)fail();return}
  if(!s||!stamp(s.due)||s.last_review!==log.at(-1)[0]||s.due<s.last_review||!natural(s.scheduled_days,36500)||
    !natural(s.elapsed_days)||s.reps!==log.length||!natural(s.lapses,s.reps)||!natural(s.learning_steps)||
    ![1,2,3].includes(s.state)||!Number.isFinite(s.stability)||s.stability<=0||
    !Number.isFinite(s.difficulty)||s.difficulty<1||s.difficulty>10)fail();
}
export function validateDeck(deck){
  if(deck===undefined)return;
  if(!deck||deck.schema!==1||!Array.isArray(deck.cards)||deck.cards.length>50000||!token(deck.revision))fail();
  const settings=deck.settings,seen=new Map();
  if(settings&&(!version(settings)||!natural(settings.retention,97)||settings.retention<80||
    subjects.some(s=>!natural(settings.limits?.[s],100))))fail();
  for(const c of deck.cards){
    if(!c||!token(c.id)||seen.has(c.id)||!version(c)||!subjects.includes(c.subject)||!Object.hasOwn(cardTypes,c.kind)||
      !stamp(c.created)||!natural(c.priority,9)||c.hold&&!['pause','report'].includes(c.hold)||
      c.report!=null&&(typeof c.report!=='string'||c.report.length>500)||c.removed!=null&&typeof c.removed!=='boolean')fail();
    seen.set(c.id,c);
    if(c.kind==='ox'){
      if(!/^ox-[a-f0-9]{64}$/.test(c.id)||!['O','X'].includes(c.verdict)||
        !c.ref||typeof c.ref.doc!=='string'||!c.ref.doc.length||c.ref.doc.length>250||!/^[a-f0-9]{64}$/.test(c.ref.hash)||
        !natural(c.ref.number,300)||!c.ref.number||!natural(c.ref.option,5)||!c.ref.option)fail();
    }else if(c.id.startsWith('note-')){
      const m=c.id.match(/^note-((?:AL|PA)-\d{2,3})-[1-9]\d?$/);
      if(!m||!validTopic(c.subject,m[1]))fail();
    }else{
      if(!c.id.startsWith('mine-'))fail();
      if(!c.removed){
        const d=parseDraft(c);
        if(Object.keys(d).some(k=>d[k]!==c[k]))fail();
      }
    }
    if(c.removed&&(c.schedule||c.log?.length))fail();
    if(c.savedReview!==undefined){
      const saved=c.savedReview;
      if(!c.removed||c.kind!=='ox'||!saved?.log?.length||
        Object.keys(saved).some(key=>!['log','schedule'].includes(key)))fail();
      validateSchedule({kind:c.kind,verdict:c.verdict,log:saved.log,schedule:saved.schedule});
    }
    validateSchedule(c);
  }
  const r=deck.run;
  if(!r)return;
  if(!token(r.id)||!Object.hasOwn(modes,r.mode)||r.mode==='preview'||!Array.isArray(r.ids)||
     !r.ids.length||r.ids.length>seen.size||new Set(r.ids).size!==r.ids.length||
     !r.ids.every(id=>live(seen.get(id))&&(!r.subject||seen.get(id).subject===r.subject))||
     !natural(r.at,r.ids.length)||!validDay(r.day)||
     r.subject!==''&&!subjects.includes(r.subject))fail();
  if(r.undo){
    const c=deck.cards.find(c=>c.id===r.ids[r.at-1]);
    if(!c||c.revision!==r.undo.revision||!c.log.length)fail();
    validateSchedule({...c,schedule:r.undo.schedule,log:c.log.slice(0,-1)});
  }
}

// The statement fingerprint survives re-importing a PDF under a new document id.
// Restore its local source id, never copy a cached answer or guide coordinates.
export function mergeRecall(local,remote,docs,choices){
  if(!remote)return local;
  const cards=new Map((local?.cards||[]).map(c=>[c.id,c]));
  for(const incoming of remote.cards){
    const c=incoming.kind==='ox'?{...incoming,ref:{...incoming.ref,doc:docs.get(incoming.ref.doc)||incoming.ref.doc}}:incoming;
    const previous=cards.get(c.id);
    if(previous?.revision===c.revision)continue;
    cards.set(c.id,versioned(previous,c,c.subject+' 암기 카드 '+c.id.slice(0,13),choices));
  }
  const settings=remote.settings?versioned(local?.settings,remote.settings,'암기 설정',choices):local?.settings;
  if(local&&local.cards.length===cards.size&&local.cards.every(c=>c===cards.get(c.id))&&
     local.settings?.revision===settings?.revision)return local;
  const run=local?.run??remote.run;
  // A merge may have rated the same card on another device. Do not replay its
  // prior undo or carry an overwritten review back into the pending queue.
  const original=new Map((local?.run?local:remote).cards.map(c=>[c.id,c.revision]));
  const keep=run&&run.ids.every(id=>cards.get(id)?.revision===original.get(id));
  const result={...newDeck(),revision:crypto.randomUUID(),settings,cards:[...cards.values()],run:keep?run:null};
  validateDeck(result);
  return result;
}

// Use the app's Korea study day for day intervals. Learning steps keep their
// exact times, even when a one-minute step straddles midnight.
export function dueAt(s){
  return s.scheduled_days>0?Date.parse(studyDay(s.due)+'T00:00:00+09:00'):s.due;
}
export const isDue=(c,now)=>!!c?.schedule&&dueAt(c.schedule)<=now;
export function todayPlan(deck,now=Date.now(),available=()=>true){
  const day=studyDay(now),config=deck.settings||defaults;
  const buckets=Object.fromEntries(subjects.map(s=>[s,{done:0,started:0,due:[],fresh:[],next:0}]));
  const due=[],fresh=[];
  for(const c of deck.cards){
    const b=buckets[c.subject];
    const first=(c.savedReview?.log||c.log)[0]?.[0];
    if(first>=now-86400000&&studyDay(first)===day)b.started++;
    if(!live(c)||!available(c))continue;
    if(!c.schedule){b.fresh.push(c);continue}
    if(isDue(c,now)){b.due.push(c);due.push(c);continue}
    if(c.schedule.last_review>=now-86400000&&studyDay(c.schedule.last_review)===day)b.done++;
    if(!c.schedule.scheduled_days&&(!b.next||c.schedule.due<b.next))b.next=c.schedule.due;
  }
  let done=0,next=0;
  const byPriority=(a,b)=>b.priority-a.priority||a.created-b.created||a.id.localeCompare(b.id);
  for(const name of subjects){
    const b=buckets[name];
    b.fresh.sort(byPriority);
    b.fresh.length=Math.min(b.fresh.length,Math.max(0,config.limits[name]-b.started));
    b.left=b.due.length+b.fresh.length;
    fresh.push(...b.fresh);done+=b.done;
    if(b.next&&(!next||b.next<next))next=b.next;
  }
  due.sort((a,b)=>dueAt(a.schedule)-dueAt(b.schedule)||byPriority(a,b));
  fresh.sort(byPriority);
  return {day,buckets,done,next,left:due.length+fresh.length,due,fresh};
}

export function spaced(list,group,previous='',random=false,rng=Math.random){
  const pool=list.slice();
  if(random)for(let i=pool.length-1;i>0;i--){
    const j=Math.floor(rng()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];
  }
  // Keep the original due/priority order unless an item is a sibling or
  // postponing the largest family would force siblings together at the end.
  const queues=new Map(),sizes=new Map(),result=[],keys=pool.map(group);
  for(let i=pool.length-1;i>=0;i--){
    const k=keys[i];if(!k)continue;
    if(!queues.has(k))queues.set(k,[]);
    queues.get(k).push(i);
  }
  function track(k,n){
    if(!n)return;
    if(!sizes.has(n))sizes.set(n,new Set());
    sizes.get(n).add(k);
  }
  for(const [k,q] of queues)track(k,q.length);
  const taken=new Set();
  let first=0,largest=Math.max(0,...sizes.keys());
  for(let n=pool.length;n;n--){
    while(taken.has(first))first++;
    let i=first;
    if(largest>n/2){
      const dominant=sizes.get(largest).values().next().value;
      if(dominant!==previous)i=queues.get(dominant).at(-1);
    }
    if(previous&&keys[i]===previous){
      while(i<pool.length&&(taken.has(i)||keys[i]===previous))i++;
      if(i===pool.length)i=first;
    }
    result.push(pool[i]);taken.add(i);previous=keys[i];
    if(previous){
      const q=queues.get(previous);
      sizes.get(q.length).delete(previous);q.pop();track(previous,q.length);
      if(!sizes.get(largest).size)largest--;
    }
  }
  return result;
}
export const canResume=(run,day)=>!!run&&run.at<run.ids.length&&(run.mode!=='today'||run.day===day);

// Pausing or replacing one card must not discard the rest of a session.
// An annotation-only edit leaves the scheduler and the prior rating intact.
export function reviseRun(run,id,annotationRevision){
  const pos=run?.ids.indexOf(id)??-1;
  if(pos<0)return run;
  const last=run.at-1===pos;
  if(annotationRevision)return last&&run.undo?{...run,undo:{...run.undo,revision:annotationRevision}}:run;
  const ids=run.ids.filter(k=>k!==id);
  return ids.length?{...run,ids,at:run.at-Number(pos<run.at),undo:last?null:run.undo}:null;
}

// Detaching an option is reversible. Like deletion it uses a versioned
// tombstone, but its schedule stays outside the active deck until re-added.
// Explicit deletion in card management still discards review history.
export function unregisterChoice(deck,id){
  const index=deck.cards.findIndex(c=>c.id===id&&c.kind==='ox'&&!c.removed);
  if(index<0)return deck;
  const cards=deck.cards.slice(),card=cards[index];
  const {log,schedule,...rest}=card;
  cards[index]={...rest,...freshRevision(card),removed:true,log:[],
    ...(log.length?{savedReview:{log,schedule}}:{})};
  return {...deck,cards,run:reviseRun(deck.run,id)};
}

export function startRun(ids,mode,subject='',now=Date.now()){
  if(!ids.length)throw Error('지금 학습할 수 있는 카드가 없어요.');
  return {id:crypto.randomUUID(),ids:[...new Set(ids)],mode,subject,day:studyDay(now),at:0};
}
export function predictions(lib,c,retention,now){
  const when=new Date(Math.max(now,c.schedule?.last_review||0));
  const scheduler=lib.fsrs({request_retention:retention/100,enable_fuzz:false,enable_short_term:true});
  const input=c.schedule?{...c.schedule,due:new Date(c.schedule.due),last_review:new Date(c.schedule.last_review)}:
    lib.createEmptyCard(when);
  const plans=scheduler.repeat(input,when);
  return [null,...[1,2,3,4].map(r=>{
    const v=plans[r].card;
    return {...v,due:v.due.getTime(),last_review:v.last_review.getTime()};
  })];
}
export function interval(s){
  const min=Math.max(1,Math.round((s.due-s.last_review)/60000));
  return s.scheduled_days?s.scheduled_days+'일':min<60?min+'분':Math.round(min/60)+'시간';
}
export function rate(deck,c,lib,rating,pick,now=Date.now(),proof=''){
  const run=deck.run;
  if(!live(c)||run?.ids[run.at]!==c.id||!deck.cards.some(x=>x.id===c.id&&x.revision===c.revision)||![1,2,3,4].includes(rating)||
    pick&&(!['O','X',uncertainPick].includes(pick)||c.kind!=='ox'||pick!==c.verdict&&rating!==1))throw Error('카드와 선택한 평가를 확인해 주세요.');
  const next=predictions(lib,c,(deck.settings||defaults).retention,now)[rating];
  const event=[next.last_review,rating];
  if(pick)event.push(pick);
  const updated={...c,...freshRevision(c),schedule:next,log:[...c.log,event]};
  const undo={revision:updated.revision,schedule:c.schedule||null};
  if(c.responseProof)undo.responseProof=c.responseProof;
  if(pick&&c.kind==='ox'){
    if(proof)updated.responseProof={time:event[0],key:proof};
    else delete updated.responseProof;
  }
  return {...deck,run:{...run,at:run.at+1,undo},cards:deck.cards.map(x=>x.id===c.id?updated:x)};
}
export function undoRating(deck){
  const r=deck.run,c=deck.cards.find(x=>x.id===r?.ids[r.at-1]);
  if(!r?.undo||!c||r.undo.revision!==c.revision)throw Error('되돌릴 평가가 없어요.');
  const previous={...c,...freshRevision(c),schedule:r.undo.schedule,log:c.log.slice(0,-1)};
  if(r.undo.responseProof)previous.responseProof=r.undo.responseProof;
  else delete previous.responseProof;
  return {...deck,run:{...r,at:r.at-1,undo:null},cards:deck.cards.map(x=>x===c?previous:x)};
}
