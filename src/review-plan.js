import {studyDay} from './study-events.js';

const dayMs=86400000;
const stamp=day=>Date.parse(day+'T12:00:00Z');

export function reviewQueue(rows,reviews,today=studyDay(new Date())) {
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
    if(row.doc.deleted || row.question.status==='숙지 완료')continue;
    const lastWrong=day(row.latest);
    if(!lastWrong)continue;
    const outcomes=(byQuestion.get(row.id)||[]).filter(r=>['정답','오답'].includes(r.outcome) && r.date>=row.latest)
      .sort((a,b)=>a.date.localeCompare(b.date));
    let streak=0;
    for(const r of outcomes)streak=r.outcome==='정답'?streak+1:0;
    const anchor=day(outcomes.at(-1)?.date)||lastWrong;
    const intervals=row.count>1?[1,2,5,10,21]:[1,3,7,14,30];
    const interval=intervals[Math.min(streak,intervals.length-1)];
    const time=stamp(anchor)+interval*dayMs;
    const due=new Date(time).toISOString().slice(0,10);
    const late=Math.round((todayStamp-time)/dayMs);
    result.push({row,due,late,streak,interval});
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
