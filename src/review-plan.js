import {studyDay} from './study-events.js';
import {gradeSummary,uncertainNumbers} from './paper-grading.js';

const dayMs=86400000;
const stamp=day=>Date.parse(day+'T12:00:00Z');

// Worksheets already persist reviews by source. Only add results for raw
// papers here, and only for actual notebook questions. Avoid double credit.
export function reviewEvidence(s,rows){
  const lookup=new Map(),reviews=[...(s.reviews||[])];
  for(const row of rows){
    if(!lookup.has(row.doc.id))lookup.set(row.doc.id,[]);
    lookup.get(row.doc.id).push(row);
  }
  for(const a of s.sessions||[]){
    if(a.kind==='worksheet'||!lookup.has(a.doc)||!gradeSummary(a))continue;
    const date=a.solvedAt||a.grading.updated||a.date,wrong=new Set(a.grading.wrong),flags=uncertainNumbers(a);
    for(const row of lookup.get(a.doc)){
      const n=row.question.number;
      if(n>a.grading.total||Date.parse(date)<=Date.parse(row.latest)||wrong.has(n))continue;
      reviews.push({q:row.id,date,outcome:flags.has(n)?'△':'정답'});
    }
  }
  for(const w of s.worksheets||[])for(const a of w.attempts)if(a.confirmed){
    for(const n of a.uncertain||[]){
      const r=w.refs[n-1];if(lookup.has(r.doc))reviews.push({q:r.doc+'#'+r.number,date:a.confirmedAt||a.updated,outcome:'△'});
    }
  }
  return reviews;
}

export function reviewQueue(rows,reviews,today=studyDay(new Date()),{includePaused=false}={}) {
  const byQuestion=new Map(),days=new Map(),todayStamp=stamp(today);
  function day(time){
    if(!time)return '';
    if(!days.has(time))days.set(time,studyDay(time));
    return days.get(time);
  }
  for(const review of reviews){
    if(!byQuestion.has(review.q))byQuestion.set(review.q,[]);
    byQuestion.get(review.q).push(review);
  }
  const result=[];
  for(const row of rows){
    const paused=row.question.status==='숙지 완료';
    if(row.doc.deleted||paused&&!includePaused)continue;
    const lastWrong=day(row.latest);
    if(!lastWrong||lastWrong>today)continue;
    const evidence=(byQuestion.get(row.id)||[]).filter(r=>Date.parse(r.date)>=Date.parse(row.latest)&&day(r.date)<=today)
      .sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
    const outcomes=evidence.filter(r=>['정답','오답','△'].includes(r.outcome));
    const daysPassed=new Set();
    for(const r of outcomes){
      if(r.outcome==='정답')daysPassed.add(day(r.date));else daysPassed.clear();
    }
    const streak=daysPassed.size,anchor=day(outcomes.at(-1)?.date)||lastWrong;
    const state=evidence.findLast(r=>r.status)?.status||(!row.count||row.count<=1?row.question.status:'');
    const stage=streak>=4&&stamp(anchor)-stamp(lastWrong)>=30*dayMs?'장기 숙지':streak?'재풀이 성공':
      ['이해 완료','부분 이해'].includes(state)?state:'미복습';
    const intake=!streak&&!paused&&stage==='미복습'&&lastWrong===today;
    const lastReview=day(evidence.at(-1)?.date)||null;
    const intervals=row.count>1?[1,2,5,10,21]:[1,3,7,14,30];
    const interval=intervals[Math.min(streak,intervals.length-1)];
    const time=stamp(anchor)+interval*dayMs;
    const due=new Date(time).toISOString().slice(0,10);
    const late=Math.round((todayStamp-time)/dayMs);
    result.push({row,due,late,streak,interval,stage,intake,paused,lastReview,lastWrong,
      failedLater:outcomes.some(r=>r.outcome==='오답'&&Date.parse(r.date)>Date.parse(row.latest)),
      lastOutcome:outcomes.at(-1)?.outcome||null});
  }
  return result.sort((a,b)=>b.late-a.late||b.row.count-a.row.count||a.row.id.localeCompare(b.row.id));
}

export function weakThemes(rows,today=studyDay(new Date())) {
  const groups=new Map();
  for(const row of rows){
    if(row.doc.deleted)continue;
    const theme=row.linked[0],id=JSON.stringify([row.doc.subject,theme?.id||'']);
    if(!groups.has(id))groups.set(id,{id:theme?.id||'',subject:row.doc.subject,
      title:theme?[theme.number,theme.title].filter(Boolean).join(' '):'미분류',rows:[],events:0,repeated:0,recent:0});
    const group=groups.get(id);group.rows.push(row);group.events+=row.count;
    if(row.count>1)group.repeated++;
    for(const event of row.events){
      const day=studyDay(event.date),age=(stamp(today)-stamp(day))/dayMs;
      if(age>=0&&age<7)group.recent++;
    }
  }
  return [...groups.values()].sort((a,b)=>b.repeated-a.repeated||b.recent-a.recent||b.events-a.events);
}
