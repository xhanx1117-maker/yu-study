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
      !g.answered.size?'empty':g.pendingConfidence?.size?'review':g.marked.size>=3&&g.correct/g.tested>=.9?'stable':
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
  if(t.repeated)parts.push('반복 오답 '+t.repeated+'문항');
  const n=g.marked.size;
  if(!n)parts.push('전체 채점 전이라 오답 기록만 반영했어요.');
  else if(n<3)parts.push('채점 근거가 '+n+'문항이라 유사 문제로 더 확인해 보세요.');
  else{
    if(n<10)parts.push('서로 다른 '+n+'문항 기준 · 참고용');
    if(baseline?.tested>g.tested&&baseline.marked.size>=20){
      const difference=Math.round(100*(baseline.correct/baseline.tested-g.correct/g.tested));
      if(difference>0)parts.push('이 주제 정답률이 '+t.subject+' 평균보다 '+difference+'%p 낮아요.');
    }
  }
  if(!parts.length)parts.push('최근 오답 '+t.last+' · 남은 오답부터 복습하세요.');
  return parts.join(' · ');
}

// Volume, repeated answers and notebook entries use different denominators.
// A change is descriptive only, and needs enough different questions in BOTH windows.
export function subjectChanges(result){
  const changes=[],prior=result.prior;
  for(const [subject,g] of result.subjects){
    const before=prior?.subjects.get(subject);
    const delta=g.marked.size>=20&&before?.marked.size>=20?
      Math.round(100*(g.correct/g.tested-before.correct/before.tested)):null;
    changes.push({subject,before,current:g,delta:delta===0?0:delta});
  }
  return changes;
}

export function studyBrief(result,changes){
  const {subject,total,plan}=result,parts=[];
  if(!total.answered.size)return '';
  const misses=total.tested-total.correct;
  if(!subject&&misses&&changes.length>1){
    const groups=changes.filter(r=>r.current.tested>r.current.correct).sort((a,b)=>
      b.current.tested-b.current.correct-(a.current.tested-a.current.correct));
    const main=groups.slice(0,Math.min(2,changes.length-1));
    const count=main.reduce((sum,r)=>sum+r.current.tested-r.current.correct,0);
    if(count>=misses*.6)parts.push('전체 채점 오답 '+misses+'건 중 '+count+'건이 '+main.map(r=>r.subject).join('·')+'에서 나왔어요.');
  }
  const moved=changes.filter(r=>r.delta).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta))[0];
  if(moved)parts.push(moved.subject+' 정답률은 직전 '+(Math.round((Date.parse(result.to)-Date.parse(result.from))/86400000)+1)+'일보다 '+Math.abs(moved.delta)+'%p '+(moved.delta>0?'올랐어요.':'낮아졌어요.'));
  if(parts.length<2){
    const reasons=new Map();
    for(const item of plan.active.values())if(item.reason)reasons.set(item.reason,(reasons.get(item.reason)||0)+1);
    const cause=[...reasons].sort((a,b)=>b[1]-a[1])[0];
    if(cause?.[1]>=2)parts.push('다시 풀 문항 중 '+cause[1]+'개에서 ‘'+cause[0]+'’ 때문에 틀렸다고 기록했어요.');
    else if(plan.focus?.rows.length>1)parts.push(plan.focus.subject+' 오답 '+plan.focus.rows.length+'문항을 먼저 출력해 다시 풀어 보세요.');
    else if(!parts.length&&total.tested&&total.marked.size<20)parts.push('현재 전체 채점한 서로 다른 문항은 '+total.marked.size+'개예요. 다음 회차도 전체 채점해 변화 추이를 확인해 보세요.');
  }
  return parts.join(' ');
}

export function trendBuckets(days,from,to){
  if(!days.size)return [];
  const first=from||days.keys().next().value,dayMs=86400000;
  const start=Date.parse(first+'T12:00:00Z'),n=Math.round((Date.parse(to+'T12:00:00Z')-start)/dayMs)+1;
  if(!(n>0))return [];
  const count=Math.min(7,n),dateAt=i=>new Date(start+i*dayMs).toISOString().slice(0,10);
  const bins=Array.from({length:count},(_,i)=>({from:dateAt(Math.ceil(i*n/count)),to:dateAt(Math.ceil((i+1)*n/count)-1),wrong:0,tested:0,correct:0}));
  for(const [day,g] of days){
    const offset=Math.round((Date.parse(day+'T12:00:00Z')-start)/dayMs);
    if(offset<0||offset>=n)continue;
    const b=bins[Math.floor(offset*count/n)];
    b.wrong+=g.wrong;b.tested+=g.tested;b.correct+=g.correct;
  }
  return bins;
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
