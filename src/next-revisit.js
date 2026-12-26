import {analysisArchive,baseAttempt,gradeWeight} from './analysis-policy.js';
import {examSittings} from './exam-sittings.js';
import {materialKind} from './materials.js';
import {policySubject,reviewInfo} from './source-review.js';
import {isPsatVerbal} from './psat-scope.js';
import {studyDay} from './study-events.js';
import {memorySchedule,nextGoalDay,practiceTurns} from './next-memory.js';

const days=(a,b)=>Math.round((Date.parse(a)-Date.parse(b))/86400000);
const itemId=(d,n)=>d.id+'#'+n;

// Only replay true observations. A visit, a print receipt or a manually marked
// 'solved' sitting is not enough to infer the answers or an FSRS rating.
export function revisitPool({archive:s,papers,subject,plan,files,index,profiles=new Map(),booklets=new Map(),now,lib,expanded=false}){
  const today=studyDay(now),goalDay=nextGoalDay(s,today);
  const scoped=analysisArchive(s);
  const docs=new Map(papers.filter(d=>d.subject===subject&&!d.deleted&&!d.libraryHidden&&!isPsatVerbal(d)&&
    !isPsatVerbal(index.paperFor(d))&&materialKind(d)==='문제지').map(d=>[d.id,d]));
  const {sitting,knownFiles}=examSittings(s,subject,[...docs.values()],d=>index.paperFor(d));
  const excluded=new Set((s.nextPaperPreferences||[]).filter(r=>r.subject===subject&&r.mode!=='available').flatMap(r=>r.keys));
  const banned=new Set();
  const questions=new Map((s.questions||[]).map(q=>[q.id,q]));
  const tags=new Map((s.bankTags||[]).filter(t=>!t.subject||t.subject===subject).map(t=>[t.id,t]));
  const catalog=new Map(),groups=new Map(),skipped=new Set();
  for(const d of docs.values()){
    const info=index.paperFor(d),bank=info?.id||d.officialPaperId||d.id;
    const copy=booklets.get(d.id)?.id;
    if(sitting(d).keys.some(k=>excluded.has(k))){skipped.add(d.id);if(copy)banned.add(copy)}
    catalog.set(d.id,{bank,copy,weight:gradeWeight(d,info)});
  }
  function available(d){
    return !!d&&files.has(d.hash)&&!skipped.has(d.id)&&!banned.has(catalog.get(d.id)?.copy);
  }
  function keyFor(d,n){
    const {bank}=catalog.get(d.id);
    if(!groups.has(bank))groups.set(bank,new Map((profiles.get(bank)||[]).map(r=>[r.number,r])));
    const row=groups.get(bank).get(n),group=tags.get(bank+'-Q'+n)?.group||row?.group;
    if(group)return 'group:'+group;
    if(row?.content)return 'content:'+row.content;
    return (d.hash&&!(knownFiles.get(d.hash)?.size>1)?d.hash:bank)+'#'+n;
  }
  function held(d,n){
    const q=questions.get(itemId(d,n)),t=tags.get(catalog.get(d.id).bank+'-Q'+n);
    return policySubject(subject)&&reviewInfo(q?.lawReview?q:t,d).blocked;
  }
  const observations=(plan.observations?.()||[]).filter(e=>e.subject===subject&&docs.has(e.doc)&&e.day<=today);
  const events=observations.slice();
  const exemplar=new Map();
  for(const e of events)exemplar.set(e.id,e);
  for(const r of scoped.reviews||[]){
    if(r.outcome!=='△'||r.worksheetAttempt||!exemplar.has(r.q))continue;
    const ref=exemplar.get(r.q);
    events.push({...ref,kind:'review',time:r.date,day:studyDay(r.date),correct:true,uncertain:true,
      sample:undefined,session:undefined,fresh:false});
  }
  const history=memorySchedule(events,{today,goalDay,lib,pace:plan.pace,keyOf:e=>keyFor(docs.get(e.doc),e.number)});
  const byKey=new Map(history.map(r=>[r.key,r]));
  const eligible=history.filter(r=>{
    const e=r.latest,d=docs.get(e.doc);
    if(!available(d)||e.number>d.count||e.number<1||held(d,e.number))return false;
    const q=questions.get(e.id);
    if(q?.status==='숙지 완료')return false;
    return expanded||catalog.get(d.id).weight>=.75||Boolean(r.priorRisk);
  });
  const due=eligible.filter(r=>r.overdue>=0&&r.last<today);
  const future=eligible.filter(r=>r.due>today).map(r=>r.due).sort()[0];
  const attempts=new Map(),latest=new Map(),pending=new Set(),turns=practiceTurns(events,today);
  const included=new Set(scoped.sessions.map(a=>a.id));
  const countTurns=new Map(turns.map(t=>[t.id,t]));
  // A re-test starts a clean attempt on the original. Never turn a
  // partially marked paper into an empty new one or switch booklets on it.
  for(const a of s.sessions||[]){
    const d=docs.get(a.doc);
    if(!d||a.kind==='worksheet')continue;
    const t=a.solvedAt||a.grading?.updated||a.date,day=studyDay(t);
    if(!day||day>today)continue;
    const key=booklets.get(d.id)?.id||sitting(d).id;
    const g=a.grading;
    if(g?!g.confirmed:!a.solvedAt){
      if(d.session===a.id&&(g||s.events?.some(e=>e.session===a.id)))pending.add(key);
      continue;
    }
    const prev=latest.get(key);
    if(!prev||prev.t<t)latest.set(key,{t,day,d,a});
    if(!included.has(a.id)||!g?.confirmed)continue;
    if(!attempts.has(key))attempts.set(key,new Map());
    const chosen=attempts.get(key),quality=countTurns.get(baseAttempt(a.id)+'|'+subject);
    const uncertain=Math.max(g.wrong?.length||0,quality?.misses||0);
    const trouble=uncertain/Math.max(d.count,1);
    const old=chosen.get(day);
    if(!old||old.trouble<trouble)chosen.set(day,{day,trouble});
  }
  const retakes=[];
  for(const [id,r] of latest){
    const {d,day,a}=r;
    if(pending.has(id)||!a||!included.has(a.id)||!available(d)||d.generatedItem||d.count<10||d.count>100||
      !expanded&&catalog.get(d.id).weight<.75||a.grading&&a.grading.total!==d.count)continue;
    const completed=[...(attempts.get(id)?.values()||[])].sort((a,b)=>a.day.localeCompare(b.day));
    const prior=completed.at(-1);
    const age=days(today,day);
    let run=0;
    for(let i=completed.length-1;i>=0&&completed[i].trouble<=.1;i--)run++;
    const gap=prior?.trouble>=.25?10:run?Math.min(120,21*2**Math.min(3,run-1)):14;
    if(age<gap)continue;
    let miss=0,dueCount=0,reviewed=0,recent=0,waiting=0,blocked=false;
    const seen=new Set();
    for(let n=1;n<=d.count;n++){
      if(held(d,n)){blocked=true;break}
      const key=keyFor(d,n);
      if(seen.has(key)){blocked=true;break}
      seen.add(key);
      const item=byKey.get(key);
      if(!item)continue;
      if(item.last>day)reviewed++;
      if(days(today,item.last)<3)recent++;
      if(item.overdue>=0){dueCount++;if(item.urgent)miss++}
      if(item.overdue>=21)waiting++;
    }
    if(blocked||recent||reviewed&&dueCount<d.count*.4)continue;
    const weight=catalog.get(d.id).weight;
    const score=weight*(Math.min(age/gap,4)*4+Math.min(miss,6)*2+dueCount/d.count*4+waiting/d.count*6+(prior?.trouble||0)*12);
    retakes.push({id:'retake:'+id,type:'retake',d,age,day,gap,miss,dueCount,waiting,score,rounds:completed.length,
      previous:a.grading?.confirmed?Math.round(100*(d.count-a.grading.wrong.length)/d.count):null});
  }
  retakes.sort((a,b)=>b.score-a.score||b.age-a.age||a.id.localeCompare(b.id));
  return {today,turns,goalDay,due,future,history,retakes,docs,keyFor};
}

// Keep one small round heterogeneous. Repeated misses get first pick;
// a topic cannot fill the entire session if other topics are due.
function reviewSet(schedule,rows){
  const {due,docs,keyFor}=schedule;
  if(!due.length)return;
  const chosen=[],used=new Set(),perTopic=new Map();
  const add=r=>{
    if(used.has(r.key))return;
    chosen.push(r);used.add(r.key);
    if(r.topic)perTopic.set(r.topic,1+(perTopic.get(r.topic)||0));
  };
  // Leave space for long-waiting errors. A handful of repeatedly missed
  // items must never occupy every seat in every short review.
  const oldest=due.filter(r=>r.rating<3&&r.overdue>=7)
    .sort((a,b)=>b.overdue-a.overdue||b.score-a.score);
  const fair=Math.min(3,Math.ceil(oldest.length/4));
  for(const r of oldest.slice(0,fair))add(r);
  for(const r of due){
    if(chosen.length>=6)break;
    if(!r.topic||(perTopic.get(r.topic)||0)<2)add(r);
  }
  for(const r of due){if(chosen.length>=6)break;add(r)}
  const refs=chosen.map(r=>({doc:r.latest.doc,number:r.latest.number}));
  const targetKeys=new Set();
  for(const r of chosen){
    if(!r.priorRisk)continue;
    const u=r.latest.groups?.at(-1);
    if(u?.theme||u?.concept)targetKeys.add(u.theme||u.key);
  }
  let transfer=0;
  // Keep intact test papers for the final weeks. A matched *other*
  // question can check transfer without rehearsing the original again.
  if(!schedule.goalDay||days(schedule.goalDay,schedule.today)>14){
    const sources=rows.filter(r=>!r.held&&r.core&&r.links?.length&&docs.has(r.d.id))
      .sort((a,b)=>Number(b.previouslySeen>0)-Number(a.previouslySeen>0)||a.heldYear-b.heldYear);
    for(const row of sources){
      for(const q of row.links){
        if(!q.direct||!targetKeys.has(q.key)||transfer>=2)continue;
        const k=keyFor(row.d,q.number);
        if(used.has(k))continue;
        used.add(k);targetKeys.delete(q.key);
        refs.push({doc:row.d.id,number:q.number});transfer++;
      }
      if(transfer>=2)break;
    }
  }
  if(oldest.length>6)for(const r of oldest){
    if(refs.length>=8)break;
    if(used.has(r.key))continue;
    add(r);refs.push({doc:r.latest.doc,number:r.latest.number});
  }
  const misses=chosen.filter(r=>r.miss).length;
  return {type:'review',id:'review:'+schedule.today+':'+chosen[0].latest.subject,refs,misses,transfer,
    topics:[...new Set(chosen.filter(r=>r.priorRisk&&r.topic).map(r=>{
      const u=r.latest.groups.at(-1);
      return (u.concept||u.themeTitle||'').replace(/^\d+[. ]+/, '').trim();
    }).filter(Boolean))].slice(0,2),
    repeat:chosen.filter(r=>r.repeatMiss).length,uncertain:chosen.filter(r=>r.rating<3&&!r.miss).length,
    urgent:chosen.some(r=>r.urgent),count:chosen.length};
}

// The app shows one primary recommendation. A completed quick review makes
// room for a new paper. When fresh originals run out, keep the same entry point.
export function chooseRevisit(schedule,rows){
  const pack=reviewSet(schedule,rows),retake=schedule.retakes[0];
  const recent=schedule.turns.slice(0,4),last=recent[0],firstToday=last?.day!==schedule.today;
  const reviewed=last&&last.newCount*2<last.count;
  const overdue=retake&&retake.age>=retake.gap*1.5;
  const close=schedule.goalDay&&days(schedule.goalDay,schedule.today)<=14;
  const lastReview=recent.find(t=>t.newCount*2<t.count);
  // A second miss on a different day deserves one prompt follow-up.
  // Still reserve a turn for fresh work after two repeats in a row.
  const repeat=pack?.repeat&&firstToday&&!(reviewed&&recent[1]&&recent[1].newCount*2<recent[1].count);
  // When intact new papers have run out, an overdue full paper can clear
  // a backlog efficiently. Keep every third turn for short weak-point drills.
  const sweep=!rows.length&&retake&&retake.waiting>=retake.d.count*.7&&recent.slice(0,2).some(t=>t.count<10)&&
    !schedule.due.some(r=>r.rating<3&&r.overdue>=7);
  const full=retake&&!repeat&&(!pack||sweep||overdue&&(!lastReview||lastReview.count<10)||lastReview?.count<10&&retake.miss);
  const item=full?retake:pack||retake;
  const alternate=full?pack:retake;
  const lead=!!item&&(!rows.length||repeat||(!reviewed||days(schedule.today,last.day)>7)&&
    (close&&rows[0]?.strategy==='exam'?firstToday&&pack?.urgent:pack?.urgent||overdue||recent.length>=2&&!recent.slice(0,2).some(t=>t.newCount*2<t.count)));
  return {item,alternate,lead};
}
