import {pendingSubject,pairStatus} from './subject-grading.js';
import {queueReceipts} from './printed-state.js';
import {practiceEditions,practiceSection,practiceStatus} from './practice-paper.js';
import {chooseSection} from './mock-session.js';
import {studyDay} from './study-events.js';
import {state} from './db.js';
import {esc,guard} from './ui.js';
import {resourcesFor} from './resource-store.js';
import {subjectPicker,updateTotal} from './subject-picker.js';
import {sessionSizes,nextRound,selectedFormat,sessionSubjects} from './session-format.js';
import {isLanguage,mockSourceCaption} from './mock-source-scope.js';
import {projectId} from './project-context.js';

export function mountSession(box,formats,printable,showRounds,initial,imported){
  const key='yu-study:session-format:'+projectId;
  const enabled=sessionSubjects.filter(name=>formats.some(f=>f.subjects.includes(name)));
  let chosen=formats[0];
  try{chosen=formats.find(f=>f.numbering===localStorage.getItem(key))||chosen}catch{}
  const sourceKey='yu-study:practice-source:'+projectId;
  const editions=practiceEditions(initial,queueReceipts(initial));
  let edition=imported?.key||'',archiveSnapshot=initial,priorSheet;
  if(imported)chosen=selectedFormat(imported.subjects);
  else try{edition=localStorage.getItem(sourceKey)||''}catch{}
  box.innerHTML='<section class="exam-planner"><div class="exam-heading"><h2 data-session-title></h2><strong aria-live="polite" data-total></strong></div>'+
    '<div data-picker></div>'+
    (editions.length?'<div class="practice-source"><label>국어·영어 출처<select data-practice><option value="">기출 재구성</option>'+
      editions.map((entry,i)=>'<option value="'+i+'" '+(entry.key===edition?'selected':'')+'>'+esc(entry.title)+' · '+esc([...entry.papers.keys()].join('·'))+'</option>').join('')+
      '</select></label><div data-practice-state></div></div>':'')+
    '<p class="sub" data-session-intro></p>'+
    '<form><div class="exam-fields"><label>과목당 문항 수<select name="per">'+sessionSizes.map(n=>'<option value="'+n+'">'+n+'문항'+(n===25?'':' 연습')+'</option>').join('')+'</select></label>'+
    '<label>구성 방식<select name="focus"><option value="balance">실전 균형</option><option value="weak">약점 보완</option></select></label>'+
    '<label data-scope-field><span>출제 범위</span><select name="scope"><option value="basic">국가직·지방직·서울시 9급</option><option value="expanded">다른 급수·직렬 포함</option></select></label></div>'+
    '<details><summary>중복 제외와 정답 기준</summary><p class="sub" data-ratio></p>'+
    '<label class="tick"><input type="checkbox" name="unseen" checked>이미 푼 문항 제외</label>'+
    '<label class="tick"><input type="checkbox" name="unprinted" checked>최근 30일 보관·출력한 문항 제외</label>'+
    '<label class="tick"><input type="checkbox" name="publicOnly">문항별 공개 정답이 확인된 문항만</label>'+
    '<label class="tick"><input type="checkbox" name="readyOnly">인쇄 영역이 준비된 문항만</label>'+
    '<label data-policy>법령·제도 검토<select name="policy"><option value="safe">검토 필요·정답 변경 표시 제외</option><option value="checked">직접 검토 완료한 문항만</option><option value="all">검토 표시와 관계없이 모두 포함</option></select><small>회차 목록에서 문항별로 표시할 수 있어요. 표시가 없으면 출제 당시 기준이에요.</small></label>'+
    '<p class="sub"><span data-admin-source>범위를 넓히면 다음 시험도 포함해요.<br>'+esc(mockSourceCaption)+'<br></span>가답안·정답 검토 대상은 제외합니다. 정답 PDF만 연결된 문항은 원본 확인이 필요할 수 있습니다.</p></details>'+
    '<div class="row"><button type="submit" class="primary">실전 문제지 구성</button><button data-session-reading type="button" hidden>문항 해설</button><button data-cancel type="button" hidden>준비 취소</button></div></form>'+
    '<p role="status" aria-live="polite"></p><div data-session-result></div></section>';
  const form=box.querySelector('form'),fields=form.elements,result=box.querySelector('[data-session-result]'),
    start=form.querySelector('[type=submit]'),stop=form.querySelector('[data-cancel]'),status=box.querySelector('[role=status]');
  const picker=subjectPicker(box.querySelector('[data-picker]'),{label:'실전 과목',subjects:enabled,
    selected:chosen.subjects,shortcut:enabled.length===4?'네 과목':'전체',onChange:names=>choose(selectedFormat(names))});
  const source=box.querySelector('[data-practice]');
  const selectedEdition=()=>source?.value?editions[Number(source.value)]:null;
  const languagesOnly=()=>chosen?.subjects.every(isLanguage);
  const hasSet=()=>chosen?.subjects.some(isLanguage)&&selectedEdition();
  const read=form.querySelector('[data-session-reading]');
  read.onclick=guard(async()=>{
    const {readEdition}=await import('./mock-reading.js');
    if(hasSet()&&languagesOnly())readEdition(archiveSnapshot,hasSet(),read,chosen.subjects);
  });
  let controller,missing=[];
  if(source)source.onchange=()=>{
    const selected=selectedEdition();
    try{localStorage.setItem(sourceKey,selected?.key||'')}catch{}
    if(selected&&!chosen?.subjects.some(isLanguage))choose(selectedFormat([...selected.papers.keys()]));
    else changed();
  };
  const current=signal=>box.isConnected&&!box.hidden&&!signal.aborted;
  function busy(flag){start.disabled=flag||!chosen||missing.length>0;stop.hidden=!flag}
  function cancel(){
    if(controller){controller.abort();controller=null;busy(false);status.textContent='준비를 취소했습니다.'}
  }
  function settings(){
    const field=k=>fields.namedItem(k);
    return {format:chosen,creative:hasSet()||null,editable:true,policy:field('policy').value,per:Number(field('per').value),focus:!field('focus').disabled&&field('focus').value==='weak',expanded:!field('scope').disabled&&field('scope').value==='expanded',
      unseen:field('unseen').checked,unprinted:field('unprinted').checked,publicOnly:field('publicOnly').checked,readyOnly:field('readyOnly').checked};
  }
  function changed(){
    cancel();result.replaceChildren();start.hidden=false;status.textContent='';start.classList.add('primary');
    const subjects=chosen?.subjects||[],label=chosen?.label;
    const active=hasSet(),fixed=active&&languagesOnly();
    const size=fields.namedItem('per');
    if(active)size.value='25';
    size.disabled=Boolean(active);
    fields.namedItem('focus').disabled=Boolean(fixed);
    form.querySelector('.exam-fields').hidden=Boolean(fixed);
    form.querySelector('details').hidden=Boolean(fixed);
    const {per,focus}=settings();
    const languages=subjects.filter(isLanguage),admin=subjects.filter(name=>!isLanguage(name));
    missing=active?languages.filter(n=>!active.papers.has(n)):[];
    read.hidden=!fixed||missing.length>0;
    priorSheet=null;
    if(source)source.closest('.practice-source').hidden=!languages.length;
    const selection=selectedEdition();
    const userState=box.querySelector('[data-practice-state]');
    if(userState){
      userState.hidden=!selection;
      if(selection)userState.textContent=practiceStatus(selection);
    }
    if(fixed&&!missing.length)priorSheet=archiveSnapshot.worksheets?.findLast(w=>w.numbering===chosen.numbering&&
      w.refs.length===per*subjects.length&&w.refs.every((r,i)=>r.doc===active.papers.get(subjects[Math.floor(i/per)]).id&&r.number===i%per+1));
    const intro=box.querySelector('[data-session-intro]');
    box.querySelector('[data-session-title]').textContent=chosen?label+' '+(per===25?'실전':'연습'):'과목 선택';
    const scope=box.querySelector('[data-scope-field]');
    scope.hidden=!admin.length;fields.namedItem('scope').disabled=!admin.length;
    scope.firstElementChild.textContent=languages.length?admin.join('·')+' 범위':'출제 범위';
    box.querySelector('[data-admin-source]').hidden=!admin.length;
    box.querySelector('[data-policy]').hidden=!admin.length;
    intro.textContent=chosen?'기출 재구성 · '+[
      languages.length?languages.join('·')+' 2025년 이후 국가직·지방직 9급':'',
      admin.length?admin.join('·')+' 2015~2026년':''
    ].filter(Boolean).join(' / '):'원하는 과목을 하나 이상 선택하세요. 여러 과목을 함께 고를 수 있어요.';
    if(active)intro.textContent=missing.length?missing.join('·')+' 원고가 없어요. 보관한 과목을 선택하거나 출처를 바꿔 주세요.':
      languages.join('·')+' 창작 · 문항과 순서 고정'+(admin.length?' / '+admin.join('·')+' 기출 재구성 · 아래 설정은 기출에만 적용돼요.':' · 문항별 해설 포함');
    updateTotal(box.querySelector('[data-total]'),'총 '+per*subjects.length+'문항');
    start.textContent=priorSheet?'보관한 문제지 열기 · 채점·재인쇄':fixed?'A4 미리보기':per===25?'실전 문제지 구성':'연습 문제지 구성';
    busy(false);
    box.querySelector('[data-ratio]').textContent=(subjects.length>1?'과목마다 ':'')+Math.ceil(per*(focus ? .5 : .25))+'문항까지 최근 오답 테마를 우선해요.'+
      (languages.length&&!active?' 공통 지문과 연결된 문항을 함께 뽑아요.':'');
  }
  function choose(format){
    chosen=format;
    picker.set(chosen?.subjects||[]);
    try{if(chosen)localStorage.setItem(key,chosen.numbering);else localStorage.removeItem(key)}catch{}
    changed();
  }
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
  function render(sections,opts,date,round,editing){
    const {per,format}=opts,short=sections.filter(s=>s.deficit),items=sections.flatMap(s=>s.items);
    const total=k=>sections.reduce((n,s)=>n+(s[k]||0),0);
    const creative=total('creative'),fixed=creative&&languagesOnly();
    status.textContent=short.length?'조건에 맞는 문항이 부족해요.':'';
    if(!short.length&&!fixed){start.textContent='다시 뽑기';start.classList.remove('primary')}
    result.innerHTML=fixed?'':'<div class="exam-results">'+sections.map(({subject,items,weak,deficit})=>{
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
      const alternative=selectedFormat(sections.filter(s=>!s.deficit).map(s=>s.subject));
      if(alternative)nudge(alternative.label+'만 '+per*alternative.subjects.length+'문항 구성','format',alternative);
      if(short.some(s=>s.solved))nudge('이미 푼 문항 허용','unseen',false);
      if(short.some(s=>s.recent))nudge('최근 출력 문항 허용','unprinted',false);
      if(total('held'))result.insertAdjacentHTML('beforeend','<p class="sub">법령·제도 검토 조건으로 '+total('held')+'문항을 제외했어요.</p>');
      if(admin&&!opts.expanded)nudge(short.filter(s=>!isLanguage(s.subject)).map(s=>s.subject).join('·')+' 범위 넓히기','scope','expanded');
      if(opts.publicOnly)nudge('정답 PDF 연결 문항 허용','publicOnly',false);
      if(opts.readyOnly)nudge('원본에서 인쇄 영역 찾기','readyOnly',false);
      for(const n of sessionSizes)if(n<per&&sections.every(s=>s.possible&(1<<n)))nudge((sections.length===1?'':'과목당 ')+n+'문항으로 연습','per',String(n));
      return;
    }
    const summary=values=>[...values].map(([name,count])=>esc(name)+' '+count+'문항').join(' · ');
    const language=format.subjects.filter(isLanguage).join('·');
    const details='<details class="exam-evidence"><summary>'+(creative?'창작 회차와 구성 확인':language?'기출 출처와 '+language+' 유형 확인':'기출 출처 확인')+'</summary>'+
      sections.map(s=>(sections.length>1?'<h3>'+s.subject+'</h3>':'')+
        (!isLanguage(s.subject)?'<p class="sub">직접 검토 완료 '+s.checked+'문항 · 출제 당시 기준 '+(s.items.length-s.checked-s.flagged)+'문항'+(s.flagged?' · 재검토 표시 '+s.flagged+'문항':'')+'</p>':'')+
        '<p class="sub">'+summary([...s.origins].sort(([a],[b])=>b.localeCompare(a,'ko')))+'</p>'+
        (s.types.size?'<p class="sub">'+summary(s.types)+(s.passages?' · 공통 지문 '+s.passages+'묶음':'')+'</p>':'')).join('')+
      (language&&!creative?'<p class="sub">발문과 지문으로 유형을 추정해 보유 기출의 분포를 참고해요. 실제 시험의 유형별 문항 수는 달라질 수 있어요.</p>':'')+'</details>';
    const extra=items.length-total('publicKeys')-creative;
    result.insertAdjacentHTML('beforeend',(fixed?'':details+'<p class="sub">'+[creative?'창작 정답·해설 '+creative+'문항':'',!fixed?'공개 정답 '+total('publicKeys')+'문항':''].filter(Boolean).join(' · ')+(extra?' · 정답 PDF 원본 확인 '+extra+'문항':'')+
      (total('pending')?' · 인쇄 영역 확인 예정 '+total('pending')+'문항':'')+'</p>')+
      '<div class="row exam-output"><button data-print-session class="primary">A4 미리보기</button><button data-session-shelf hidden>회차 목록에서 채점</button></div>'+
      '<p class="sub" data-save-guide>PDF로 저장하거나 인쇄하면 회차 목록에도 보관돼요.</p>'+(fixed?details:''));
    const editable=sections.filter(s=>s.editor);
    const edit=document.createElement('details');edit.className='exam-adjust';
    edit.innerHTML='<summary>문항 교체</summary>'+
      '<p class="sub">같은 테마나 유형을 먼저 찾아요. 공통 지문은 문항 수가 같은 묶음으로 교체해요.</p>'+
      (editable.length>1?'<div class="row">'+editable.map((s,i)=>'<button data-edit-sub="'+i+'">'+esc(s.subject)+'</button>').join('')+'</div>':'')+
      '<div class="exam-reserve"></div>';
    if(editable.length)result.querySelector('.exam-output').before(edit);
    const list=edit.querySelector('.exam-reserve');
    let subject=editing?.subject||0;
    function showEditor(){
      for(const b of edit.querySelectorAll('[data-edit-sub]'))b.setAttribute('aria-pressed',String(Number(b.dataset.editSub)===subject));
      const {editor,subject:name}=editable[subject];
      list.innerHTML=editor.list().map((g,i)=>{
        const block=g.end!==g.start,number=g.start+(block?'~'+g.end:'')+'번';
        return '<div><span><b>'+esc(name)+' '+number+(block?' · 공통 지문':'')+'</b><small>'+esc(g.description)+'</small>'+
          (g.excerpt?'<small>'+esc(g.excerpt)+'</small>':'')+'</span><div>'+
          (g.canUndo?'<button data-undo="'+i+'" aria-label="'+number+' 교체 취소">되돌리기</button>':'')+
          '<button data-swap="'+i+'" aria-label="'+number+' 교체" '+(g.canReplace?'':'disabled')+'>'+(g.canReplace?'교체':'후보 없음')+'</button></div></div>';
      }).join('');
    }
    edit.ontoggle=()=>{if(edit.open&&!list.childElementCount)showEditor()};
    edit.onclick=e=>{
      const b=e.target.closest('button');if(!b||b.disabled||stored||controller)return;
      if(b.dataset.editSub!==undefined){subject=Number(b.dataset.editSub);showEditor();return}
      const index=Number(b.dataset.swap??b.dataset.undo);
      if(!editable[subject].editor.change(index,b.hasAttribute('data-undo')))return;
      render(sections,opts,date,round,{subject,index,undo:b.hasAttribute('data-undo'),y:b.getBoundingClientRect().top});
    };
    if(editing){
      edit.open=true;showEditor();
      const row=list.children[editing.index],next=row.querySelector('[data-swap]:enabled')||row.querySelector('button');
      const dy=next.getBoundingClientRect().top-editing.y;
      if(Math.abs(dy)>1)window.scrollBy({top:dy,behavior:'instant'});
      next.focus({preventScroll:true});
      if(row.animate&&matchMedia('(prefers-reduced-motion:no-preference)').matches)
        row.animate([{opacity:.52,transform:'translateY(3px)'},{opacity:1,transform:'none'}],{duration:185,easing:'ease-out'});
      status.textContent=editing.undo?'교체를 되돌렸어요.':'선택한 문항을 교체했어요.';
    }
    const shelf=result.querySelector('[data-session-shelf]');
    shelf.onclick=guard(showRounds);
    const print=result.querySelector('[data-print-session]');
    if(fixed){start.hidden=true;edit.hidden=true}
    let stored;
    print.onclick=guard(async()=>{
      if(stored){
        const {openSheet}=await import('./worksheet-ui.js');
        const active=()=>print.isConnected&&!box.hidden;
        if(active())await openSheet(stored,refreshStored,undefined,active);
        return;
      }
      cancel();controller=new AbortController();const {signal}=controller;
      busy(true);print.disabled=true;
      try{
        const title=date+' · '+format.label+' '+(per===25?'실전':'연습')+' '+items.length+'문항 · '+(opts.creative?'창작 '+opts.creative.title+(fixed?'':' · 기출 혼합 '+round+'회'):'제'+round+'회 · 기출 재구성')+(opts.focus?' · 약점 보완':'');
        await printable(items,()=>current(signal),status,title,{signal,preserveSources:true,keepOnOutput:true,blindMock:true,numbering:format.numbering,onGraded:refreshStored,
          onStored:id=>{
            if(!print.isConnected)return;
            stored=id;print.dataset.storedId=id;edit.remove();shelf.hidden=false;shelf.textContent='회차 목록';
            result.querySelector('[data-save-guide]').remove();
            print.textContent='지금 채점하기';status.textContent=(opts.creative?opts.creative.title:'제'+round+'회')+' 문제지를 보관했어요.';
            if(opts.creative)guard(refreshStored)();
          }});
        if(current(signal))status.textContent='인쇄 전 문항 번호와 지문이 온전히 보이는지 확인해 주세요.';
      }catch(error){
        if(current(signal))status.textContent=error.message+(fixed?'':' 조건에서 인쇄 영역이 준비된 문항만 선택해 다시 구성할 수 있습니다.');
      }finally{print.disabled=false;if(controller?.signal===signal){controller=null;busy(false)}}
    });
  }

  async function refreshStored(){
    if(!source&&!result.querySelector('[data-stored-id]'))return;
    archiveSnapshot=await state();
    if(!box.isConnected)return;
    const print=result.querySelector('[data-stored-id]');
    if(print){
      const stored=archiveSnapshot.worksheets?.find(w=>w.id===print.dataset.storedId),saved=stored?.attempts.at(-1);
      print.textContent=saved?.confirmed&&!pendingSubject(stored)?'채점 결과 보기 · 재인쇄':saved?'이어서 채점하기':'지금 채점하기';
      if(saved)status.textContent=saved.gradedSubject?pairStatus(stored):saved.confirmed?'채점을 완료했어요.':'채점 중인 표시를 저장했어요.';
    }
    const current=selectedEdition();
    if(!current)return;
    const latest=new Map(practiceEditions(archiveSnapshot,queueReceipts(archiveSnapshot)).map(e=>[e.key,e]));
    for(const entry of editions){
      const match=latest.get(entry.key);
      if(match)entry.status=match.status;
    }
    if(!latest.has(current.key))return;
    box.querySelector('[data-practice-state]').textContent=practiceStatus(current);
  }
  form.onsubmit=guard(async e=>{
    e.preventDefault();if(!chosen||missing.length)return;
    if(priorSheet){
      const {openSheet}=await import('./worksheet-ui.js');
      if(box.isConnected&&!box.hidden&&priorSheet)await openSheet(priorSheet.id,refreshStored,undefined,()=>box.isConnected&&!box.hidden);
      return;
    }
    cancel();controller=new AbortController();const {signal}=controller;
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
        if(opts.creative&&isLanguage(subject)){
          const id=opts.creative.papers.get(subject)?.id;
          sections.push(practiceSection(archive.documents.find(d=>d.id===id)));continue;
        }
        const data=await loadCollection(archive,subject,signal,(n,total)=>{
          if(current(signal))status.textContent=subject+' · 원본 '+n+' / '+total+'개 확인 중';
        },undefined,true);
        sections.push(chooseSection(data.rows,plan(subject,now),{...opts,subject,year:Number(date.slice(0,4)),target,blocked,tags}));
      }
      if(current(signal)){
        render(sections,opts,date,nextRound(archive.worksheets,opts.format.numbering,opts.per*sections.length));
        if(opts.creative&&languagesOnly())result.querySelector('[data-print-session]').click();
      }
    }catch(error){if(current(signal))status.textContent=error.message}
    finally{if(controller?.signal===signal){controller=null;busy(false)}}
  });
  if(imported){
    choose(chosen);
    try{localStorage.setItem(sourceKey,imported.key)}catch{}
  }
  cancel.refresh=refreshStored;
  return cancel;
}
