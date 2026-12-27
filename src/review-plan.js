import {examList} from './exam-list.js';
import {performanceIndex} from './performance.js';
import {analysisArchive,evidenceFor,evidenceSample} from './analysis-policy.js';
import {studyDay} from './study-events.js';
import {gradeSummary,uncertainNumbers} from './paper-grading.js';

const dayMs=86400000;
const stamp=day=>Date.parse(day+'T12:00:00Z');

// Worksheets already persist reviews by source. Only add results for raw
// papers here, and only for actual notebook questions. Avoid double credit.
export function reviewEvidence(s,rows){
  s=analysisArchive(s);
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
      const sample=evidenceSample(a.grading,n);
      reviews.push({q:row.id,date,outcome:flags.has(n)||sample?.assisted||sample?.doubt?'△':'정답',sample});
    }
  }
  for(const w of s.worksheets||[])for(const a of w.attempts)if(a.confirmed){
    for(const n of a.uncertain||[]){
      const r=w.refs[n-1];if(lookup.has(r.doc))reviews.push({q:r.doc+'#'+r.number,date:a.confirmedAt||a.updated,outcome:'△'});
    }
  }
  // Manual and worksheet grades already have a review entry. Preserve one outcome per day.
  const assisted=new Set();
  for(const w of s.worksheets||[])for(const a of w.attempts)if(a.confirmed&&(a.pace||a.answerExposure)){
    w.refs.forEach((r,i)=>{
      const sample=evidenceSample(a,i+1);
      if(sample?.assisted||sample?.doubt)assisted.add(a.id+'|'+r.doc+'#'+r.number);
    });
  }
  return assisted.size?reviews.map(r=>r.outcome==='정답'&&assisted.has(r.worksheetAttempt+'|'+r.q)?{...r,outcome:'△'}:r):reviews;
}

// Calibrate only on next-day-or-later, distinct question/day observations.
// Queries are as of the anchor, so tomorrow's attempt cannot retroactively
// postpone a review already scheduled for today.
function reviewCalibration(rows,byQuestion,today,day){
  const history=new Map();
  for(const row of rows){
    const subject=row.doc.subject;
    if(!subject)continue;
    const first=day(row.latest);
    if(!first||first>today)continue;
    const dates=new Map();
    for(const r of byQuestion.get(row.id)||[]){
      const d=day(r.date);
      if(!d||d<=first||d>today||!['정답','오답','△'].includes(r.outcome))continue;
      const credit=r.outcome==='정답'?1:0;
      dates.set(d,Math.min(dates.get(d)??1,credit));
    }
    if(!history.has(subject))history.set(subject,new Map());
    const group=history.get(subject);
    if(row.count>1){
      // A recurrence is evidence of forgetting even if a worksheet has no
      // separate review record. De-duplicate its manual and printed copies.
      const days=[...new Set((row.events||[]).map(e=>day(e.date)).filter(d=>d&&d<=today))].sort();
      for(const d of days.slice(1))dates.set(d,0);
    }
    for(const [d,credit] of dates){
      const value=group.get(d)||{n:0,success:0};
      value.n++;value.success+=credit;group.set(d,value);
    }
  }
  const cache=new Map();
  return (subject,anchor)=>{
    const key=subject+'|'+anchor;
    if(cache.has(key))return cache.get(key);
    const since=stamp(anchor)-90*dayMs;
    let n=0,success=0,days=0;
    for(const [d,v] of history.get(subject)||[])if(d<=anchor&&stamp(d)>since){
      n+=v.n;success+=v.success;days++;
    }
    const rate=(success+6.4)/(n+8);
    const factor=n<12||days<3?1:Math.max(.7,Math.min(1.25,1+1.5*(rate-.8)));
    cache.set(key,factor);
    return factor;
  };
}

// Same-topic generalisation is a modest adjustment. A single retake,
// an advanced drill or an answer read in advance cannot lengthen the interval.
export function reviewAdjustment(archive,today,profiles){
  const s=analysisArchive(archive),index=performanceIndex(s);
  const independent=index.independent(today,profiles);
  const evidence=evidenceFor(s,index.docs),peers=new Map(),blocked=new Map();
  const key=r=>r.theme||r.concept?JSON.stringify([r.subject,r.theme,r.concept]):'';
  for(const a of index.attempts){
    if(a.day>today)continue;
    for(const q of a.entries){
      if(q.wrong||q.flag||index.trainingHolds.get(q)==='unconfirmed'){
        if(!blocked.has(q.key))blocked.set(q.key,[]);
        blocked.get(q.key).push(a.day);
      }
      if(!independent(q)||index.trainingHolds.has(q))continue;
      const k=key(q);
      if(!k)continue;
      const m=evidence(q.doc,q.number,a.id,q.serial,a.sheet);
      if(m.weight<.75||m.sample?.assisted)continue;
      if(!peers.has(k))peers.set(k,[]);
      peers.get(k).push({key:q.key,day:a.day,clean:!q.wrong&&!q.flag});
    }
  }
  const exam=examList(s.targetExam).map(t=>t?.day).filter(d=>d&&d>=today).sort()[0];
  return (row,wrong,anchor)=>{
    const r=index.describe(row.doc,row.question.number);
    const list=r&&peers.get(key(r));
    const start=stamp(wrong),end=stamp(anchor);
    let n=0,clean=0,peer=1,cap;
    if(list)for(const q of list){
      if(q.key===r.key||q.day<=wrong||q.day>anchor||end-stamp(q.day)>60*dayMs)continue;
      if(q.clean&&blocked.get(q.key)?.some(day=>day>=q.day&&day<=anchor))continue;
      n++;if(q.clean)clean++;
    }
    if(n>=3)peer=clean/n<=.5 ? .75 :clean===n&&n>=4?1.2:1;
    if(exam&&stamp(exam)-start<=60*dayMs&&stamp(exam)-stamp(today)<=14*dayMs){
      const left=Math.round((stamp(exam)-end)/dayMs);
      // Spread the last check over three days. Never pull it before tomorrow
      // relative to the latest confirmed answer or past the ordinary due date.
      if(left>=1)cap=Math.max(1,left-1-(r?.number||0)%3);
    }
    return {peer,cap,n,clean};
  };
}
export function reviewQueue(rows,reviews,today=studyDay(new Date()),{includePaused=false,archive}={}) {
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
  const adaptation=reviewCalibration(rows,byQuestion,today,day);
  let adjust;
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
    let boundary=lastWrong,immediate=false;
    for(const r of outcomes){
      if(r.outcome!=='정답'){daysPassed.clear();boundary=day(r.date);immediate=false;continue}
      if(day(r.date)>boundary)daysPassed.add(day(r.date));else immediate=true;
    }
    const streak=daysPassed.size,anchor=day(outcomes.at(-1)?.date)||lastWrong;
    const state=evidence.findLast(r=>r.status)?.status||(!row.count||row.count<=1?row.question.status:'');
    const stage=streak>=4&&stamp(anchor)-stamp(lastWrong)>=30*dayMs?'장기 숙지':streak?'재풀이 성공':immediate?'당일 확인':
      ['이해 완료','부분 이해'].includes(state)?state:'미복습';
    const intake=!streak&&!paused&&stage==='미복습'&&lastWrong===today;
    const lastReview=day(evidence.at(-1)?.date)||null;
    const intervals=row.count>1?[1,2,5,10,21]:[1,3,7,14,30];
    const baseline=intervals[Math.min(streak,intervals.length-1)];
    const factor=streak?adaptation(row.doc.subject,anchor):1;
    adjust??=streak&&archive?reviewAdjustment(archive,today):undefined;
    const personal=adjust&&streak?adjust(row,lastWrong,anchor):null;
    const normal=Math.max(1,Math.round(baseline*factor*(personal?.peer||1)));
    const interval=Math.min(normal,personal?.cap??Infinity);
    const time=stamp(anchor)+interval*dayMs;
    const due=new Date(time).toISOString().slice(0,10);
    const late=Math.round((todayStamp-time)/dayMs);
    result.push({row,due,late,streak,interval,baseline,adapted:interval!==baseline,compressed:interval<normal,peer:personal?.peer||1,stage,intake,paused,lastReview,lastWrong,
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
