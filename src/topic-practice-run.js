import {itemTimer} from './item-timer.js';
import {onPad,paperBoard} from './ipad-host.js';
import {paperRun} from './workbook-ui.js';
import {guard,esc,notice} from './ui.js';
import {icon} from './interface.js';
import {sheetReadings} from './sheet-readings.js';
import {practiceRef,practiceGrade,practiceAnswer} from './topic-practice.js';
import {withScannedOriginal} from './reading-scans.js';
import {practiceOriginal} from './reading-page.js';
import {finishPractice,savePractice} from './topic-practice-store.js';
import {openMockReading} from './mock-reading.js';

const source=r=>[r.title,r.form,r.number+'번'].filter(Boolean).join(' · ');
export function explainPractice(archive,rows,opener,start=1,picks,runId,onRead){
  const details={},wrong=[],uncertain=[];
  rows.forEach((r,i)=>{
    const n=i+1,m=picks?picks[i]:r.last;
    if(!m)return;
    const miss=picks?m.choice&&r.answers.length&&!r.answers.includes(m.choice):m.state==='오답';
    if(miss)wrong.push(n);
    else if(m.doubt||m.state==='△')uncertain.push(n);
    if(m.choice)details[n]={reason:'',choice:m.choice};
  });
  openMockReading(archive,{title:rows[0].subject+' 테마별 기출',refs:rows.map(practiceRef),
    inkSources:rows.map((r,i)=>runId?{topic:runId,mark:picks[i],preview:true}:r.last?.ink)},
    {opener,start,onRead,attempt:{wrong,uncertain,details}});
}

export function practiceRun(host,archive,items,draft,{leave,commit,original,resumePaper},individual=false){
  if(paperBoard&&!individual&&(!draft.revision||items.length<=300)&&!items.some(r=>r.textOnly)){
    return paperRun(host,items,draft,{leave,commit,resumePaper},()=>practiceRun(host,archive,items,draft,{leave,commit,original},true));
  }
  const life=new AbortController(),signal=life.signal;
  const title=draft.title||draft.subject+' · 테마별 기출';
  const q=s=>host.querySelector(s);
  let current=0,loaded=false,busy=false,summary=false;
  let saving=Promise.resolve(),failure,dirty=false;
  let ink,painting,pencil=!onPad&&draft.pencil===true;
  const writes=new Set();
  function stopInk(){
    painting?.abort();painting=null;
    if(!ink)return;
    const p=ink.flush().catch(failed).finally(()=>writes.delete(p));
    writes.add(p);ink=null;
  }
  const teardown=()=>{stopInk();life.abort()};
  const alive=()=>host.isConnected&&!signal.aborted;
  const cache=new Map(),clock=itemTimer(draft);
  let native=false,autoPencil=Boolean(onPad&&draft.origin);
  function pause(){if(clock.pause()&&(dirty||draft.revision))save()}
  function resume(){
    if(alive()&&!native&&loaded&&!document.hidden&&!summary&&!busy&&!document.querySelector('dialog[open]'))clock.begin(draft.position);
  }
  function explain(){
    pause();
    return explainPractice(archive,items,q('[data-explain]'),draft.position+1,draft.marks,draft.token,
      n=>{if(alive()&&clock.assisted(n-1))save()});
  }
  document.addEventListener('visibilitychange',()=>document.hidden?pause():resume(),{signal});
  window.addEventListener('pagehide',pause,{signal});
  window.addEventListener('blur',pause,{signal});
  window.addEventListener('focus',resume,{signal});
  window.addEventListener('yu-dialog-open',pause,{signal});
  document.querySelector('#modal')?.addEventListener('close',resume,{signal});
  const report=error=>{
    if(!alive()||error.name==='AbortError')return;
    notice(error.message||'풀이를 저장하지 못했어요.','error');
  };
  function failed(error){failure=error;report(error)}
  function save(){
    dirty=true;
    if(failure)return;
    const snapshot={...draft,marks:{...draft.marks}};
    saving=saving.then(async()=>{
      if(failure)return;
      draft.revision=await savePractice(snapshot,draft.revision);
    }).catch(error=>{failure=error;report(error)});
  }
  async function retryDraft(){
    if(!failure)return;
    await saving;
    if(!failure)return;
    failure=undefined;
    save();
    await flushed();
  }
  async function flushed(){
    await Promise.all([saving,ink?.flush(),...writes]);
    if(failure)throw failure;
  }
  function setBusy(on){
    busy=on;host.toggleAttribute('aria-busy',on);
    for(const b of host.querySelectorAll('button[data-grade],button[data-save],button[data-discard]'))b.disabled=on;
  }
  async function end(discard=false){
    if(busy)return;
    pause();setBusy(true);
    try{
      await flushed();
      if(!alive())return;
      if(discard&&draft.revision)await savePractice(draft,draft.revision,'discard');
      if(!alive())return;
      teardown();leave(discard?null:dirty||draft.revision?draft:undefined);
    }finally{if(alive())setBusy(false)}
  }
  function mark(change){
    if(!loaded||summary||busy||failure)return;
    const i=draft.position,old=draft.marks[i]||{};
    const m={...old,...change};
    if(pencil&&ink)m.pencil=true;
    if(!m.choice&&!m.doubt)delete draft.marks[i];
    else draft.marks[i]=m;
    clock.mark(i);save();badges();ink?.refresh();
  }
  function choose(n){
    if(n>0&&n<=items[draft.position].size)mark({choice:draft.marks[draft.position]?.choice===n?0:n});
  }
  function badges(){
    const current=draft.marks[draft.position]||{};
    const total=Object.values(draft.marks).filter(m=>m.choice).length;
    for(const b of host.querySelectorAll('[data-pick]'))b.setAttribute('aria-pressed',String(+b.dataset.pick===current.choice));
    q('[data-doubt]')?.setAttribute('aria-pressed',String(!!current.doubt));
    const count=q('[data-count]');
    if(count)count.textContent=total+' / '+items.length+' 응답';
    for(const b of host.querySelectorAll('[data-jump]')){
      const i=+b.dataset.jump,m=draft.marks[i];
      b.setAttribute('aria-current',i===draft.position?'step':'false');
      b.classList.toggle('answered',!!m?.choice);b.classList.toggle('doubt',!!m?.doubt);
      b.setAttribute('aria-label',(i+1)+'번 '+(m?.choice?m.choice+' 선택':'미응답')+(m?.doubt?' 헷갈림':''));
      b.querySelector('small').textContent=(m?.doubt?'△ ':'')+(m?.choice||'·');
    }
  }
  function jumps(){
    // Window this rail even for a full subject. Keyboard access is independent
    // of how many serials are currently visible.
    const i=draft.position,size=20,offset=Math.floor(i/size)*size;
    const buttons=items.slice(offset,offset+size).map((_,k)=>'<button data-jump="'+(k+offset)+'">'+(k+offset+1)+'<small></small></button>').join('');
    return '<div class="tp-jumps" aria-label="문항 바로가기">'+buttons+'</div>';
  }
  function read(i){
    if(!cache.has(i)){
      const p=sheetReadings(archive,{refs:[practiceRef(items[i])]},{signal}).then(([row])=>withScannedOriginal(row));
      cache.set(i,p);
      if(cache.size>5)cache.delete(cache.keys().next().value);
      p.catch(()=>cache.delete(i));
    }
    return cache.get(i);
  }
  async function show(i){
    if(i<0||i>=items.length||!alive()||busy)return;
    if(ink?.busy()&&!failure)return;
    pause();stopInk();
    if(draft.position!==i){draft.position=i;if(dirty||draft.revision)save()}
    const ticket=++current,r=items[i];summary=false;loaded=false;
    const problem=document.createElement('div');
    problem.className='tp-problem';
    problem.setAttribute('aria-live','polite');
    const old=q('.tp-question');
    if(!old){
      host.innerHTML='<div class="tp-run-bar"><button data-save>'+icon('back',17)+'목록</button><h2>'+esc(title)+'</h2>'+
        '<span data-count></span><button data-grade class="primary">채점</button></div>'+
        '<div class="tp-run-body"><article class="tp-question"></article><div class="tp-run-side"></div></div>';
    }
    const question=q('.tp-question'),side=q('.tp-run-side');
    question.classList.toggle('tp-inking',pencil);
    question.scrollTop=0;
    question.innerHTML='<header><strong>'+(i+1)+'번</strong><span>'+esc(source(r))+'</span>'+
      '<button data-pencil aria-pressed="'+pencil+'">'+icon('marker',16)+(pencil?'필기 종료':'필기 풀이')+'</button>'+
      '<button data-explain>문항 해설</button></header>';
    question.append(problem);
    side.innerHTML='<div class="tp-navigation"><button data-prev aria-label="이전 문제" '+(!i?'disabled':'')+'>'+icon('back',18)+'</button>'+
      '<label><select data-serial aria-label="문항 선택">'+items.map((_,k)=>'<option value="'+k+'" '+(i===k?'selected':'')+'>'+(k+1)+'번</option>').join('')+
      '</select> / '+items.length+'</label><button data-next aria-label="다음 문제" '+(i===items.length-1?'disabled':'')+'>'+icon('chevron',18)+'</button></div>'+
      jumps()+'<div class="tp-marks" inert><div data-bar></div><button data-doubt disabled>△ 헷갈림</button></div>'+
      '<p class="tp-hint">← → 이동</p>';
    const controls=side.querySelector('.tp-marks');
    const picks=()=>{controls.querySelector('[data-bar]').innerHTML=Array.from({length:r.size},(_,k)=>'<button disabled data-pick="'+(k+1)+'" aria-label="'+(k+1)+'번 선지">'+(k+1)+'</button>').join('')};
    picks();badges();
    const timer=setTimeout(()=>{if(problem.isConnected&&!problem.childNodes.length)problem.textContent='문제 불러오는 중…'},160);
    try{
      const row=await read(i);
      if(ticket!==current||!alive())return;
      clearTimeout(timer);
      if(practiceAnswer(row).join(',')!==r.answers.join(',')&&!r.conflict)throw Error('정답이 바뀌었어요. 목록을 다시 열어 주세요.');
      const fallback=()=>{if(problem.isConnected)problem.insertAdjacentHTML('beforeend','<button data-original>원문 문제지 열기</button>')};
      let numbers;
      if(pencil){
        const request=painting=new AbortController();
        try{
          const {topicInk}=await import('./ink-topic.js');
          await Promise.all([...writes]);
          if(ticket!==current||!alive())return;
          const board=await topicInk(problem,row,draft,signal,request.signal,{
            failed,choose,flag:()=>mark({doubt:!draft.marks[i]?.doubt}),current:()=>draft.marks[i],
            locked:()=>!loaded||summary||busy||!!failure,edited:()=>{if(!dirty)save()}
          });
          if(ticket!==current||!alive())return;
          ink=board;numbers=board.size;
        }catch(e){
          if(!alive()||ticket!==current||request.signal.aborted)return;
          request.abort();question.classList.remove('tp-inking');
          numbers=await practiceOriginal(problem,row,signal,fallback);
          const why=document.createElement('p');
          why.className='tp-hint';why.textContent='이 문항은 원본 PDF 영역을 열 수 없어 일반 풀이로 보여요.';
          problem.prepend(why);
        }
      }else numbers=await practiceOriginal(problem,row,signal,fallback);
      if(ticket!==current||!alive())return;
      if(numbers===5&&r.size===4){r.size=5;draft.refs[i].size=5;picks()}
      if(r.textOnly)side.insertAdjacentHTML('beforeend','<p class="tp-hint">문제지가 연결되면 채점·인쇄할 수 있어요. 지금은 연습만 가능해요.</p>');
      else if(!r.answers.length)side.insertAdjacentHTML('beforeend','<p class="tp-hint">정답 확인이 필요해 자동 채점에서 제외돼요.</p>');
      // Only the current question can unlock its controls. A press that began
      // on the inert group while loading must not become a later answer.
      loaded=true;
      for(const b of controls.querySelectorAll('button'))b.disabled=false;
      controls.inert=false;
      side.querySelector('.tp-hint').textContent='숫자로 답 선택 · ← → 이동';
      badges();resume();
      if(autoPencil){autoPencil=false;q('[data-pencil]')?.click()}
      if(i+1<items.length)void read(i+1);
    }catch(error){
      if(alive()&&ticket===current){
        problem.textContent=error.message||'원문을 읽지 못했어요.';
        problem.insertAdjacentHTML('beforeend','<button data-original>원문 문제지 열기</button>');
      }
    }finally{clearTimeout(timer)}
  }

  function review(){
    if(busy||summary)return;
    const result=practiceGrade(items,draft.marks),{rows,skipped,pending}=result;
    pause();stopInk();summary=true;current++;
    host.innerHTML='<div class="tp-run-bar"><button data-edit>'+icon('back',17)+'풀이</button><h2>채점 전 확인</h2><button data-save>저장 후 나가기</button></div>'+
      '<div class="tp-finish"><h2>'+rows.length+'문항 채점</h2>'+
      '<p>응답한 문항만 학습 기록과 오답노트에 반영돼요.</p>'+
      (skipped.length?'<button data-missing>미응답 '+skipped.length+'문항'+icon('chevron',15)+'</button>':'')+
      (pending.length?'<button data-pending>채점 보류 '+pending.length+'문항'+icon('chevron',15)+'</button>':'')+
      '<div class="tp-check-grid">'+items.map((r,i)=>'<button data-jump="'+i+'">'+(i+1)+'<small></small></button>').join('')+'</div>'+
      '<div class="tp-actions"><button data-edit>계속 풀기</button><button data-submit class="primary" '+(!rows.length?'disabled':'')+'>채점 완료</button></div>'+
      '<small role="status"></small></div>';
    badges();
  }
  async function submit(){
    if(!summary||busy||!alive())return;
    const submit=q('[data-submit]'),status=q('[role=status]');
    submit.disabled=true;setBusy(true);status.textContent='학습 기록 저장 중…';
    try{
      await flushed();
      const saved=await finishPractice(title,draft,items,signal);
      await savePractice(draft,draft.revision,true).catch(report);
      if(alive()){teardown();commit(saved)}
    }finally{if(alive()){status.textContent='';submit.disabled=false;setBusy(false)}}
  }
  host.addEventListener('click',guard(async e=>{
    const b=e.target.closest('button,[data-pick]');
    if(!b||busy||!alive())return;
    const d=b.dataset,i=draft.position;
    if('pick'in d){if(!window.getSelection()?.toString())choose(+d.pick);return}
    if('jump'in d)return show(+d.jump);
    if('prev'in d)return show(i-1);
    if('next'in d)return show(i+1);
    if('doubt'in d)return mark({doubt:!draft.marks[i]?.doubt});
    if('pencil'in d){
      if(ink?.busy())return;
      if(onPad){
        if(!loaded||b.disabled)return;
        pause();native=true;b.disabled=true;
        try{
          const {nativeTopics}=await import('./ipad-board.js');
          let finished;
          await nativeTopics({title,items,draft,read,save,flushed,retryDraft,valid:alive,signal,archive,
            commit:async(keys,manual)=>{
              finished=await finishPractice(title,draft,items,signal,{keys,manual});
              await savePractice(draft,draft.revision,true).catch(report);
              return finished;
            },
            leave:async action=>{
              native=false;
              if(!alive())return;
              if(finished){
                teardown();commit(finished);
                if(action==='library')host.querySelector('[data-return]')?.click();
                return;
              }
              if(action==='library'){await end();return}
              if(action==='grade'){review();return}
              await show(draft.position);
              if(alive()&&action==='explain')explain();
            }});
        }catch(error){native=false;resume();throw error}finally{b.disabled=false}
        return;
      }
      pencil=!pencil;draft.pencil=pencil;
      if(dirty||draft.revision)save();
      return show(i);
    }
    if('explain'in d){
      await flushed();
      if(alive()&&b.isConnected)return explain();
    }
    if('original'in d){pause();await flushed();return original(items[i])}
    if('save'in d)return end();
    if('grade'in d)return review();
    if('edit'in d)return show(i);
    if('submit'in d)return submit();
    if('missing'in d)return show(practiceGrade(items,draft.marks).skipped[0]);
    if('pending'in d)return show(practiceGrade(items,draft.marks).pending[0]);
  }),{signal});
  host.addEventListener('change',guard(e=>e.target.matches('[data-serial]')&&show(+e.target.value)),{signal});
  window.addEventListener('keydown',guard(e=>{
    if(!alive()||host.hidden||e.isComposing||e.defaultPrevented||busy||e.metaKey||e.ctrlKey||e.altKey||
       document.querySelector('dialog[open]')||e.target.closest?.('input,select,textarea,[contenteditable=true]'))return;
    if(e.key==='Escape'){e.preventDefault();return summary?show(draft.position):end()}
    if(summary)return;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();return show(draft.position+(e.key==='ArrowRight'?1:-1))}
    if(e.repeat)return;
    if(/^[1-5]$/.test(e.key)){e.preventDefault();choose(+e.key)}
    if(e.key.toLowerCase()==='d'){e.preventDefault();mark({doubt:!draft.marks[draft.position]?.doubt})}
  }),{signal});
  void show(draft.position).catch(report);
  return {teardown,flushed};
}
