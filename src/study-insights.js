// Keep full grading (one result per position) separate from notebook events
// (at most one entry per source question per session). Never infer the reason
// for their difference by subtracting two aggregates.
export function auditAttempts(events,start,stop,subject){
  const misses=new Map(),entries=[],grades=new Map();
  for(let i=start;i<stop;i++){
    const e=events[i];if(subject&&e.subject!==subject)continue;
    if(e.kind==='wrong'){entries.push(e);continue}
    if(e.kind!=='grade')continue;
    if(!e.correct&&e.session){
      const id=e.session+'\n'+e.id;
      misses.set(id,(misses.get(id)||0)+1);
    }
    // A comparable change requires the same question at two different times.
    const old=grades.get(e.key);
    if(!old)grades.set(e.key,{first:e,last:e});
    else if(old.last.time!==e.time)old.last=e;
  }
  const counts={matched:0,partial:0,individual:0,sheet:0,graded:0};
  for(const e of entries){
    const id=e.session+'\n'+e.id,remaining=misses.get(id)||0;
    if(remaining){
      counts.matched++;misses.set(id,remaining-1);
    }else counts[e.source||'individual']++;
  }
  counts.unlinked=[...misses.values()].reduce((sum,n)=>sum+n,0);
  const retest={tested:0,before:0,after:0,improved:0,lost:0};
  for(const {first,last} of grades.values()){
    if(first===last)continue;
    retest.tested++;
    if(first.correct)retest.before++;
    if(last.correct)retest.after++;
    if(!first.correct&&last.correct)retest.improved++;
    if(first.correct&&!last.correct)retest.lost++;
  }
  return {counts,retest};
}

export const levels=[
  ['urgent','집중 보완'],['review','복습 권장'],['light','기록 부족'],['empty','기록 없음'],['stable','안정']
];
export function coverageSummary(result){
  // Denominator is textbook themes. Never count a child concept a second time.
  const themes=result.groups.filter(g=>g.unit.theme&&!g.unit.concept);
  const pending=new Map(),details=new Map();
  for(const topic of result.plan.ranked){
    const unit=topic.group.unit;
    details.set(unit.key,{count:topic.items.length,repeat:topic.repeated,score:topic.score});
    if(!unit.theme)continue;
    const item=pending.get(unit.theme)||{count:0,score:0,repeat:0};
    item.count+=topic.items.length;item.repeat+=topic.repeated;item.score+=topic.score;
    pending.set(unit.theme,item);
  }
  const totals=Object.fromEntries(levels.map(([id])=>[id,0]));
  function rowFor(g){
    const hit=g.unit.concept||!g.unit.theme?details.get(g.unit.key):pending.get(g.unit.theme);
    const level=hit?(hit.repeat||hit.count>=2?'urgent':'review'):
      !g.answered.size?'empty':g.marked.size>=3&&g.correct/g.tested>=.9?'stable':
      g.marked.size<3?'light':'review';
    return {g,level,score:hit?.score||0,count:hit?.count||0};
  }
  const rows=themes.map(rowFor);
  for(const {level} of rows)totals[level]++;
  const order=levels.map(([id])=>id);
  const priority=rows.slice().sort((a,b)=>order.indexOf(a.level)-order.indexOf(b.level)||b.score-a.score);
  return {rows,priority,totals,rowFor,studied:rows.length-totals.empty};
}

export function priorityReason(t,baseline){
  const g=t.group,parts=[];
  if(t.repeated)parts.push('같은 문항을 다시 틀린 기록 '+t.repeated+'문항');
  if(g.tested>=3&&baseline?.tested>g.tested){
    const rate=n=>Math.round(100*n.correct/n.tested),difference=rate(baseline)-rate(g);
    if(difference>0)parts.push('전체 채점 정답률이 '+t.subject+' 평균보다 '+difference+'%p 낮아요.');
  }
  if(!parts.length)parts.push('최근 오답 '+t.last+' · 다시 풀 문항 '+t.items.length+'개');
  return parts.join(' · ');
}

export function focusDrill(topic){
  const name=[topic.group?.unit?.themeTitle,topic.concept].join(' ');
  if(topic.subject==='행정법'){
    if(/국가배상/.test(name))return '각 사례에서 배상을 청구하는 사람과 책임 주체를 나눠 쓰고, 특례가 결론을 바꾸는 선지를 찾아보세요.';
    if(/제3자|경업|경원|원고적격/.test(name))return '처분의 상대방과 제3자를 나누고, 각자가 보호받는 이익의 근거를 선지 옆에 적어 보세요.';
    if(/신뢰보호/.test(name))return '공적 견해표명과 그 말을 믿고 한 행동을 사례에서 각각 찾아 표시해 보세요.';
    if(/대집행/.test(name))return '대집행 대상이 되는 의무인지 먼저 판단하고, 계고와 통지 순서를 가리고 써 보세요.';
    if(/행정규칙/.test(name))return '각 선지에서 규정의 형식과 위임 근거를 나눠 표시하고 대외적 효력을 판단해 보세요.';
  }
  if(topic.subject==='행정학'){
    if(/동기부여|동기이론/.test(name))return '이론 이름을 가린 뒤 각 선지의 핵심 변수를 보고 어떤 이론인지 먼저 맞혀 보세요.';
    if(/정책의? 유형|정책유형/.test(name))return '유형을 나누는 기준을 먼저 쓰고, 예시를 다른 유형으로 바꾸려면 어느 조건이 달라져야 하는지 표시하세요.';
    if(/공직윤리|확보제도/.test(name))return '제도별 적용 대상과 해야 할 일을 두 칸으로 나눠 비교하세요.';
    if(/주민참여/.test(name))return '각 제도의 청구 주체와 대상, 결과의 효력을 나눠 적고 섞인 조건을 찾으세요.';
  }
  return '';
}
