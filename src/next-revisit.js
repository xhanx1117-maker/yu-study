import {analysisArchive,baseAttempt,gradeWeight,paperOmissions,fullyOmitted} from './analysis-policy.js';
import {dimensions} from './exam-sittings.js';
import {recommendationFilter} from './question-scope.js';
import {filenameDate} from './exam-identity.js';
import {classifyExam} from './exam-catalog.js';
import {recommendationMapping,recommendationScope} from './next-paper.js';
import {comparable,matchTopics,skillKey} from './recommendation-focus.js';
import {policySubject,reviewInfo} from './source-review.js';
import {studyDay} from './study-events.js';
import {memorySchedule,nextGoalDay,practiceTurns} from './next-memory.js';
import {applyRecallDoubts} from './daily-study.js';

const days=(a,b)=>Math.round((Date.parse(a)-Date.parse(b))/86400000);
const itemId=(d,n)=>d.id+'#'+n;

// A restored file can have lost its import date. Only trust an original
// prefix that the normal importer recognizes for the same exam.
function originalDay(d,paper){
  if(typeof d.filename!=='string'||d.reviewReasons?.length||d.practicePaper||d.generatedItem||d.type==='모의고사')return '';
  const day=filenameDate(d.filename);
  if(!day||day.slice(0,4)!==String(d.year)||[d.date,d.examDate,paper?.date,paper?.examDate].some(v=>v&&v!==day))return '';
  const hint=classifyExam(d.filename);
  if(hint.date!==day||hint.year!==String(d.year)||hint.subject!==d.subject||hint.reviewReasons?.length||hint.type!=='기출문제지')return '';
  const stored=dimensions(d),parsed=dimensions(hint);
  return parsed.exam&&parsed.exam===stored.exam&&parsed.grade===stored.grade?day:'';
}

// Only replay true observations. A visit, a print receipt or a manually marked
// 'solved' sitting is not enough to infer the answers or an FSRS rating.
export function revisitPool({archive:s,papers,subject,plan,files,index,profiles=new Map(),booklets=new Map(),now,lib,expanded=false}){
  const today=studyDay(now),goalDay=nextGoalDay(s,today);
  const scoped=analysisArchive(s);
  const outside=recommendationFilter(s,index,profiles);
  const reviewOnly=new Map();
  const {byDoc,originals,sitting,knownFiles,years,excluded,candidate}=recommendationScope(s,{subject},papers,index,now,'auto',reviewOnly);
  const docs=new Map(originals.filter(d=>!d.deleted&&!d.libraryHidden).map(d=>[d.id,d]));
  const banned=new Set();
  const questions=new Map((scoped.questions||[]).map(q=>[q.id,q]));
  const tags=new Map((s.bankTags||[]).filter(t=>!t.subject||t.subject===subject).map(t=>[t.id,t]));
  const catalog=new Map(),groups=new Map(),skipped=new Set();
  for(const d of originals){
    const info=index.paperFor(d),bank=info?.id||d.officialPaperId||d.id;
    const copy=booklets.get(d.id)?.id;
    if(sitting(d).keys.some(k=>excluded.has(k))){skipped.add(d.id);if(copy)banned.add(copy)}
    catalog.set(d.id,{bank,copy,weight:gradeWeight(d,info)});
  }
  const identity=d=>catalog.get(d.id).copy||sitting(d).id;
  const withheld=new Set(),starts=new Map();
  for(const d of docs.values()){
    const day=originalDay(d,index.paperFor(d));
    if(day)starts.set(d.id,day);
  }
  for(const a of scoped.sessions){
    const d=docs.get(a.doc);
    if(!d||a.kind==='worksheet')continue;
    const start=starts.get(d.id);
    if(fullyOmitted(a.grading,d.count)||start&&a.grading?.confirmed&&studyDay(a.solvedAt||a.grading.updated||a.date)<start)
      withheld.add(a.id);
  }
  const observations=(plan.observations?.()||[]).filter(e=>e.subject===subject&&docs.has(e.doc)&&e.day<=today&&
    !withheld.has(e.session)&&!outside(docs.get(e.doc),e.number)&&(!starts.has(e.doc)||e.day>=starts.get(e.doc)));
  const exemplar=new Map(),gradedItems=new Set(),gradedSessions=new Set();
  for(const e of observations){
    exemplar.set(e.id,e);
    const year=reviewOnly.get(e.doc);
    // Diagnosis emits grade only for confirmed, included, non-omitted answers.
    if(!year||e.kind!=='grade'||!e.session||e.weight===0||!(e.day>=year+'-01-01'))continue;
    gradedItems.add(e.id);
    gradedSessions.add(e.session);
  }
  const allowed=new Map(),clues=new Map();
  let mapping;
  function indexClues(){
    mapping=recommendationMapping(s,{subject},byDoc,profiles,index);
    for(const e of observations){
      const q=plan.active?.get(e.id),doc=docs.get(e.doc);
      if(!q||!(q.score>0)||q.group.unit.theme||q.group.unit.concept)continue;
      if(e.kind!=='wrong'&&(e.kind!=='grade'||e.correct))continue;
      const row=mapping(doc).get(e.number);
      if(!row||row.hold||row.unclassified)continue;
      for(const concept of row.concepts){
        const key=comparable(concept);
        if(!clues.has(key))clues.set(key,new Set());
        clues.get(key).add(identity(doc));
      }
    }
  }
  function related(d){
    // A completed paper must not establish its own cross-grade relevance.
    const id=identity(d);
    const ranked=(plan.ranked||[]).filter(t=>t.items.some(q=>{
      const doc=docs.get(exemplar.get(q.id)?.doc);
      return doc&&identity(doc)!==id;
    }));
    const match=matchTopics({ranked,trends:plan.trends},subject);
    if(!mapping)indexClues();
    function linked(concept){
      const sources=clues.get(comparable(concept));
      return sources&&(sources.size>1||!sources.has(id));
    }
    for(const [n,row] of mapping(d)){
      if(n<1||n>d.count||row.hold||row.unclassified||outside(d,n))continue;
      if(match(row)||row.concepts.some(linked))return true;
    }
    return false;
  }
  function available(d){
    if(!d||!docs.has(d.id)||!files.has(d.hash)||skipped.has(d.id)||banned.has(catalog.get(d.id).copy))return false;
    if(!years.has(d.id)&&!reviewOnly.has(d.id))return false;
    if(!allowed.has(d.id)){
      const priority=candidate(d,dimensions(d),expanded);
      allowed.set(d.id,!!priority&&(!priority.needsTopic||related(d)));
    }
    return allowed.get(d.id);
  }
  function profile(d,n){
    const {bank}=catalog.get(d.id);
    if(!groups.has(bank))groups.set(bank,new Map((profiles.get(bank)||[]).map(r=>[r.number,r])));
    return groups.get(bank).get(n);
  }
  function keyFor(d,n){
    const {bank}=catalog.get(d.id);
    const row=profile(d,n),group=tags.get(bank+'-Q'+n)?.group||row?.group;
    if(group)return 'group:'+group;
    if(row?.content)return 'content:'+row.content;
    return (d.hash&&!(knownFiles.get(d.hash)?.size>1)?d.hash:bank)+'#'+n;
  }
  function held(d,n){
    if(outside(d,n))return true;
    const q=questions.get(itemId(d,n)),t=tags.get(catalog.get(d.id).bank+'-Q'+n);
    return policySubject(subject)&&reviewInfo(q?.lawReview?q:t,d).blocked;
  }
  // Chronological grades. An alternate edition can have another group
  // but the same complete question. A shared reading is not a new context
  // either. Preserve both actual grades and their separate retry schedules.
  const readings=new Set(),bodies=new Set();
  const events=applyRecallDoubts(observations,s,docs,subject).map(e=>{
    const passage=plan.passage?.(e.doc,e.number),body=profile(docs.get(e.doc),e.number)?.content;
    const known=passage&&readings.has(passage)||body&&bodies.has(body);
    if(passage)readings.add(passage);
    if(body)bodies.add(body);
    return known&&e.fresh&&e.correct?{...e,fresh:false}:e;
  });
  for(const r of scoped.reviews||[]){
    if(r.outcome!=='△'||r.worksheetAttempt||!exemplar.has(r.q))continue;
    const ref=exemplar.get(r.q);
    if(withheld.has(r.session)||starts.has(ref.doc)&&studyDay(r.date)<starts.get(ref.doc))continue;
    events.push({...ref,kind:'review',time:r.date,day:studyDay(r.date),correct:true,uncertain:true,
      sample:undefined,session:undefined,fresh:false});
  }
  const history=memorySchedule(events,{today,goalDay,lib,pace:plan.pace,keyOf:e=>keyFor(docs.get(e.doc),e.number)});
  const byKey=new Map(history.map(r=>[r.key,r]));
  const eligible=history.filter(r=>{
    const e=r.latest,d=docs.get(e.doc);
    if(!available(d)||e.number>d.count||e.number<1||held(d,e.number))return false;
    if(reviewOnly.has(d.id)&&!gradedItems.has(e.id))return false;
    const q=questions.get(e.id);
    return q?.status!=='숙지 완료';
  });
  const due=eligible.filter(r=>r.overdue>=0&&r.last<today);
  const future=eligible.filter(r=>r.due>today).map(r=>r.due).sort()[0];
  const attempts=new Map(),latest=new Map(),pending=new Set(),turns=practiceTurns(observations,today);
  const included=new Set(scoped.sessions.map(a=>a.id));
  const countTurns=new Map(turns.map(t=>[t.id,t]));
  // A re-test starts a clean attempt on the original. Never turn a
  // partially marked paper into an empty new one or switch booklets on it.
  for(const a of s.sessions||[]){
    const d=docs.get(a.doc);
    if(!d||a.kind==='worksheet')continue;
    const t=a.solvedAt||a.grading?.updated||a.date,day=studyDay(t);
    if(!day||day>today)continue;
    const key=identity(d);
    const g=a.grading;
    if(g?!g.confirmed:!a.solvedAt){
      if(d.session===a.id&&(g||s.events?.some(e=>e.session===a.id)))pending.add(key);
      continue;
    }
    if(!included.has(a.id)||withheld.has(a.id))continue;
    const prev=latest.get(key);
    if(!prev||prev.t<t)latest.set(key,{t,day,d,a});
    if(!g?.confirmed)continue;
    if(!attempts.has(key))attempts.set(key,new Map());
    const chosen=attempts.get(key),quality=countTurns.get(baseAttempt(a.id)+'|'+subject);
    const blanks=paperOmissions(g)?.size||0;
    const uncertain=Math.max((g.wrong?.length||0)-blanks,quality?.misses||0);
    const trouble=uncertain/Math.max(d.count-blanks,1);
    const old=chosen.get(day);
    if(!old||old.trouble<trouble)chosen.set(day,{day,trouble});
  }
  const retakes=[];
  for(const [id,r] of latest){
    const {d,day,a}=r;
    if(pending.has(id)||!available(d)||d.count<10||d.count>100||a.grading&&a.grading.total!==d.count)continue;
    if(reviewOnly.has(d.id)&&(!a.grading?.confirmed||!gradedSessions.has(a.id)))continue;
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
  const resume=refs=>resumeOrder(scoped.worksheets,refs);
  const passageOf=(d,n)=>plan.passage?.(d.id,n);
  const bodyOf=(d,n)=>profile(d,n)?.content;
  return {today,turns,goalDay,due,future,history,retakes,docs,keyFor,available,passageOf,bodyOf,readings,resume,outside};
}

// A change in overdue order alone must not start another board. Only
// reorder the current pool, never restore a reference from an old sheet.
function resumeOrder(sheets,refs){
  const byId=new Map(refs.map(r=>[r.doc+'#'+r.number,r]));
  let active;
  for(const sheet of sheets||[]){
    if(sheet.practiceOrigin!=='next'||!sheet.practiceRunId||sheet.refs?.length!==refs.length)continue;
    if(!sheet.attempts?.some(a=>a.board&&!a.confirmed&&!a.gradedSubject&&a.wrong?.length===0&&!a.uncertain?.length))continue;
    const order=sheet.refs.map(r=>byId.get(r.doc+'#'+r.number));
    if(order.includes(undefined)||new Set(order).size!==refs.length)continue;
    if(active&&order.some((r,i)=>r!==active[i]))return refs;
    active=order;
  }
  return active||refs;
}

// Keep one small round heterogeneous. Repeated misses get first pick;
// a topic cannot fill the entire session if other topics are due.
function reviewSet(schedule,rows){
  const {due,docs,keyFor}=schedule;
  if(!due.length)return;
  const chosen=[],used=new Set(),perTopic=new Map(),bodies=new Set(),readings=new Set(schedule.readings);
  const add=r=>{
    const body=schedule.bodyOf?.(docs.get(r.latest.doc),r.latest.number);
    if(used.has(r.key)||body&&bodies.has(body))return false;
    if(body)bodies.add(body);
    chosen.push(r);used.add(r.key);
    if(r.topic)perTopic.set(r.topic,1+(perTopic.get(r.topic)||0));
    return true;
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
  const targets=new Map();
  for(const r of chosen){
    if(!r.priorRisk)continue;
    const u=r.latest.groups?.at(-1);
    if(!u?.theme&&!u?.concept)continue;
    const key=u.theme||u.key;
    if(!targets.has(key))targets.set(key,new Set());
    if(u.concept)targets.get(key).add(skillKey(u.theme,u.concept));
  }
  // A direct chapter hit may still be a different skill. A doubtful
  // correct answer has a check, often without a wrong-note link.
  function transferTarget(q,topic){
    if(topic?.kind==='발문 단서'||!q.direct&&(!q.check||q.clue))return;
    for(const [key,skills] of targets){
      if(q.direct&&q.key!==key)continue;
      if(skills.size){
        if(skills.has(topic?.specific||topic?.key))return key;
      }else if(q.direct||topic?.key==='theme:'+key)return key;
    }
  }
  let transfer=0;
  // Keep intact test papers for the final weeks. A matched *other*
  // question can check transfer without rehearsing the original again.
  if(targets.size&&(!schedule.goalDay||days(schedule.goalDay,schedule.today)>14)){
    // Borrow only from the supplied fresh ranking (strict administration years).
    // Prefer an already split paper, otherwise keep the supplied ranking.
    const sources=rows.filter(r=>!r.held&&r.core&&(r.links?.length||r.checks?.length)&&docs.has(r.d.id)&&schedule.available(r.d))
      .sort((a,b)=>Number(b.previouslySeen>0)-Number(a.previouslySeen>0));
    for(const row of sources){
      const topics=new Map(row.opportunities?.map(q=>[q.number,q.topic]));
      for(const q of [...(row.links||[]),...(row.checks||[])]){
        if(schedule.outside?.(row.d,q.number))continue;
        const target=transferTarget(q,topics.get(q.number));
        if(!target)continue;
        const k=keyFor(row.d,q.number);
        const passage=schedule.passageOf?.(row.d,q.number),body=schedule.bodyOf?.(row.d,q.number);
        if(used.has(k)||passage&&readings.has(passage)||body&&bodies.has(body))continue;
        if(passage)readings.add(passage);
        if(body)bodies.add(body);
        used.add(k);targets.delete(target);
        refs.push({doc:row.d.id,number:q.number});transfer++;
        if(transfer>=2||!targets.size)break;
      }
      if(transfer>=2||!targets.size)break;
    }
  }
  if(oldest.length>6)for(const r of oldest){
    if(refs.length>=8)break;
    if(add(r))refs.push({doc:r.latest.doc,number:r.latest.number});
  }
  const misses=chosen.filter(r=>r.miss).length;
  return {type:'review',id:'review:'+schedule.today+':'+chosen[0].latest.subject,refs:schedule.resume?.(refs)||refs,misses,transfer,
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
