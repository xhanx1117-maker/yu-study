import {guideLinks,bindGuides} from './guide-ui.js';
import {bindReadingTools} from './option-guide-ui.js';
import {topicResolver} from './guide-catalog.js';
import {practiceQuestion} from './practice-paper.js';
import {policySubject,saveSourceReview} from './source-review.js';
import {localAnswers,readingAnswer} from './reading-answers.js';
import {readingRegions} from './admin-form.js';
import {identifyCrop} from './choice-scan.js';
import {readingParts} from './official-shared-prompts.js';
import {readingHtml,explanationState} from './question-reading.js';
import {cropProblem,regionRecord,usableRegion} from './region-records.js';
import {sourceHtml} from './question-markup.js';
import {readingBookletRows} from './reading-booklet.js';
import {bankQuestions} from './official-bank.js';
import {materialIndex,materialKind,coversSubject,lawFlags} from './materials.js';
import {change,get} from './db.js';
import {openPdf,paint} from './pdf.js';
import {assignTheme,setStatus,statuses,removeEvents,trashEntries,changeTrash} from './notebook-model.js';
import {bookThemeAttr,$,esc,modal,on,notice,guard,mayLeaveModal} from './ui.js';
import {compareRegions} from './region-ui.js';

export function selectOptions(entries, selected='', placeholder='전체'){
  return '<option value="">'+esc(placeholder)+'</option>'+entries.map(([key,label])=>
    '<option value="'+esc(key)+'" '+(key===selected?'selected':'')+'>'+esc(label)+'</option>').join('');
}
export const themeName=t=>[t.number,t.title].filter(x=>x!==undefined&&x!=='').join(' ')+(t.guide?' · 풀이법 '+t.page+'쪽':'');
const close=()=>$('#modal').close();

export function confirmRemoval(events, refresh){
  const affected=new Set(events.map(e=>e.q)).size;
  modal('<h2>오답 기록 제거</h2><p>문항 <b>'+affected+'개</b>의 오답 이력 <b>'+events.length+'회</b>를 휴지통으로 옮깁니다. 원본 PDF와 문항 영역은 보관됩니다.</p><div class="row"><button id="confirm-remove" class="danger">휴지통으로 이동</button><button id="cancel-remove">취소</button></div>',{critical:true});
  on('cancel-remove',close);
  on('confirm-remove',async()=>{
    await change(s=>{removeEvents(s,events)});
    close();await refresh();notice('오답 휴지통에서 복구할 수 있습니다.');
  });
}

export function openTrash(archive,refresh){
  const docs=new Map(archive.documents.map(d=>[d.id,d.title])),questions=new Map(archive.questions.map(q=>[q.id,q]));
  const entries=trashEntries(archive),groups=new Map(),selected=new Set();
  for(const row of entries){
    const id=row.event.q;
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(row);
  }
  async function apply(items,operation){
    await change(s=>{changeTrash(s,items.map(x=>x.key),operation)});
    close();await refresh();notice(operation==='purge'?'선택한 오답 이력을 영구 삭제했습니다.':'오답 기록을 복원했습니다.');
  }
  function purge(items){
    const n=new Set(items.map(x=>x.event.q)).size;
    modal('<h2>오답 이력 영구 삭제</h2><p>문항 <b>'+n+'개</b>의 오답 이력 <b>'+items.length+'회</b>를 영구 삭제합니다. 앱에서 다시 복원할 수 없습니다.</p><p class="sub">원본 시험지와 문항 영역은 보관됩니다.</p><div class="row"><button id="cancel-purge" autofocus>취소</button><button id="confirm-purge" class="danger">영구 삭제</button></div>',{critical:true});
    on('cancel-purge',draw);on('confirm-purge',()=>apply(items,'purge'));
  }
  function draw(){
    const section=modal('<div class="toolbar"><h2>오답 휴지통</h2><button id="empty-trash" class="danger" '+(entries.length?'':'disabled')+'>휴지통 비우기</button></div>'+
      (entries.length?'<div class="row"><button id="restore-everything">전체 복원</button><button id="restore-selected">선택 복원</button><button id="purge-selected" class="danger">선택 영구 삭제</button></div>'+
        [...groups].map(([id,items])=>{
          const q=questions.get(id),title=(docs.get(q?.doc)||'시험지')+' · '+(q?.number??items[0].event.number)+'번';
          return '<article class="item"><label class="tick"><input type="checkbox" data-trash-pick="'+esc(id)+'" '+(selected.has(id)?'checked':'')+'> <strong>'+esc(title)+'</strong></label>'+
            '<p class="sub">오답 이력 '+items.length+'회</p><div class="row"><button data-restore="'+esc(id)+'">복원</button><button class="danger" data-purge="'+esc(id)+'">영구 삭제</button></div></article>';
        }).join(''):'<p>휴지통이 비었습니다.</p>'));
    if(!entries.length)return;
    function update(){for(const id of ['restore-selected','purge-selected'])$('#'+id,section).disabled=!selected.size}
    function picked(){return entries.filter(row=>selected.has(row.event.q))}
    section.onchange=e=>{
      const input=e.target.closest('[data-trash-pick]');if(!input)return;
      if(input.checked)selected.add(input.dataset.trashPick);else selected.delete(input.dataset.trashPick);update();
    };
    section.onclick=guard(e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.dataset.restore)return apply(groups.get(b.dataset.restore),'restore');
      if(b.dataset.purge)return purge(groups.get(b.dataset.purge));
      if(b.id==='empty-trash')return purge(entries);
      if(b.id==='restore-everything')return apply(entries,'restore');
      if(b.id==='restore-selected')return apply(picked(),'restore');
      if(b.id==='purge-selected')return purge(picked());
    });
    update();
  }
  draw();
}
// Prefer one complete set for this question. Imported originals may include a
// separate passage or diagram outside the locally detected rectangle.
function covers(a,b){
  return a.page===b.page&&a.x<=b.x+.005&&a.y<=b.y+.005&&
    a.x+a.w>=b.x+b.w-.005&&a.y+a.h>=b.y+b.h-.005;
}
async function detailProblem(box,{doc,question:q},notes=[],parts,paper,official){
  const record=regionRecord(doc,q),number=q.number;
  const original=notes.find(n=>n.personalExplanation&&n.sourceFileHash&&n.originalRegions?.length&&n.originalRegions.every(usableRegion));
  const hash=original?.sourceFileHash||paper?.pdfHash;
  const regions=original?.originalRegions||official?.reviewedRegions||official?.originalRegions;
  const valid=rs=>rs?.length&&rs.every(r=>usableRegion(r)&&(r.number==null||r.number===number));
  const sets=[];
  const printed=/^\s*문\s*제?\s*(\d{1,3})\s*[.)．]/u.exec(record.text||'');
  if((!q.doc||q.doc===doc.id)&&(!printed||Number(printed[1])===number)&&
    (record.number==null||record.number===number)&&valid(record.regions)&&!cropProblem(doc,number,record)){
    // A smaller, clipped crop must not replace an available full original.
    const clipped=hash===doc.hash&&valid(regions)&&regions.some(r=>!record.regions.some(c=>covers(c,r)));
    if(!clipped)sets.push([doc.hash,record.regions]);
  }
  if(hash&&valid(regions)){
    const shared=hash===doc.hash?(record.regions||[]).filter(c=>c.shared&&usableRegion(c)&&!regions.some(r=>covers(r,c)||covers(c,r))):[];
    sets.push([hash,[...shared,...regions]]);
  }
  for(const [file,selection] of sets){
    if(!box.isConnected)return;
    try{
      await renderRegions(box,{doc:{hash:file},question:{number,regions:selection}},1100,true);
      return;
    }catch{
      // Discard a partial render before trying the original PDF or transcription.
      box.replaceChildren();
    }
  }
  if(!box.isConnected)return;
  const choices=original?.originalChoices||[];
  if(parts?.some(Boolean)){
    parts=readingParts(doc,number,parts,paper?.pdfHash);
    const options=Array.from({length:Math.max(parts.length-3,choices.length)},(_,i)=>parts[i+3]||choices[i]);
    box.innerHTML='<article class="question-read">'+parts.slice(0,3).filter(Boolean).map(t=>'<div class="source-block">'+sourceHtml(t)+'</div>').join('')+
      '<ol>'+options.map((t,i)=>t?'<li value="'+(i+1)+'">'+sourceHtml(t)+'</li>':'').join('')+'</ol></article>';
  }else if(q.text&&(!printed||Number(printed[1])===number))box.innerHTML='<p class="question-text">'+esc(q.text)+'</p>';
  else box.textContent='원본 시험지에서 '+number+'번 문항을 확인하세요.';
}

export async function renderRegions(container, row, width=1100, checkInk=false, borrowed){
  if(!row.question.regions.length){container.textContent='영역 미지정 · 원본에서 문항 영역을 지정하세요.';return}
  const pdf=borrowed?.pdf||await openPdf(await get('files',row.doc.hash));
  try{
    const regions=readingRegions(row.doc,row.question.number,row.question.regions);
    const target=checkInk?document.createDocumentFragment():container;
    for(const region of [...regions.filter(r=>r.shared),...regions.filter(r=>!r.shared)]){
      if(!container.isConnected)return;
      const canvas=document.createElement('canvas');
      if(borrowed)await borrowed.draw(canvas,region,width);
      else await paint(pdf,region.page,canvas,width,region);
      if(!container.isConnected){canvas.width=canvas.height=1;return}
      if(checkInk){
        const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
        let ink=0;
        for(let i=0;i<pixels.length&&ink<10;i+=4)if(pixels[i+3]&&Math.min(pixels[i],pixels[i+1],pixels[i+2])<220)ink++;
        if(ink<10)throw Error('빈 문항 영역');
        if(container.hasAttribute('data-paper-crop'))identifyCrop(canvas,row,region);
      }
      canvas.setAttribute('aria-label',row.question.number+'번 추출 영역');
      target.append(canvas);
    }
    if(checkInk&&container.isConnected)container.replaceChildren(target);
  }finally{if(!borrowed)await pdf.destroy()}
}

export function openDetail(archive,index,row,{refresh,openOriginal,neighbors=[]}){
  const {question:q,doc}=row, catalog=index.catalog.filter(t=>t.subject===doc.subject);
  const themeOpts=catalog.map(t=>[t.id,t.path+' · '+themeName(t)]);
  const sessions=archive.sessions.filter(s=>s.doc===doc.id);
  const attempts=new Map(sessions.map((s,i)=>[s.id,i+1]));
  const material=archive.documents.filter(d=>!d.deleted&&coversSubject(d,doc.subject)&&['정답지','해설지'].includes(materialKind(d)));
  const group=materialIndex(archive.documents).groupFor(doc.id),specific=archive.documents.find(d=>!d.deleted&&d.id===q.solution?.doc);
  const target=(kind,collection)=>specific&&materialKind(specific)===kind?specific:group?.[collection]?.[0];
  const answer=target('정답지','answers'),solution=target('해설지','solutions');
  const section=modal('<h2>'+esc(doc.title)+' · '+q.number+'번</h2><div id="detail-crops" class="crops"></div><div id="detail-reading" aria-live="polite"></div><div class="row detail-navigation"><button id="prior-detail">이전 문항</button><button id="next-detail">다음 문항</button></div>'+
    '<div class="row detail-actions"><button id="goto-original">원본 시험지 열기</button><button id="goto-answer" '+(answer?'':'disabled')+'>정답 보기</button><button id="goto-solution" '+(solution?'':'disabled')+'>해설 보기</button><button id="master" '+(q.status==='숙지 완료'?'disabled':'')+'>'+(q.status==='숙지 완료'?'숙지 완료됨':'숙지 완료')+'</button></div>'+
    '<details class="detail-tools"><summary>문항 관리 · 테마와 이력</summary><button id="reanalyze">영역 재분석</button><button id="detail-exchange">문항 해설 관리</button><label>주 테마<select id="qt"'+bookThemeAttr(doc.subject)+'>'+selectOptions(themeOpts,q.theme,'미분류')+'</select></label>'+
    '<details><summary>보조 테마</summary><div class="check-list">'+catalog.map(t=>'<label'+bookThemeAttr(t.subject)+'><input type="checkbox" data-secondary="'+esc(t.id)+'" '+(q.secondary.includes(t.id)?'checked':'')+'> '+esc(themeName(t))+'</label>').join('')+'</div></details>'+
    '<label>숙지 상태<select id="st">'+statuses.map(s=>'<option '+(s===q.status?'selected':'')+'>'+s+'</option>').join('')+'</select></label>'+
    (policySubject(doc.subject)?'<label>법령·제도 검토<select id="q-law"><option value="">표시 없음</option>'+lawFlags.map(flag=>'<option '+(q.lawReview===flag?'selected':'')+'>'+flag+'</option>').join('')+'</select></label>':'')+
    '<label>개인 메모<textarea id="memo">'+esc(q.memo)+'</textarea></label>'+
    '<details><summary>정답·해설 연결</summary><label>직접 확인한 정답<input id="manual-answer" maxlength="40" value="'+esc(q.solution?.answer||'')+'" placeholder="예: 3 또는 1, 3"></label><label>정답 또는 해설<textarea id="solution-text">'+esc(q.solution?.text)+'</textarea></label>'+
    '<label>연결할 자료<select id="solution-doc">'+selectOptions(material.map(d=>[d.id,d.title]),q.solution?.doc,'연결 없음')+'</select></label>'+
    '<label>부록에 넣을 자료의 페이지<input id="solution-page" type="number" min="1" value="'+esc(q.solution?.page||1)+'"></label></details>'+
    '<div class="row"><button id="qsave" class="primary">변경 저장</button><button id="unlink">테마 연결 모두 해제</button></div>'+
    '<details><summary>오답 이력 '+row.count+'회</summary>'+row.events.map(e=>'<p class="toolbar">'+(attempts.get(e.session)||'?')+'회차 · '+esc((e.date||'').slice(0,10))+'<button data-event="'+esc(e.id)+'">이 회차 제거</button></p>').join('')+'</details>'+
    '<button id="remove-all" class="danger">이 문항의 전체 오답 이력 제거</button></details>',{protectEdits:true,swipeClose:true});
  section.dataset.question=q.id;
  for(const [id,delta] of [['prior-detail',-1],['next-detail',1]]){
    const i=neighbors.indexOf(row),target=i>=0&&neighbors[i+delta],button=section.querySelector('#'+id);button.disabled=!target;
    if(target)button.onclick=()=>{if(mayLeaveModal())openDetail(archive,index,target,{refresh,openOriginal,neighbors})};
  }
  import('./resource-store.js').then(async({resourcesFor})=>{
    const lookup=await resourcesFor(archive);if(!section.isConnected)return;
    const paper=lookup.paperFor(doc),rows=paper?await bankQuestions(paper,{verifyReading:true,notes:archive.studyNotes}).catch(error=>{if(section.isConnected)notice(error.message);return []}):[];
    const official=rows.find(item=>item.number===q.number);
    const parts=readingBookletRows(rows).find(item=>item.number===q.number)?.parts;
    const localKey=official?.answer?null:(await localAnswers(doc,group).catch(()=>new Map())).get(q.number);
    if(!section.isConnected)return;
    const cropArea=section.querySelector('#detail-crops');
    const reading=section.querySelector('#detail-reading'),notes=[...(lookup.notesFor(doc).get(q.number)?.values()||[])];
    const key=readingAnswer(official,localKey,q.solution?.answer,practiceQuestion(doc,q.number));
    const topics=topicResolver(archive,lookup,catalog)(doc,q.number,q,paper?.id);
    reading.innerHTML=guideLinks(topics)+readingHtml(key,notes,explanationState(lookup,doc,group,solution),{original:false,parts,text:q.text||''});
    bindGuides(reading,archive,topics);
    bindReadingTools(reading,archive,{doc,number:q.number,notes,question:q,topics,paperHash:paper?.pdfHash,answer:key,parts,text:q.text||''});
    void detailProblem(cropArea,row,notes,parts,paper,official);
    const direct=(key,mode)=>{const b=section.querySelector(key);b.disabled=false;b.onclick=guard(async()=>{if(!mayLeaveModal())return;const {showResource}=await import('./resource-ui.js');return showResource(doc,mode,(id,anchor,n,page)=>openOriginal(id,page?undefined:n||q.number,anchor||doc.id,page),q.number)})};
    if(!answer&&lookup.paperFor(doc))direct('#goto-answer','answers');
    if(doc.practicePaper&&!doc.deleted){
      const b=section.querySelector('#goto-solution');
      b.disabled=false;b.dataset.practiceReading='';
      b.onclick=guard(async()=>{
        const {readSinglePaper}=await import('./mock-reading.js');
        readSinglePaper(archive,doc,b,section,q.number);
      });
    }else if((!solution||notes.some(n=>n.personalExplanation))&&notes.length)direct('#goto-solution','notes');
  }).catch(error=>{
    if(section.isConnected){notice(error.message);void detailProblem(section.querySelector('#detail-crops'),row)}
  });
  on('reanalyze',()=>{if(mayLeaveModal())return compareRegions([row],{refresh,openOriginal})});
  on('detail-exchange',async()=>{
    if(!mayLeaveModal())return;
    const {openExchange,notebookSources}=await import('./exchange-ui.js');
    await openExchange(await notebookSources(archive,[row]),'explanation','',{returnTo:async()=>{const {state}=await import('./db.js');return openDetail(await state(),index,row,{refresh,openOriginal,neighbors})}});
  });
  function visit(d,page){if(!d||!mayLeaveModal())return;close();return openOriginal(d.id,q.number,doc.id,page)}
  on('goto-original',()=>visit(doc));on('goto-answer',()=>visit(answer,answer?.id===specific?.id?q.solution?.page:null));on('goto-solution',()=>visit(solution,solution?.id===specific?.id?q.solution?.page:null));
  async function update(fn){await change(fn);close();await refresh()}
  on('master',()=>{if(mayLeaveModal())return update(s=>{setStatus(s,[q.id],'숙지 완료')})});
  on('unlink',()=>update(s=>{assignTheme(s,[q.id],null)}));
  on('qsave',async()=>{
    const theme=$('#qt').value, secondary=[...section.querySelectorAll('[data-secondary]:checked')].map(b=>b.dataset.secondary).filter(id=>id!==theme);
    const status=$('#st').value,memo=$('#memo').value, text=$('#solution-text').value.trim(), link=$('#solution-doc').value, page=Number($('#solution-page').value);
    if(link && (!Number.isInteger(page)||page<1))throw Error('연결할 자료의 페이지를 확인하세요.');
    if(link){
      const linkedDoc=index.docs.get(link),pdf=await openPdf(await get('files',linkedDoc.hash));
      try{if(page>pdf.numPages)throw Error('연결한 PDF는 '+pdf.numPages+'쪽까지입니다.')}finally{await pdf.destroy()}
    }
    await update(s=>{
      const target=s.questions.find(item=>item.id===q.id);
      const current=s.documents.find(item=>item.id===target.doc);
      if(current.subject!==doc.subject)throw Error('원본 과목이 바뀌었습니다. 목록을 다시 여세요.');
      const allowed=new Set(catalog.map(t=>t.id));
      if(secondary.some(id=>!allowed.has(id)))throw Error('보조 테마 과목을 확인하세요.');
      assignTheme(s,[q.id],theme);target.secondary=secondary;target.memo=memo;if($('#q-law'))saveSourceReview(target,$('#q-law').value);
      const answer=$('#manual-answer').value.trim();
      if(text||link||answer)target.solution={...target.solution,text,answer,doc:link||null,page:link?page:null};else delete target.solution;
      setStatus(s,[q.id],status);
    });
  });
  on('remove-all',()=>confirmRemoval(row.events,refresh));
  section.querySelectorAll('[data-event]').forEach(b=>b.onclick=()=>confirmRemoval(row.events.filter(e=>e.id===b.dataset.event),refresh));
}
