import {change,state} from './db.js';
import {esc,guard,modal,notice} from './ui.js';
import {policyKey,studyModes,studyRounds,changeStudyModes} from './analysis-policy.js';
import {secondsText,usableTime,validPace} from './pace-model.js';
import {languagePair} from './subject-grading.js';
import {sheetPosition,validNumbering} from './session-format.js';

// Keep the same revision check as the full editor. Only the current result
// changes, even when several subjects share the same PDF and printed numbers.
export function roundAnalysis({id,policy,subject,active,run,refresh,settings=false}){
  const excluded=policy?.mode==='off',mode=excluded?'normal':'off';
  const label=excluded?'분석 제외 중':studyModes[policy?.mode]||studyModes.normal;
  const row=document.createElement('div');
  row.className='round-analysis';
  row.dataset.analysisRound=id;
  const status=document.createElement(settings?'button':'span');
  const toggle=document.createElement('button');
  const scope=subject?'이번 '+subject+' 회차':'이번 회차';
  status.textContent=settings?'분석 설정 · '+(excluded?'제외 중':label):(subject||'이번 회차')+' · '+label;
  if(settings){
    status.type='button';
    status.setAttribute('aria-haspopup','dialog');
    status.onclick=guard(()=>{if(active())return analysisControls({id,active,refresh})});
  }
  toggle.type='button';
  toggle.dataset.analysisMode=mode;
  toggle.textContent=excluded?'기본으로 복귀':'분석에서 제외';
  toggle.setAttribute('aria-label',scope+' '+toggle.textContent);
  toggle.title='시연·연습을 분석에서 빼도 점수와 필기, 오답노트는 유지돼요.';
  toggle.onclick=guard(async e=>{
    if(!row.isConnected||!active()||row.closest('[inert]'))return;
    const owner=row.closest('dialog,#grading');
    await run(async()=>{
      await change(s=>changeStudyModes(s,[{id,mode,revision:policy?.revision}]));
      if(!active())return;
      await refresh();
    });
    const next=owner?.querySelector('.round-analysis');
    if(!next?.isConnected||next===row||next.dataset.analysisRound!==id||owner.matches('dialog:not([open])'))return;
    notice(scope+(excluded?'를 다시 분석에 반영해요.':'만 분석에서 뺐어요. 점수와 필기, 오답노트는 그대로예요.'));
    if(!e.detail)next.querySelector('[data-analysis-mode]').focus({preventScroll:true});
  });
  row.append(status,toggle);
  return row;
}

export function paceBreakdown(pace,{sheet,subject,result}={}){
  if(!pace)return '';
  const entries=Object.entries(pace.items);
  // Pencil times are stored by printed serial. Never mix local and global
  // numbers in one row, even if only one old key falls outside its subject.
  const total=sheet?.refs?.length;
  const scoped=subject&&languagePair(sheet)&&validNumbering(sheet.numbering,total)&&validPace(pace,total);
  const positions=scoped&&entries.map(([n])=>sheetPosition(sheet,+n));
  const local=positions&&positions.every(p=>p.subject===subject);
  const group=local?' role="group" aria-label="'+esc(subject)+' 문항별 시간"':'';
  const tracked=entries.filter(([,m])=>m.quality!=='low'&&m.seconds>0&&!m.assisted);
  // Navigation only. Foreground time is not an individual question budget.
  // Settings and mixed subject histories stay plain. Never rank by seconds.
  const linked=result?.confirmed&&result.revision&&result.pace===pace&&!result.gradedSubject&&
    (!sheet||!sheet.numbering)&&validPace(pace,total||result.total);
  const topic=linked&&result.id&&sheet?.topicPicks?.attempt===result.id?sheet.topicPicks.rows:null;
  function matches(n,m){
    if(!linked||m.quality!=='focus'||!usableTime(m)||!m.choice||result.answerExposure?.[n])return false;
    const detail=result.details?.[n];
    if(detail&&detail.choice!==m.choice)return false;
    const pick=sheet?(result.boardPicks?result.boardPicks[n]:topic?.[n-1]):detail;
    return pick?.choice===m.choice&&!pick.manual&&!pick.omitted;
  }
  function chip([n,m],i){
    const number=local?positions[i].number:esc(n);
    const time=m.assisted?'해설 열람':m.quality==='low'||!m.seconds?'근거 부족':'약 '+secondsText(m.seconds);
    const label=number+'번'+(m.doubt?' △':'');
    const content='<b>'+label+'</b> '+time;
    if(matches(n,m))
      return '<button type="button" data-pace-read="'+n+'" aria-label="'+label+' '+time+' · 문항 해설 열기">'+content+'</button>';
    return '<span>'+content+'</span>';
  }
  return '<details class="pace-breakdown"><summary>문항별 시간 · '+tracked.length+'문항'+
    (pace.seconds?' · 전체 약 '+secondsText(pace.seconds):'')+'</summary>'+
    '<p>화면을 떠난 시간과 긴 공백을 뺀 추정치예요. 마킹만 했거나 문항을 구분하기 어려운 구간은 약점 판정에 쓰지 않아요.</p>'+
    '<div class="clock-chips"'+group+'>'+entries.map(chip).join('')+'</div></details>';
}
export async function analysisControls({subject='',id,refresh,active=()=>true}={}){
  const s=await state(),rows=studyRounds(s).filter(r=>!id||r.id===id);
  if(!active())return;
  // The subject tabs count Korean and English attempts independently.
  const scoped=new Map();
  for(const sheet of s.worksheets||[])if(languagePair(sheet)){
    const counts=new Map();
    for(const a of sheet.attempts){
      const subject=a.gradedSubject||'기존 통합',number=(counts.get(subject)||0)+1;
      counts.set(subject,number);
      scoped.set(policyKey(a.id,true),{label:subject+' '+number+'회',sheet,subject:a.gradedSubject});
    }
  }
  const changed=new Map();
  const panel=modal('<div class="analysis-editor"><h2>회차별 분석 설정</h2>'+
    '<p class="sub">시연·연습 기록을 빼려면 ‘분석에서 제외’, 다시 넣으려면 ‘기본 반영’을 선택하세요. ‘단순 연습’은 일부 반영돼요. 점수와 필기, 오답노트는 유지되고 미풀이로 바뀌지 않아요.</p>'+
    (id?'':'<div class="row"><input data-round-query type="search" aria-label="회차 검색" placeholder="시험명, 과목, 날짜" value="'+esc(subject)+'"><label class="tick"><input type="checkbox" data-off-only>제외만</label></div>')+
    '<div data-round-list></div><div class="analysis-apply"><small data-count role="status"></small><button data-save-rounds class="primary" disabled>적용</button></div>'+
    '<details><summary>학습 목적에 따른 차이</summary><p class="sub">9급 준비 기준으로 국가직·지방직 9급은 100%, 서울시 9급은 90%, 동형은 80%, 7급은 50%, 국회직·군무원·소방은 40%로 반영해요. 타이머 사용 여부는 반영 비중에 영향을 주지 않아요. 심화는 여기에 70%, 단순 연습은 35%를 곱해요. 점수는 변하지 않아요.</p></details></div>',
    {isDirty:()=>changed.size>0,swipeClose:true});
  const el=sel=>panel.querySelector(sel),list=el('[data-round-list]'),save=el('[data-save-rounds]');
  const normalize=v=>v.normalize('NFKC').replace(/\s/g,'').toLowerCase();
  let limit=20;
  const options=mode=>Object.entries(studyModes).map(([k,v])=>'<option value="'+k+'"'+(mode===k?' selected':'')+'>'+v+'</option>').join('');
  function update(){
    save.disabled=!changed.size;
    el('[data-count]').textContent=changed.size?'변경 '+changed.size+'회':'전체 '+rows.length+'회 · 제외 '+rows.filter(r=>r.mode==='off').length+'회';
  }
  function render(){
    const q=normalize(el('[data-round-query]')?.value||'');
    const matched=[];
    rows.forEach((r,i)=>{
      if(el('[data-off-only]')?.checked&&r.mode!=='off')return;
      if(normalize([r.title,...r.subjects,r.day].join(' ')).includes(q))matched.push(i);
    });
    list.innerHTML=matched.slice(0,limit).map(i=>{
      const r=rows[i],scope=scoped.get(r.id),name=r.title+' · '+(scope?.label||r.number+'회');
      return '<section><div><div><b>'+esc(name)+'</b><small>'+esc(r.day+' · '+r.score)+'</small></div>'+
        '<select data-trial="'+i+'" aria-label="'+esc(name+' 분석 목적')+'">'+options(changed.get(i)||r.mode)+'</select></div>'+paceBreakdown(r.clock,scope)+'</section>';
    }).join('')+(matched.length>limit?'<button data-more-rounds>더 보기 · '+limit+' / '+matched.length+'</button>':'')+
      (!matched.length?'<p class="sub">해당하는 회차가 없어요.</p>':'');
    update();
  }
  panel.oninput=e=>{if(e.target.matches('[data-round-query],[data-off-only]')){limit=20;render()}};
  list.onchange=e=>{
    if(!e.target.matches('[data-trial]'))return;
    const i=Number(e.target.dataset.trial);
    if(rows[i].mode===e.target.value)changed.delete(i);else changed.set(i,e.target.value);
    update();
  };
  list.onclick=e=>{if(e.target.closest('[data-more-rounds]')){limit+=30;render()}};
  save.onclick=guard(async()=>{
    if(!changed.size||save.disabled)return;
    const updates=[...changed].map(([i,mode])=>({id:rows[i].id,mode,revision:rows[i].revision}));
    panel.setAttribute('aria-busy','true');save.disabled=true;list.inert=true;
    try{
      await change(v=>changeStudyModes(v,updates));
      changed.clear();
      panel.closest('dialog')?.close();
      if(active())await refresh?.();
      notice('분석에 '+updates.length+'개 회차 설정을 반영했어요.');
    }finally{panel.removeAttribute('aria-busy');list.inert=false;update()}
  });
  render();
}
