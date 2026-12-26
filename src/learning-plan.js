// Each real question contributes at most one outstanding item, even if it was
// graded, copied into a worksheet and reviewed in a different booklet.
import {focusDrill} from './study-insights.js';
const dayMs=86400000;
const byUrgency=(a,b)=>b.score-a.score||b.last.localeCompare(a.last)||a.key.localeCompare(b.key);

export function learningPlan(result,events,start,stop,recentFrom){
  const {subject,to,groups,subjects}=result;
  const byGroup=new Map(groups.map(g=>[g.unit.key,g]));
  const questions=new Map(),checks=new Map();
  // Last result per original, including ties on repeated worksheet positions.
  const lastSeen=new Map();
  for(let i=start;i<stop;i++){
    const e=events[i];
    if(subject&&e.subject!==subject)continue;
    if(e.kind==='grade'){
      const prior=lastSeen.get(e.key);
      if(!prior||prior.time!==e.time||!e.correct||prior.correct&&e.uncertain)lastSeen.set(e.key,e);
    }
    if(e.kind==='wrong'){
      const old=questions.get(e.key);
      questions.set(e.key,{key:e.key,id:e.id,group:byGroup.get(e.groups.at(-1).key),last:e.day,
        time:e.time,reason:e.reason,weight:e.weight??1,sourceWeight:e.sourceWeight??1,mode:e.mode,sample:e.sample,pace:result.pace?.compare(e),misses:(old?.misses||0)+1,repeat:recentFrom?Boolean(old):e.repeat,recovered:false,retryMiss:false});
      continue;
    }
    const q=questions.get(e.key);
    // A simultaneous worksheet result is a second representation of the
    // same attempt, not evidence of a later independent success or failure.
    if(!q||e.time<=q.time)continue;
    if(e.uncertain){q.recovered=false;continue}
    if(e.kind==='partial')continue;
    if(e.correct||e.kind==='review'){
      if(e.correct&&e.sample?.assisted)continue;
      q.confirmedToday=e.correct&&e.day===q.last;
      q.recovered=e.correct;
      q.retryMiss=!e.correct;
    }
  }

  for(const [id,e] of lastSeen){
    if(!e.correct||e.kind!=='grade')continue;
    const pace=result.pace?.compare(e);
    if(e.uncertain||pace?.slow||e.sample?.assisted)checks.set(id,{...e,pace,check:e.uncertain?'doubt':e.sample?.assisted?'assisted':'slow'});
  }
  const active=new Map(),topics=new Map();
  let recovered=0,mastered=0;
  const sameDay=[];
  for(const q of questions.values()){
    if(recentFrom&&q.last<recentFrom&&!q.repeat&&!q.retryMiss)continue;
    if(q.recovered){if(q.confirmedToday)sameDay.push(q);recovered++;continue}
    const g=q.group,u=g.unit;
    if(g.rows.get(q.id)?.question.status==='숙지 완료'&&!q.retryMiss){mastered++;continue}
    const age=Math.max(0,(Date.parse(to)-Date.parse(q.last))/dayMs);
    const retry=q.repeat||q.retryMiss;
    const urgency=1+Number(retry)+(q.reason==='확신한 오답' ? .5 : 0)+.25*Math.min(2,q.misses-1);
    const struggle=(q.sample?.doubt ? .12 : 0)+(q.pace?.slow ? .15 : 0);
    q.score=urgency*(1+struggle)*q.weight*Math.pow(.5,age/30);
    active.set(q.id,q);
    if(!topics.has(u.key))topics.set(u.key,{key:u.key,group:g,subject:u.subject,theme:u.theme,
      concept:u.concept,label:u.concept||u.themeTitle||'미분류',items:[],reasons:new Map(),repeated:0,last:'',score:0});
    const topic=topics.get(u.key);
    topic.items.push(q);
    if(retry)topic.repeated++;
    if(q.reason)topic.reasons.set(q.reason,(topic.reasons.get(q.reason)||0)+1);
    if(q.last>topic.last)topic.last=q.last;
  }
  for(const topic of topics.values()){
    const g=topic.group,base=subjects.get(topic.subject);
    // Empirical Bayes smoothing. Give the subject baseline the weight of
    // four fully graded observations. Never treat unmarked answers as wins.
    const prior=(base.tested-base.correct+1)/(base.tested+2);
    const error=(g.tested-g.correct+4*prior)/(g.tested+4);
    topic.items.sort(byUrgency);
    const [first,...others]=topic.items;
    topic.evidence=topic.items.reduce((sum,q)=>sum+q.weight,0);
    topic.core=topic.items.some(q=>q.weight>=.75);
    topic.slow=topic.items.filter(q=>q.pace?.slow).length;
    topic.risk=topic.repeated?'매우 높음':topic.items.length>1?'높음':'주의';
    topic.score=(first.score+.45*others.reduce((n,q)=>n+q.score,0))*(1+error);
    topic.reason=[...topic.reasons].sort((a,b)=>b[1]-a[1])[0];
    topic.rows=topic.items.map(q=>g.rows.get(q.id)).filter(Boolean);
  }
  const ranked=[...topics.values()].sort(byUrgency);
  // An unclassified bucket can contain unrelated issues. It can generate a
  // review list but cannot establish a common weakness.
  const focus=ranked.find(t=>t.theme||t.concept)||ranked[0];
  return {ranked,focus,active,checks,sameDay,pace:result.pace,recovered,mastered,from:result.from,to};
}

const suggestions={
  '확신한 오답':'맞다고 생각했던 선지에서 결론이 달라지는 표현을 짚고, 근거를 한 줄로 정리하세요.',
  '개념 부족':'선지를 가리고 적용할 원칙을 한 줄로 적은 뒤, 예외를 확인하세요.',
  '판례 혼동':'사실관계에서 결론을 바꾸는 조건에 밑줄을 긋고 두 판례의 결론을 비교하세요.',
  '유사 개념 혼동':'헷갈린 두 개념을 나란히 적고 적용 조건이 갈리는 지점을 표시하세요.',
  '단순 실수':'발문의 긍정·부정 표현에 동그라미를 치고 고른 번호를 한 번 더 대조하세요.',
  '시간 부족':'첫 풀이에서 막힌 번호에 표시하고 넘어간 뒤, 두 번째 풀이 시간을 따로 재세요.',
  '문제 해석 오류':'발문이 요구하는 조건에 밑줄을 긋고 선지마다 그 조건을 다시 대조하세요.'
};
export function practiceAdvice(topic){
  const cause=topic.reason?.[0];
  if(Object.hasOwn(suggestions,cause))return suggestions[cause];
  const drill=focusDrill(topic);if(drill)return drill;
  if(topic.repeated)return '반복해서 틀린 문항부터 답을 가리고 다시 풀고, 고른 이유를 한 줄로 적어 보세요.';
  return ({
    국어:'정답의 근거가 된 표현에 밑줄을 긋고, 오답 선지에서 달라진 말을 표시하세요.',
    영어:'답의 근거가 된 구절과 선택지의 표현을 짝지어 보세요.',
    행정법:'결론을 보기 전에 요건과 예외를 적고, 근거 조문이나 판례와 대조하세요.',
    행정학:'헷갈린 이론의 핵심 전제를 적고, 가장 비슷한 개념과의 차이를 설명해 보세요.'
  })[topic.subject]||'해설을 가리고 다시 푼 뒤 정답의 근거를 확인하세요.';
}
