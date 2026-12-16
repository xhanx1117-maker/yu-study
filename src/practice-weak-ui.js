import {esc,guard,modal} from './ui.js';
import {practiceWeakness,languages,weakItems} from './practice-learning.js';
import {lifetime} from './practice-dialog.js';
import {updateTotal} from './subject-picker.js';

export function weakReview(archive,refresh,folder,previous){
  const groups=practiceWeakness(archive).filter(g=>!folder||g.subject===folder);
  const choices=groups.filter(g=>g.items.length);
  const selected=new Set(previous?.keys??choices.map(g=>g.key));
  const rate=(total,wrong)=>Math.round((total-wrong)*1000/total)/10+'%';
  const revised=archive.documents.some(d=>d.practicePaper?.revision>1);
  const panel=modal('<h2>유형별 복습</h2><p class="sub">문항별 마지막 확정 채점 기준이에요. △는 정답에 포함돼요.'+
    (revised?' 수정판은 새로 채점한 결과부터 반영해요.':'')+'</p>'+
    (groups.length?'<div class="weak-types">'+languages.map(subject=>{
      const parts=groups.filter(g=>g.subject===subject);
      if(!parts.length)return '';
      const total=parts.reduce((n,g)=>n+g.total,0),miss=parts.reduce((n,g)=>n+g.wrong,0),flags=parts.reduce((n,g)=>n+g.flags,0);
      return '<section><h3>'+subject+' <span>'+total+'문항</span><b>정답률 '+rate(total,miss)+'</b></h3><p>오답 '+miss+' · △ '+flags+'</p>'+
        parts.map(g=>{
          const examples=[...g.kinds].filter(k=>k!==g.area);
          return '<button data-type="'+groups.indexOf(g)+'" '+(!g.items.length?'disabled':'')+'>'+
            '<span class="weak-type"><strong>'+esc(g.area)+'</strong><small>'+g.total+'문항 중 '+(g.items.length?'오답 '+g.wrong+' · △ '+g.flags:'모두 정답')+'</small>'+
            (examples.length?'<small class="weak-kinds">'+esc(examples.slice(0,2).join(' · '))+(examples.length>2?' 외 '+(examples.length-2)+'종':'')+'</small>':'')+'</span></button>';
        }).join('')+'</section>';
    }).join('')+'</div>':'<p>최신 판본을 채점하면 유형별로 살펴볼 수 있어요.</p>')+
    (choices.length?'<div class="weak-selection"><div class="weak-options"><button data-all-types>전체 해제</button>'+
      '<select aria-label="복습 대상"><option value="both">오답과 △</option><option value="wrong">오답만</option><option value="flag">△만</option></select>'+
      '<select aria-label="복습 문항 수"><option value="10">최대 10문항</option><option value="20">최대 20문항</option><option value="25">최대 25문항</option><option value="50">최대 50문항</option><option value="100">최대 100문항</option></select></div>'+
      '<div class="weak-actions"><strong aria-live="polite"></strong><button data-weak-review>해설 모아보기</button><button class="primary" data-weak-paper>복습지 만들기</button></div>'+
      '<p class="sub" role="status"></p></div>':groups.length?'<p>지금 다시 풀 오답과 △가 없어요.</p>':''));
  panel.classList.add('practice-dialog','weak-dialog');
  if(!choices.length)return;
  const signal=lifetime(panel),[mode,limit]=panel.querySelectorAll('select'),buttons=panel.querySelectorAll('[data-type]'),
    all=panel.querySelector('[data-all-types]'),status=panel.querySelector('[role=status]'),total=panel.querySelector('.weak-actions strong'),
    paper=panel.querySelector('[data-weak-paper]'),review=panel.querySelector('[data-weak-review]');
  if(previous){mode.value=previous.mode;limit.value=previous.limit}
  let items=[],busy=false;
  function draw(){
    for(const b of buttons)b.setAttribute('aria-pressed',String(selected.has(groups[b.dataset.type].key)));
    all.textContent=selected.size?'전체 해제':'전체 선택';
    const count=groups.reduce((n,g)=>n+(selected.has(g.key)?g.items.filter(i=>mode.value==='both'||i.mark===mode.value).length:0),0);
    items=weakItems(groups,selected,mode.value,Number(limit.value));
    updateTotal(total,(count>items.length?count+'개 중 ':'')+items.length+'문항');
    status.textContent=count>items.length?'오답부터, 같은 표시라면 최근 채점한 순서로 골랐어요.':
      count?'복습지에 인쇄된 번호로 다시 채점할 수 있어요.':selected.size?'선택한 유형에 해당 표시가 없어요.':'복습할 유형을 선택하세요.';
    review.disabled=paper.disabled=!items.length||busy;
  }
  for(const b of buttons)b.onclick=()=>{
    const key=groups[b.dataset.type].key;
    if(!selected.delete(key))selected.add(key);
    draw();
  };
  all.onclick=()=>{if(selected.size)selected.clear();else for(const g of choices)selected.add(g.key);draw()};
  mode.onchange=limit.onchange=draw;
  review.onclick=guard(async()=>{
    const {reviewSheet}=await import('./practice-review-ui.js');
    if(signal.aborted||!items.length)return;
    const attempt={wrong:[],uncertain:[]};
    items.forEach((i,n)=>attempt[i.mark==='wrong'?'wrong':'uncertain'].push(n+1));
    const sheet={title:'창작 유형별 복습',refs:items.map(i=>({doc:i.docId,number:i.number})),reviewHeadings:items.map(i=>i.label)};
    return reviewSheet(archive,sheet,attempt,()=>weakReview(archive,refresh,folder,{keys:selected,mode:mode.value,limit:limit.value}));
  });
  paper.onclick=guard(async()=>{
    if(!items.length||busy)return;
    const title=[...new Set(items.map(i=>i.p.subject))].join('·')+' 유형별 복습 · '+items.length+'문항';
    try{
      busy=true;draw();status.textContent='복습지 준비 중…';
      panel.querySelector('.weak-types').inert=panel.querySelector('.weak-options').inert=true;
      const {printable}=await import('./mock-ui.js');
      if(signal.aborted)return;
      await printable(items,()=>panel.isConnected,status,title,{signal,preserveSources:true,keepOnOutput:true,blindMock:true,
        onStored:()=>guard(refresh)(),onGraded:refresh});
    }catch(error){if(!signal.aborted)throw error}
    finally{
      if(panel.isConnected){
        panel.querySelector('.weak-types').inert=panel.querySelector('.weak-options').inert=false;
        busy=false;draw();
      }
    }
  });
  draw();
}
