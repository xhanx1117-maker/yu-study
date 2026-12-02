import {$,esc,modal,notice,guard,markModalSaved} from './ui.js';
import {bankQuestions} from './official-bank.js';
import {buildRequest,parseResponse,resultTypes,lawContext} from './study-exchange.js';
import {change,state,hash} from './db.js';
import {regionRecord} from './region-records.js';
import {reviewGenerated} from './generated-model.js';
import {explanationBlocks} from './explanation-presentation.js';
import {readingHtml} from './question-reading.js';

export function officialSource(p,q){
  return {id:q.id,paperId:p.id,contentHash:p.contentHash,exam:p.title,year:p.year,subject:p.subject,form:p.form,number:q.number,parts:q.parts,
    choiceNumbers:q.parts.slice(3).flatMap((s,i)=>s?[i+1]:[]),answer:q.answer,answerStatus:q.status,answerSource:q.source,
    warnings:q.warnings,originalRequired:Boolean(q.visual||q.warnings.length)};
}

export async function notebookSources(s,rows){
  const {resourcesFor}=await import('./resource-store.js');
  const resources=await resourcesFor(s),cache=new Map();
  const attempts=new Map(s.sessions.map(a=>[a.id,a]));
  const result=[];
  for(const row of rows){
    const q=row.question,p=resources.paperFor(row.doc);
    let source;
    if(p){
      if(!cache.has(p.id))cache.set(p.id,new Map((await bankQuestions(p)).map(i=>[i.number,i])));
      const official=cache.get(p.id).get(q.number);if(official)source={...officialSource(p,official),officialId:official.id};
    }
    result.push({...source,id:q.id,exam:row.doc.title,subject:row.doc.subject,number:q.number,form:source?.form||row.doc.form||'',
      ...(source?{}:{text:regionRecord(row.doc,q).text||q.text||'',answerStatus:'공식 정답 미확인'}),
      themes:row.linked.map(t=>[t.number,t.title].filter(Boolean).join(' ')),memo:q.memo||'',
      ...(row.doc.generatedItem?{origin:'ChatGPT '+row.doc.generatedItem.variant,answer:row.doc.generatedItem.answer,answerStatus:'사용자 검토 완료',sources:row.doc.generatedItem.sources}:{}),
      mistakes:row.events.map(e=>({day:e.date,mark:attempts.get(e.session)?.grading?.details?.[q.number]||null}))});
  }
  return result;
}

export async function openExchange(sources,defaultKind='explanation',response='',context){
  if(!sources.length)return notice('문항을 먼저 선택하세요.');
  const panel=modal('<h2>ChatGPT 학습 자료</h2><p class="sub">선택한 '+sources.length+'문항</p><label>요청 종류<select id="exchange-kind">'+
    Object.entries(resultTypes).map(([k,v])=>'<option value="'+k+'" '+(k===defaultKind?'selected':'')+'>'+v+'</option>').join('')+
    '</select></label><details><summary>전달할 내용 확인</summary><textarea id="exchange-request" readonly></textarea></details>'+
    '<div class="row"><button class="primary" id="exchange-copy">요청문 복사</button><button id="exchange-share">공유</button><button id="exchange-file">요청문 저장</button><a class="btn" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">ChatGPT 열기 ↗</a></div>'+
    '<label>ChatGPT 응답 JSON<textarea id="exchange-input" placeholder="응답을 붙여넣으세요"></textarea></label>'+
    '<div class="row"><button id="exchange-preview">내용 검토</button><button id="exchange-save" disabled>검토한 결과 저장</button></div>'+
    ''+(context?.importIssues?'<details><summary>충돌·연결 보류 '+context.importIssues.length+'건</summary>'+context.importIssues.map(t=>'<p>'+esc(t)+'</p>').join('')+'</details>':'')+'<div id="exchange-status" role="status"></div><div id="exchange-preview-list"></div><div id="exchange-existing"></div>',{isDirty:()=>Boolean(panel.querySelector('#exchange-input')?.value.trim())});
  const field=id=>$('#exchange-'+id,panel),kind=field('kind'),request=field('request'),input=field('input'),status=field('status');
  const reset=()=>{request.value=buildRequest(sources,kind.value,context)};reset();kind.onchange=reset;
  field('copy').onclick=guard(async()=>{try{await navigator.clipboard.writeText(request.value);status.textContent='요청문을 복사했습니다.'}catch{request.closest('details').open=true;request.focus();request.select();status.textContent='선택된 요청문을 복사하세요.'}});
  field('file').onclick=guard(async()=>{const {download}=await import('./backup.js');download(new Blob([request.value],{type:'text/plain;charset=utf-8'}),'Yu-study-ChatGPT-'+resultTypes[kind.value]+'.txt')});
  field('share').hidden=!navigator.share;
  field('share').onclick=guard(async()=>{try{await navigator.share({text:request.value})}catch(e){if(e.name!=='AbortError')throw e}});
  let preview=null;
  input.oninput=()=>{preview=null;field('save').disabled=true;field('preview-list').textContent='';status.textContent=''};
  let previewVersion=0;
  const questions=new Map();
  for(const q of sources){
    const key={answer:q.answer,status:q.answerStatus};
    questions.set(q.id,key);
    if(q.officialId)questions.set(q.officialId,key);
  }
  const linkedHtml=n=>noteHtml(n,questions.get(n.questionIds[0])||questions.get(n.officialIds?.[0]));
  field('preview').onclick=guard(async()=>{
    const version=++previewVersion;
    try{preview=parseResponse(input.value,sources);field('preview-list').innerHTML=preview.map(n=>linkedHtml({...n,origin:n.origin||'ChatGPT'})).join('');
      field('save').disabled=true;const current=preview,archive=await state();
      const ids=new Set((archive.studyNotes||[]).map(n=>n.id));const hashes=await Promise.all(current.map(n=>hash(new Blob([JSON.stringify(n)]))));
      if(!panel.isConnected||version!==previewVersion||current!==preview)return;
      const unchanged=hashes.filter(id=>ids.has(id)).length;
      field('save').disabled=false;const missing=kind.value==='explanation'?sources.filter(q=>!preview.some(n=>n.questionIds.includes(q.id))).length:0;
      status.textContent=preview.length+'개 결과 검토 중 · 추가 '+(preview.length-unchanged)+' · 이미 저장 '+unchanged+' · 기존 해설 변경 0 · 응답 누락 '+missing+'문항';}
    catch(e){preview=null;field('save').disabled=true;field('preview-list').textContent='';status.textContent=e.message}
  });
  const sourceIds=new Set(sources.flatMap(q=>[q.id,q.officialId].filter(Boolean)));
  async function existing(){
    const s=await state();if(!panel.isConnected)return;
    const items=(s.studyNotes||[]).filter(n=>!n.hiddenAt&&[...n.questionIds,...(n.officialIds||[])].some(id=>sourceIds.has(id)));
    field('existing').innerHTML=items.length?'<h3>저장된 결과</h3>'+items.map(linkedHtml).join(''):'';
  }
  field('save').onclick=guard(async()=>{
    if(!preview)return;field('save').disabled=true;
    const at=new Date().toISOString(),notes=[];
    for(const item of preview){
      const linked=sources.filter(q=>item.questionIds.includes(q.id));
      const id=await hash(new Blob([JSON.stringify(item)]));
      notes.push({...item,id,revision:id,parents:[],created:at,updated:at,origin:item.origin||'ChatGPT',
        subjects:[...new Set(linked.map(q=>q.subject))],officialIds:[...new Set(linked.map(q=>q.officialId||(/^PRB-/.test(q.id)?q.id:'')).filter(Boolean))]});
    }
    let added=0;
    await change(s=>{
      const current=new Map((s.officialPapers||[]).map(p=>[p.id,p.contentHash]));
      if(sources.some(q=>q.contentHash&&current.get(q.paperId)!==q.contentHash))throw Error('검토 이후 공식 원문이 변경되었습니다. 다시 가져오세요.');
      const list=s.studyNotes??=[],ids=new Set(list.map(t=>t.id));
      for(const n of notes)if(!ids.has(n.id)){list.push(n);ids.add(n.id);added++}
    });
    preview=null;input.value='';field('preview-list').textContent='';markModalSaved();status.textContent=added+'개 저장 · 기존 결과 '+(notes.length-added)+'개';
    await existing();if(context?.returnTo){
      const button=document.createElement('button');button.textContent='문항의 정답·해설 읽기';button.onclick=guard(context.returnTo);field('status').append(button);
    }if(added)window.dispatchEvent(new Event('yu-study-resources-changed'));
  });
  if(response){input.value=response;field('preview').click()}
  await existing();
}

export async function importExplanations(file){
  if(!file||file.size>1500000)throw Error('해설 응답 JSON은 1.5 MB 이하여야 합니다.');
  const raw=await file.text(),data=JSON.parse(raw);
  if(data.format!=='yu-study-response'||data.version!==1||!Array.isArray(data.items)||!data.items.length||data.items.length>300||
      data.items.some(n=>n.kind!=='explanation'||n.questionIds?.length!==1))throw Error('공식 문항 ID가 있는 문항별 해설 JSON을 선택하세요.');
  const s=await state(),papers=new Map((s.officialPapers||[]).map(p=>[p.id,p])),cache=new Map(),sources=[],valid=[],issues=[];
  const frequency=new Map();for(const item of data.items){const id=item.questionIds[0];frequency.set(id,(frequency.get(id)||0)+1)}
  const local=new Map(s.questions.map(q=>[q.id,q])),docs=new Map(s.documents.filter(d=>!d.deleted).map(d=>[d.id,d]));
  for(const item of data.items){
    const id=item.questionIds[0];
    try{
      if(frequency.get(id)>1)throw Error('같은 문항의 응답 중복');
      const match=/^(PRB-[A-F0-9]{16})-Q([1-9]\d*)$/.exec(id),p=match&&papers.get(match[1]);
      let source;
      if(p){
        if(!cache.has(p.id))cache.set(p.id,new Map((await bankQuestions(p)).map(q=>[q.id,q])));
        const row=cache.get(p.id).get(id);if(row)source=officialSource(p,row);
      }else if(local.has(id)&&docs.has(local.get(id).doc)){
        const question=local.get(id);
        [source]=await notebookSources(s,[{question,doc:docs.get(question.doc),linked:[],events:[]}]);
      }
      if(!source)throw Error('시험·책형·문항 ID 연결 불가');
      parseResponse(JSON.stringify({...data,items:[item]}),[source]);
      sources.push(source);valid.push(item);
    }catch(error){issues.push(String(id)+' · '+error.message)}
  }
  if(!valid.length)throw Error('적용 가능한 해설이 없습니다. '+issues.slice(0,3).join(' / '));
  return openExchange(sources,'explanation',JSON.stringify({...data,items:valid}),issues.length?{importIssues:issues}:undefined);
}

export function noteHtml(n,question){
  if(n.kind==='explanation')return readingHtml(question,[n],'',{original:false});
  return '<article class="insight-row"><small>'+esc(n.origin||'ChatGPT')+' · '+esc(resultTypes[n.kind])+' · '+(n.verified?'사용자 검토 완료':'검토 필요')+'</small><h3>'+esc(n.title)+'</h3>'+
    '<p class="question-text">'+esc(n.body)+'</p>'+
    (n.options||[]).map(o=>'<p>'+o.number+'번 · <b>'+esc(o.ox)+'</b> '+esc(o.reason)+'</p>').join('')+
    (n.choices||[]).map((c,i)=>'<p>'+(i+1)+'번 · '+esc(c)+'</p>').join('')+
    (n.kind==='mockQuestion'?'<p>정답 '+esc(n.answer)+'번 · '+esc(n.solution||'근거 미입력')+'</p>'+(n.optionReasons||[]).map((r,i)=>'<p>'+(i+1)+'번 근거 · '+esc(r)+'</p>').join(''):'')+
    (n.law?'<p>시험 당시 · '+esc(n.law.atExam||'미입력')+'</p><p>현행 기준 · '+esc(n.law.current||'미확인')+'</p><small>'+esc(n.law.status)+' · 마지막 검증 '+esc(n.law.checkedAt||'미기록')+'</small>':'')+
    (n.asOf?'<small>기준일 '+esc(n.asOf)+'</small>':'')+(n.sources||[]).map(t=>'<small class="source-line">'+esc(t)+'</small>').join('')+'</article>';
}

export function openNoteEditor(old,create,refresh){
    const generated=!create&&old?.kind==='mockQuestion';
    const panel=modal('<h2>'+(create?'개념카드 쓰기':'저장 자료 수정')+'</h2><label>제목<input id="note-title" maxlength="250" value="'+esc(old?.title||'')+'"></label>'+
      '<label>'+(generated?'문제 본문':'내용')+'<textarea id="note-body" maxlength="30000">'+esc(old?.body||'')+'</textarea></label>'+
      (generated?'<label>문항 유형<select id="note-variant"><option>신규</option><option '+(old.variant==='기출 변형'?'selected':'')+'>기출 변형</option></select></label>'+
      (old.choices||[]).map((c,i)=>'<label>선지 '+(i+1)+'<textarea data-generated-choice maxlength="6000">'+esc(c)+'</textarea></label><label>선지 '+(i+1)+' 판단 근거<textarea data-generated-reason maxlength="5000">'+esc(old.optionReasons?.[i]||'')+'</textarea></label>').join('')+
      '<label>정답 번호<input type="number" min="1" max="'+old.choices.length+'" id="note-answer" value="'+esc(old.answer)+'"></label><label>정답 근거<textarea id="note-solution" maxlength="16000">'+esc(old.solution||'')+'</textarea></label>':'')+
      (!create&&old?.kind==='explanation'&&old.subjects?.includes('행정법')?'<details><summary>법령·판례 기준</summary><label>시험 당시 근거<textarea id="law-exam">'+esc(old.law?.atExam)+'</textarea></label><label>현행 근거<textarea id="law-current">'+esc(old.law?.current)+'</textarea></label><label>검증 상태<select id="law-status">'+['확인 전','재검토 필요','검토 완료'].map(v=>'<option '+(v===old.law?.status?'selected':'')+'>'+v+'</option>').join('')+'</select></label><label>마지막 검증일<input type="date" id="law-checked" value="'+esc(old.law?.checkedAt)+'"></label></details>':'')+
      '<label>출처 (한 줄에 하나)<textarea id="note-sources">'+esc((old?.sources||[]).join('\n'))+'</textarea></label>'+
      '<label>기준일<input type="date" id="note-date" '+(old?.personalExplanation&&!create?'readonly ':'')+'value="'+esc(old?.asOf||'')+'"></label><label class="tick"><input id="note-verified" type="checkbox" '+(old?.verified?'checked':'')+'>내용과 근거를 검토했습니다</label><button id="note-save" class="primary">저장</button>',{protectEdits:true});
    $('#note-save',panel).onclick=guard(async()=>{
      const title=$('#note-title',panel).value.trim(),body=$('#note-body',panel).value.trim(),asOf=old?.personalExplanation&&!create?old.asOf:$('#note-date',panel).value;
      const sources=$('#note-sources',panel).value.split(/\r?\n/).map(t=>t.trim()).filter(Boolean);
      if(!title||!body||sources.length>40||sources.some(t=>t.length>1200))throw Error('제목·내용과 출처를 확인하세요.');
      const verified=$('#note-verified',panel).checked,at=new Date().toISOString();
      const content=generated?{variant:$('#note-variant',panel).value,answer:$('#note-answer',panel).value,solution:$('#note-solution',panel).value.trim(),
        choices:[...panel.querySelectorAll('[data-generated-choice]')].map(e=>e.value.trim()),optionReasons:[...panel.querySelectorAll('[data-generated-reason]')].map(e=>e.value.trim())}:{};
      if($('#law-status',panel))content.law=lawContext({atExam:$('#law-exam',panel).value.trim(),current:$('#law-current',panel).value.trim(),status:$('#law-status',panel).value,checkedAt:$('#law-checked',panel).value});
      if(generated&&verified){const error=reviewGenerated({...old,...content,body,asOf,sources});if(error)throw Error(error)}
      if(generated&&content.optionReasons.every(r=>!r))content.optionReasons=[];
      if(generated&&content.optionReasons.some(r=>!r))throw Error('선지별 판단 근거를 모두 입력하거나 모두 비워 두세요.');
      await change(v=>{
        const list=v.studyNotes??=[],target=!create&&list.find(n=>n.id===old.id);
        if(!create&&(!target||target.updated!==old.updated))throw Error('다른 창에서 자료가 변경되었습니다.');
        if(target)Object.assign(target,{...content,title,body,asOf,sources,verified,updated:at,editedByUser:true,parents:[...(target.parents||[]),target.revision],revision:crypto.randomUUID()});
        else list.push({id:crypto.randomUUID(),revision:crypto.randomUUID(),parents:[],kind:'conceptCard',origin:old?.origin||'사용자',questionIds:old?.questionIds||[],officialIds:old?.officialIds||[],subjects:old?.subjects||[],
          created:at,updated:at,title,body,asOf,sources,verified});
      });markModalSaved();$('#modal').close();await refresh();
    });
}

export function mountNotes(app,s,refresh){
  const notes=[...(s.studyNotes||[])].sort((a,b)=>(b.updated||b.created).localeCompare(a.updated||a.created));
  app.innerHTML='<div class="toolbar"><h1>개념노트·해설</h1><button id="note-add">내 개념카드 쓰기</button></div>'+
    '<div class="bank-filters"><label>자료 종류<select id="note-kind"><option value="">전체</option>'+Object.entries(resultTypes).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+
    '</select></label><label>검색<input id="note-find" type="search" placeholder="개념·제목·본문"></label><label class="tick"><input type="checkbox" id="note-hidden">보관 해제된 자료</label><button id="note-print">현재 목록 A4 PDF</button></div><div id="note-list"></div>';
  let list=[];
  function draw(){
    const kind=$('#note-kind').value,find=$('#note-find').value.trim().toLocaleLowerCase(),hidden=$('#note-hidden').checked;
    list=notes.filter(n=>Boolean(n.hiddenAt)===hidden&&(!kind||n.kind===kind)&&(!find||[n.title,n.body,...(n.subjects||[])].join(' ').toLocaleLowerCase().includes(find)));
    $('#note-print').disabled=!list.length;$('#note-list').innerHTML=list.map((n,i)=>'<details class="box"><summary>'+esc(n.title)+' · '+esc(resultTypes[n.kind])+'</summary>'+noteHtml(n)+
      '<div class="row">'+(hidden?'':'<button data-note-edit="'+i+'">수정·검토</button>'+(n.kind!=='conceptCard'?'<button data-card="'+i+'">개념카드로 저장</button>':''))+
      '<button data-note-hide="'+i+'">'+(hidden?'다시 보관':'보관 해제')+'</button></div></details>').join('')||'<p class="empty">저장한 자료가 없습니다. 직접 카드를 쓰거나 문항 화면에서 ChatGPT 결과를 가져오세요.</p>';
  }
  const now=()=>new Date().toISOString();
  const edit=(old,create=false)=>openNoteEditor(old,create,refresh);
  $('#note-kind').onchange=draw;$('#note-find').oninput=draw;$('#note-hidden').onchange=draw;$('#note-add').onclick=()=>edit(null,true);
  $('#note-list').onclick=guard(async e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.hasAttribute('data-note-edit'))return edit(list[Number(b.dataset.noteEdit)]);
    if(b.hasAttribute('data-card'))return edit(list[Number(b.dataset.card)],true);
    const note=list[Number(b.dataset.noteHide)];if(!note)return;
    await change(v=>{const n=v.studyNotes.find(x=>x.id===note.id);if(n.updated!==note.updated)throw Error('다른 창에서 자료가 변경되었습니다.');
      n.parents=[...(n.parents||[]),n.revision];n.revision=crypto.randomUUID();n.updated=now();n.hiddenAt=n.hiddenAt?'':n.updated});await refresh();
  });
  $('#note-print').onclick=guard(async()=>{
    const entries=list.map(n=>n.kind==='explanation'?{heading:resultTypes[n.kind],original:n,lines:explanationBlocks(n)}:({heading:n.title,lines:[resultTypes[n.kind]+' · '+n.origin,n.body,...(n.choices||[]).map((c,i)=>(i+1)+'번 '+c),
      ...(n.kind==='mockQuestion'?['정답 '+n.answer+'번',n.solution||'정답 근거 미입력',...(n.optionReasons||[]).map((r,i)=>(i+1)+'번 근거 · '+r)]:[]),
      ...(n.options||[]).map(o=>o.number+'번 '+o.ox+' · '+o.reason),...(n.sources||[])]}));
    const {handout}=await import('./handout.js'),{download}=await import('./backup.js');
    const file=await handout('개념노트·해설',entries);download(file,file.name);
  });draw();
}
