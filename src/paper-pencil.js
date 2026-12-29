import {onPad} from './ipad-host.js';
import {paperReturn} from './paper-return.js';
import {guard,notice} from './ui.js';
import {icon} from './interface.js';
import {openInk,pencilPage,pencilSaved} from './ink-store.js';
import {inkWorkspace} from './ink-workspace.js';
import {locateTargets,targetIndex} from './ink-targets.js';
import {chooseAnswer,resultMarks} from './ink-grade.js';
import {gradePencil} from './ink-scoring.js';
import {paperDrafts} from './grade-drafts.js';

const answered=marks=>Object.values(marks).filter(m=>m.choice).length;
function manualDraft(doc,attempt){
  const d=paperDrafts.read(doc,attempt);
  return !!(d&&(d.add.length||d.remove.length||d.flags.add.length||d.flags.remove.length||Object.keys(d.details||{}).length));
}
export function pencilReader({app,work,pdf,doc,paper,view,signal,baseDoc,detected,painted,pad,
    go,refine,reload,release,stopEditor,showGrades,getMinutes,events}){
  const q=s=>app.querySelector(s);
  const panel=q('#grading'),toggle=q('#pencil-toggle'),summary=panel.querySelector('summary'),label=summary.textContent;
  const area=document.createElement('div'),status=document.createElement('button');
  area.className='ink-answers';area.hidden=true;
  q('.grade-round').after(area);
  status.type='button';status.className='ink-progress';
  let state,loaded,serial=0,desired=false,starting=false,current,ready=false,request,requestCount;
  let activeN=1;
  const valid=s=>!signal.aborted&&state===s&&!s.life.signal.aborted;
  const isLocked=a=>!!(a?.grading?.confirmed||a?.grading?.wrong?.length||Object.keys(a?.grading?.details||{}).length||events()||manualDraft(doc,a));
  function paintButton(){
    const count=answered(state?.marks||loaded?.marks||{});
    const resume=!state&&!starting&&loaded;
    let title=starting?'준비 중':state?'필기 종료':'필기 풀이';
    if(resume)title=isLocked(current)?'필기 보기':count?'필기 이어 풀기':title;
    const caption=resume?title+' '+count+'/'+doc.count:title;
    if(toggle.dataset.caption!==caption){
      toggle.dataset.caption=caption;
      toggle.setAttribute('aria-pressed',String(!!state));
      toggle.innerHTML=icon('marker',18)+title;
      if(resume){
        const progress=document.createElement('small');
        progress.textContent=count+'/'+doc.count;
        toggle.append(progress);
        toggle.setAttribute('aria-label',title+' · 저장한 필기 답안 '+doc.count+'문항 중 '+count+'개');
      }else toggle.removeAttribute('aria-label');
    }
    toggle.disabled=!!starting||!!state?.grading;
    if(!state){status.remove();return}
    if(!status.parentElement)toggle.before(status);
    status.textContent=count+' / '+doc.count;
    status.setAttribute('aria-label','답안판 보기 · '+count+'문항 응답');
  }
  function leave(){
    state?.life.abort();state=null;
    work.classList.remove('pencil-mode');
    area.replaceChildren();area.hidden=true;
    summary.textContent=label;
    release();paintButton();
  }
  function end(){
    if(state?.grading)return;
    serial++;desired=false;starting=false;leave();
  }
  function autosave(s){
    const saved=area.querySelector('.ink-autosave');
    if(!saved)return;
    const text=s.store.error?'저장 오류':s.store.pending?'저장 중':'자동 저장';
    if(saved.textContent!==text)saved.textContent=text;
    saved.hidden=s.locked;
    if(s.store.pending&&!s.waiting){
      s.waiting=true;
      s.store.flush().catch(()=>{}).finally(()=>{s.waiting=false;if(valid(s))autosave(s)});
    }
  }
  function checkKeys(s){
    const box=area.querySelector('.ink-check-keys'),pending=s.pending||[];
    box.hidden=!pending.length;
    if(box.hidden)return;
    if(!box.childElementCount){
      box.innerHTML='<summary></summary><p>직접 대조한 정답 번호를 선택하세요. 복수 정답은 모두 눌러 주세요. 이번 회차에만 반영돼요.</p>'+
        '<div>'+pending.map(n=>'<div class="ink-check-row" data-check-no="'+n+'"><span>'+n+'번</span>'+
          Array.from({length:s.sizes[n]},(_,i)=>'<button type="button" data-confirm-key="'+(i+1)+'" aria-label="'+n+'번 정답 '+(i+1)+'">'+(i+1)+'</button>').join('')+'</div>').join('')+'</div>';
    }
    const left=pending.filter(n=>!s.local[n]?.length).length;
    box.querySelector('summary').textContent='정답 직접 확인 · '+(pending.length-left)+' / '+pending.length;
    for(const b of box.querySelectorAll('[data-confirm-key]')){
      const confirmed=s.local[b.parentElement.dataset.checkNo]||[];
      b.setAttribute('aria-pressed',confirmed.includes(+b.dataset.confirmKey));
      b.disabled=s.grading;
    }
  }
  function describe(s){
    if(!valid(s))return;
    const {marks,attempt,locked,targets}=s;
    const done=attempt.grading?.confirmed,total=answered(marks);
    const flags=Object.values(marks).filter(m=>m.doubt).length;
    const awaiting=s.pending?.filter(n=>!s.local[n]?.length)||[];
    const remaining=awaiting.length;
    const help=area.querySelector('.ink-hint');
    let message;
    if(s.store.error)message='저장되지 않음 · '+s.store.error.message;
    else if(s.manual?.length&&s.results){
      const detail=s.manual.map(n=>n+'번').join(', ');
      message=detail+'은 직접 확인한 정답을 적용했어요.';
    }
    else if(locked)message=done?'채점한 답은 유지돼요. 다시 풀려면 새 회차를 열어 주세요.':'기존 종이 채점 표시가 있어요. 답안 입력은 새 회차에서 시작해 주세요.';
    else if(remaining)message='정답 확인 필요 · '+awaiting.slice(0,5).join(', ')+'번'+(remaining>5?' 외 '+(remaining-5)+'문항':'')+'. 보류 문항만 직접 대조하면 나머지는 자동 채점돼요.';
    else if(s.check&&total!==doc.count)message='미응답 '+(doc.count-total)+'문항을 먼저 풀어 주세요. 답안은 그대로 남아요.';
    else if(s.pending?.length)message='직접 확인한 정답 '+s.pending.length+'개를 이번 회차에만 적용할게요.';
    else if(!targets.size(activeN))message=activeN+'번은 위 답안판에서 선택해 주세요. 번호를 확실히 읽을 수 없는 문항이에요.';
    else message='선지번호를 눌러 답을 고르고, 문제번호를 눌러 △ 표시해요.';
    help.textContent=message;
    help.classList.toggle('ink-alert',!!(remaining||s.store.error||s.check&&total!==doc.count));
    const skipped=area.querySelector('[data-unanswered]');
    skipped.hidden=locked||total===doc.count;
    skipped.textContent='미응답 '+(doc.count-total);
    area.querySelector('.ink-finished-count').textContent=total+' / '+doc.count+(flags?'   ·   △ '+flags:'');
    autosave(s);
    paintButton();
  }
  function updateControls(){
    if(!state){if(loaded)paintButton();return}
    const s=state,finish=q('#finish-grade');
    finish.parentElement.hidden=s.locked;
    const missing=s.pending?.filter(n=>!s.local[n]?.length).length;
    finish.disabled=s.locked||s.grading||!!s.store.error||!!missing;
    finish.textContent=s.grading?'채점 중…':s.pending?.length?
      (missing?'정답 '+missing+'개 확인 필요':'확인한 정답으로 전체 채점'):'전체 채점 완료';
    q('#partial-grade').hidden=true;
    q('#cancel-marks').hidden=true;
    panel.classList.toggle('ink-complete',!!s.attempt.grading?.confirmed);
    q('.paper-duration').hidden=s.locked;
  }
  function sync(s){
    if(!valid(s))return;
    for(const b of area.querySelectorAll('[data-ink-n]')){
      const n=+b.dataset.inkN,m=s.marks[n]||{};
      b.setAttribute('aria-current',n===activeN?'step':'false');
      b.setAttribute('aria-label',n+'번 '+(m.choice?m.choice+' 선택':'미응답')+(m.doubt?' 헷갈림':'')+(s.results&&m.wrong?' 오답':''));
      b.classList.toggle('filled',!!m.choice);b.classList.toggle('flagged',!!m.doubt);
      b.classList.toggle('miss',!!(s.results&&m.wrong));
      b.classList.toggle('pending',!!(s.pending?.includes(n)&&!s.local[n]?.length||s.check&&!m.choice));
      b.lastElementChild.textContent=(m.doubt?'△ ':'')+(m.choice||'·');
    }
    // Keep the selected cell visible in a long grid, without scrolling
    // the page underneath a hand that is still on the paper.
    const grid=area.querySelector('.ink-grid'),cell=grid.querySelector('[aria-current=step]');
    if(cell&&grid.clientHeight&&grid.scrollHeight>grid.clientHeight){
      const a=cell.getBoundingClientRect(),b=grid.getBoundingClientRect();
      if(a.top<b.top)grid.scrollTop+=a.top-b.top-1;
      else if(a.bottom>b.bottom)grid.scrollTop+=a.bottom-b.bottom+1;
    }
    area.querySelector('[data-back-to-paper]').textContent=activeN+'번 문제로 돌아가기';
    const pick=s.marks[activeN];
    area.querySelector('.ink-current').textContent=activeN+'번';
    for(const b of area.querySelectorAll('[data-ink-pick]')){
      const choice=+b.dataset.inkPick;
      b.disabled=s.locked;b.hidden=choice>s.sizes[activeN];
      b.setAttribute('aria-pressed',choice?pick?.choice===choice:!!pick?.doubt);
      b.classList.toggle('answer-key',!!(choice&&s.results&&pick?.wrong&&pick.keys?.includes(choice)));
    }
    checkKeys(s);updateControls();describe(s);s.board?.refresh();
  }
  function mark(s,n,choice){
    if(!valid(s)||s.grading||s.store.error)return;
    activeN=n;
    if(!s.locked){
      s.marks=chooseAnswer(s.marks,n,choice,doc.count,s.sizes[n]);
      s.store.set(0,{marks:s.marks,count:doc.count,pace:s.store.get(0).pace});loaded=s.store.get(0);
    }
    sync(s);
  }
  function showPage(force=false){
    const s=state,p=painted();
    if(!s||!p||!force&&p===s.page)return;
    s.page=p;
    const targets=s.targets.page(p);
    s.board.show([{page:p,host:paper,targets}]);
    if(targets.length&&!targets.some(t=>t.n===activeN))activeN=targets[0].n;
    sync(s);
  }
  async function jump(s,n,returnToPaper=false){
    if(!valid(s)||s.grading||!n)return;
    s.board.touch.cancel();activeN=n;sync(s);
    const t=s.targets.numbers.get(n)?.find(t=>!t.choice);
    const r=detected()?.[n]?.regions?.find(r=>!r.shared);
    const page=t?.page||r?.page;
    if(returnToPaper&&matchMedia('(max-width:759px)').matches){
      work.querySelector('.reader-toolbar').scrollIntoView({block:'start'});
    }
    if(!page||page>pdf.numPages)return;
    if(page!==painted())await go(page);
    if(!valid(s)||painted()!==page||activeN!==n)return;
    const rect=paper.getBoundingClientRect();
    const y=(t||r).y*rect.height;
    const x=(t||r).x*rect.width;
    view.scrollTop=Math.max(0,y-Math.min(75,view.clientHeight*.15));
    if(rect.width>view.clientWidth+2)view.scrollLeft=Math.max(0,x-32);
  }
  function populate(s){
    const done=s.attempt.grading?.confirmed;
    area.hidden=false;
    summary.textContent='필기 답안';
    area.innerHTML='<div class="ink-tally"><strong class="ink-finished-count"></strong><small class="ink-autosave" aria-live="off"></small><button data-unanswered></button></div>'+
      '<div class="ink-grid" role="group" aria-label="내 답안">'+Array.from({length:doc.count},(_,i)=>'<button data-ink-n="'+(i+1)+'"><span>'+(i+1)+'</span><b></b></button>').join('')+'</div>'+
      '<div class="ink-pick-row"><span class="ink-current"></span>'+[1,2,3,4,5,0].map(n=>'<button data-ink-pick="'+n+'" aria-label="'+(n?n+'번 선지':'헷갈림')+'">'+(n||'△')+'</button>').join('')+'</div>'+
      '<button type="button" data-back-to-paper></button>'+
      '<p class="ink-hint" role="status"></p><details class="ink-check-keys" hidden></details>'+
      (done?'<button class="ink-show-result" aria-pressed="true">채점 표시 숨기기</button>':'');
    area.onclick=guard(async e=>{
      const b=e.target.closest('button');
      if(!b||s.grading||!valid(s))return;
      if(b.hasAttribute('data-ink-n'))return jump(s,+b.dataset.inkN);
      if(b.hasAttribute('data-back-to-paper'))return jump(s,activeN,true);
      if(b.hasAttribute('data-ink-pick'))return mark(s,activeN,+b.dataset.inkPick);
      if(b.hasAttribute('data-confirm-key')){
        const n=+b.parentElement.dataset.checkNo,k=+b.dataset.confirmKey;
        const set=new Set(s.local[n]||[]);
        if(set.has(k))set.delete(k);else set.add(k);
        if(set.size)s.local[n]=[...set];else delete s.local[n];
        sync(s);return;
      }
      if(b.hasAttribute('data-unanswered')){
        const missing=Object.keys(s.sizes).map(Number).filter(n=>!s.marks[n]?.choice);
        return jump(s,missing.find(n=>n>activeN)||missing[0],true);
      }
      if(b.classList.contains('ink-show-result')){
        s.results=!s.results;
        b.setAttribute('aria-pressed',s.results);b.textContent=s.results?'채점 표시 숨기기':'채점 표시 보기';sync(s);
      }
    });
  }
  function positions(){
    if(!request||requestCount!==doc.count){
      requestCount=doc.count;
      request=locateTargets(pdf,doc,detected(),signal).catch(()=>targetIndex([],doc.count));
    }
    return request;
  }
  async function launchPad(){
    if(starting||signal.aborted)return;
    const restore=paperReturn(view,painted,signal);
    stopEditor();starting=true;paintButton();
    try{
      const {nativePaper}=await import('./ipad-board.js');
      if(signal.aborted)return;
      await nativePaper({...pad,doc,pdf,attempt:current,positions,baseDoc,signal,getMinutes,valid:()=>!signal.aborted,
        manual:a=>manualDraft(doc,a),
        isLocked,
        leave:async (action,omitted)=>{
          if(signal.aborted)return;
          restore(action,pad.recommended);
          await reload();
          if(signal.aborted)return;
          // The top right × only dismisses the native sheet. The reader already
          // owns the route, scroll position and active attempt, even on a retake.
          if(action==='omissions'){
            const {retryOmissions}=await import('./workbook-board.js');
            return retryOmissions(pad.title||doc.title,omitted);
          }
          if(action==='paper')return;
          if(action==='library'||action==='close'&&pad.recommended){q('#view-back')?.click();return}
          if(action==='review'){
            const button=q('[data-reader-review]');
            if(button){button.click();return}
          }
          if(action==='explain'||action==='review')await pad.explain();
        }});
    }catch(error){
      restore('paper');
      throw error;
    }finally{starting=false;paintButton()}
  }
  async function begin(){
    if(onPad&&pad)return launchPad();
    const turn=++serial;
    desired=true;starting=true;paintButton();
    const attempt=current;
    try{
      const [store,targets]=await Promise.all([
        openInk(attempt.id,doc.hash,0,error=>{
          notice(error.message||'필기 저장 공간을 확인해 주세요.','error');
          if(state)sync(state);
        }),positions()]);
      if(turn!==serial||signal.aborted)return;
      const record=store.get(0),g=attempt.grading;
      const sizes={};
      for(let n=1;n<=doc.count;n++)sizes[n]=targets.size(n)||(doc.practicePaper||doc.generatedItem?.drill?4:5);
      const s=state={attempt,store,sizes,targets,life:new AbortController(),results:!!g?.confirmed,
        locked:!!(g?.confirmed||g?.wrong?.length||Object.keys(g?.details||{}).length||events()||manualDraft(doc,attempt)),
        local:{},manual:g?.confirmed&&record.grade===g.revision?record.manual:undefined,marks:resultMarks(record,g)};
      if(activeN>doc.count)activeN=1;
      stopEditor();work.classList.add('pencil-mode');
      panel.open=true;populate(s);
      s.board=inkWorkspace(view,paper,s.life.signal,{
        store,hit:t=>mark(s,t.n,t.choice),marks:()=>s.marks,graded:()=>s.results,refine,
        locked:()=>!valid(s)||s.grading||!!store.error,
        edited:()=>{
          if(!store.get(0).count&&!s.locked)store.set(0,{marks:s.marks,count:doc.count});
          loaded=store.get(0);autosave(s);
        }
      });
      showPage(true);updateControls();
    }catch(error){
      if(turn===serial&&!signal.aborted){desired=false;leave();throw error}
    }finally{if(turn===serial){starting=false;paintButton()}}
  }
  async function round(attempt){
    const stay=desired,turn=++serial;
    const location=state&&{zoom:state.board.touch.zoom,x:view.scrollLeft,y:view.scrollTop};
    starting=false;loaded=null;current=attempt;
    if(state)leave();
    if(!attempt||signal.aborted)return;
    if(stay){
      await begin();
      if(location&&state?.attempt===attempt&&valid(state)){
        restoreZoom(location.zoom);
        view.scrollTo(location.x,location.y);
      }
      return;
    }
    const prior=await pencilPage(attempt.id,doc.hash,0,0);
    if(turn!==serial||signal.aborted)return;
    if(prior?.count){
      loaded=prior;paintButton();
      if(!onPad&&!manualDraft(doc,attempt))await begin();
    }else paintButton();
  }
  async function finish(){
    const s=state;
    if(!s||s.locked||s.grading||s.board.busy())return;
    if(answered(s.marks)<doc.count){
      s.check=true;sync(s);
      return jump(s,Object.keys(s.sizes).map(Number).find(n=>!s.marks[n]?.choice),true);
    }
    s.grading=true;sync(s);
    try{
      const result=await gradePencil({doc,attempt:s.attempt,store:s.store,sizes:s.sizes,marks:s.marks,
        signal:s.life.signal,minutes:getMinutes(),baseDoc,confirmations:s.pending?.length?s.local:undefined});
      if(!valid(s))return;
      if(!result.ready){
        s.pending=result.pending;s.check=!!result.missing.length;
        sync(s);
        const box=area.querySelector('.ink-check-keys');
        if(!box.hidden)box.scrollIntoView({block:'nearest'});
        return;
      }
      paperDrafts.forget(doc,s.attempt);
      await reload();
      if(!signal.aborted)notice('채점 완료 · 정답 '+(doc.count-result.wrong.length)+' · 오답 '+result.wrong.length);
    }finally{if(valid(s)){s.grading=false;sync(s)}}
  }
  status.onclick=guard(()=>state?showGrades():begin());
  toggle.onclick=guard(async()=>{
    if(starting||state?.grading)return;
    if(!state)return begin();
    const s=state;
    starting=true;toggle.disabled=true;
    try{await s.store.flush();if(valid(s))end()}
    finally{if(valid(s)){starting=false;paintButton()}}
  });
  signal.addEventListener('abort',()=>{serial++;state?.life.abort()},{once:true});
  function restoreZoom(value){
    const touch=state?.board?.touch;
    if(touch&&value>1&&value<=3.5&&value!==touch.zoom)touch.zoomBy(value-touch.zoom);
  }
  return {round,showPage,updateControls,finish,end,openPad:launchPad,restoreZoom,stopMotion:()=>state?.board?.touch.cancel(),refreshPositions(){request=null},
    async print(blob,options){
      if(!current)return false;
      const attempt=current;
      await state?.store.flush();
      const rows=await pencilSaved(attempt.id,doc.hash);
      if(signal.aborted||attempt!==current)return true;
      // Native residue has no portable strokes, even when it is the only ink.
      if(!rows.some(r=>r.inkBrush?.v===3||r.strokes?.length||r.marks&&Object.keys(r.marks).length))return false;
      const {printWithInk}=await import('./ink-print.js');
      if(!signal.aborted&&attempt===current)await printWithInk(doc,blob,signal,attempt,options,pdf,rows,positions);
      return true;
    },
    flush:()=>state?.store.flush(),get active(){return !!state},get saved(){return answered(loaded?.marks||{})},
    get store(){return state?.store},get targets(){return state?.targets},
    get zoom(){return state?.board?.touch.zoom||1}};
}
