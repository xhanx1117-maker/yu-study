import {change,state} from './db.js';
import {esc,guard,modal,notice} from './ui.js';
import {studyModes,studyRounds,changeStudyModes} from './analysis-policy.js';
import {secondsText} from './pace-model.js';

export function paceBreakdown(pace){
  if(!pace)return '';
  const entries=Object.entries(pace.items);
  const tracked=entries.filter(([,m])=>m.quality!=='low'&&m.seconds>0&&!m.assisted);
  return '<details class="pace-breakdown"><summary>문항별 시간 · '+tracked.length+'문항'+
    (pace.seconds?' · 전체 약 '+secondsText(pace.seconds):'')+'</summary>'+
    '<p>화면을 떠난 시간과 긴 공백을 뺀 추정치예요. 마킹만 했거나 문항을 구분하기 어려운 구간은 약점 판정에 쓰지 않아요.</p>'+
    '<div class="clock-chips">'+entries.map(([n,m])=>'<span><b>'+n+'번'+(m.doubt?' △':'')+'</b> '+
      (m.assisted?'해설 열람':m.quality==='low'||!m.seconds?'근거 부족':'약 '+secondsText(m.seconds))+'</span>').join('')+'</div></details>';
}
export async function analysisControls({subject='',id,refresh,active=()=>true}={}){
  const s=await state(),rows=studyRounds(s).filter(r=>!id||r.id===id);
  if(!active())return;
  const changed=new Map();
  const panel=modal('<div class="analysis-editor"><h2>회차별 분석 설정</h2>'+
    '<p class="sub">분석에서 빼도 점수와 필기, 오답노트는 그대로예요. 한 번 푼 문제는 미풀이로 바뀌지 않아요.</p>'+
    (id?'':'<div class="row"><input data-round-query type="search" aria-label="회차 검색" placeholder="시험명, 과목, 날짜" value="'+esc(subject)+'"><label class="tick"><input type="checkbox" data-off-only>제외만</label></div>')+
    '<div data-round-list></div><div class="analysis-apply"><small data-count role="status"></small><button data-save-rounds class="primary" disabled>적용</button></div>'+
    '<details><summary>학습 목적에 따른 차이</summary><p class="sub">9급 준비 기준으로 국가직·지방직 9급은 100%, 서울시 9급은 90%, 동형은 80%, 7급은 50%, 국회직·군무원·소방은 40%로 반영해요. 일반과 실전은 이 비중을 유지해요. 실전 표시는 실전 점수 요약에도 사용해요. 심화는 여기에 70%, 단순 연습은 35%를 곱해요. 점수는 변하지 않아요.</p></details></div>',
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
      const r=rows[i],name=r.title+' · '+r.number+'회';
      return '<section><div><div><b>'+esc(name)+'</b><small>'+esc(r.day+' · '+r.score)+'</small></div>'+
        '<select data-trial="'+i+'" aria-label="'+esc(name+' 분석 목적')+'">'+options(changed.get(i)||r.mode)+'</select></div>'+paceBreakdown(r.clock)+'</section>';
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
