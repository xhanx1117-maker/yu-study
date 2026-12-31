import {studyDay,validDay} from './study-events.js';

const coreExam=exam=>['국가직','지방직'].includes(exam);
const unique=rows=>[...new Map(rows.map(r=>[r.topic.key,r])).values()];

export const goals={auto:'자동 추천',weak:'약점 보완',exam:'실전 대비',gap:'학습 공백',challenge:'고난도 도전'};

const strong=r=>r.links.some(t=>t.direct&&t.core!==false);
const intact=r=>r.core&&!r.previouslySeen&&!r.printed&&!r.held&&!r.outside&&r.status!=='부분 풀이'&&r.d.count>=10;
const examFit=r=>Math.round((r.fit?.percent||0)/10)+(r.newStyle?16:0)+(r.core?16:0)+
  (r.goalRank===0?24:r.goalRank===1?8:0)+r.heldYear*2-(r.printed?4:0);
const gaps=r=>new Set(r.gaps.filter(q=>!q.clue).map(q=>q.topic.key)).size;
export function chooseGoal(rows,now){
  const today=studyDay(now);
  const near=rows.some(r=>intact(r)&&r.goalRank===0&&validDay(r.goalDay)&&
    r.goalDay>=today&&Date.parse(r.goalDay)-Date.parse(today)<=14*86400000);
  if(near)return {goal:'exam',why:'목표 시험이 2주 안에 있어요. 한 회를 시간에 맞춰 풀어 보세요.'};
  if(rows.some(r=>!r.selective&&(strong(r)||r.verified)))return {goal:'weak',why:'틀렸거나 확신이 부족했던 주제를 새 문제에 적용해 보세요.'};
  if(rows.some(r=>gaps(r)))return {goal:'gap',why:'자주 나왔지만 아직 풀지 않은 주제가 있어요.'};
  if(rows.some(r=>r.links.some(t=>t.kind!=='보조 테마'&&t.core!==false)||r.checks.some(t=>t.core!==false)))return {goal:'weak',why:'이전 풀이와 연결된 문항을 먼저 확인해 보세요.'};
  if(rows.some(r=>r.level==='stretch'&&r.challengeTier>=2&&r.core&&!r.selective))return {goal:'challenge',why:'최근 첫 풀이가 안정적이라 도전 문항을 골랐어요.'};
  return {goal:'exam',why:'새 문제를 한 회 풀어 과목별 기준을 잡아 보세요.'};
}

export function goalRanking(rows,mode,now){
  const choice=mode==='auto'?chooseGoal(rows,now):{goal:mode};
  const {goal,why}=choice;
  const result=[];
  for(const r of rows){
    let quick=r.quick,opportunities=r.opportunities;
    if(goal==='exam'){
      // A timed original needs its whole question set, with no unresolved
      // review holds or partly completed attempts.
      if(!r.core||r.previouslySeen||r.held||r.outside||r.status==='부분 풀이'||r.d.count<10)continue;
      quick=[];
    }
    if(goal==='gap'){
      if(!gaps(r))continue;
      quick=r.gaps.filter(q=>!q.clue).map(q=>q.number);
    }
    if(goal==='challenge'&&mode==='auto'){
      if(r.challengeTier<2||r.selective||!r.core)continue;
      quick=r.challenges.map(t=>t.number);
      opportunities=r.opportunities.map(q=>({...q,signal:quick.includes(q.number)?'challenge':'ordinary'}));
    }
    result.push({...r,quick,opportunities,strategy:goal,automatic:mode==='auto',why});
  }
  if(!result.length&&mode==='auto')return rows.map(r=>({...r,strategy:'weak',automatic:true,why:'온전한 실전 원본이 부족해 남아 있는 새 문제를 골랐어요.'}));
  if(goal==='weak')return result;
  return result.sort((a,b)=>{
    if(goal==='exam')return Number(intact(b))-Number(intact(a))||examFit(b)-examFit(a)||
      b.fresh-a.fresh||b.notes-a.notes||b.heldYear-a.heldYear||a.d.id.localeCompare(b.d.id);
    if(goal==='gap')return gaps(b)-gaps(a)||Number(b.core)-Number(a.core)||
      b.quick.length-a.quick.length||b.heldYear-a.heldYear||a.d.id.localeCompare(b.d.id);
    return compareRecommendations(a,b,true,'');
  });
}

export function enrichPaper(item,profile,{opportunities,printed,held,priority,challenge,focusKey}){
  const fresh=item.d.count-item.previouslySeen,ratio=fresh/item.d.count;
  const checks=focusKey?[]:opportunities.filter(q=>q.signal==='check');
  const gaps=focusKey?[]:opportunities.filter(q=>q.signal==='gap');
  const verified=checks.some(q=>!q.clue&&q.core!==false);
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
    const weight=(qs,value)=>Math.min(3,unique(qs).reduce((sum,q)=>sum+(q.clue || q.core===false ? .4 : 1),0))*value;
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
    b.priorityHits.length-a.priorityHits.length||Number(strong(b))-Number(strong(a))||
    Number(b.verified)-Number(a.verified)||Number(b.directCount>0)-Number(a.directCount>0)||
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
  const clean=rows.filter(intact);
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
