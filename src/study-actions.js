import {covers} from './subject-grading.js';
import {examList} from './exam-list.js';
import {median,usableTime} from './pace-model.js';
import {reviewQueue,reviewEvidence} from './review-plan.js';
import {analysisArchive,gradeWeight,correctedOmission} from './analysis-policy.js';
import {studyDay} from './study-events.js';
import {subjects} from './model.js';

const DAY=86400000;
const days=(a,b)=>Math.round((Date.parse(a)-Date.parse(b))/DAY);
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
const rate=r=>r.n?Math.round(100*r.correct/r.n):null;
const tally=()=>({n:0,correct:0});
function add(row,e){row.n++;if(e.correct)row.correct++}
const actionOrder=(a,b)=>b.priority-a.priority||b.last.localeCompare(a.last)||a.subject.localeCompare(b.subject,'ko')||a.label.localeCompare(b.label,'ko');
const tracked=e=>e.kind==='grade'&&e.weight>=.75&&!e.sample?.assisted;
const strong=(e,pace)=>e.correct&&!e.uncertain&&!e.sample?.doubt&&!e.sample?.assisted&&!pace.compare(e)?.slow;

// A strong retake is useful, but it cannot establish mastery by itself.
// Require independent problems, separated study days and no open misses.
export function skillEvidence(group,pace,to,from=''){
  const latest=new Map(),fresh=new Map(),dates=new Set(),times=[],misses=new Map();
  for(const e of group.unit.history){
    if(e.day>to||e.day<from)continue;
    if(e.kind==='wrong'){
      misses.set(e.key,(misses.get(e.key)||0)+1);
      continue;
    }
    if(!tracked(e))continue;
    const old=latest.get(e.key);
    if(!old||old.time!==e.time||!strong(e,pace))latest.set(e.key,e);
    if(e.fresh){
      fresh.set(e.key,e);dates.add(e.day);
      if(e.sample?.quality==='focus'&&usableTime(e.sample))times.push(e.sample.seconds);
    }
  }
  let secure=0,uncertain=0,slow=0;
  for(const e of latest.values()){
    if(strong(e,pace))secure++;
    else if(e.correct){
      if(e.uncertain)uncertain++;
      if(pace.compare(e)?.slow)slow++;
    }
  }
  const attempts=fresh.size,first=[...fresh.values()].filter(e=>strong(e,pace)).length;
  const enough=attempts>=5&&dates.size>=2;
  const status=!attempts?'첫 풀이 필요':!enough?'확인 중':
    first/attempts>=.85&&secure===latest.size?(times.length>=3?'숙지 안정':'정답 안정'):
    first/attempts>=.75&&secure/latest.size>=.8?'추가 확인':'보완 필요';
  return {attempts,first,secure,uncertain,slow,distinct:latest.size,days:dates.size,status,
    repeats:[...misses.values()].filter(n=>n>1).length,misses:misses.size,seconds:median(times),timed:times.length};
}

export function subjectSignals(result,all){
  const rows=new Map();
  for(const subject of subjects){
    if(result.subject&&subject!==result.subject)continue;
    rows.set(subject,{subject,fresh:tally(),retry:tally(),week:tally(),previous:tally(),
      active:0,checks:0,newWeak:0,pace:result.pace.base.get(subject)});
  }
  for(const e of all){
    if(e.kind!=='grade'||e.day>result.to||!rows.has(e.subject))continue;
    const r=rows.get(e.subject),age=days(result.to,e.day);
    if(tracked(e)&&e.fresh&&age>=0&&age<14)add(age<7?r.week:r.previous,e);
    if(e.day<result.from)continue;
    if(tracked(e))add(e.fresh?r.fresh:r.retry,e);
  }
  for(const q of result.plan.active.values()){
    const row=rows.get(q.group.unit.subject);
    if(!row)continue;
    row.active++;
    if(q.weight>=.75&&!q.repeat&&!q.retryMiss&&days(result.to,q.last)<7)row.newWeak++;
  }
  for(const q of result.plan.checks.values()){
    const r=rows.get(q.subject);if(r)r.checks++;
  }
  for(const r of rows.values()){
    r.change=r.week.n>=10&&r.previous.n>=10?rate(r.week)-rate(r.previous):null;
    r.rate=rate(r.fresh);
  }
  return [...rows.values()];
}

function automaticBudget(all,to,pace){
  const daily=new Map();
  for(const e of all){
    if(e.kind!=='grade'||e.day>to||days(to,e.day)>=14||e.weight<.75)continue;
    const seconds=usableTime(e.sample)?e.sample.seconds:pace.base.get(e.subject)?.seconds||60;
    daily.set(e.day,(daily.get(e.day)||0)+seconds);
  }
  if(daily.size<3)return 30;
  return clamp(5*Math.round(median([...daily.values()])/300),15,60);
}

function topicLabel(u){
  if(u.concept&&u.concept!=='미분류')return u.concept;
  return u.themeTitle||'오답 다시 풀기';
}

// Consume only the submitted portion of today's diagnosis drills. Ignore
// unfinished work, skipped answers, excluded rounds and future timestamps.
export function planProgress(archive,at,pace,subject){
  archive=analysisArchive(archive);
  const done=new Set();
  const docs=new Map(archive.documents.map(d=>[d.id,d]));
  let count=0,elapsed=0,missed=0;
  for(const w of archive.worksheets||[]){
    if(w.practiceOrigin!=='diagnosis')continue;
    const bySubject=new Map();
    for(const [i,r] of w.refs.entries()){
      const d=docs.get(r.doc);
      if(!d||d.deleted||subject&&d.subject!==subject)continue;
      if(!bySubject.has(d.subject)){
        const a=w.attempts.findLast(v=>v.confirmed&&(v.board||v.id===w.topicPicks?.attempt)&&covers(w,v,i+1));
        bySubject.set(d.subject,a&&studyDay(a.confirmedAt||a.updated)===at?{a,misses:new Set(a.wrong)}:null);
      }
      const row=bySubject.get(d.subject);
      if(!row||!covers(w,row.a,i+1))continue;
      const {a,misses}=row;
      if(a.boardPicks?.[i+1]?.omitted||a.id===w.topicPicks?.attempt&&w.topicPicks?.rows?.[i]?.omitted&&
         !(misses.has(i+1)&&correctedOmission(w,a,i+1)))continue;
      const sample=a.pace?.items?.[i+1];
      const seconds=usableTime(sample)?sample.seconds:pace.base.get(d.subject)?.seconds||60;
      done.add(r.doc+'#'+r.number);count++;elapsed+=seconds+20;
      if(misses.has(i+1)){missed++;elapsed+=20}
    }
  }
  return {done,count,missed,minutes:Math.ceil(elapsed/60)};
}

export function studyActions({archive,notebook,result,all,pool,budget=0,today=studyDay(new Date()),includeOverdue=false}){
  const {from,to,plan,pace}=result;
  const at=to<today?to:today;
  const limit=budget||automaticBudget(all,at,pace);
  const scoped=analysisArchive(archive),progress=planProgress(scoped,at,pace,result.subject);
  const next=examList(archive.targetExam).map(t=>t?.day).filter(d=>d&&d>=at).sort()[0];
  const examIn=next?days(next,at):null,near=examIn!==null&&examIn<=14;
  const byGroup=new Map(result.groups.map(g=>[g.unit.key,g]));
  const subjectStats=subjectSignals(result,all),bins=new Map(),pending=new Map(),latest=new Map(),active=new Set();
  const subjectsShown=new Set(subjectStats.map(r=>r.subject));
  const summary=new Map();
  const groupEvidence=g=>{
    if(!summary.has(g.unit.key))summary.set(g.unit.key,skillEvidence(g,pace,at,from));
    return summary.get(g.unit.key);
  };
  for(const e of all){
    if(e.day>at||!subjectsShown.has(e.subject))continue;
    if(e.kind==='wrong'||e.kind==='grade')latest.set(e.id,e);
  }
  // For a historical query, never use an occurrence after its end date.
  const rows=[];
  for(const r of notebook.rows){
    if(!subjectsShown.has(r.doc.subject))continue;
    const events=r.events.filter(e=>studyDay(e.date)<=at);
    if(!events.length)continue;
    const last=events.reduce((a,b)=>Date.parse(a.date)>Date.parse(b.date)?a:b);
    rows.push({...r,events,count:events.length,latest:last.date});
  }
  const queue=reviewQueue(rows,reviewEvidence(scoped,rows),at,{archive:scoped});
  const due=new Map(queue.map(q=>[q.row.id,q]));
  const precluded=new Set([...plan.sameDay].filter(q=>q.last===at).map(q=>q.key));
  for(const id of progress.done)if(latest.has(id))precluded.add(latest.get(id).key);
  const scheduled=queue.filter(q=>q.late<0&&q.stage==='당일 확인'&&q.lastReview===at);
  function bin(g,kind){
    const u=g.unit,id=kind+'|'+u.key;
    if(!bins.has(id))bins.set(id,{id,kind,subject:u.subject,group:g,theme:u.theme,concept:u.concept,
      label:topicLabel(u),priority:0,last:'',rows:[],newRows:[],repeat:0,late:0,reason:'',slow:0,doubt:0,assisted:0});
    return bins.get(id);
  }
  const usable=id=>!progress.done.has(id)&&(!pool?.safe||pool.safe(id));
  function include(q,g,kind,rank,time,reason=''){
    if(!g||!subjectsShown.has(g.unit.subject)||active.has(q.key)||precluded.has(q.key)||!usable(q.id))return;
    const entry=bin(g,kind);
    active.add(q.key);
    entry.priority=Math.max(entry.priority,rank);
    entry.last=time>entry.last?time:entry.last;
    entry.rows.push(q);
    if(q.sameChoice)entry.sameChoice=(entry.sameChoice||0)+1;
    if(q.relapse)entry.relapse=(entry.relapse||0)+1;
    if(q.pace?.fast)entry.fast=(entry.fast||0)+1;
    if(q.sample?.doubt)entry.marked=(entry.marked||0)+1;
    if(q.repeat||q.retryMiss)entry.repeat++;
    if(q.pace?.slow||q.check==='slow')entry.slow++;
    if(q.check==='doubt')entry.doubt++;
    if(q.check==='assisted')entry.assisted++;
    if(!entry.reason&&reason)entry.reason=reason;
    entry.late=Math.max(entry.late,due.get(q.id)?.late||0);
  }
  for(const topic of plan.ranked){
    for(const q of topic.items){
      if(q.last>at)continue;
      const scheduled=due.get(q.id);
      // A same-day success does not cancel tomorrow's scheduled check.
      if(scheduled?.paused||scheduled?.late<0&&scheduled.lastReview===at&&!q.retryMiss)continue;
      const late=clamp(scheduled?.late||0,0,14);
      const rank=4.8*q.score+Math.min(4,topic.score)*.65+((q.repeat||q.retryMiss?1.6:0)+late*.13)*q.weight;
      include(q,topic.group,'review',rank,q.last,q.reason);
    }
  }
  for(const r of queue){
    if(r.late<0||r.paused||r.lastReview===at&&r.lastOutcome==='정답')continue;
    const row=r.row,e=latest.get(row.id);
    if(!e||!includeOverdue&&e.day<from||!e.groups.length)continue;
    const g=byGroup.get(e.groups.at(-1).key),weight=e.weight??gradeWeight(row.doc);
    const score=(2.8+Math.min(14,r.late)*.18+Math.min(3,row.count-1))*weight;
    include({id:row.id,key:e.key,weight,score,repeat:row.count>1},g,'due',score,r.lastWrong);
  }

  // Once an independent problem is solved securely on a later day, an
  // earlier △, slow or assisted answer stops asking for another check.
  const confirmed=new Map();
  for(const e of all)if(e.day<=at&&e.fresh&&tracked(e)&&strong(e,pace)){
    for(const g of e.groups)confirmed.set(g.key,e);
  }
  for(const q of plan.checks.values()){
    if(q.day>at||active.has(q.key)||precluded.has(q.key))continue;
    const g=byGroup.get(q.groups.at(-1).key);
    if(!g)continue;
    const proof=confirmed.get(g.unit.key);
    if((g.unit.theme||g.unit.concept)&&proof&&proof.day>q.day&&proof.key!==q.key)continue;
    const score=(q.check==='slow'?2.3:3.4)*q.weight*Math.pow(.5,days(at,q.day)/30);
    include({...q,score},g,'check',score,q.day);
  }
  for(const action of bins.values()){
    const g=action.group,known=Boolean(g.unit.theme||g.unit.concept);
    action.evidence=groupEvidence(g);
    const same=pool?.buckets.get(g.unit.key)||[];
    const originals=action.rows.filter(r=>r.weight>=.75);
    action.core=originals.length>0;
    action.coreCount=originals.length;
    action.supplement=action.rows.length-originals.length;
    action.risk=action.kind==='review'?plan.ranked.find(t=>t.key===g.unit.key)?.risk:'점검';
    if(!action.core)action.priority*=near?.35:.68;
    if(near&&action.core&&action.repeat)action.priority*=1.25;
    if(known){
      action.priority+=Math.min(2,.45*Math.max(0,originals.length-1)+.1*action.supplement);
      const incidence=pool?.appearances.get(g.unit.key)?.size||0;
      if(incidence>=2)action.priority*=1+.035*Math.min(5,incidence);
      const ev=action.evidence,weak=ev.attempts>=4&&ev.first/ev.attempts<.65;
      const needed=action.kind==='check'?3:clamp(1+originals.length+Number(weak)+Number(!!action.repeat),1,7);
      action.newRows=same.slice(0,near?Math.min(2,needed):needed);
    }
    action.rows.sort((a,b)=>Number(b.weight>=.75)-Number(a.weight>=.75)||b.score-a.score||a.id.localeCompare(b.id));
    if(action.kind==='review'&&action.rows.length>=2&&known)action.multi=true;
    if(action.kind==='check'&&action.newRows.length)action.transfer=true;
    pending.set(g.unit.key,action);
  }

  // Require at least two different recent exam sittings. An unseen chapter
  // can fill a coverage gap but never supplies evidence of a weakness.
  if(pool&&!near){
    for(const [key,editions] of pool.appearances){
      const group=byGroup.get(key);
      if(!pool.buckets.has(key)||!group?.unit.theme||group.unit.concept||editions.size<2||pool.usedTopic.has(key)||pending.has(key))continue;
      const action=bin(group,'gap');
      action.priority=.4+Math.min(5,editions.size)*.12;
      action.frequency=editions.size;action.newRows=pool.buckets.get(key).slice(0,3);
    }
  }

  const actions=[],used=new Set(),focusSubjects=new Map();
  const remaining=Math.max(0,limit-progress.minutes);
  let left=remaining;
  const options=[...bins.values()].sort(actionOrder);
  const eligible=options.filter(a=>a.rows.length||a.newRows.length);
  const maxSteps=limit>60?Math.min(24,Math.ceil(limit/12)):4;
  const usedKeys=new Set(),seenTopics=new Set();
  while(eligible.length&&left>0&&actions.length<maxSteps){
    // Moderate a single-subject backlog, without displacing an urgent repeat.
    const weight=a=>a.priority/(1+.3*(focusSubjects.get(a.subject)||0));
    eligible.sort((a,b)=>weight(b)-weight(a)||actionOrder(a,b));
    const a=eligible.shift();
    if(seenTopics.has(a.group.unit.key))continue;
    const seconds=clamp(pace.base.get(a.subject)?.seconds||60,20,180);
    const cost=seconds+(a.kind==='review'?40:a.kind==='due'?25:20);
    const share=eligible.length>=2&&left>=12&&actions.length<2?Math.ceil(left*(actions.length===0 ? .49 : .61)):left;
    const count=Math.min(near?6:limit>=60?12:limit>=30?10:6,Math.floor(share*60/cost));
    if(!count)continue;
    // Keep room for a different problem. Repeating only familiar originals
    // cannot verify that a learner can apply this topic independently.
    const head=a.newRows.length&&count>=2?clamp(Math.ceil(count*.5),1,5):count;
    const list=a.transfer||a.kind==='gap'?a.newRows:[...a.rows.slice(0,head),...a.newRows,...a.rows.slice(head)];
    const selected=[];
    for(const q of list){
      if(used.has(q.id)||q.key&&usedKeys.has(q.key)||selected.length>=count)continue;
      selected.push(q);used.add(q.id);if(q.key)usedKeys.add(q.key);
    }
    if(!selected.length)continue;
    seenTopics.add(a.group.unit.key);
    const minutes=Math.max(1,Math.ceil(selected.length*cost/60));
    const original=selected.filter(q=>a.rows.includes(q)).length;
    actions.push({...a,refs:selected.map(q=>q.id),count:selected.length,original,
      fresh:selected.length-original,minutes,seconds,cost,measured:!!pace.base.get(a.subject)?.measured});
    focusSubjects.set(a.subject,(focusSubjects.get(a.subject)||0)+1);
    left-=minutes;
  }
  const changes=subjectStats.filter(r=>r.change!==null);
  const later=scheduled.map(q=>q.due).sort()[0];
  return {actions,minutes:remaining-left,remaining,progress,examIn,near,limit,budget,count:used.size,subjectStats,changes,
    available:pool?.available,held:pool?.holds||new Set(),later,scheduled:scheduled.length,
    dueCount:queue.filter(q=>q.late>=0).length,options:options.length,at};
}
