// Each real question contributes at most one outstanding item, even if it was
// graded, copied into a worksheet and reviewed in a different booklet.
import {supportingSignals} from './recommendation-evidence.js';
import {focusDrill} from './study-insights.js';
const dayMs=86400000;
const byUrgency=(a,b)=>b.score-a.score||b.last.localeCompare(a.last)||a.key.localeCompare(b.key);

export function learningPlan(result,events,start,stop,recentFrom){
  const {subject,to,groups}=result;
  const byGroup=new Map(groups.map(g=>[g.unit.key,g]));
  const questions=new Map(),checks=new Map(),priorGrades=new Map(),rates=new Map(),graded=new Set();
  function track(key,e){
    const row=rates.get(key)||{n:0,wrong:0};
    const weight=(e.weight??1)*(e.fresh===false ? .35 : 1);
    row.n+=weight;if(!e.correct)row.wrong+=weight;rates.set(key,row);
  }
  // Last result per original, including ties on repeated worksheet positions.
  const lastSeen=new Map(),support=supportingSignals(result.pace);
  for(let i=start;i<stop;i++){
    const e=events[i];
    if(subject&&e.subject!==subject)continue;
    if(e.kind==='grade'){
      support.observe(e);
      const prior=lastSeen.get(e.key);
      if(!graded.has(e.key)&&!e.sample?.assisted){
        graded.add(e.key);track(e.subject,e);for(const g of e.groups)track(g.key,e);
      }
      if(e.correct&&!e.uncertain&&!e.sample?.doubt&&!e.sample?.assisted&&(e.weight??1)>=.75)priorGrades.set(e.key,e.day);
      if(!prior||prior.time!==e.time||!e.correct||prior.correct&&e.uncertain)lastSeen.set(e.key,e);
    }
    if(e.kind==='wrong'){
      const old=questions.get(e.key),core=(e.weight??1)>=.75;
      const distinct=!old||old.session!==e.session;
      const repeats=core&&distinct&&Boolean(old?.coreMisses);
      const coreMisses=(old?.coreMisses||0)+Number(core&&distinct);
      questions.set(e.key,{key:e.key,id:e.id,group:byGroup.get(e.groups.at(-1).key),last:e.day,
        time:e.time,reason:e.reason,choice:e.choice,session:e.session,
        sameChoice:!!(core&&old?.weight>=.75&&e.choice&&old.choice===e.choice&&e.id===old.id),relapse:priorGrades.get(e.key)<e.day,
        weight:e.weight??1,sourceWeight:e.sourceWeight??1,mode:e.mode,sample:e.sample,pace:result.pace?.compare(e),
        misses:(old?.misses||0)+1,coreMisses,repeat:recentFrom?repeats:e.coreRepeat??e.repeat,recovered:false,retryMiss:false});
      continue;
    }
    const q=questions.get(e.key);
    // A simultaneous worksheet result is a second representation of the
    // same attempt, not evidence of a later independent success or failure.
    if(!q||e.time<=q.time)continue;
    if(e.uncertain||e.sample?.doubt||e.sample?.assisted){q.recovered=false;q.confirmedToday=false;continue}
    if(e.kind==='partial')continue;
    if(e.correct||e.kind==='review'){
      q.confirmedToday=e.correct&&e.day===q.last;
      q.recovered=e.correct;
      q.retryMiss=!e.correct;
    }
  }

  for(const [id,e] of lastSeen){
    if(!e.correct||e.kind!=='grade')continue;
    const pace=result.pace?.compare(e);
    if(e.uncertain||e.sample?.doubt||pace?.slow||e.sample?.assisted)checks.set(id,{...e,pace,check:e.uncertain||e.sample?.doubt?'doubt':e.sample?.assisted?'assisted':'slow'});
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
    const urgency=1+Number(retry)+(q.reason==='확신한 오답' ? .5 : 0)+.25*Math.min(2,Math.max(0,q.coreMisses-1));
    const struggle=support.adjustment(q)+(q.sameChoice ? .18 : 0)+(q.relapse ? .15 : 0);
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
    const g=topic.group,base=rates.get(topic.subject),local=rates.get(topic.key);
    // Empirical Bayes smoothing. Give the subject baseline the weight of
    // four fully graded observations. Never treat unmarked answers as wins.
    const prior=((base?.wrong||0)+1)/((base?.n||0)+2);
    const error=((local?.wrong||0)+4*prior)/((local?.n||0)+4);
    topic.items.sort(byUrgency);
    const [first,...others]=topic.items;
    topic.evidence=topic.items.reduce((sum,q)=>sum+q.weight,0);
    topic.core=topic.items.some(q=>q.weight>=.75);
    topic.slow=topic.items.filter(q=>q.pace?.slow).length;
    topic.coreCount=topic.items.filter(q=>q.weight>=.75).length;
    topic.risk=!topic.core?'보충':topic.items.some(q=>q.weight>=.75&&(q.retryMiss||q.repeat||q.relapse))?'매우 높음':
      (topic.concept||topic.theme)&&topic.coreCount>1||first.reason==='확신한 오답'?'높음':'주의';
    // Many unrelated untagged questions or one difficult 7급 sitting do not
    // outweigh independent, recurring evidence from the target exam.
    const contribution=topic.theme||topic.concept?others.reduce((n,q)=>n+q.score*(q.weight>=.75?1:.55),0):0;
    topic.score=(first.score+.45*Math.min(contribution,topic.core?6:1.4))*(1+error)*(topic.core?1:.75);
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
  '예외 규정 누락':'기본 원칙을 먼저 쓴 뒤, 결론을 뒤집는 예외 요건을 딱 하나씩 표시하세요.',
  '숫자·기간 혼동':'기간의 시작점과 종료점을 표시하고 비슷한 기간을 표로 비교하세요.',
  '어휘 부족':'핵심 단어를 가리고 문맥에서 뜻을 추론한 뒤 유의어와 반의어를 비교하세요.',
  '문법·구문 부족':'수식어를 잠시 가리고 주어와 동사, 연결어를 먼저 찾으세요.',
  '논리 추론 실패':'전제와 결론을 나눠 쓰고, 결론까지 이어지지 않는 조건을 표시하세요.',
  '지문 이해 실패':'문단별 요지를 한 줄씩 적고, 선택지의 근거 문장을 대조하세요.',
  '선지 판단 실패':'선지에서 지문보다 범위가 넓어지거나 좁아진 표현을 먼저 확인하세요.',
  '개념 부족':'선지를 가리고 적용할 원칙을 한 줄로 적은 뒤, 예외를 확인하세요.',
  '판례 혼동':'사실관계에서 결론을 바꾸는 조건에 밑줄을 긋고 두 판례의 결론을 비교하세요.',
  '유사 개념 혼동':'헷갈린 두 개념을 나란히 적고 적용 조건이 갈리는 지점을 표시하세요.',
  '단순 실수':'발문의 긍정·부정 표현에 동그라미를 치고 고른 번호를 한 번 더 대조하세요.',
  '시간 부족':'첫 풀이에서 막힌 번호에 표시하고 넘어간 뒤, 두 번째 풀이 시간을 따로 재세요.',
  '문제 해석 오류':'발문이 요구하는 조건에 밑줄을 긋고 선지마다 그 조건을 다시 대조하세요.'
};
export function practiceAdvice(topic){
  const key=topic.reason?.[0];
  const cause=key==='개념 미숙지'?'개념 부족':key==='판례 미숙지'?'판례 혼동':key;
  if(Object.hasOwn(suggestions,cause))return suggestions[cause];
  const name=[topic.group?.unit.themeTitle,topic.concept].join(' ');
  if(topic.subject==='국어'){
    if(/전제|보충/.test(name))return '결론에서 거꾸로 출발해 전제 사이에 빠진 연결 조건을 먼저 적어 보세요.';
    if(/논리|조건|추리/.test(name))return '조건을 화살표로 바꾼 뒤 대우를 적고, 항상 참인 경우만 남겨 보세요.';
    if(/공공|공문|고쳐쓰기/.test(name))return '수정 조건을 먼저 표시하고, 조건마다 고쳐야 할 표현을 하나씩 대조하세요.';
  }
  if(topic.subject==='영어'){
    if(/빈칸|순서|삽입/.test(name))return '연결어와 대명사를 표시하고 빈칸 앞뒤의 논리 관계를 한 단어로 정리하세요.';
    if(/요지|주제|제목/.test(name))return '반복되는 핵심어와 글쓴이의 주장을 분리해 적고, 예시만 설명하는 선지는 지우세요.';
    if(/어휘/.test(name))return '문맥이 요구하는 뜻을 먼저 떠올리고 한 단어씩 바꿔 읽어 보세요.';
  }
  if(topic.subject==='행정학'&&/예산/.test(name))return '예산제도별로 결정 기준과 통제 단위를 나누고, 서로 바꿔 쓴 선지를 찾으세요.';
  const drill=focusDrill(topic);if(drill)return drill;
  if(topic.repeated)return '반복해서 틀린 문항부터 답을 가리고 다시 풀고, 고른 이유를 한 줄로 적어 보세요.';
  return ({
    국어:'정답의 근거가 된 표현에 밑줄을 긋고, 오답 선지에서 달라진 말을 표시하세요.',
    영어:'답의 근거가 된 구절과 선택지의 표현을 짝지어 보세요.',
    행정법:'결론을 보기 전에 요건과 예외를 적고, 근거 조문이나 판례와 대조하세요.',
    행정학:'헷갈린 이론의 핵심 전제를 적고, 가장 비슷한 개념과의 차이를 설명해 보세요.'
  })[topic.subject]||'해설을 가리고 다시 푼 뒤 정답의 근거를 확인하세요.';
}
