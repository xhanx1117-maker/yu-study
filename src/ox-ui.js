import {state,change,hash,get,digestBytes} from './db.js';
import {modal,esc,guard} from './ui.js';
import {icon} from './interface.js';
import {lifetime} from './practice-dialog.js';
import {oxPageLinks} from './choice-index.js';
import {oxSources,collectOx,statementKey,prioritizeOx} from './ox-model.js';
import {oxSubject,markOx,storeOx} from './paper-study-model.js';
import {sheetReadings} from './sheet-readings.js';
import {makeOxPdf,oxFilename} from './ox-pdf.js';
import {studyDay} from './study-events.js';
import {paperLayer,displayPaper} from './paper-layer.js';
import {printMarker} from './printed-ui.js';
import {bindPdfPrint} from './pdf-print-actions.js';

const selectionLimit=100;
const choiceFilters=[['all','전체'],['auto','내 오답 선지'],['manual','책갈피'],['repeat','OX 오답']];
const caption=p=>studyDay(p.created).replaceAll('-','.')+'  ·  '+p.id.slice(0,5).toUpperCase();
const score=p=>!p.graded?'미채점':(p.refs.length-p.wrong.length)+' / '+p.refs.length+' 정답';
const pressed=v=>'aria-pressed="'+!!v+'"';
const empty=msg=>'<p class="ox-empty">'+esc(msg)+'</p>';

async function preview(p,key,opener){
  const title=p.subject+' 선지 OX · '+(key?'정답과 해설':'문제지');
  const layer=paperLayer(title,opener);
  const {main,footer,signal}=layer;
  main.textContent='인쇄할 파일을 여는 중…';
  try{
    const digest=key?p.solution:p.problem,blob=await get('files',digest);
    if(!blob||await hash(blob)!==digest)throw Error('보관한 PDF를 확인할 수 없어요. 백업 파일을 확인해 주세요.');
    if(signal.aborted)return;
    const file=new File([blob],oxFilename(p,key),{type:'application/pdf'});
    footer.innerHTML='<span role="status"></span><button type="button" data-ox-save>PDF 저장</button><button type="button" class="primary" data-ox-print>인쇄</button>';
    const button=footer.querySelector('[data-ox-print]'),save=footer.querySelector('[data-ox-save]');
    const record=printMarker(footer,{parts:()=>[{key:'ox/'+digest}],signal,compact:true});
    const output=bindPdfPrint(file,button,footer.firstElementChild,record,{signal});
    save.hidden=!output.shareable;
    button.onclick=guard(output.start);save.onclick=guard(output.savePdf);
    await displayPaper(layer,file);
  }catch(error){if(!signal.aborted)main.textContent=error.message}
}
const fingerprint=x=>digestBytes(new TextEncoder().encode(statementKey(x)));
async function createPaper(items,signal,progress,questions=items){
  const paper={id:crypto.randomUUID(),revision:crypto.randomUUID(),subject:items[0].subject,created:new Date().toISOString()};
  paper.refs=await Promise.all(items.map(async x=>({...x.ref,
    fingerprint:await fingerprint(x)})));
  signal.throwIfAborted();
  const problem=await makeOxPdf(questions,paper,false,{signal,progress});
  const solution=await makeOxPdf(items,paper,true,{signal,progress});
  [paper.problem,paper.solution]=await Promise.all([hash(problem),hash(solution)]);
  signal.throwIfAborted();
  await change(v=>{
    const expected=new Map(v.documents.map(d=>[d.id,d.deleted?null:d.hash]));
    for(const d of v.officialPapers||[])if(!expected.has(d.id))expected.set(d.id,d.pdfHash);
    if(paper.refs.some(ref=>expected.get(ref.doc)!==ref.hash))throw Error('원본 자료가 바뀌었어요. 선지 OX를 다시 열어 주세요.');
    storeOx(v,paper);
  },[[paper.problem,problem],[paper.solution,solution]]);
  return paper;
}

export async function printRecall(items,opener,signal,progress){
  if(!items.length||items.length>selectionLimit||items.some(x=>x.kind!=='ox'||x.subject!==items[0].subject))
    throw Error('한 과목의 기출 선지를 1~100개 선택해 주세요.');
  // Match the card face without changing the source used to grade this paper.
  const {promptParts}=await import('./recall-prompt.js');
  const questions=items.map(item=>{
    const {text,title,context}=promptParts(item);
    return {...item,heading:title,context,statement:text};
  });
  const paper=await createPaper(items,signal,progress,questions);
  if(!signal.aborted)await preview(paper,false,opener);
}

export async function openOx(preferred){
  const s=await state(),subjects=['행정법','행정학'];
  const sources=()=>new Map(subjects.map(name=>[name,oxSources(s,name)]));
  let bySubject=sources();
  let subject=oxSubject(preferred)?preferred:subjects.find(name=>bySubject.get(name).length)||s.oxPapers?.at(-1)?.subject||subjects[0];
  const shell=modal('<h2>선지 OX</h2><div class="ox-top"><div class="ox-tabs" role="group" aria-label="과목">'+
    subjects.map(name=>'<button type="button" data-ox-subject="'+name+'">'+name+'</button>').join('')+
    '</div><button type="button" data-ox-shelf></button></div><div class="ox-body"></div><p class="ox-notice" role="status"></p>',{opener:'notebook-ox'});
  shell.classList.add('ox-panel');
  shell.closest('dialog').dataset.presentation='document';
  const lifetimeSignal=lifetime(shell),body=shell.querySelector('.ox-body'),message=shell.querySelector('.ox-notice');
  const toggle=shell.querySelector('[data-ox-shelf]'),scroller=shell.closest('.modal-panel');
  let printing=false,job,shelf=false,kind='all';
  const papers=()=>[...(s.oxPapers||[])].filter(p=>p.subject===subject).sort((a,b)=>b.created.localeCompare(a.created));
  const notify=text=>{message.textContent=text};
  function busy(value){
    printing=value;shell.setAttribute('aria-busy',String(value));
    shell.querySelector('.ox-top').inert=value;body.inert=value;
  }
  function showPapers(latest){
    const list=papers();
    body.innerHTML='<p class="ox-help">종이에 푼 뒤 틀린 번호만 눌러 저장하세요. OX 점수는 실전 성적과 따로 관리해요.</p>'+
      (list.length?list.map((p,i)=>'<section class="ox-record"><div><strong>'+esc(caption(p))+'</strong><small>'+p.refs.length+'문항 · '+score(p)+'</small></div>'+
        '<div class="row"><button data-ox-paper="'+i+'">문제지</button><button data-ox-key="'+i+'">정답·해설</button></div>'+
        '<details data-ox-grade="'+i+'"><summary>오답 표시</summary><div class="ox-numbers"></div>'+
        '<button data-ox-finish class="primary">채점 저장</button></details></section>').join(''):empty('아직 만든 복습지가 없어요.'));
    for(const b of body.querySelectorAll('[data-ox-paper],[data-ox-key]')){
      const key=b.hasAttribute('data-ox-key'),p=list[Number(key?b.dataset.oxKey:b.dataset.oxPaper)];
      b.onclick=()=>preview(p,key,b);
      if(!key&&p.id===latest)void preview(p,false,b);
    }
    for(const details of body.querySelectorAll('[data-ox-grade]')){
      const p=list[+details.dataset.oxGrade];
      details.ontoggle=()=>{
        if(!details.open)return;
        details.ontoggle=null;
        const numbers=details.querySelector('.ox-numbers'),wrong=new Set(p.wrong);
        numbers.innerHTML=p.refs.map((r,i)=>'<button type="button" aria-label="'+(i+1)+'번 오답" '+pressed(wrong.has(i+1))+'>'+(i+1)+'</button>').join('');
        [...numbers.children].forEach((b,i)=>{b.onclick=()=>{
          const n=i+1;
          if(wrong.has(n))wrong.delete(n);else wrong.add(n);
          b.setAttribute('aria-pressed',String(wrong.has(n)));
        }});
        const finish=details.querySelector('[data-ox-finish]');
        finish.onclick=guard(async()=>{
          if(printing)return;
          busy(true);
          try{
            let result;
            await change(v=>{result=markOx(v,p,wrong)});
            Object.assign(p,result);bySubject=sources();
            if(!lifetimeSignal.aborted){
              details.closest('.ox-record').querySelector('small').textContent=p.refs.length+'문항 · '+score(p);
              details.open=false;notify('저장했어요. 틀린 선지는 ‘OX 오답’에서 다시 고를 수 있어요.');
            }
          }finally{busy(false)}
        });
      };
    }
  }
  function choose(result,signal,readings=[]){
    const {items,excluded}=result;
    const options=choiceFilters.filter(([id])=>id==='all'||items.some(x=>x[id]));
    if(!options.some(([id])=>kind===id))kind='all';
    const visible=items.filter(x=>kind==='all'||x[kind]);
    const selected=new Set(visible.filter(x=>!x.rested||kind==='manual').slice(0,10));
    const skipped=[...excluded.values()].reduce((a,b)=>a+b,0);
    const info=skipped?'<details class="ox-excluded"><summary>제외한 선지 '+skipped+'개</summary>'+
      [...excluded].map(([why,n])=>'<p>'+esc(why)+' · '+n+'개</p>').join('')+'</details>':'';
    const rested=visible.filter(x=>x.rested).length;
    const note=rested&&kind!=='manual'?' 서로 다른 날에 두 번 이상 연속으로 맞힌 '+rested+'개는 기본 선택에서 뺐어요.':'';
    body.innerHTML='<p class="ox-help">반복 오답을 우선해요. 출제 당시 O·X가 분명한 선지만 담아요.'+note+'</p>'+
      (visible.length?'<div class="ox-pick"><div class="ox-tabs" role="group" aria-label="선지 구분">'+
        options.map(([id,name])=>'<button data-ox-filter="'+id+'" '+pressed(id===kind)+'>'+name+'</button>').join('')+
        '</div><button data-ox-all></button></div><div class="ox-items">'+
        visible.map((x,i)=>'<label><input type="checkbox" value="'+i+'" '+(selected.has(x)?'checked':'')+'><span><small>'+
          esc([x.repeat?(x.misses>1?'OX 오답 '+x.misses+'일':'OX 오답'):x.rested?x.streak+'회 연속 정답':'',x.manual?'책갈피':'',x.source,x.ref.number+'번 · 선지 '+x.ref.option].filter(Boolean).join('　'))+'</small>'+
          (x.heading||x.context?'<span class="ox-context">'+esc([x.heading,x.context].filter(Boolean).join(' · '))+'</span>':'')+esc(x.statement)+'</span></label>').join('')+'</div>'+info+
        '<div class="ox-create"><span>A4 세로 · 2단<br><small>문제지와 정답·해설 별도</small></span><button class="primary" data-ox-create></button></div>':
        empty('아직 인쇄할 선지가 없어요. '+subject+' 문항 해설에서 선지 오른쪽의 책갈피를 눌러 보세요.')+info);
    if(!visible.length)return;
    const all=body.querySelector('[data-ox-all]'),create=body.querySelector('[data-ox-create]');
    const checks=[...body.querySelectorAll('input[type=checkbox]')];
    function update(){
      create.disabled=selected.size===0;
      create.textContent=selected.size?selected.size+'문항 복습지 만들기':'선지를 선택하세요';
      all.textContent=selected.size?'선택 해제':visible.length>selectionLimit?'앞 100개 선택':'전체 선택';
      all.setAttribute('aria-label',all.textContent+' · '+visible.length+'개 중 '+selected.size+'개 선택');
      for(const c of checks)c.disabled=selected.size===selectionLimit&&!c.checked;
    }
    all.onclick=()=>{
      const fill=!selected.size;
      selected.clear();
      checks.forEach((c,i)=>{c.checked=fill&&i<selectionLimit;if(c.checked)selected.add(visible[i])});
      update();
    };
    for(const c of checks)c.onchange=()=>{
      const item=visible[Number(c.value)];
      if(c.checked)selected.add(item);else selected.delete(item);
      update();
    };
    for(const b of body.querySelectorAll('[data-ox-filter]'))b.onclick=()=>{
      if(b.dataset.oxFilter===kind)return;
      kind=b.dataset.oxFilter;choose(result,signal,readings);
      body.querySelector('[data-ox-filter="'+kind+'"]').focus({preventScroll:true});
    };
    create.onclick=async()=>{
      if(!selected.size||printing||signal.aborted)return;
      busy(true);notify('복습지를 준비하고 있어요…');
      try{
        const picked=visible.filter(x=>selected.has(x));
        await oxPageLinks(s,picked,readings,signal);
        const paper=await createPaper(picked,signal,notify);
        (s.oxPapers??=[]).push(paper);
        if(!signal.aborted){shelf=true;await show(paper.id)}
      }catch(error){
        if(!signal.aborted)notify(error.name==='QuotaExceededError'?'저장 공간이 부족해요. 기기 용량을 확인해 주세요.':error.message);
      }finally{busy(false)}
    };
    update();
  }
  async function show(latest){
    job?.abort();job=new AbortController();
    const signal=job.signal;
    scroller.scrollTop=0;notify('');
    for(const b of shell.querySelectorAll('[data-ox-subject]'))b.setAttribute('aria-pressed',String(b.dataset.oxSubject===subject));
    toggle.textContent=shelf?'‹ 선지 고르기':'만든 복습지'+(papers().length?' '+papers().length:'');
    if(shelf){showPapers(latest);return}
    const feed=bySubject.get(subject);
    if(!feed.length){choose({items:[],excluded:new Map()},signal);return}
    body.innerHTML=empty('표시한 선지와 원문을 대조하고 있어요…');
    try{
      const refs=[...new Map(feed.map(({ref})=>[JSON.stringify([ref.doc,ref.number]),{doc:ref.doc,number:ref.number}])).values()];
      const readings=await sheetReadings(s,{refs},{signal});
      const result=await prioritizeOx(collectOx(feed,readings),s.oxPapers,subject,fingerprint,signal);
      if(!signal.aborted)choose(result,signal,readings);
    }catch(error){if(!signal.aborted)body.innerHTML=empty(error.message)}
  }
  lifetimeSignal.addEventListener('abort',()=>job?.abort(),{once:true});
  for(const b of shell.querySelectorAll('[data-ox-subject]'))b.onclick=guard(async()=>{
    if(!printing&&subject!==b.dataset.oxSubject){subject=b.dataset.oxSubject;kind='all';await show()}
  });
  toggle.onclick=guard(async()=>{if(!printing){shelf=!shelf;kind='all';await show()}});
  await show();
}
