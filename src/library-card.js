import {esc,modal,guard,notice} from './ui.js';
import {materialKind,answerLabel} from './materials.js';
import {bookletLabel} from './exam-identity.js';
import {paperDisplayTitle} from './library-labels.js';
import {publicSolution} from './public-solutions.js';
import {readableNoteNumbers} from './study-resources.js';

function openButton(d,label,title){
  return '<button data-open-material="'+esc(d.id)+'"'+(title?' title="'+esc(title)+'"':'')+'>'+esc(label)+'</button>';
}
export function linkedCardGroup(d,resources,index){
  const primary=index.groupFor(d.id);
  if(primary?.paper?.id!==d.id)return primary;
  const copies=resources.originalsFor(d);
  if(copies.length<2)return primary;
  const result={...primary,status:{...primary.status}};
  for(const [field,manual] of [['answers','answerIds'],['solutions','solutionIds']]){
    if(d.autoLink===false||d[manual]!==undefined||field==='answers'&&d.answerId)continue;
    const files=new Map(primary[field].map(file=>[file.id,file]));
    for(const copy of copies){
      if(copy.id===d.id)continue;
      const linked=index.groupFor(copy.id);
      if(!linked?.status?.[field]?.needsReview)for(const file of linked?.[field]||[])files.set(file.id,file);
    }
    if(files.size>primary[field].length){
      result[field]=[...files.values()];
      result.status[field]={state:'원본 연결',reason:'대조한 동일 시험지의 연결 자료',needsReview:false,candidates:[]};
    }
  }
  return result;
}
function pendingLink(hold,status){
  return hold||['판정 보류','후보 검토'].includes(status?.state);
}
export function answerStatus(paper,summary,originals,manual,hold,status,hasNoteAnswers){
  const haveRows=summary&&(summary.present??(summary.final||summary.site||summary.preliminary));
  if(paper&&!summary)return '정답 확인 중';
  if(paper&&haveRows){
    if(summary.final===paper.count)return '공식 정답 '+summary.final+'/'+paper.count;
    if(!summary.final&&summary.preliminary===haveRows)return '가답안';
    if(summary.review)return '정답 검토 '+summary.review+'문항';
    return haveRows<paper.count?'정답 일부':'정답 등록';
  }
  if(paper?.answerHash||paper?.officialEvidenceHash)return paper.answerHash?'정답 PDF':'정답 공고';
  if(status?.needsReview&&originals?.length)return '정답 연결 확인';
  if(originals?.length)return '정답 PDF';
  if(manual)return '정답 등록';
  if(summary?.unreadable)return '정답 확인';
  if(summary?.review)return '정답 검토';
  if(hasNoteAnswers)return '해설 제시 답';
  if(pendingLink(hold,status))return '정답 연결 확인';
  return '정답 미등록';
}
export function paperCard(d,group,inTrash,resources,counts,title,{grade='',category='',completed=0}={}){
  const id=esc(d.id),kind=materialKind(d),paper=resources?.paperFor(d);
  const original=kind==='문제지',form=bookletLabel(d.form||paper?.form);
  const total=paper?.count||d.count;
  const confirmed=Boolean(total&&(paper||d.countKnown||d.countLocked));
  const details=[form,d.round&&(/^\d+$/.test(d.round)?'제'+d.round+'회':d.round),d.schedule,
    d.date,d.cohort&&!title.includes(d.cohort+'기')&&d.cohort+'기',
    original&&confirmed?total+'문항':'',
    !original&&kind,kind==='정답지'&&answerLabel(d)].filter(value=>value&&!title.includes(value));
  let actions='',status='';
  if(inTrash)actions='<button data-restore-one="'+id+'">복원</button><button class="danger" data-purge-one="'+id+'">영구 삭제</button>';
  else if(original){
    const notes=readableNoteNumbers(resources?.notesFor(d),total).size;
    const held=resources?.holds?.get(d.id);
    const summary=paper&&counts?.get(paper.contentHash);
    const answers=answerStatus(paper,summary,group?.answers,resources?.hasManualAnswers(d),held,group?.status?.answers,resources?.hasNoteAnswers?.(d));
    let explanations='해설 미등록';
    if(notes)explanations='해설 '+notes+(confirmed?'/'+total:'문항');
    else if(group?.status?.solutions?.needsReview)explanations='해설 연결 확인';
    else if(group?.solutions?.length)explanations='해설 PDF';
    else if(pendingLink(held,group?.status?.solutions))explanations='해설 연결 확인';
    status='<small class="library-resources"><span'+(paper&&!summary?' data-bank-key':'')+'>'+esc(answers)+'</span> · <span>'+explanations+'</span></small>';
    actions=openButton(d,d.bankOnly&&!paper?.pdfHash?'문항 원문':'문제지')+'<button data-resource="answers">정답·해설</button>';
  }else actions=openButton(d,'원본 열람');
  if(!inTrash)actions+='<button data-card-more aria-haspopup="dialog">더보기</button>';
  const exam=(d.exam||'').replace(/\s*[1-9]\s*급\s*/gu,' ').trim();
  const badges=[d.agency&&d.agency!==exam?'<span class="card-agency">'+esc(d.agency)+'</span>':'',exam?'<span class="card-exam">'+esc(exam)+'</span>':'',grade?'<span class="card-grade">'+esc(grade)+'</span>':''].filter(Boolean);
  const stars=completed?'<span class="library-rounds" aria-label="전체 채점 '+completed+'회" title="전체 채점 '+completed+'회">'+('★'.repeat(Math.min(completed,3)))+'</span>':'';
  const cleanTitle=title.replace(/\.pdf$/iu,'').replace(/_+/gu,' ').trim();
  return '<article class="item material-card" data-card="'+id+'" data-category="'+esc(category)+'">'+
    (badges.length?'<div class="library-badges">'+badges.join('')+'</div>':'')+
    '<div class="toolbar"><button class="material-title" data-doc="'+id+'"><span><strong>'+esc(cleanTitle)+'</strong>'+stars+'</span>'+
    (details.length?'<small>'+esc([...new Set(details)].join(' · '))+'</small>':'')+'</button></div>'+status+
    (actions?'<div class="row material-actions">'+actions+'</div>':'')+'</article>';
}

export function cardDetails(d,group,resources,{open,edit,save,read,review,booklet,chooseBooklet,openBooklet}){
  const paper=resources.paperFor(d),local=group?.paper||d;
  const files=[...(group?.answers||[]),...(group?.solutions||[])];
  const copies=resources.originalsFor(d);
  const ref=publicSolution(paper||d),source=paper?.sourceUrl||d.sourceUrl;
  const sourceLink=/^https?:\/\//i.test(source||'')?'<a href="'+esc(source)+'" target="_blank" rel="noopener noreferrer">시험지 출처 ↗</a>':'';
  const panel=modal('<small class="section-meta">자료 정보</small><h2>'+esc(paperDisplayTitle(d))+'</h2>'+
    '<p class="sub">'+esc([d.originalFilename||d.filename||d.title,bookletLabel(d.form),d.lawReview].filter(Boolean).join(' · '))+'</p>'+
    '<div class="row">'+(d.hash||paper?.pdfHash?'<button data-save-paper>원본 PDF 저장</button>':'')+
    (!d.bankOnly?'<button data-edit="'+esc(d.id)+'">자료 관리</button>':'')+
    (materialKind(d)==='문제지'?'<button data-read>문항별 읽기</button>':'')+'</div>'+
    (files.length?'<h3>연결된 원본</h3>'+files.map(f=>openButton(f,materialKind(f)+' · '+f.title)).join(''):'')+
    (copies.length>1?'<h3>같은 시험의 원본</h3>'+copies.map(f=>openButton(f,f.filename||f.title)).join(''):'')+
    (booklet?'<h3>검증된 다른 책형</h3><div class="row">'+booklet.options.map(o=>'<button data-open-booklet="'+esc(o.id)+'">'+esc(bookletLabel(o.form))+' 열기</button>').join('')+
      '</div><label>자료실 대표 책형<select data-primary-booklet>'+booklet.options.map(o=>'<option value="'+esc(o.paperId)+'"'+(o.id===booklet.representative.id?' selected':'')+'>'+esc(bookletLabel(o.form))+'</option>').join('')+'</select></label><button data-choose-booklet>대표 책형 저장</button>':'')+
    (paper?.answerHash?'<button data-key-original>공식 정답 원본 PDF 저장</button>':'')+
    (sourceLink?'<p>'+sourceLink+'</p>':'')+
    (ref?'<p><a class="publisher-link" href="'+esc(ref[5])+'" target="_blank" rel="noopener noreferrer">'+esc(ref[4])+' 공개 해설 출처 ↗</a></p>':'')+
    (group?.paper?'<p class="sub">'+esc(['정답 '+group.status.answers.state,'해설 '+group.status.solutions.state].join(' · '))+'</p><button data-link-review>연결 정보 확인</button>':''));
  panel.onclick=guard(async e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.openBooklet){panel.closest('dialog').close();return openBooklet(b.dataset.openBooklet)}
    if(b.hasAttribute('data-choose-booklet')){
      b.disabled=true;try{await chooseBooklet(panel.querySelector('[data-primary-booklet]').value);panel.closest('dialog').close();notice('대표 책형을 저장했습니다.')}finally{b.disabled=false}return;
    }
    if(b.hasAttribute('data-save-paper'))return save(d.hash||paper.pdfHash,d.filename||d.title+'.pdf');
    if(b.hasAttribute('data-key-original'))return save(paper.answerHash,paper.title+' 정답.pdf');
    if(b.hasAttribute('data-read'))return read();
    if(b.hasAttribute('data-link-review'))return review();
    if(b.dataset.edit)return edit();
    if(b.dataset.openMaterial){document.querySelector('#modal').close();return open(b.dataset.openMaterial,local.id)}
  });
}
