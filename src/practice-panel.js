import {esc} from './ui.js';
import {priorityReason} from './study-insights.js';
import {practiceAdvice} from './learning-plan.js';

const tag=t=>t.theme||t.concept;
const label=t=>tag(t)?t.label:'분류 전 오답';
const count=n=>n+'문항';
export function reviewPanel(result,topic,task){
  const {plan,total}=result;
  const summary=['재확인 '+count(plan.active.size),'다시 맞힘 '+count(plan.recovered),plan.mastered&&'숙지 표시 '+count(plan.mastered)].filter(Boolean).join(' · ');
  const top='<div class="practice-kicker"><b>먼저 할 일</b><span>'+summary+'</span></div>';
  const basis='<details class="practice-details"><summary>진단 기준과 ChatGPT 분석</summary>'+
    '<p>이 기기의 기록을 바탕으로 최근 오답과 반복 실수에 우선순위를 둡니다. 전체 채점이 적으면 과목 평균을 함께 반영합니다. 부분 채점은 정답률에서 뺍니다.</p>'+
    '<p>선택 기간에 틀린 뒤 다시 맞힌 문항은 복습 대상에서 뺍니다. 숙지 표시는 정답으로 집계하지 않습니다. 복습 순위에는 아직 남은 오답을, 오답 횟수 순에는 기간 내 전체 이력을 표시합니다.</p>'+
    '<p>전체 채점한 서로 다른 문항이 3개 미만이면 판단을 유보합니다. 같은 문제를 여러 번 채점해도 근거 문항은 하나입니다. 전체 채점이 3~9문항이면 정답률은 참고용입니다.</p>'+
    '<button data-coach>ChatGPT 분석 자료·계획 열기</button></details>';
  if(!topic){
    const msg=plan.mastered?'숙지로 표시한 오답은 복습 목록에서 뺐어요. 새 문항에서 확인해 보세요.':plan.recovered?'기록한 오답을 모두 다시 맞혔어요. 새 시험지에서 확인해 보세요.':
      total.wrong?'오답과 연결된 원본 문항을 확인해 주세요.':
      total.tested?'이 기간에 남은 오답 기록이 없어요. 새 시험지로 다음 범위를 확인하세요.':
      '종이로 풀고 틀린 번호만 기록해도 복습 순서를 정할 수 있어요. 전체 채점을 마치면 정답률도 반영합니다.';
    return top+'<p>'+msg+'</p><button data-recommend>다음 시험지 추천</button>'+basis;
  }
  const group=topic.group,first=topic.rows[0],cause=topic.reason;
  const stats=['다시 풀기 '+count(topic.items.length),
    group.tested&&'전체 채점 '+group.tested+'건 중 정답 '+group.correct+'건',
    cause&&'기록한 원인 · '+esc(cause[0])+' '+cause[1]+'건'].filter(Boolean);
  const topicLabel=esc(label(topic));
  const firstRow=first?'<button class="practice-source" data-practice-open><span>'+esc((first.doc.title||first.doc.filename||'원본').replace(/\.pdf$/i,'').replace(/_+/g,' '))+'</span><b>'+first.question.number+'번 ›</b></button>':'';
  const isTheme=topic.theme&&['행정법','행정학'].includes(topic.subject);
  const heading=isTheme&&topic.concept?'<b data-book-theme>'+esc(group.unit.themeTitle)+'</b><small>'+topicLabel+'</small>':
    '<b'+(isTheme?' data-book-theme':'')+'>'+topicLabel+'</b>';
  return top+'<div class="practice-heading"><h2><span>'+esc(topic.subject)+'</span> '+heading+'</h2>'+
    '<button data-practice-detail>근거 보기 ›</button></div>'+
    '<p class="practice-meta">'+stats.join(' · ')+'</p>'+
    '<p class="insight-why">'+esc(priorityReason(topic,result.subjects.get(topic.subject)))+'</p>'+
    '<p>'+esc(practiceAdvice(topic))+'</p>'+
    (task?'<details class="practice-details"><summary>저장한 복습 계획 · '+esc(task.title)+'</summary><p>'+esc(task.body)+'</p></details>':'')+firstRow+
    '<div class="row practice-actions"><button class="primary" data-recommend>'+(tag(topic)?'이 약점으로 시험지 찾기':'다음 시험지 추천')+'</button>'+
    (topic.rows.length?'<button data-practice-print>오답 '+count(topic.rows.length)+' 출력</button>':'')+
    '</div>'+basis;
}

export function paperEvidence(item){
  if(!item.links.length)return '';
  return '<details class="practice-details"><summary>관련 문항 번호와 추천 근거</summary>'+
    '<ul>'+item.links.map(link=>'<li><b>'+link.number+'번</b><span'+(link.urgent?' class="urgent-topic"':'')+'>'+esc(link.label)+'</span>'+
      '<small>'+(link.urgent?'집중 보완 · ':'')+esc(link.kind)+(link.pending?' · 복습 대상 '+count(link.pending):'')+'</small></li>').join('')+'</ul>'+
    (item.priorityTotal?'<p>집중 보완은 반복해서 틀렸거나 다시 풀 문제가 두 개 이상인 주제입니다. 주 테마나 세부 개념이 직접 일치할 때만 주제별로 한 번씩 셉니다. 같은 조건이면 최근 기출에 가점을 줍니다.</p>':'')+
    (item.links.some(t=>t.kind==='발문 단서')?'<p>발문 단서는 문제에 나온 공통 표현을 바탕으로 찾은 후보입니다.</p>':'')+
    (item.previouslySeen?'<p>이미 풀었거나 중복된 '+count(item.previouslySeen)+'은 관련 문항 수에서 제외했습니다. 원본 PDF는 그대로 출력됩니다.</p>':'')+
    '</details>';
}
