import {esc,guard,notice} from './ui.js';
import {candidateBank,selectTraining} from './weak-training.js';
import {loadCollection,fileKeys} from './collection-store.js';
import {scopedMastery,examKinds} from './performance.js';
import {drillTopics,drillRequest} from './drill-pack.js';
import {renderSupply} from './drill-ui.js';
import {guideSubject} from './b5-types.js';

export function show(body,{index,s,hooks,subject,from,to,focus,signal,resources}){
  const scored=scopedMastery(index,s,{subject,from,to}).filter(t=>t.theme&&(t.priority>0||t.theme===focus?.theme));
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
    body.innerHTML='<div class="loop-controls"><label>과목<select data-train-subject>'+subjects.map(sub=>
      '<option '+(sub===selected?'selected':'')+'>'+esc(sub)+'</option>').join('')+'</select></label>'+
      '<label>문항 수 (최대 25)<input type="number" min="1" max="25" inputmode="numeric" data-train-count value="'+requested+'"></label></div>'+
      ((!subject||guideSubject(subject))?'<div data-supply></div>':'')+
      '<p class="loop-note">선택 기간의 오답과 △를 기준으로 정리했어요. 보유한 자료에서 같은 주 유형의 미풀이 문항을 찾아요.</p>'+
      '<div class="training-topics">'+offered.map((t,i)=>'<label><input type="checkbox" data-weak="'+i+'" '+
        ((single?t.theme===single:weak?i<6&&t.priority>0:!!t.supply)?'checked':'')+'><span>'+esc(t.title)+'</span><small>오답 '+t.wrong+' · △ '+t.flags+(t.supply?' · 파일 '+t.supply:'')+'</small></label>').join('')+'</div>'+
      (hasPack?'<label class="training-opt"><input type="checkbox" data-drill-only> 훈련 파일에 담긴 유형만 모두 선택</label>':'')+
      (guideSubject(selected)?'<label class="training-opt"><input type="checkbox" data-practice-ok> 보관 중인 창작 동형도 포함</label>'+
        '<p class="loop-note">훈련 파일의 미풀이 문항을 먼저 찾아요. 동형을 포함하면 다음에 풀 동형의 일부 문항을 먼저 보게 돼요. 기존 오답과 지문이 겹치는 후보는 제외해요.</p>':
        '<p class="loop-note">검토 보류 표시는 제외하고, 검토를 마친 문항과 최근 기출을 우선해요. 법령·제도는 출제 당시 기준이에요.</p>')+
      '<div class="row"><button data-train-build>미풀이 문항 찾기</button><button class="primary" data-train-print hidden>문제지 만들기</button></div>'+
      '<p class="loop-note" role="status"></p><div class="training-plan"></div>';
    const el=selector=>body.querySelector(selector);
    const build=el('[data-train-build]'),print=el('[data-train-print]'),status=el('[role="status"]'),plan=el('.training-plan'),n=el('[data-train-count]');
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
        const pool=candidateBank(s,resources,index,selected,collection,new Set(keys));
        picked=selectTraining(only?pool.filter(r=>r.note):pool,chosen,requested,{practice});
        print.hidden=!picked.hits.length;
        print.textContent=picked.hits.length+'문항 문제지 만들기';
        status.textContent=requested+'문항 중 '+picked.hits.length+'문항을 찾았어요.'+(picked.remaining?' 부족한 '+picked.remaining+'문항은 다른 유형으로 채우지 않았어요.':'')+
          (collection.warnings.length?' 원문 확인이 어려운 자료 '+collection.warnings.length+'건.':'');
        plan.innerHTML=picked.plan.map(t=>'<p><span>'+esc(t.title)+'</span><b>'+t.selected+'문항</b></p>').join('')+
          (picked.hits.length?'<p class="loop-note">저장하거나 공유한 뒤 보관한 맞춤 문제지에서 채점할 수 있어요.</p>':'');
      }catch(e){if(!job.aborted)throw e}finally{if(!job.aborted)build.disabled=false}
    });
    print.onclick=guard(async()=>{
      if(!picked?.hits.length||signal.aborted)return;
      const job=batch.signal;
      const {printSearchQuestions}=await import('./library-search-print.js');
      if(job.aborted)return;
      print.disabled=build.disabled=true;
      try{
        const hits=picked.hits.some(h=>h.note)?await (await import('./generated-source.js')).prepareDrills(picked.hits,job,t=>{status.textContent=t}):picked.hits;
        await printSearchQuestions(hits,'',job,t=>{status.textContent=t},hooks.openReader,{
          title:selected+' · '+examKinds.drill,daily:{training:selected,signal:job,refresh:hooks.refresh,
            onStored:()=>{print.hidden=true;notice('약점 훈련으로 보관했어요.')} }
        });
      }catch(e){if(!job.aborted)throw e}finally{print.disabled=build.disabled=false}
    });
  }
  signal.addEventListener('abort',()=>{batch?.abort();body.onchange=null},{once:true});
  render();
}
