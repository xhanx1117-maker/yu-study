import {esc} from './ui.js';
import {paperDisplayTitle} from './library-labels.js';

const challengeNames=['난도 미확인','개인 도전','구조 추정','고난도 평가'];
const rowLabel=q=>q.check==='slow'?'시간이 오래 걸린 정답':q.check==='assisted'?'해설 후 정답':q.check==='doubt'?'△ 정답':q.check==='retry'?'복습 후 재확인':'풀이 기록 없는 주제';
const numbered=(n,unit='문항')=>n.toLocaleString('ko-KR')+unit;

function reason(item,challenge,plan){
  if(item.strategy==='exam')return (item.newStyle?'최근 출제 유형의 ':'')+'미풀이 원본이에요. 중간 채점 없이 한 번에 풀어 보세요.';
  if(item.strategy==='gap')return '다른 기출에도 반복된 '+(item.gaps.find(t=>!t.clue)?.topic.label||'미학습 주제')+'부터 확인해 보세요.';
  if(challenge){
    if(item.challengeTier===1)return '전에 틀린 주제를 새 문제로 연습할 수 있어요. 문항 난도는 확인되지 않았어요.';
    return item.challengeReason+' · '+(item.challengeTier===3?'직접 평가를 우선했어요.':'문항 구조로 추정했어요.');
  }
  if(item.selective&&item.quick.length)return '이미 푼 문항이 많아요. 추천한 '+numbered(item.quick.length)+'만 골라 풀어도 좋아요.';
  const first=item.priorityHits.find(t=>t.reason);
  if(first)return first.label+' · '+first.reason;
  if(item.priorityHits.length)return '집중 보완 주제 '+item.priorityHits.length+'개를 새 문제로 다시 확인해 보세요.';
  if(item.directCount)return '복습이 필요한 '+item.directCount+'개 주제를 다른 문제에 적용해 보세요.';
  if(item.checks.length){
    const q=item.checks.find(t=>!t.clue)||item.checks[0];
    if(q.check==='slow')return '지난번에 평소보다 시간이 오래 걸렸던 '+q.topic.label+' 문제예요. 이번엔 풀이 순서를 점검해 보세요.';
    if(q.check==='assisted')return '해설을 열어 봤던 '+q.topic.label+' 주제를 도움 없이 다시 확인해 보세요.';
    const status=q.check==='doubt'?'△로 맞힌':'복습에서 다시 맞힌';
    return status+' '+(q.clue?'문제와 발문이 비슷해요.':'주제예요.')+' 새 문제에서도 확신이 드는지 확인해 보세요.';
  }
  if(item.matches)return '보조 테마나 발문에서 복습할 주제와 연결된 문제를 찾았어요.';
  if(item.gaps.length)return '다른 기출에도 반복해서 나오지만 풀이 기록이 없는 주제를 확인해 보세요.';
  if(item.level==='stretch'&&item.difficult)return '최근 첫 풀이에서 확실히 맞힌 비율이 높아 도전 문항이 있는 시험지를 골랐어요.';
  if(item.balance)return '최근 한쪽에 집중된 국가직·지방직 기출을 번갈아 연습할 수 있어요.';
  if(item.newStyle)return '2025년 이후 국가직·지방직 9급 기출이에요.';
  if(item.targetMatch)return '목표 시험과 같은 종류의 기출을 골랐어요.';
  if(plan.active.size)return '현재 범위에서 약점과 직접 연결되는 문제가 적어 미풀이 기출을 골랐어요.';
  return '풀이 기록이 쌓이면 오답과 △ 표시를 반영해 추천해요.';
}

function facts(item,challenge,progress){
  const {d,fresh,matches,checks,gaps,difficult,challengeCount}=item;
  const cells=[progress?['응답',progress,'']:['미풀이',fresh,' / '+d.count]];
  if(!challenge){
    if(matches)cells.push(['약점 관련',matches,'문항']);
    if(checks.length)cells.push(['재확인',checks.length,'문항']);
    if(gaps.length)cells.push(['반복 출제',gaps.length,'문항']);
  }
  if(challenge)cells.push(['도전 문항',challengeCount,'문항']);
  else if(cells.length<4&&difficult)cells.push(['도전 문항',difficult,'문항']);
  if(cells.length<4&&item.fit)cells.push(['테마 일치',item.fit.percent,'%']);
  if(cells.length<4&&item.notes)cells.push(['문항 해설',item.notes,'개']);
  if(cells.length===1)return '';
  return '<dl class="next-counts">'+cells.map(([label,n,suffix])=>
    '<div><dt>'+label+'</dt><dd><b>'+n+'</b>'+suffix+'</dd></div>').join('')+'</dl>';
}

function basis(item,challenge){
  const lines=new Map(),names=new Set();
  const add=(n,title,info,urgent=false)=>{
    if(lines.has(n))return;
    if(!challenge)names.add(title);
    lines.set(n,'<li><b>'+n+'번</b><span'+(urgent?' class="urgent-topic"':'')+'>'+esc(title)+'</span><small>'+esc(info)+'</small></li>');
  };
  if(challenge)for(const q of item.challenges)add(q.number,q.label||q.reason,q.kind+(q.label?' · '+q.reason:''));
  else{
    for(const q of item.links)add(q.number,q.label,q.trend?q.kind+' · '+q.trend:
      (q.urgent?'집중 보완 · ':'')+q.kind+(q.pending?' · 복습 대상 '+numbered(q.pending):''),q.urgent);
    for(const q of [...item.checks,...item.gaps])add(q.number,q.topic.label,rowLabel(q)+' · '+(q.clue?'발문 단서':q.topic.kind)+
      (q.frequency>=2?' · 다른 기출 '+q.frequency+'회':''));
  }
  const fit=item.fit;
  const note=txt=>'<p>'+txt+'</p>';
  let detail=lines.size?'<ul>'+[...lines.entries()].sort(([a],[b])=>a-b).map(([,html])=>html).join('')+'</ul>':'';
  if(!challenge&&item.priorityHits.length&&!item.priorityHits.some(t=>t.reason))detail+=note('다시 틀리거나 오답이 두 개 이상 남은 주제를 먼저 골랐어요.');
  if(!challenge&&item.checks.length)detail+=note('△는 정답으로 유지해요. 틀렸다가 복습으로 맞힌 문제는 3일 뒤부터 다른 문제로 확인해요.');
  if(!challenge&&item.common.length)detail+=note('보유한 최근 5개 연도의 국가직·지방직 9급 중 다른 시험 2회 이상에서 같은 주제나 표현이 나왔어요. 같은 시험의 여러 책형은 한 번만 세요.');
  if(!challenge&&(item.links.some(t=>t.kind==='발문 단서')||[...item.checks,...item.gaps].some(t=>t.clue)))
    detail+=note('발문 단서는 질문에 나온 표현을 비교한 결과로 교재 테마와 다를 수 있어요.');
  if(item.level!=='unknown'&&!challenge)detail+=note('최근 30일 첫 풀이 '+numbered(item.tests)+' 중 '+numbered(item.confident)+'을 △나 해설 열람, 뚜렷한 시간 지연 없이 맞혔어요. 같은 문제의 재풀이는 제외했어요.');
  if(challenge||item.difficult)detail+=note('도전 문항은 직접 지정한 난도와 발문·지문의 구조를 봐요. 개인 도전은 미해결 오답과 직접 관련된 문제예요.');
  if(fit)detail+=note(esc(fit.name)+' 기출 '+fit.years.length+'회('+fit.years.join(' · ')+')와 분류된 '+numbered(fit.tagged)+'의 주 테마 비중이 '+fit.percent+'% 겹쳐요. 분류율 70% 이상, 5문항 이상일 때만 비교해요.');
  detail+=note('미풀이 수는 앱에서 확인한 풀이와 중복 문항을 제외한 수예요.'+
    (item.printed?' 이 중 '+numbered(item.printed)+'은 최근 30일 내 PDF 저장·출력 기록이 있어요.':'')+' 원본은 시험지 전체를 담고 있어요.');
  if(item.estimate)detail+=note('예상 시간은 '+item.estimate.basedOn+'이에요. 충분한 기록이 있으면 최근 과목별 첫 풀이 시간의 중앙값을 사용해요.');
  const label=challenge?'도전 문항과 판단 근거':lines.size?'관련 문항 번호와 추천 근거':'추천 기준';
  const teaser=[...names].slice(0,2).map(v=>esc(v)).join(' · ');
  return '<details class="practice-details"><summary>'+label+(teaser?'<span class="next-teaser">'+teaser+'</span>':'')+'</summary>'+detail+'</details>';
}

export function recommendationCard(item,i,challenge,fallback,plan,title,meta,canPrint,receipt,{progress,single}={}){
  const label=fallback?'일반 기출 대안':challenge?challengeNames[item.challengeTier]:(i?'대안 '+i:'주추천');
  const kicker=progress?'풀이 중':label+(item.selective?' · 선별 풀이 권장':item.status==='부분 풀이'?' · 부분 풀이':'');
  const quick=canPrint&&item.quick.length>0&&item.quick.length<item.d.count;
  const counts=facts(item,challenge,progress);
  const summary=counts?'':progress?progress+' 응답 · ':'미풀이 '+item.fresh+' / '+item.d.count+'문항 · ';
  const open=progress?'이어 풀기':item.outside?'원본 전체 보기':'시험지 열기'+(item.estimate?' · 약 '+item.estimate.minutes+'분':'');
  const caution=item.outside?'원본 중 '+numbered(item.outside)+'은 자동 추천에서 제외했어요.':
    item.held?'검토가 필요한 '+numbered(item.held)+'은 추천 문항에서 뺐어요. 원본 전체에는 포함돼요.':
    item.checkLaw?item.heldYear+'년 기출이에요. 출제 당시와 현재 법령·판례의 차이를 확인하세요.':
    item.heldYear<2025&&['국어','영어'].includes(item.d.subject)?'2025년 이전 기출이에요. 최근 시험과 출제 유형이 다를 수 있어요.':'';
  return '<article class="reading-note practice-panel next-card" data-pick="'+i+'" tabindex="-1">'+
    (single&&kicker==='주추천'&&!item.goal?'':'<div class="practice-kicker"><b>'+kicker+'</b>'+
    (item.goal?'<span>목표 · '+esc(item.goal)+'</span>':'')+'</div>')+'<h3>'+esc(title)+'</h3>'+
    '<p class="practice-meta">'+summary+esc(meta)+'<span data-receipt>'+(receipt?' · '+esc(receipt):'')+'</span></p>'+counts+
    (progress?'':'<p>'+esc(reason(item,challenge,plan))+'</p>')+
    (caution?'<p class="law-reminder">'+esc(caution)+'</p>':'')+
    (item.coachTitle?'<p class="practice-meta">저장한 학습 계획 · '+esc(item.coachTitle)+'</p>':'')+
    '<div class="row practice-actions"><button class="'+(quick&&item.selective?'':'primary')+'" data-open="'+i+'"'+
    (progress?' data-continue-original':'')+'>'+open+'</button>'+
    (quick?'<button class="'+(item.selective?'primary':'quick-action')+'" data-quick-run="'+i+'">추천 '+numbered(item.quick.length)+' 풀기'+(item.estimate?.quick?' · 약 '+item.estimate.quick+'분':'')+'</button>':'')+
    '<details class="paper-output-menu"><summary>저장·인쇄</summary><div class="row">'+
    '<button data-print-paper="'+i+'" title="시험지 전체 인쇄">인쇄</button>'+
    '<button data-pdf="'+i+'">원본 PDF 저장</button>'+
    (quick?'<button data-pick-print="'+i+'">추천 '+numbered(item.quick.length)+'만 출력</button>':'')+
    '</div></details></div><div class="next-progress" role="status"></div>'+basis(item,challenge)+
    '<details><summary>추천 조정</summary><div class="row"><button data-solved="'+i+'">이 시험은 이미 풀었어요</button><button data-skip="'+i+'">이번 추천에서 제외</button></div></details></article>';
}

export function comparison(items,index,challenge,actions=[]){
  const ongoing=actions.some(a=>a.progress);
  const row=(a,b,c,d)=>'<span>'+a+'</span><span>'+b+'</span><span>'+c+'</span><span>'+d+'</span>';
  return '<section class="paper-compare" aria-label="추천 시험지 비교"><div>'+row('시험지',ongoing?'문항':'미풀이',challenge?'도전':'추천','해설')+'</div>'+
    items.map((item,i)=>{
      const d=item.d;
      const tags=[challenge?challengeNames[item.challengeTier]:item.priorityHits.length?'집중 보완 '+item.priorityHits.length+'주제':'',
        item.fit?'테마 일치 '+item.fit.percent+'%':'',item.selective?'선별 풀이 권장':''].filter(Boolean);
      const detail=tags.length?'<small>'+esc(tags.join(' · '))+'</small>':'';
      const progress=actions[i]?.progress;
      const count=progress?'응답 '+progress:(ongoing?'미풀이 ':'')+item.fresh+'/'+d.count;
      return '<button data-jump="'+i+'">'+row('<b>'+(i+1)+'.</b> '+esc(paperDisplayTitle(d,index.paperFor(d)))+detail,count,
        item.quick.length+'개',item.notes+'개')+'</button>';
    }).join('')+'<small>추천 수는 미풀이 중 '+(challenge?'도전 문항':'약점이나 재확인·미학습 후보와 연결된 문항')+' 수예요. 해설은 텍스트 해설 기준이에요.</small></section>';
}

export function reservePanel(items,index,included,days){
  if(!items.length)return '';
  return '<details class="next-reserve"><summary>실전용 비축 · '+items.length+'회'+(included?' (추천에 포함 중)':'')+'</summary>'+
    '<p>목표 시험까지 '+days+'일 남아 최근 미풀이 원본을 따로 두었어요. 시험 30일 전부터는 모두 추천에 포함해요.</p>'+
    '<div class="row">'+items.map((r,i)=>'<button data-reserved="'+i+'">'+esc(paperDisplayTitle(r.d,index.paperFor(r.d)))+' 보기</button>').join('')+'</div>'+
    '<button data-include-reserved>'+(included?'다시 비축하기':'이번 추천에 포함')+'</button></details>';
}

export function feedbackPanel(stats,hasRecords){
  if(!hasRecords)return '';
  const button='<button data-clear-feedback>이 과목의 추천 이력 초기화</button></details>';
  if(!stats?.trials)return '<details class="next-feedback"><summary>추천 이력</summary><p>최근 90일 동안 이 기기에서 열거나 저장한 추천만 참고해요. 처음 푼 문항을 30일 안에 채점하면 추천 결과를 비교할 수 있어요.</p>'+button;
  const {trials,selected,all,weights,transfer}=stats;
  return '<details class="next-feedback"><summary>추천 후 풀이 · '+trials+'개 시험지</summary>'+
    '<p>처음 푼 '+numbered(all.tested)+' 중 '+numbered(selected.tested)+'을 복습·재확인·미학습 또는 도전 대상으로 골랐어요.'+
    (selected.tested?' 이 중 오답 '+selected.missed+'개, △ 정답 '+selected.doubt+'개예요.':'')+'</p><p>'+
    (transfer?.tested?'처음 막힌 주제를 다른 날 새 문제로 확인해 '+transfer.tested+'문항 중 '+transfer.secure+'문항을 확실히 맞혔어요. ':'')+
    (weights.size?'다른 문항과 비교해 자주 막히는 유형을 조금 더 추천하고 수월한 유형은 덜 추천해요.':'시험지 3개 이상에서 같은 유형 8문항과 일반 12문항이 모이면 추천 순위에 반영해요.')+
    ' 이 기기에서 최근 90일간 열거나 저장한 추천을 30일 안에 처음 채점한 경우만 비교해요.</p>'+button;
}
