import {printMarker} from './printed-ui.js';
import {printKey,editionHint} from './printed-state.js';
import {esc,guard,modal} from './ui.js';
import {bindPdfPrint} from './pdf-print-actions.js';
import {logOutput} from './output-log.js';
import {preparePracticeBatch,storePracticeBatch} from './practice-batch.js';
import {groupedPractice,languages,nextPractice,untried} from './practice-learning.js';
import {versionOf} from './practice-versions.js';
import {lifetime,changePage} from './practice-dialog.js';
import {updateTotal} from './subject-picker.js';

export function openBatch(editions,refresh,{today=false,initial}={}){
  const picks=initial||nextPractice(editions).map(i=>i.doc.id);
  const checked=new Set(picks);
  const available=languages.filter(name=>editions.some(e=>e.papers.has(name)));
  const panel=modal('<h2>'+(today?'오늘의 실전':'여러 회 인쇄')+'</h2>'+
    '<p class="sub">과목별로 눌러 선택하세요. 인쇄는 한 번에, 채점은 회차별로 할 수 있어요.</p>'+
    '<div class="practice-search"><input type="search" placeholder="회차 검색" aria-label="창작 회차 검색">'+
    '<select aria-label="응시 상태"><option value="">전체 회차</option><option value="new">미응시</option><option value="ready">채점 대기</option><option value="done">응시 완료</option></select></div>'+
    '<div class="batch-tools"><button data-upcoming>다음 3회분</button><button data-only aria-pressed="false">선택만 보기</button><button data-clear>모두 해제</button></div>'+
    '<div class="batch-list" role="group" aria-label="인쇄할 창작 모의고사"></div>'+
    '<div class="batch-end"><strong aria-live="polite"></strong><button class="primary" data-batch-build>보관하고 PDF 만들기</button></div>'+
    '<p role="status"></p>');
  panel.classList.add('practice-dialog','batch-select');
  const signal=lifetime(panel),find=k=>panel.querySelector(k),list=find('.batch-list'),total=find('.batch-end strong'),
    go=find('[data-batch-build]'),query=find('input'),filter=find('select'),status=find('[role=status]');
  const selected=()=>groupedPractice(editions,checked);
  const only=find('[data-only]');
  let running,limit=24,picked=false;
  function update(){
    const rounds=selected(),docs=rounds.flatMap(v=>v.papers);
    const pages=docs.reduce((n,d)=>n+d.practicePaper.pages,0);
    const count=docs.length;
    updateTotal(total,rounds.length+'회분 · '+count*25+'문항 · '+pages+'쪽');
    go.disabled=!count;
    find('[data-clear]').disabled=!count;
    only.disabled=!count&&!picked;
    only.setAttribute('aria-pressed',String(picked));
    only.textContent=picked?'전체 보기':'선택만 보기';
    filter.disabled=query.disabled=picked;
    status.textContent=pages>180?'쪽수가 많으면 기기 메모리에 따라 여러 번으로 나눠야 할 수 있어요.':'';
    for(const button of list.querySelectorAll('[data-paper-id]'))button.setAttribute('aria-pressed',String(checked.has(button.dataset.paperId)));
    for(const b of list.querySelectorAll('[data-whole]')){
      const ids=[...b.parentElement.querySelectorAll('[data-paper-id]')].map(el=>el.dataset.paperId);
      b.setAttribute('aria-pressed',ids.every(id=>checked.has(id))?'true':ids.some(id=>checked.has(id))?'mixed':'false');
    }
  }
  function matches(entry,d){
    if(!d)return false;
    if(picked)return checked.has(d.id);
    const item=entry.status.get(d.id);
    if(filter.value==='new')return untried(entry,d);
    if(filter.value==='done')return item.state==='done'||item.previous&&!item.date;
    if(filter.value==='ready')return ['ready','draft','printed'].includes(item.state);
    return true;
  }
  function draw(){
    const key=picked?'':query.value.trim().replace(/\s+/g,'').toLowerCase();
    const shown=editions.filter(e=>(/^\d+$/.test(key)?[...e.papers.values()][0].practicePaper.round===Number(key):
      e.title.toLowerCase().replace(/\s+/g,'').includes(key))&&[...e.papers.values()].some(d=>matches(e,d)));
    list.innerHTML=shown.slice(0,limit).map(e=>'<div class="batch-row"><button data-whole aria-label="'+esc(e.title)+' 표시 과목 선택">'+
      esc(e.title)+'</button>'+available.map(name=>{
        const d=e.papers.get(name);
        if(!matches(e,d))return '<span></span>';
        const version=versionOf(d.practicePaper);
        return '<button data-paper-id="'+esc(d.id)+'" aria-label="'+esc(e.title)+' '+name+'"><b>'+name+(version>1?' '+version+'판':'')+
          '</b><small>'+esc(e.status.get(d.id).label)+'</small></button>';
      }).join('')+'</div>').join('')+(shown.length>limit?'<button data-more>회차 더 보기 · '+(shown.length-limit)+'회</button>':'')||
      '<p class="quiet">해당하는 회차가 없어요.</p>';
    update();
  }
  list.onclick=e=>{
    if(running)return;
    const button=e.target.closest('button');if(!button)return;
    if(button.hasAttribute('data-more')){limit+=24;draw();return}
    const ids=button.dataset.paperId?[button.dataset.paperId]:[...button.parentElement.querySelectorAll('[data-paper-id]')].map(b=>b.dataset.paperId);
    const remove=ids.every(id=>checked.has(id));
    for(const id of ids)remove?checked.delete(id):checked.add(id);
    if(picked){
      if(!checked.size)picked=false;
      draw();
    }else update();
  };
  query.oninput=filter.onchange=()=>{limit=24;list.scrollTop=0;draw()};
  only.onclick=()=>{picked=!picked;limit=24;list.scrollTop=0;draw()};
  find('[data-clear]').onclick=()=>{checked.clear();picked=false;draw()};
  find('[data-upcoming]').onclick=()=>{
    checked.clear();picked=false;query.value='';filter.value='new';limit=24;
    for(const name of languages){
      let count=0;
      for(const entry of editions){
        const d=entry.papers.get(name);
        if(d&&untried(entry,d)){checked.add(d.id);if(++count===3)break}
      }
    }
    list.scrollTop=0;draw();
    if(!checked.size)status.textContent='아직 풀지 않은 회차가 없어요.';
  };
  go.onclick=guard(async()=>{
    if(running){running.abort();return}
    const groups=selected();
    const controller=new AbortController();running=controller;
    const stop=()=>controller.abort();
    signal.addEventListener('abort',stop,{once:true});
    const lock=busy=>{
      for(const el of panel.querySelectorAll('.batch-tools,.batch-list,.practice-search'))el.inert=busy;
      go.textContent=busy?'준비 취소':'보관하고 PDF 만들기';
    };
    lock(true);
    try{
      const batch=await preparePracticeBatch(groups,controller.signal,(n,total)=>{
        status.textContent='원본 확인 및 PDF 준비 중 · '+n+' / '+total;
      });
      if(controller.signal.aborted||!panel.isConnected)return;
      go.disabled=true;go.textContent='보관 중…';
      const ids=await storePracticeBatch(batch,controller.signal);
      if(panel.isConnected&&panel.closest('dialog')?.open)showBatch(batch,ids,refresh);
      await refresh();
    }catch(error){
      if(!controller.signal.aborted)throw error;
      status.textContent='문제지 준비를 취소했어요.';
    }finally{
      signal.removeEventListener('abort',stop);running=null;
      if(panel.isConnected){go.disabled=false;lock(false)}
    }
  });
  draw();
  if(editions.length>5){
    const active=editions.filter(e=>[...e.papers.values()].some(d=>checked.has(d.id)));
    if(active.length){
      const idx=editions.indexOf(active[0]);
      // Put a distant recommendation in view without creating hundreds of
      // controls. The full archive remains one tap away.
      if(idx>=limit-2||active.some(e=>editions.indexOf(e)-idx>3)){picked=true;draw()}
      else list.scrollTop=list.children[idx]?.offsetTop||0;
    }
  }
}

function showBatch(batch,ids,refresh){
  const panel=modal('<h2>인쇄 준비 완료</h2><p>'+esc(batch.title)+' · 문제지만 포함</p>'+
    '<div class="batch-files"><button class="primary" data-batch-print></button><button data-batch-save>문제지 PDF 저장</button>'+
    '<a class="btn" target="_blank" rel="noopener">미리보기</a></div>'+
    '<p class="sub" role="status"></p><h3>회차별 채점과 해설</h3><div class="batch-grades">'+batch.rounds.map((r,i)=>
      '<div class="batch-action"><button data-batch-grade="'+i+'"><span>'+esc(r.title)+'</span><small>'+r.refs.length+'문항 채점　›</small></button>'+
      '<button data-batch-key="'+i+'" aria-label="'+esc(r.title)+' 정답표">정답표</button>'+
      '<button data-batch-reading="'+i+'" aria-label="'+esc(r.title)+' 문항 해설">문항 해설</button></div>').join('')+'</div>');
  panel.classList.add('practice-dialog');
  changePage(panel);
  const signal=lifetime(panel),find=k=>panel.querySelector(k),url=URL.createObjectURL(batch.file);
  find('a').href=url;signal.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true});
  const log=method=>logOutput('문제지',batch.refs.length,batch.subjects,batch.refs.map(r=>r.doc+'#'+r.number),{title:batch.title,method,sheetIds:ids});
  const parts=batch.rounds.map((r,i)=>({key:printKey(r),sheet:ids[i]}));
  const docs=batch.rounds.flatMap(r=>r.papers);
  const record=printMarker(panel,{parts:()=>parts,edition:editionHint(docs,docs),signal,output:log});
  find('[role=status]').after(panel.querySelector('.paper-receipt'));
  const actions=bindPdfPrint(batch.file,find('[data-batch-print]'),find('[role=status]'),record,{preview:find('a'),signal});
  find('[data-batch-print]').onclick=guard(actions.start);
  find('[data-batch-save]').hidden=!actions.shareable;
  find('[data-batch-save]').onclick=guard(actions.savePdf);
  for(const opener of panel.querySelectorAll('[data-batch-key],[data-batch-reading]'))opener.onclick=guard(async()=>{
    const [{state},{openMockReading}]=await Promise.all([import('./db.js'),import('./mock-reading.js')]);
    const {batchKey,batchReading}=opener.dataset;
    const archive=await state(),sheet=archive.worksheets?.find(w=>w.id===ids[Number(batchKey??batchReading)]);
    if(signal.aborted)return;
    if(!sheet)throw Error('보관한 회차를 찾을 수 없어요.');
    openMockReading(archive,sheet,{owner:panel,opener,answersOnly:batchKey!==undefined});
  });
  for(const b of panel.querySelectorAll('[data-batch-grade]'))b.onclick=guard(async()=>{
    const {openSheet}=await import('./worksheet-ui.js');
    await openSheet(ids[Number(b.dataset.batchGrade)],refresh,undefined,()=>!signal.aborted);
  });
}
