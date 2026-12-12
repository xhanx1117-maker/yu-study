import {chooseSection} from './mock-session.js';
import {studyDay} from './study-events.js';
import {state} from './db.js';
import {esc,guard} from './ui.js';
import {resourcesFor} from './resource-store.js';
import {sessionSizes,nextRound} from './session-format.js';
import {isLanguage,mockSourceCaption} from './mock-source-scope.js';
import {projectId} from './project-context.js';

export function mountSession(box,formats,printable,showRounds){
  const key='yu-study:session-format:'+projectId;
  let chosen=formats[0];
  try{chosen=formats.find(f=>f.numbering===localStorage.getItem(key))||chosen}catch{}
  box.innerHTML='<section class="exam-planner"><div class="exam-heading"><h2 data-session-title></h2><strong data-total></strong></div>'+
    (formats.length===1?'':'<div class="exam-choice" role="group" aria-label="실전 과목">'+
      formats.map(f=>'<button type="button" data-format="'+f.numbering+'"><b>'+esc(f.label)+'</b><small></small></button>').join('')+'</div>')+
    '<p class="sub" data-session-intro></p>'+
    '<form><div class="exam-fields"><label>과목당 문항 수<select name="per">'+sessionSizes.map(n=>'<option value="'+n+'">'+n+'문항'+(n===25?'':' 연습')+'</option>').join('')+'</select></label>'+
    '<label>구성 방식<select name="focus"><option value="balance">실전 균형</option><option value="weak">약점 보완</option></select></label>'+
    '<label>출제 범위<select name="scope"><option value="basic">국가직·지방직·서울시 9급</option><option value="expanded">다른 급수·직렬 포함</option></select></label></div>'+
    '<details><summary>중복 제외와 정답 기준</summary><p class="sub" data-ratio></p>'+
    '<label class="tick"><input type="checkbox" name="unseen" checked>이미 푼 문항 제외</label>'+
    '<label class="tick"><input type="checkbox" name="unprinted" checked>최근 30일 보관·출력한 문항 제외</label>'+
    '<label class="tick"><input type="checkbox" name="publicOnly">문항별 공개 정답이 확인된 문항만</label>'+
    '<label class="tick"><input type="checkbox" name="readyOnly">인쇄 영역이 준비된 문항만</label>'+
    '<p class="sub">행정법·행정학은 2015~2026년 기출을 사용해요. 범위를 넓히면 다음 시험도 포함해요.<br>'+esc(mockSourceCaption)+'<br>가답안·정답 검토 대상은 제외합니다. 정답 PDF만 연결된 문항은 원본 확인이 필요할 수 있습니다.</p></details>'+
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
    return {format:chosen,per:Number(field('per').value),focus:field('focus').value==='weak',expanded:field('scope').value==='expanded',
      unseen:field('unseen').checked,unprinted:field('unprinted').checked,publicOnly:field('publicOnly').checked,readyOnly:field('readyOnly').checked};
  }
  function changed(){
    cancel();result.replaceChildren();status.textContent='';start.classList.add('primary');
    const {per,focus}=settings(),{subjects,label}=chosen;
    const full=subjects.some(isLanguage);
    box.querySelector('[data-session-title]').textContent=label+' '+(per===25?'실전':'연습');
    box.querySelector('[data-session-intro]').textContent=full?
      '기출 재구성 · 국어와 영어는 2025년 이후 국가직·지방직 9급만 사용해요.':
      '기출 재구성 · 보유한 2015~2026년 '+label+' 기출에서 골라요.';
    for(const [i,button] of [...box.querySelectorAll('[data-format]')].entries()){
      button.setAttribute('aria-pressed',String(chosen===formats[i]));
      button.querySelector('small').textContent=per*formats[i].subjects.length+'문항';
    }
    start.textContent=per===25?'실전 문제지 구성':'연습 문제지 구성';
    box.querySelector('[data-total]').textContent='총 '+per*subjects.length+'문항';
    box.querySelector('[data-ratio]').textContent=(subjects.length>1?'과목마다 ':'')+Math.ceil(per*(focus ? .5 : .25))+'문항까지 최근 오답 테마를 우선해요.'+
      (full?' 공통 지문은 한 묶음으로 유지하고 국어·영어의 시험과 연도 조건은 바꾸지 않아요.':'');
  }
  function choose(format){
    chosen=format;
    try{localStorage.setItem(key,chosen.numbering)}catch{}
    changed();
  }
  box.querySelectorAll('[data-format]').forEach((button,i)=>button.onclick=()=>{
    if(chosen!==formats[i])choose(formats[i]);
  });
  form.onchange=changed;stop.onclick=cancel;changed();
  function nudge(text,field,value){
    const button=document.createElement('button');button.type='button';button.textContent=text;
    button.onclick=()=>{
      if(field==='format')choose(value);
      else{
        const el=fields.namedItem(field);
        if(el.type==='checkbox')el.checked=value;else el.value=value;
        changed();
      }
      form.requestSubmit();
    };
    result.querySelector('[data-adjust]').append(button);
  }
  function render(sections,opts,date,round){
    const {per,format}=opts,short=sections.filter(s=>s.deficit),items=sections.flatMap(s=>s.items);
    const total=k=>sections.reduce((n,s)=>n+s[k],0);
    status.textContent=short.length?'조건에 맞는 문항이 부족해요.':'';
    if(!short.length){start.textContent='다시 뽑기';start.classList.remove('primary')}
    result.innerHTML='<div class="exam-results">'+sections.map(({subject,items,weak,deficit})=>{
      const note=deficit?deficit+'문항 부족':short.length?'구성 가능':'1~'+per+'번';
      return '<div><strong>'+esc(subject)+'</strong><b class="'+(deficit?'need':'')+'">'+note+'</b><small>'+
        (short.length?items.length+' / '+per+'문항':weak?'약점 관련 '+weak+'문항':per+'문항')+'</small></div>';
    }).join('')+'</div>';
    if(short.length){
      const language=short.some(s=>isLanguage(s.subject)),admin=short.some(s=>!isLanguage(s.subject));
      const blocks=short.some(s=>s.available>s.items.length);
      result.insertAdjacentHTML('beforeend','<p class="sub">'+(language?'국어·영어는 2025년 이후 국가직·지방직 9급만 포함해요. ':'')+
        (blocks?'공통 지문을 나누지 않고 구성할 수 있는 수예요. ':'')+
        '자료실에서 원본 시험지와 정답을 확인하세요.</p><div class="row" data-adjust></div>');
      const alternative=formats.findLast(f=>f.subjects.every(sub=>sections.some(s=>s.subject===sub&&!s.deficit)));
      if(alternative)nudge(alternative.label+'만 '+per*alternative.subjects.length+'문항 구성','format',alternative);
      if(short.some(s=>s.solved))nudge('이미 푼 문항 허용','unseen',false);
      if(short.some(s=>s.recent))nudge('최근 출력 문항 허용','unprinted',false);
      if(admin&&!opts.expanded)nudge((sections.length===1?format.label:'행정법·행정학')+' 범위 넓히기','scope','expanded');
      if(opts.publicOnly)nudge('정답 PDF 연결 문항 허용','publicOnly',false);
      if(opts.readyOnly)nudge('원본에서 인쇄 영역 찾기','readyOnly',false);
      for(const n of sessionSizes)if(n<per&&sections.every(s=>s.possible&(1<<n)))nudge((sections.length===1?'':'과목당 ')+n+'문항으로 연습','per',String(n));
      return;
    }
    const summary=values=>[...values].map(([name,count])=>esc(name)+' '+count+'문항').join(' · ');
    const language=format.subjects.some(isLanguage);
    const details='<details class="exam-evidence"><summary>'+(language?'기출 출처와 국어·영어 유형 확인':'기출 출처 확인')+'</summary>'+
      sections.map(s=>(sections.length>1?'<h3>'+s.subject+'</h3>':'')+
        '<p class="sub">'+summary([...s.origins].sort(([a],[b])=>b.localeCompare(a,'ko')))+'</p>'+
        (s.types.size?'<p class="sub">'+summary(s.types)+(s.passages?' · 공통 지문 '+s.passages+'묶음':'')+'</p>':'')).join('')+
      (language?'<p class="sub">발문과 지문으로 유형을 추정해 보유 기출의 분포를 참고해요. 실제 시험의 유형별 문항 수는 달라질 수 있어요.</p>':'')+'</details>';
    const extra=items.length-total('publicKeys');
    result.insertAdjacentHTML('beforeend',details+'<p class="sub">공개 정답 '+total('publicKeys')+'문항'+(extra?' · 정답 PDF 원본 확인 '+extra+'문항':'')+
      (total('pending')?' · 인쇄 영역 확인 예정 '+total('pending')+'문항':'')+'</p>'+
      '<div class="row exam-output"><button data-print-session class="primary">A4 미리보기</button><button data-session-shelf hidden>회차 목록에서 채점</button></div>'+
      '<p class="sub">PDF로 저장하거나 인쇄하면 회차 목록에도 보관돼요.</p>');
    const shelf=result.querySelector('[data-session-shelf]');
    shelf.onclick=guard(showRounds);
    const print=result.querySelector('[data-print-session]');
    let stored;
    print.onclick=guard(async()=>{
      if(stored){
        const {openSheet}=await import('./worksheet-ui.js');
        const active=()=>print.isConnected&&!box.hidden;
        if(active())await openSheet(stored,undefined,undefined,active);
        return;
      }
      cancel();controller=new AbortController();const {signal}=controller;
      busy(true);print.disabled=true;
      try{
        const title=date+' · '+format.label+' '+(per===25?'실전':'연습')+' '+items.length+'문항 · 제'+round+'회 · 기출 재구성'+(opts.focus?' · 약점 보완':'');
        await printable(items,()=>current(signal),status,title,{signal,preserveSources:true,keepOnOutput:true,blindMock:true,numbering:format.numbering,
          onStored:id=>{
            if(!print.isConnected)return;
            stored=id;shelf.hidden=false;shelf.textContent='회차 목록';
            print.textContent='지금 채점하기';status.textContent='제'+round+'회 문제지를 보관했어요.';
          }});
        if(current(signal))status.textContent='인쇄 전 문항 번호와 지문이 온전히 보이는지 확인해 주세요.';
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
      for(const subject of opts.format.subjects){
        if(!current(signal))return;
        const data=await loadCollection(archive,subject,signal,(n,total)=>{
          if(current(signal))status.textContent=subject+' · 원본 '+n+' / '+total+'개 확인 중';
        },undefined,true);
        sections.push(chooseSection(data.rows,plan(subject,now),{...opts,subject,year:Number(date.slice(0,4)),target,blocked,tags}));
      }
      if(current(signal))render(sections,opts,date,nextRound(archive.worksheets,opts.format.numbering,opts.per*sections.length));
    }catch(error){if(current(signal))status.textContent=error.message}
    finally{if(controller?.signal===signal){controller=null;busy(false)}}
  });
  return cancel;
}
