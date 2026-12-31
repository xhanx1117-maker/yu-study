import {examList} from './exam-list.js';
import {analysisArchive,baseAttempt} from './analysis-policy.js';
import {validDay} from './study-events.js';
import {usableTime} from './pace-model.js';

const DAY=86400000;
const stamp=day=>Date.parse(day+'T03:00:00Z'); // Korean noon, independent of the device timezone
const days=(a,b)=>Math.round((Date.parse(a)-Date.parse(b))/DAY);
const after=(date,n)=>new Date(stamp(date)+n*DAY).toISOString().slice(0,10);
const limit=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const timeOrder=(a,b)=>a.day.localeCompare(b.day)||String(a.time||'').localeCompare(String(b.time||''));
const identity=e=>e.key||e.id;
const concept=e=>{
  const unit=e.groups?.at(-1);
  return unit&&(unit.theme||unit.concept)?unit.key:'';
};

// Visiting, printing and leaving a paper blank do not count as practice. A
// graded multi-document set is one sitting, not one per source or answer.
export function practiceTurns(events,today){
  const map=new Map();
  for(const e of events){
    if(e.kind!=='grade'||!e.session||e.day>today||!e.day)continue;
    const id=baseAttempt(e.session)+'|'+e.subject;
    let r=map.get(id);
    if(!r){
      r={id,subject:e.subject,time:e.time,day:e.day,count:0,newCount:0,misses:0};
      map.set(id,r);
    }
    r.count++;
    if(e.fresh)r.newCount++;
    if(!e.correct||e.uncertain||e.sample?.doubt||e.sample?.assisted)r.misses++;
  }
  return [...map.values()].sort((a,b)=>timeOrder(b,a));
}

// A weak subject gets more opportunities, but cannot occupy the whole
// sequence. The choice is recomputed from grades, never from page visits.
export function subjectRotation(available,events,plan,today){
  const list=[...new Set(available)];
  const turns=practiceTurns(events,today).filter(t=>list.includes(t.subject)&&days(today,t.day)<28);
  const burden=new Map(),due=new Map(),waiting=new Map(),answered=new Map();
  for(const t of plan?.ranked||[]){
    if(!t.subject)continue;
    burden.set(t.subject,(burden.get(t.subject)||0)+Math.max(0,t.score||0));
  }
  for(const e of events){
    if(e.day>today||!['grade','review','wrong'].includes(e.kind))continue;
    const key=e.subject+'|'+identity(e),old=answered.get(key);
    if(!old||timeOrder(e,old)>0||e.day===old.day&&!e.correct)answered.set(key,e);
  }
  for(const e of answered.values()){
    if(e.day>=today||e.correct&&!e.uncertain&&!e.sample?.doubt&&!e.sample?.assisted)continue;
    due.set(e.subject,(due.get(e.subject)||0)+1);
    if(days(today,e.day)>7&&!e.correct)waiting.set(e.subject,(waiting.get(e.subject)||0)+(e.weight??1));
  }
  const horizon=Math.max(2,list.length+1);
  return list.map((subject,i)=>{
    const at=turns.findIndex(r=>r.subject===subject);
    const recent=turns.slice(0,horizon).filter(r=>r.subject===subject);
    const neglected=turns.length>=horizon&&(at<0||at>=horizon);
    const risk=Math.min(7,Math.log1p(burden.get(subject)||0)*2)+Math.min(3,Math.log1p(due.get(subject)||0));
    const focus=(plan?.focus?.subject===subject?3:0)+Math.min(5,Math.log1p((waiting.get(subject)||0)/5)*2);
    const spacing=at<0?Math.min(turns.length,horizon):Math.min(at,horizon);
    const penalty=(at===0?12:0)+recent.length*2;
    return {subject,i,score:focus+risk+spacing*1.7-penalty,neglected};
  }).sort((a,b)=>Number(b.neglected)-Number(a.neglected)||b.score-a.score||a.i-b.i).map(r=>r.subject);
}

// A grade, notebook entry and worksheet review may describe the same answer.
// Use the most conservative observation once on each Korean calendar day.
const missed=e=>e.kind==='wrong'||!e.correct&&!e.uncertain;
export function recallRating(e,pace){
  if(missed(e))return 1;
  if(e.sample?.assisted)return 1;
  if(e.uncertain||e.sample?.doubt||usableTime(e.sample)&&pace?.compare?.(e)?.slow)return 2;
  return 3;
}

// A notebook mark keeps its first save date even when the same paper is
// submitted later. Match the exact source session, never a shared reading
// or the base worksheet attempt without its /source-N suffix.
function answerId({session,doc,number}){
  if(typeof session!=='string'||!session.trim()||typeof doc!=='string'||!doc.trim()||
     !Number.isSafeInteger(number)||number<1)return;
  return JSON.stringify([session,doc,number]);
}

export function memorySchedule(events,{today,lib,pace,goalDay='',keyOf=identity}){
  const histories=new Map(),peers=new Map();
  const confirmed=new Map();
  for(const e of events){
    if(e.kind!=='grade'||e.correct!==false||e.uncertain||e.weight===0||e.day>today||!validDay(e.day))continue;
    const id=answerId(e);if(!id)continue;
    // Conflicting submission dates cannot identify one definitive attempt.
    if(!confirmed.has(id))confirmed.set(id,e);
    else if(confirmed.get(id)?.day!==e.day)confirmed.set(id,null);
  }
  for(const e of events){
    if(!['grade','wrong','review'].includes(e.kind)||!validDay(e.day)||e.day>today||e.weight===0)continue;
    const key=keyOf(e);if(!key)continue;
    if(e.kind==='wrong'&&e.correct===false&&!e.uncertain){
      const grade=confirmed.get(answerId(e));
      if(grade&&e.day<grade.day&&grade.subject===e.subject&&keyOf(grade)===key)continue;
    }
    if(!histories.has(key))histories.set(key,new Map());
    const byDay=histories.get(key),rating=recallRating(e,pace),old=byDay.get(e.day);
    const quality=Number(missed(e))*2+Number(e.kind==='grade');
    if(!old||rating<old.rating||rating===old.rating&&quality>=old.quality)byDay.set(e.day,{e,rating,quality});
  }
  for(const [key,byDay] of histories){
    // A later miss, hint or doubt invalidates this peer as evidence of
    // independent mastery. A retry does not make it a first try again.
    let blocked='';
    for(const {e,rating} of byDay.values())if(rating!==3&&e.day>blocked)blocked=e.day;
    for(const {e,rating} of byDay.values()){
      const unit=concept(e);
      if(rating===3&&e.day<=blocked)continue;
      if(!unit||!e.fresh||e.kind!=='grade'||e.weight<.75||e.sample?.assisted)continue;
      if(!peers.has(unit))peers.set(unit,[]);
      peers.get(unit).push({key,day:e.day,rating});
    }
  }
  // These are full exam questions. Use inter-day steps only. Never write to
  // the user's flashcard deck, and never convert an unmarked answer to Easy.
  const scheduler=lib?.fsrs({request_retention:.92,enable_fuzz:false,enable_short_term:false,maximum_interval:180});
  const memo=new Map(),result=[];
  for(const [key,byDay] of histories){
    const history=[...byDay.values()].sort((a,b)=>a.e.day.localeCompare(b.e.day));
    const {e:latest,rating}=history.at(-1),last=latest.day;
    let failures=0,streak=0,miss='',priorRisk='',difficulty=0;
    const signature=history.map(t=>t.e.day+t.rating).join(',');
    for(const t of history){
      if(missed(t.e)){failures++;miss=t.e.day}
      if(t.rating!==3){streak=0;priorRisk=t.e.day}
      else streak++;
    }
    if(!memo.has(signature)){
      let card;
      if(scheduler)for(const t of history){
        const when=new Date(stamp(t.e.day));
        card=scheduler.next(card||lib.createEmptyCard(when),when,t.rating).card;
      }
      memo.set(signature,card?{gap:card.scheduled_days,difficulty:card.difficulty}:
        {gap:rating===1?1:rating===2?2:[3,7,15,30,60][limit(streak-1,0,4)],difficulty:0});
    }
    const model=memo.get(signature);
    difficulty=model.difficulty;
    const related=priorRisk?(peers.get(concept(latest))||[]).filter(p=>p.key!==key&&p.day>priorRisk&&days(today,p.day)<=60):[];
    const transfer=new Set(related.filter(p=>p.rating===3).map(p=>p.key)).size;
    const setback=related.some(p=>p.rating===1&&p.day>=last);
    let interval=limit(Math.round(model.gap),1,180);
    if(rating===1)interval=1;
    else if(rating===2)interval=Math.min(interval,2);
    else if(priorRisk){
      // Recalling the same answer after a miss is weaker than applying the
      // concept to a fresh item. A later transfer never rewrites an overdue day.
      const demonstrated=related.some(p=>p.rating===3&&p.day<=last);
      const cap=[1,3,8,21,45,90,180][Math.min(streak,6)];
      interval=Math.min(interval,cap);
      if(demonstrated)interval=Math.min(180,Math.ceil(interval*1.25));
      if(setback)interval=Math.max(1,Math.floor(interval*.75));
    }
    const left=validDay(goalDay)?days(goalDay,today):Infinity;
    if(left<=14&&left>=0&&priorRisk&&days(today,priorRisk)<=60){
      interval=Math.min(interval,Math.max(1,days(goalDay,last)-1-latest.number%3));
    }
    const due=after(last,interval),overdue=days(today,due);
    const risk=rating===1?26:rating===2?19:priorRisk?10:2;
    const score=risk+Math.min(10,failures*2.5)+Math.min(8,Math.max(0,overdue)/interval*3)+
      (setback?4:0)+Math.min(3,difficulty*.3)-Math.min(4,transfer*2)-Math.min(streak,4);
    result.push({key,latest,rating,last,due,overdue,interval,streak,failures,miss,priorRisk,score,transfer,
      urgent:rating<3||setback,repeatMiss:miss===last&&failures>=2,topic:concept(latest)});
  }
  return result.sort((a,b)=>b.score-a.score||b.overdue-a.overdue||a.last.localeCompare(b.last)||String(a.key).localeCompare(String(b.key)));
}

export const nextGoalDay=(s,today)=>examList(s.targetExam).map(t=>t?.day)
  .filter(day=>validDay(day)&&day>=today).sort()[0]||'';
export function gradeStamp(s){
  s=analysisArchive(s);
  let n=0,last='';
  const record=t=>{n++;if(t>last)last=t};
  for(const a of s.sessions||[])if(a.kind!=='worksheet'&&(a.solvedAt||a.grading?.confirmed))record(a.solvedAt||a.grading?.updated||a.date);
  for(const w of s.worksheets||[])for(const a of w.attempts||[])if(a.confirmed)record(a.confirmedAt||a.updated);
  const off=(s.studyModes||[]).filter(m=>m.mode==='off').map(m=>m.id).sort();
  const rules=(s.questionPreferences||[]).map(r=>r.revision).sort();
  return n+'|'+last+(off.length?'|'+JSON.stringify(off):'')+(rules.length?'|q'+JSON.stringify(rules):'');
}
