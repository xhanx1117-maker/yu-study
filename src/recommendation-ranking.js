import {studyDay,validDay} from './study-events.js';

const coreExam=exam=>['국가직','지방직'].includes(exam);
const unique=rows=>[...new Map(rows.map(r=>[r.topic.key,r])).values()];

export function enrichPaper(item,profile,{opportunities,printed,held,priority,challenge,focusKey}){
  const fresh=item.d.count-item.previouslySeen,ratio=fresh/item.d.count;
  const checks=focusKey?[]:opportunities.filter(q=>q.signal==='check');
  const gaps=focusKey?[]:opportunities.filter(q=>q.signal==='gap');
  const verified=checks.some(q=>!q.clue);
  const difficult=opportunities.filter(q=>q.stretch).length;
  const common=unique(opportunities.filter(q=>q.topic&&q.frequency>=2&&['review','check','gap'].includes(q.signal)));
  const quick=challenge?item.challenges.map(q=>q.number):
    [...new Set([...item.links,...checks,...gaps].map(q=>q.number))].sort((a,b)=>a-b);
  // An isolated strong link in a mostly familiar paper should not displace
  // a useful full sitting. Still let the user pick that link on its own.
  const selective=ratio<.5;
  const core=priority.basic&&coreExam(priority.category);
  const newStyle=core&&['영어','국어'].includes(item.d.subject)&&item.heldYear>=2025;
  let adjustment=0;
  if(!focusKey&&!challenge){
    const weight=(qs,value)=>Math.min(3,unique(qs).reduce((sum,q)=>sum+(q.clue ? .4 : 1),0))*value;
    adjustment=weight(checks,8)+weight(gaps,2.5)+weight(common,1.5);
    if(profile.level==='stretch')adjustment+=Math.min(7,1.8*difficult);
    if(profile.level==='steady')adjustment+=(priority.basic?2:0)-Math.min(3,difficult*.5);
    for(const [label,w] of profile.feedback.weights){
      adjustment+=w*Math.min(10,opportunities.filter(q=>q.signal===label).length*2);
    }
  }
  // A prior print or save is not a grade. Use it only as a small tie-breaker.
  const score=item.score+adjustment-(printed?2*printed/item.d.count:0)-Math.min(12,held*4)+
    (newStyle?6:0);
  return {...item,score,opportunities,checks,gaps,common,verified,difficult,quick,held,printed,fresh,selective,core,newStyle,
    goalDay:priority.goalDay,goalRank:priority.target?.rank,level:profile.level,tests:profile.tests,
    confident:profile.confident,feedback:profile.feedback};
}

export function compareRecommendations(a,b,challenge,focusKey){
  let priority=0;
  if(!focusKey)priority=Number(a.selective)-Number(b.selective);
  if(!priority)priority=challenge?b.challengeTier-a.challengeTier:
    b.priorityHits.length-a.priorityHits.length||Number(b.directCount>0)-Number(a.directCount>0)||
    Number(b.verified)-Number(a.verified)||
    Number(b.checks.length>0||b.matches>0)-Number(a.checks.length>0||a.matches>0);
  return priority||b.score-a.score||b.notes-a.notes||b.heldYear-a.heldYear||a.d.id.localeCompare(b.d.id);
}

// Put one useful short alternative within reach of the comparison button.
// The top full paper and the user's "show another" order take precedence.
export function practiceAlternatives(rows){
  if(rows.length<4||rows[0].selective)return rows;
  const first=rows.slice(0,3);
  const at=rows.findIndex((item,i)=>i>=3&&item.selective&&item.quick.length&&(
    item.links.some(q=>q.direct&&!first.some(r=>r.links.some(link=>link.direct&&link.key===q.key)))||
    item.checks.some(q=>!q.clue&&!first.some(r=>r.checks.some(t=>t.topic.key===q.topic.key)))
  ));
  return at<0?rows:[...rows.slice(0,2),rows[at],...rows.slice(2,at),...rows.slice(at+1)];
}

// Reserve only intact originals matching a dated, upcoming target. Keep
// several comparable alternatives and never reserve the only direct match.
export function reservePapers(rows,now){
  const today=studyDay(now);
  const clean=rows.filter(r=>r.core&&!r.previouslySeen&&!r.printed&&!r.held&&r.status!=='부분 풀이'&&r.d.count>=10);
  const year=Number(today.slice(0,4));
  const candidates=clean.filter(r=>r.goalRank===0&&validDay(r.goalDay)&&r.goalDay>today&&!r.coachTitle&&
    r.heldYear<=year&&r.heldYear>=year-3)
    .sort((a,b)=>b.heldYear-a.heldYear||b.score-a.score);
  const days=candidates.length?(Date.parse(candidates[0].goalDay)-Date.parse(today))/86400000:0;
  const limit=days>90&&clean.length>=7?2:days>30&&clean.length>=4?1:0;
  const reserved=new Set();
  for(const item of candidates){
    if(reserved.size>=limit)break;
    const alternatives=clean.filter(r=>!reserved.has(r.id)&&r.id!==item.id);
    if(!alternatives.some(r=>r.goalRank===0))continue;
    if(item.newStyle&&!alternatives.some(r=>r.newStyle))continue;
    if(item.links.some(q=>q.direct&&!alternatives.some(r=>r.links.some(other=>other.direct&&q.key===other.key))))continue;
    if(item.checks.some(q=>!q.clue&&!alternatives.some(r=>r.checks.some(other=>other.topic.key===q.topic.key))))continue;
    reserved.add(item.id);
  }
  return {days,reserved:rows.filter(r=>reserved.has(r.id)),available:rows.filter(r=>!reserved.has(r.id))};
}
