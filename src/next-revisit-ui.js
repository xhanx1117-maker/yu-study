import {esc} from './ui.js';
import {paperDisplayTitle} from './library-labels.js';
import {chooseRevisit} from './next-revisit.js';

// Keep the existing comparison, deferral and print controls for original
// papers. A memory check takes the same main slot, never another dashboard.
export function recommendedOrder(schedule,rows,rotated){
  // A short review may have borrowed an unseen item from an ungraded original.
  // In automatic mode, prefer a different paper today. Keep that original
  // available for an explicit swap, and do not consume an exam reserve.
  const deferred=schedule?rows.filter(r=>r.overlapToday):[];
  const ready=deferred.length?rows.filter(r=>!r.overlapToday):rows;
  const {item,alternate,lead}=schedule?chooseRevisit(schedule,ready):{};
  const visits=[];
  if(item)visits.push(item);
  if(alternate)visits.push(alternate);
  const options=[...ready];
  if(visits.length)options.splice(lead?0:Math.min(1,ready.length),0,...visits);
  options.push(...deferred);
  const ids=new Map(options.map(item=>[item.id,item]));
  return [...options.filter(r=>!rotated.has(r.id)),...[...rotated].map(id=>ids.get(id)).filter(Boolean)];
}

export function revisitCard(item,subject,index,pace,{progress,retry}={}){
  const retake=item.type==='retake';
  const name=retake?paperDisplayTitle(item.d,index.paperFor(item.d)):subject+' · 기억 점검';
  const n=retake?item.d.count:item.refs.length;
  const seconds=pace?.base.get(subject)?.seconds;
  const duration=seconds?' · 약 '+Math.max(1,Math.round(n*seconds/60))+'분':'';
  const start=retake?(retry?'새 회차로 풀기':'시험지 열기'):n+'문항 풀기';
  const summary=retake?[item.age+'일 전 풀이',item.previous!==null?'지난 점수 '+item.previous+'점':'',progress?progress+' 응답':n+'문항']:
    [item.misses?'이전 오답 '+item.misses:'',item.uncertain?'추가 확인 '+item.uncertain:'',
      item.count>item.misses+item.uncertain?'다시 확인 '+(item.count-item.misses-item.uncertain):'',
      item.transfer?'같은 주제 새 문제 '+item.transfer:''];
  const why=retake?(item.miss?'다시 확인할 문항이 '+item.miss+'개 있어요. 한 회를 풀며 변화를 확인해 보세요.':
    '시간이 지난 뒤에도 한 회를 혼자 풀 수 있는지 확인해 보세요.'):
    item.topics?.length?(item.repeat?'반복 오답부터 · ':'먼저 · ')+item.topics.join(' · '):
    item.transfer?'이전에 푼 문제와 새 문제로 같은 개념을 확인해요.':
    item.urgent?'헷갈렸거나 오래 걸린 문제부터 다시 풀어 보세요.':'전에 맞힌 문제를 지금도 기억하는지 확인해 보세요.';
  return '<article class="reading-note practice-panel next-card" data-revisit="'+item.type+'">'+
    '<div class="practice-kicker"><b>'+(progress?'재도전 중':retake?'시험지 재도전':'오늘의 복습')+'</b></div>'+
    '<h3>'+esc(name)+'</h3><p class="practice-meta">'+esc(summary.filter(Boolean).join(' · '))+'</p>'+(progress?'':'<p>'+esc(why)+'</p>')+
    '<div class="row practice-actions"><button class="primary" data-start-revisit>'+
    (progress?'이어 풀기':start+esc(duration))+'</button></div><div class="next-progress" role="status"></div>'+
    '<details class="practice-details"><summary>추천 기준</summary><p>'+
    (retake?'직전 결과와 재풀이 간격을 반영했어요. 이전 답안과 필기는 각 회차에 남아요.':
      '채점 결과에 맞춰 복습 간격을 조절해요. 같은 날의 반복은 한 번으로 묶고, 해설을 보고 맞힌 문항은 더 일찍 확인해요.')+
    '</p></details></article>';
}
