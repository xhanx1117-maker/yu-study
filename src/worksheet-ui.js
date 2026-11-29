import {state,change,get,hash} from './db.js';
import {download} from './backup.js';
import {$,esc,modal,guard,notice,markModalSaved} from './ui.js';
import {bankQuestions} from './official-bank.js';
import {keepWorksheet,markWorksheet} from './worksheet-model.js';
import {studyDay} from './study-events.js';

export async function storeWorksheet(title,file,refs){
  const key=await hash(file),id=await hash(new Blob([JSON.stringify([key,refs])]));
  await change(s=>{keepWorksheet(s,{id,title,hash:key,refs,created:new Date().toISOString(),attempts:[]})},[[key,file]]);
  return id;
}

export function listWorksheets(app,s,refresh){
  const list=[...(s.worksheets||[])].sort((a,b)=>b.created.localeCompare(a.created));
  app.insertAdjacentHTML('beforeend','<section><h2>보관한 문제지</h2><div class="bank-list">'+(list.map((w,i)=>
    '<button class="bank-row" data-sheet="'+i+'"><strong>'+esc(w.title)+'</strong><small>'+studyDay(w.created)+' · '+w.refs.length+'문항 · 채점 '+w.attempts.length+'회</small></button>').join('')||
    '<p class="empty">A4 미리보기에서 ‘재출력·채점용으로 보관’을 누르면 여기에 표시됩니다.</p>')+'</div></section>');
  app.querySelectorAll('[data-sheet]').forEach(b=>b.onclick=guard(()=>openSheet(list[Number(b.dataset.sheet)].id,refresh)));
}

async function companion(s,sheet,docs,type){
  const papers=new Map((s.officialPapers||[]).map(p=>[p.id,p])),cache=new Map(),qs=new Map(s.questions.map(q=>[q.id,q]));
  const notes=new Map();
  for(const note of s.studyNotes||[])if(!note.hiddenAt&&note.kind==='explanation')
    for(const id of note.questionIds){if(!notes.has(id))notes.set(id,[]);notes.get(id).push(note)}
  const entries=[];
  for(const [i,r] of sheet.refs.entries()){
    const d=docs.get(r.doc),q=qs.get(r.doc+'#'+r.number),p=papers.get(d?.officialPaperId);
    if(p&&!cache.has(p.id))cache.set(p.id,new Map((await bankQuestions(p)).map(q=>[q.number,q])));
    const official=cache.get(p?.id)?.get(r.number),lines=[];
    const created=d?.generatedItem;
    if(type==='정답표')lines.push(created?'ChatGPT '+created.variant+' · 사용자 검토 정답 '+created.answer+'번':official?[official.status,official.answer||'미확보',official.source,...official.warnings].filter(Boolean).join(' · '):'공식 정답 미확보');
    else{
      if(created)lines.push('ChatGPT '+created.variant+' · 사용자 검토 완료',created.solution,...created.optionReasons.map((r,i)=>(i+1)+'번 근거 · '+r),...created.sources,...(created.asOf?['기준일 '+created.asOf]:[]));
      if(q?.solution?.text)lines.push('사용자 저장 해설 · '+q.solution.text);
      const selected=new Set([...(notes.get(r.doc+'#'+r.number)||[]),...(notes.get(official?.id)||[])]);
      for(const n of selected){
        lines.push('ChatGPT · '+(n.verified?'사용자 검토 완료':'검토 필요')+' · '+n.body);
        for(const o of n.options||[])lines.push(o.number+'번 '+o.ox+' · '+o.reason);
        if(n.asOf)lines.push('기준일 '+n.asOf);lines.push(...(n.sources||[]));
      }
      if(!lines.length)lines.push('저장한 문항 해설 없음');
    }
    entries.push({heading:(i+1)+'번 · '+d.title+' · 원문 '+r.number+'번',lines});
  }
  const {handout}=await import('./handout.js');const file=await handout(sheet.title+' — '+type,entries);download(file,file.name);
}

async function openSheet(id,refresh,selectedId){
  const s=await state(),sheet=s.worksheets.find(w=>w.id===id),docs=new Map(s.documents.map(d=>[d.id,d]));
  const previous=selectedId==='new'?null:sheet.attempts.find(a=>a.id===selectedId)||sheet.attempts.at(-1);
  const attempt=previous?.id||crypto.randomUUID(),wrong=new Set(previous?.wrong||[]);
  const score=previous?.confirmed?(sheet.refs.length-wrong.size)+' / '+sheet.refs.length+' · '+Math.round(1000*(1-wrong.size/sheet.refs.length))/10+'점':'전체 채점 전';
  const panel=modal('<h2>'+esc(sheet.title)+'</h2><div class="row"><button id="sheet-pdf">보관한 문제지 PDF</button><button id="sheet-answers">정답표 PDF</button><button id="sheet-notes">문항·선지 해설 PDF</button></div>'+
    '<label>풀이 회차<select id="sheet-attempt">'+sheet.attempts.map((a,i)=>'<option '+(a.id===attempt?'selected':'')+' value="'+esc(a.id)+'">'+(i+1)+'회 · '+studyDay(a.created)+'</option>').join('')+
    '<option value="new" '+(!previous?'selected':'')+'>새 회차</option></select></label><p id="sheet-score" class="sub">'+score+'</p>'+
    '<p>종이에서 틀린 번호를 선택하세요.</p><div class="sheet-marks">'+sheet.refs.map((r,i)=>
      '<button data-serial="'+(i+1)+'" aria-pressed="'+wrong.has(i+1)+'"><b>'+(i+1)+'번</b><small>'+esc(docs.get(r.doc)?.title)+' · 원문 '+r.number+'번</small></button>').join('')+'</div>'+
    '<div class="row"><button id="sheet-partial">오답만 저장</button><button id="sheet-confirm" class="primary">전체 채점 확정</button></div>',{protectEdits:true});
  $('#sheet-attempt',panel).onchange=guard(async e=>{const next=e.target.value;await openSheet(id,refresh,next)});
  panel.querySelectorAll('[data-serial]').forEach(b=>b.onclick=()=>{
    const n=Number(b.dataset.serial);if(wrong.has(n))wrong.delete(n);else wrong.add(n);
    b.setAttribute('aria-pressed',String(wrong.has(n)));
  });
  $('#sheet-pdf',panel).onclick=guard(async()=>{const f=await get('files',sheet.hash);if(!f)throw Error('보관한 PDF가 없습니다.');download(f,sheet.title+'.pdf')});
  $('#sheet-answers',panel).onclick=guard(()=>companion(s,sheet,docs,'정답표'));
  $('#sheet-notes',panel).onclick=guard(()=>companion(s,sheet,docs,'문항별 해설'));
  const save=async finish=>{
    if(finish&&!confirm('표시한 '+wrong.size+'문항은 오답, 나머지 '+(sheet.refs.length-wrong.size)+'문항은 정답으로 확정할까요?'))return;
    await change(current=>{markWorksheet(current,id,attempt,previous?.revision||'',[...wrong],finish)});
    markModalSaved();await refresh();await openSheet(id,refresh,attempt);notice('원본 문항에 채점 결과를 저장했습니다.');
  };
  $('#sheet-partial',panel).onclick=guard(()=>save(false));$('#sheet-confirm',panel).onclick=guard(()=>save(true));
}
