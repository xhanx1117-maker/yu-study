import {esc,guard} from './ui.js';
import {paperDisplayTitle} from './library-labels.js';

export function focusRows(rows,subject,[start,end]){
  const flags=[],reasons=new Map();
  for(const r of rows){
    if(r.day<start||r.day>end||subject&&subject!==r.subject)continue;
    if(!r.reason){flags.push(r);continue}
    if(!reasons.has(r.reason))reasons.set(r.reason,[]);
    reasons.get(r.reason).push(r);
  }
  const causes=[...reasons].sort((a,b)=>b[1].length-a[1].length||a[0].localeCompare(b[0],'ko'));
  return {flags,causes};
}

const actions=new Map([
  ['개념 부족','책을 덮고 핵심 개념을 한 문장으로 설명해 보세요.'],
  ['판례 혼동','결론이 갈리는 판례 두 개의 사실관계를 비교해 보세요.'],
  ['유사 개념 혼동','헷갈린 개념 둘을 가르는 기준을 한 줄로 적어 보세요.'],
  ['단순 실수','다음 세트에서는 발문의 긍정·부정 표현에 먼저 표시해 보세요.'],
  ['시간 부족','한 번에 풀리지 않는 문항에 표시하고 마지막에 돌아와 보세요.'],
  ['문제 해석 오류','선지를 읽기 전에 무엇을 묻는지 짧게 바꿔 말해 보세요.']
]);

export function mountFocus(host,rows,docs,subject,range,counts,open){
  const {flags,causes}=focusRows(rows,subject,range);
  host.replaceChildren();host.onclick=null;
  if(!flags.length&&!causes.length)return;
  const groups=flags.length?[['△ 헷갈린 정답',flags],...causes]:causes;
  const known=causes.reduce((sum,[,items])=>sum+items.length,0);
  const note=flags.length?'정답 '+counts.correct+'건 중 △ '+flags.length+'건':'';
  const summary=[note,known?'원인 기록 '+known+'건':''].filter(Boolean).join(' · ');
  const sources=[];
  host.innerHTML='<details class="focus-summary"><summary>'+esc(summary)+'</summary><div>'+
    groups.map(([name,items],index)=>{
      const hint=actions.get(name)||(!items[0].reason?'점수에는 정답으로 반영했어요. 해설을 가리고 근거를 떠올려 보세요.':'');
      const seen=new Set(),links=[];
      for(const r of [...items].sort((a,b)=>b.day.localeCompare(a.day))){
        const key=r.id+'#'+r.number;
        if(seen.has(key))continue;
        seen.add(key);
        const i=sources.push(r)-1;
        links.push('<button data-source-row="'+i+'"><span>'+esc(paperDisplayTitle(docs.get(r.id)))+' <b>'+r.number+'번</b></span><small>'+esc(r.day.slice(5).replace('-','.'))+'</small></button>');
        if(links.length===5)break;
      }
      return '<details '+(index===0?'open':'')+'><summary>'+esc(name)+' · '+items.length+'건</summary>'+
        (hint?'<p>'+esc(hint)+'</p>':'')+'<div class="history-sources">'+links.join('')+'</div></details>';
    }).join('')+'</div></details>';
  host.onclick=guard(e=>{
    const b=e.target.closest('[data-source-row]');if(!b)return;
    const r=sources[+b.dataset.sourceRow];return open(r.id,null,r.number);
  });
}

export function mountRetests(host,changes,times,docs,open){
  const names={correct:'다시 맞힘',again:'반복 오답',clear:'△에서 확실한 정답'};
  const items=Object.keys(names).filter(k=>changes[k].length);
  const sources=[];
  const title=items.map(k=>names[k]+' '+changes[k].length+'문항').join(' · ');
  const progress=title?'<details class="focus-summary"><summary>'+esc(title)+'</summary>'+
    '<p>이전 기록과 비교해 이 기간의 마지막 변화를 원문별로 한 번씩 세요. 채점을 마친 회차와 직접 기록한 복습 결과를 반영해요.</p>'+
    items.map(k=>'<details><summary>'+names[k]+' · '+changes[k].length+'문항</summary><div class="history-sources">'+
      changes[k].slice(0,10).map(r=>{
        const i=sources.push(r)-1;
        return '<button data-retest="'+i+'"><span>'+esc(paperDisplayTitle(docs.get(r.id)))+' <b>'+r.number+'번</b></span><small>'+esc(r.day.slice(5))+'</small></button>';
      }).join('')+(changes[k].length>10?'<p>최근 10문항을 표시해요.</p>':'')+'</div></details>').join('')+'</details>':'';
  host.innerHTML=progress+(times.length?'<details class="focus-summary"><summary>실전 풀이 시간 · 과목당 25문항</summary>'+
    times.map(t=>'<p><strong>'+esc(t.name)+'</strong> · '+(t.previous?'직전 '+t.previous+'분 → ':'')+'최근 '+t.latest+'분'+
      (t.count>1?' · '+t.count+'회 평균 '+t.mean+'분':'')+'</p>').join('')+
    '<p>직접 시간을 기록하고 채점을 마친 회차만 비교해요.</p></details>':'');
  host.onclick=guard(e=>{
    const button=e.target.closest('[data-retest]');if(!button)return;
    const r=sources[+button.dataset.retest];return open(r.id,null,r.number);
  });
}
