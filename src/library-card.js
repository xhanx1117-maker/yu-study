import {esc,modal,guard} from './ui.js';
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
export function answerButton(paper,summary,originals,manual,hold,status,hasNoteAnswers){
  const haveRows=summary&&(summary.present??(summary.final||summary.site||summary.preliminary));
  if(paper&&(haveRows||!summary)){
    const label=!summary||summary.final===paper.count?'정답':!summary.final&&summary.preliminary===haveRows?'가답안':
      haveRows<paper.count?'정답 일부':!summary.final&&summary.review?'정답 검토':'정답';
    return '<button data-bank-key data-resource="answers">'+label+'</button>';
  }
  if(paper&&(paper.answerHash||paper.officialEvidenceHash))return '<button data-resource="answers">'+(paper.answerHash?'정답 PDF':'정답 공고')+'</button>';
  if(status?.needsReview&&originals?.length)return '<button data-resource="answers">정답 연결 확인</button>';
  if(originals?.length>1)return '<button data-variants="answers">정답</button>';
  if(originals?.length)return openButton(originals[0],'정답','연결된 정답 PDF 열기');
  if(manual)return '<button data-resource="answers">정답</button>';
  if(summary?.unreadable)return '<button data-resource="answers">정답 확인</button>';
  if(summary?.review)return '<button data-resource="answers">정답 검토</button>';
  if(hasNoteAnswers)return '<button data-resource="answers">해설 제시 답</button>';
  if(pendingLink(hold,status))return '<button data-resource="answers">정답 연결 확인</button>';
  return '<button disabled>정답 미등록</button>';
}
export function paperCard(d,group,inTrash,resources,counts,title){
  const id=esc(d.id),kind=materialKind(d),paper=resources?.paperFor(d);
  const original=kind==='문제지',form=bookletLabel(d.form);
  const details=[form,d.round&&(/^\d+$/.test(d.round)?'제'+d.round+'회':d.round),d.schedule,
    d.date,d.agency,d.cohort&&!title.includes(d.cohort+'기')&&d.cohort+'기',
    original&&d.count&&(d.countKnown||d.countLocked||paper||d.scanned)?d.count+'문항':'',
    !original&&kind,kind==='정답지'&&answerLabel(d)].filter(value=>value&&!title.includes(value));
  let actions='';
  if(inTrash)actions='<button data-restore-one="'+id+'">복원</button><button class="danger" data-purge-one="'+id+'">영구 삭제</button>';
  else if(original){
    const total=paper?.count||d.count,confirmed=Boolean(paper||d.countKnown||d.countLocked);
    const solution=group?.solutions[0],notes=readableNoteNumbers(resources?.notesFor(d),total).size;
    const held=resources?.holds?.get(d.id);
    const answers=answerButton(paper,paper&&counts?.get(paper.contentHash),group?.answers,resources?.hasManualAnswers(d),held,group?.status?.answers,resources?.hasNoteAnswers?.(d));
    const explanations=notes?'<button data-resource="notes">해설 '+notes+(confirmed?'/'+total:'문항')+'</button>':
      group?.status?.solutions?.needsReview?'<button data-resource="notes">해설 연결 확인</button>':
      group?.solutions.length>1?'<button data-variants="solutions" title="연결된 해설 PDF 선택">해설 PDF</button>':solution?openButton(solution,'해설 PDF','연결된 해설 PDF 열기'):
      pendingLink(held,group?.status?.solutions)?'<button data-resource="notes">해설 연결 확인</button>':
      '<button disabled>해설 미등록</button>';
    actions=(d.bankOnly&&!paper.pdfHash?openButton(d,'문항 원문'):openButton(d,'문제지'))+answers+explanations;
  }else actions=openButton(d,'원본 열람');
  if(!inTrash)actions+='<button data-card-more aria-haspopup="dialog">더보기</button>';
  return '<article class="item material-card" data-card="'+id+'"><div class="toolbar"><button class="material-title" data-doc="'+id+'"><strong>'+esc(title)+'</strong>'+
    (details.length?'<small>'+esc([...new Set(details)].join(' · '))+'</small>':'')+'</button></div>'+
    (actions?'<div class="row material-actions">'+actions+'</div>':'')+'</article>';
}

export function cardDetails(d,group,resources,{open,edit,save,read,review}){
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
    (paper?.answerHash?'<button data-key-original>공식 정답 원본 PDF 저장</button>':'')+
    (sourceLink?'<p>'+sourceLink+'</p>':'')+
    (ref?'<p><a class="publisher-link" href="'+esc(ref[5])+'" target="_blank" rel="noopener noreferrer">'+esc(ref[4])+' 공개 해설 출처 ↗</a></p>':'')+
    (group?.paper?'<p class="sub">'+esc(['정답 '+group.status.answers.state,'해설 '+group.status.solutions.state].join(' · '))+'</p><button data-link-review>연결 정보 확인</button>':''));
  panel.onclick=guard(async e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.hasAttribute('data-save-paper'))return save(d.hash||paper.pdfHash,d.filename||d.title+'.pdf');
    if(b.hasAttribute('data-key-original'))return save(paper.answerHash,paper.title+' 정답.pdf');
    if(b.hasAttribute('data-read'))return read();
    if(b.hasAttribute('data-link-review'))return review();
    if(b.dataset.edit)return edit();
    if(b.dataset.openMaterial){document.querySelector('#modal').close();return open(b.dataset.openMaterial,local.id)}
  });
}
