import {chooseSection,sessionSubjects} from './mock-session.js';
import {studyDay} from './study-events.js';
import {state} from './db.js';
import {esc,guard} from './ui.js';
import {resourcesFor} from './resource-store.js';
import {mockSourceCaption} from './mock-source-scope.js';

export function mountSession(box,printable,showRounds){
  box.innerHTML='<section class="exam-planner"><div class="exam-heading"><h2>네 과목 실전</h2><strong data-total></strong></div>'+
    '<p class="sub">2015~2026년 기출을 재구성해요.</p><ol class="exam-order" aria-label="시험지 순서">'+
    sessionSubjects.map(subject=>'<li>'+esc(subject)+'</li>').join('')+'</ol>'+
    '<form><div class="exam-fields"><label>과목당 문항 수<select name="per"><option value="10">10문항</option><option value="20" selected>20문항</option><option value="25">25문항</option></select></label>'+
    '<label>구성 방식<select name="focus"><option value="balance">실전 균형</option><option value="weak">약점 보완</option></select></label>'+
    '<label>출제 범위<select name="scope"><option value="basic">국가직·지방직·서울시 9급</option><option value="expanded">다른 급수·직렬 포함</option></select></label></div>'+
    '<details><summary>중복 제외와 정답 기준</summary><p class="sub" data-ratio></p>'+
    '<label class="tick"><input type="checkbox" name="unseen" checked>이미 푼 문항 제외</label>'+
    '<label class="tick"><input type="checkbox" name="unprinted" checked>최근 30일 보관·출력한 문항 제외</label>'+
    '<label class="tick"><input type="checkbox" name="publicOnly">문항별 공개 정답이 확인된 문항만</label>'+
    '<label class="tick"><input type="checkbox" name="readyOnly">인쇄 영역이 준비된 문항만</label>'+
    '<p class="sub">확장 범위 · '+esc(mockSourceCaption)+'<br>가답안·정답 검토 대상은 제외합니다. 정답 PDF만 연결된 문항은 원본 확인이 필요할 수 있습니다.</p></details>'+
    '<div class="row"><button type="submit" class="primary">실전 문제지 구성</button><button data-cancel type="button" hidden>준비 취소</button></div></form>'+
    '<p role="status" aria-live="polite"></p><div data-session-result></div></section>';
  const form=box.querySelector('form'),fields=form.elements,result=box.querySelector('[data-session-result]'),
    start=form.querySelector('[type=submit]'),stop=form.querySelector('[data-cancel]'),status=box.querySelector('[role=status]');
  let controller;
  const current=signal=>box.isConnected&&!box.hidden&&!signal.aborted;
  function busy(flag){start.disabled=flag;stop.hidden=!flag}
  function cancel(){
    if(controller){controller.abort();controller=null;busy(false);status.textContent='준비를 취소했습니다.'}
  }
  function settings(){
    const field=k=>fields.namedItem(k);
    return {per:Number(field('per').value),focus:field('focus').value==='weak',expanded:field('scope').value==='expanded',
      unseen:field('unseen').checked,unprinted:field('unprinted').checked,publicOnly:field('publicOnly').checked,readyOnly:field('readyOnly').checked};
  }
  function changed(){
    cancel();result.replaceChildren();status.textContent='';
    const {per,focus}=settings();
    box.querySelector('[data-total]').textContent='총 '+per*sessionSubjects.length+'문항';
    box.querySelector('[data-ratio]').textContent='최근 기출과 인쇄 영역을 확인한 문항부터 고릅니다. 과목당 최대 '+Math.ceil(per*(focus ? .5 : .25))+'문항은 최근 오답과 같은 테마로, 나머지는 주제와 출처를 고르게 섞습니다. 약점 자료가 부족하면 일반 기출로 채웁니다.';
  }
  form.onchange=changed;stop.onclick=cancel;changed();
  function nudge(text,field,value){
    const button=document.createElement('button');button.type='button';button.textContent=text;
    button.onclick=()=>{const el=fields.namedItem(field);if(el.type==='checkbox')el.checked=value;else el.value=value;changed();form.requestSubmit()};
    result.querySelector('[data-adjust]').append(button);
  }
  function render(sections,opts,date){
    const {per}=opts,short=sections.filter(s=>s.deficit),items=sections.flatMap(s=>s.items);
    const total=k=>sections.reduce((n,s)=>n+s[k],0);
    status.textContent=short.length?'문항이 부족한 과목이 있어요. 조건을 조정하면 네 과목을 같은 수로 구성할 수 있어요.':
      '9급 기본 범위 '+total('basic')+'문항 · 약점 관련 '+total('weak')+'문항';
    result.innerHTML='<div class="exam-results">'+sections.map((section,i)=>{
      const {subject,available,weak,deficit}=section;
      const note=deficit?deficit+'문항 부족':short.length?'구성 가능':(i*per+1)+'~'+((i+1)*per)+'번';
      return '<div><strong>'+esc(subject)+'</strong><b class="'+(deficit?'need':'')+'">'+note+'</b><small>'+
        (short.length?'후보 '+available+'문항':'약점 관련 '+weak+'문항')+'</small></div>';
    }).join('')+'</div>';
    if(short.length){
      result.insertAdjacentHTML('beforeend','<div class="row" data-adjust></div><p class="sub">자료실에서 부족한 과목의 원본과 정답 자료를 확인하거나, 문항 수 지정 모의고사에서 과목별로 만들 수 있습니다.</p>');
      if(!opts.expanded)nudge('출제 범위 넓히기','scope','expanded');
      if(opts.per>10&&sections.every(s=>s.available>=10))nudge('과목당 10문항으로 구성','per','10');
      if(total('recent'))nudge('최근 출력 문항 허용','unprinted',false);
      if(total('solved'))nudge('이미 푼 문항 허용','unseen',false);
      if(opts.publicOnly)nudge('정답 PDF 연결 문항 허용','publicOnly',false);
      if(opts.readyOnly)nudge('원본에서 인쇄 영역 찾기','readyOnly',false);
      return;
    }
    const extra=items.length-total('publicKeys');
    result.insertAdjacentHTML('beforeend','<p class="sub">공개 정답 '+total('publicKeys')+'문항'+(extra?' · 정답 PDF 원본 확인 '+extra+'문항':'')+
      (total('pending')?' · 인쇄 영역 확인 예정 '+total('pending')+'문항':'')+'</p>'+
      '<div class="row"><button data-print-session class="primary">A4 미리보기</button><button data-session-shelf>회차 목록에서 채점</button></div>'+
      '<p class="sub">PDF로 저장하거나 인쇄하면 문제지가 보관됩니다. 종이로 푼 뒤 회차 목록에서 틀린 번호를 선택하세요.</p>');
    result.querySelector('[data-session-shelf]').onclick=guard(showRounds);
    const print=result.querySelector('[data-print-session]');
    print.onclick=guard(async()=>{
      cancel();controller=new AbortController();const {signal}=controller;
      busy(true);print.disabled=true;
      try{
        const title=date+' · 네 과목 '+(opts.focus?'약점 보완':'실전 균형')+' · 기출 재구성 모의고사';
        await printable(items,()=>current(signal),status,title,{signal,preserveSources:true,keepOnOutput:true,blindMock:true});
        if(current(signal))status.textContent='인쇄 전 각 과목의 첫 번호와 공통 지문이 온전히 보이는지 확인해 주세요.';
      }catch(error){
        if(current(signal))status.textContent=error.message+' 조건에서 인쇄 영역이 준비된 문항만 선택해 다시 구성할 수 있습니다.';
      }finally{print.disabled=false;if(controller?.signal===signal){controller=null;busy(false)}}
    });
  }

  form.onsubmit=guard(async e=>{
    e.preventDefault();cancel();controller=new AbortController();const {signal}=controller;
    busy(true);result.replaceChildren();status.textContent='보관한 원본과 학습 기록을 확인하고 있습니다.';
    try{
      const opts=settings(),now=new Date(),date=studyDay(now),archive=await state();
      const [{loadCollection},{recommendationData},resources]=await Promise.all([
        import('./collection-store.js'),import('./recommendation-focus.js'),resourcesFor(archive)]);
      const plan=recommendationData(archive,resources),sections=[];
      const tags=new Map([...(archive.bankTags||[]),...archive.questions].map(q=>[q.id,q]));
      const blocked=new Set((archive.libraryCards||[]).filter(c=>c.excluded||c.deleted||c.libraryHidden).map(c=>c.id));
      const goal=[archive.targetExam,archive.targetExam?.secondary].filter(x=>x?.name&&(!x.day||x.day>=date)).sort((a,b)=>(a.day||'9999').localeCompare(b.day||'9999'))[0];
      const target=goal?.name.match(/국가직|지방직|서울시/u)?.[0];
      for(const subject of sessionSubjects){
        if(!current(signal))return;
        const data=await loadCollection(archive,subject,signal,(n,total)=>{
          if(current(signal))status.textContent=subject+' · 원본 '+n+' / '+total+'개 확인 중';
        });
        sections.push(chooseSection(data.rows,plan(subject,now),{...opts,subject,year:Number(date.slice(0,4)),target,blocked,tags}));
      }
      if(current(signal))render(sections,opts,date);
    }catch(error){if(current(signal))status.textContent=error.message}
    finally{if(controller?.signal===signal){controller=null;busy(false)}}
  });
  return cancel;
}
