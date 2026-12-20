import {esc,guard,notice} from './ui.js';
import {candidateBank,selectTraining,completeDrills} from './weak-training.js';
import {loadCollection,fileKeys} from './collection-store.js';
import {scopedMastery,examKinds} from './performance.js';
import {drillTopics,drillRequest} from './drill-pack.js';
import {renderSupply} from './drill-ui.js';
import {guideSubject} from './b5-types.js';
import {studyDay} from './study-events.js';
import {trainingSignals} from './training-signal.js';

export function show(body,{index,s,hooks,subject,from,to,focus,signal,resources}){
  const scope={subject,from,to},reserved=new Set();
  const scored=trainingSignals(index,scopedMastery(index,s,scope),scope)
    .filter(t=>t.theme&&(t.priority>0||t.theme===focus?.theme));
  const available=pool=>pool.filter(v=>!v.keys.some(k=>reserved.has(k)));
  let selected=focus?.subject,requested=15,batch;
  function changed(sub){selected=sub;focus=null;render()}
  function render(){
    batch?.abort();body.onchange=null;
    const topics=drillTopics(scored,s.studyNotes,subject),subjects=[...new Set(topics.map(t=>t.subject))];
    if(!subjects.length){
      body.innerHTML='<p class="loop-note">이 기간에는 유형이 연결된 오답·△가 없어요. 기간을 늘리거나 유형·테마에서 직접 선택하세요.</p><div data-supply></div>';
      if(!subject||guideSubject(subject))renderSupply(body.querySelector('[data-supply]'),s,subject,signal,changed);
      return;
    }
    if(!subjects.includes(selected))selected=subjects[0];
    const offered=topics.filter(t=>t.subject===selected),single=focus?.subject===selected?focus.theme:'';
    const hasPack=offered.some(t=>t.supply),weak=offered.some(t=>t.priority>0);
    const pending=offered.filter(t=>t.priority>0&&!t.improved),picks=new Set((pending.length?pending:offered.filter(t=>t.priority>0)).slice(0,6));
    const complete=hasPack?completeDrills(available(candidateBank(s,resources,index,selected,{rows:[]},new Set()))):[];
    body.innerHTML='<div class="loop-controls"><label>과목<select data-train-subject>'+subjects.map(sub=>
      '<option '+(sub===selected?'selected':'')+'>'+esc(sub)+'</option>').join('')+'</select></label>'+
      '<label>문항 수 (최대 25)<input type="number" min="1" max="25" inputmode="numeric" data-train-count value="'+requested+'"></label></div>'+
      ((!subject||guideSubject(subject))?'<div data-supply></div>':'')+
      '<div class="training-whole" data-training-recent hidden><button data-training-saved></button>'+
        '<p class="loop-note">저장하거나 공유한 문제지는 여기서 다시 열어 인쇄하고 채점할 수 있어요.</p></div>'+
      (complete.length?'<div class="training-whole">'+complete.map((file,i)=>
        '<button data-whole-pack="'+i+'">'+esc(file.title)+' · '+file.hits.length+'문항 순서대로</button>').join('')+
        '<p class="loop-note" data-whole-state role="status">파일 순서대로 한 묶음을 바로 열어요. 아래 유형 선택과 문항 수는 적용하지 않아요.</p></div>':'')+
      '<p class="loop-note">반복 오답과 최근에 자주 틀린 유형을 먼저 골랐어요.</p>'+
      '<div class="training-topics">'+offered.map((t,i)=>'<label><input type="checkbox" data-weak="'+i+'" '+
        ((single?t.theme===single:weak?picks.has(t):!!t.supply)?'checked':'')+'><span>'+esc(t.title)+'</span><small>'+
        (t.label?'<strong>'+esc(t.label)+'</strong>':'오답 '+t.wrong)+(t.flags?' · △ '+t.flags:'')+(t.supply?' · 파일 '+t.supply:'')+'</small></label>').join('')+'</div>'+
      (hasPack?'<label class="training-opt"><input type="checkbox" data-drill-only> 훈련 파일에 담긴 유형만 모두 선택</label>':'')+
      (guideSubject(selected)?'<label class="training-opt"><input type="checkbox" data-practice-ok> 보관 중인 창작 동형도 포함</label>'+
        '<p class="loop-note">훈련 파일의 미풀이 문항을 먼저 찾아요. 동형을 포함하면 다음에 풀 동형의 일부 문항을 먼저 보게 돼요. 기존 오답과 지문이 겹치는 후보는 제외해요.</p>':
        '<p class="loop-note">검토 보류 표시는 제외하고, 검토를 마친 문항과 최근 기출을 우선해요. 법령·제도는 출제 당시 기준이에요.</p>')+
      '<div class="row"><button data-train-build>미풀이 문항 찾기</button><button class="primary" data-train-print hidden>문제지 만들기</button></div>'+
      '<p class="loop-note" data-train-status role="status"></p><div class="training-plan"></div>';
    const el=selector=>body.querySelector(selector);
    const recent=el('[data-training-recent]'),saved=el('[data-training-saved]');
    function showRecent({id,created,count}){
      recent.hidden=false;
      saved.textContent='최근 훈련지 다시 열기 · '+selected+' '+count+'문항 · '+studyDay(created);
      saved.onclick=guard(async()=>{
        const {openSheet}=await import('./worksheet-ui.js');
        await openSheet(id,hooks.refresh,undefined,()=>!signal.aborted&&body.contains(saved));
      });
    }
    const last=(s.worksheets||[]).filter(w=>w.training===selected).sort((a,b)=>b.created.localeCompare(a.created))[0];
    if(last)showRecent({id:last.id,created:last.created,count:last.refs.length});
    const build=el('[data-train-build]'),print=el('[data-train-print]'),status=el('[data-train-status]'),plan=el('.training-plan'),n=el('[data-train-count]');
    let picked;
    const checked=()=>Array.from(body.querySelectorAll('[data-weak]:checked'),b=>offered[+b.dataset.weak]);
    renderSupply(el('[data-supply]'),s,subject,signal,changed,guideSubject(selected)?()=>{
      if(!n.checkValidity())throw Error('훈련 문항 수를 확인하세요.');
      return {name:selected+'-약점훈련-새문제요청.txt',text:drillRequest(selected,checked(),Number(n.value))};
    }:null);
    body.onchange=e=>{
      if(e.target.matches('[data-train-subject]')){selected=e.target.value;focus=null;render();return}
      if(e.target.matches('[data-drill-only]')){
        const only=e.target.checked;
        for(const b of body.querySelectorAll('[data-weak]')){
          const t=offered[+b.dataset.weak];b.disabled=only&&!t.supply;
          if(only)b.checked=!!t.supply;
        }
        if(el('[data-practice-ok]')){
          el('[data-practice-ok]').disabled=only;
          if(only)el('[data-practice-ok]').checked=false;
        }
      }
      reset();
    };
    function reset(){
      batch?.abort();build.disabled=false;print.hidden=true;picked=null;plan.replaceChildren();status.textContent='';
    }
    n.oninput=reset;
    build.onclick=guard(async()=>{
      reset();
      const chosen=checked();
      if(!chosen.length){status.textContent='훈련할 유형을 선택하세요.';return}
      if(!n.value||!n.checkValidity()){status.textContent='문항 수는 1~25 사이의 정수로 입력하세요.';n.focus();return}
      requested=Number(n.value);const practice=Boolean(el('[data-practice-ok]')?.checked);
      batch=new AbortController();const job=batch.signal;
      build.disabled=true;
      try{
        status.textContent='이미 본 문항과 같은 지문을 확인하고 있어요.';
        const only=el('[data-drill-only]')?.checked;
        const [collection,keys]=only?[{warnings:[],rows:[]},[]]:await Promise.all([loadCollection(s,selected,job,(i,total)=>{
          if(!job.aborted)status.textContent='자료 확인 중 · '+i+' / '+total;
        },[...index.catalog.values()],true),fileKeys()]);
        if(job.aborted||signal.aborted)return;
        const pool=available(candidateBank(s,resources,index,selected,collection,new Set(keys)));
        picked=selectTraining(only?pool.filter(r=>r.note):pool,chosen,requested,{practice});
        print.hidden=!picked.hits.length;
        print.textContent=picked.hits.length+'문항 문제지 만들기';
        status.textContent=requested+'문항 중 '+picked.hits.length+'문항을 찾았어요.'+(picked.remaining?' 부족한 '+picked.remaining+'문항은 다른 유형으로 채우지 않았어요.':'')+
          (collection.warnings.length?' 원문 확인이 어려운 자료 '+collection.warnings.length+'건.':'');
        plan.innerHTML=picked.plan.map(t=>'<p><span>'+esc(t.title)+'</span><b>'+t.selected+'문항</b></p>').join('')+
          (picked.hits.length?'<p class="loop-note">저장하거나 공유한 뒤 보관한 맞춤 문제지에서 채점할 수 있어요.</p>':'');
      }catch(e){if(!job.aborted)throw e}finally{if(!job.aborted)build.disabled=false}
    });
    print.onclick=guard(()=>preview(picked,status));
    const buttons=Array.from(body.querySelectorAll('[data-whole-pack]'));
    for(const b of buttons)b.onclick=guard(async()=>{
      if(signal.aborted||build.disabled)return;
      reset();batch=new AbortController();
      const file=complete[+b.dataset.wholePack],label=el('[data-whole-state]');
      try{await preview(file,label,b)}finally{if(!signal.aborted&&!b.hidden)label.textContent='파일 순서대로 한 묶음을 바로 열어요.'}
    });
    async function preview(selection,progress,button){
      if(!selection?.hits.length||signal.aborted||!batch)return;
      const job=batch.signal;
      const report=t=>{if(!job.aborted)progress.textContent=t};
      const {printSearchQuestions}=await import('./library-search-print.js');
      if(job.aborted)return;
      print.disabled=build.disabled=true;for(const b of buttons)b.disabled=true;
      try{
        const hits=selection.hits.some(h=>h.note)?await (await import('./generated-source.js')).prepareDrills(selection.hits,job,report):selection.hits;
        await printSearchQuestions(hits,'',job,report,hooks.openReader,{
          title:selected+' · '+examKinds.drill,daily:{training:selected,signal:job,refresh:hooks.refresh,
            onStored:id=>{
              for(const key of selection.reserved||[])reserved.add(key);
              for(const b of buttons)if(complete[+b.dataset.wholePack].reserved.some(k=>reserved.has(k)))b.hidden=true;
              picked=null;
              print.hidden=true;
              if(button){button.hidden=true;report('보관한 맞춤 문제지에서 이어서 채점할 수 있어요.')}
              showRecent({id,created:new Date().toISOString(),count:selection.hits.length});
              notice('약점 훈련으로 보관했어요.');
            } }
        });
      }catch(e){if(!job.aborted)throw e}finally{print.disabled=build.disabled=false;for(const b of buttons)b.disabled=false}
    }
  }
  signal.addEventListener('abort',()=>{batch?.abort();body.onchange=null},{once:true});
  render();
}
