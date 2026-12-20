import {esc,modal,guard,notice} from './ui.js';
import {materialKind,answerLabel} from './materials.js';
import {booklet,bookletLabel} from './exam-identity.js';
import {paperDisplayTitle,libraryExamCategory,libraryPsatLabel} from './library-labels.js';
import {brandedAgencyMark} from './agency-marks.js';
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
const agencyMarks=[
  [/해양경찰|해경/,'M10 7v10 M4 11c0 4 3 6 6 6s6-2 6-6 M3 12l1-2 2 1 M14 11l2-1 1 2 M10 3a2 2 0 1 1 0 4 2 2 0 1 1 0-4'],
  [/경찰|경위/,'M10 2l6 3v5c0 4-3 6-6 8-3-2-6-4-6-8V5z M7 9l2 2 4-4'],
  [/소방/,'M10 2c1 5-4 5-3 9 2 0 3-2 4-4 3 3 5 5 4 8-1 3-7 4-10 1-3-4 0-8 2-10 0 2 0 3 1 3 1-2 2-4 2-7z'],
  [/군무원|국방부/,'M4 7l6-4 6 4 M4 11l6-4 6 4 M4 15l6-4 6 4'],
  [/국회|입법/,'M2 10h16 M4 9a6 6 0 0 1 12 0 M10 3V1 M4 12v4m4-4v4m4-4v4m4-4v4 M2 18h16'],
  [/법원/,'M10 2v15 M4 5h12 M4 6l-3 6h6z M16 6l-3 6h6z M6 18h8'],
  [/교육청|교육행정/,'M1 7l9-4 9 4-9 4z M5 10v4l5 3 5-3v-4 M18 8v5'],
  [/서울|지방/,'M2 17h16 M3 16V8h5v8 M8 16V3h6v13 M14 11h3v5'],
  [/국가직|인사혁신처/,'M2 7l8-5 8 5z M4 9v6m4-6v6m4-6v6m4-6v6 M2 17h16'],
  [/행정사|산업인력공단/,'M4 2h8l4 4v12H4z M12 2v5h4 M7 10h6 M7 13h6']
];
function agencyMark(d,exam){
  const label=d.agency||exam;
  if(!label||label==='미분류')return '';
  const mark=agencyMarks.find(([pattern])=>pattern.test(label))?.[1];
  const symbol=mark?'<svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="'+mark+'"/></svg>':esc(Array.from(label.trim())[0]);
  return '<span class="card-agency" role="img" title="'+esc(label)+'" aria-label="'+esc(label)+'">'+symbol+'</span>';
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
export function paperCardStatus(d,group,resources,counts,{detail=false}={}){
  const paper=resources?.paperFor(d),total=paper?.count||d.count;
  const confirmed=Boolean(total&&(paper||d.countKnown||d.countLocked));
  const notes=readableNoteNumbers(resources?.notesFor(d),total).size;
  const held=resources?.holds?.get(d.id),summary=paper&&counts?.get(paper.contentHash);
  let key=answerStatus(paper,summary,group?.answers,resources?.hasManualAnswers(d),held,group?.status?.answers,resources?.hasNoteAnswers?.(d));
  if(held||group?.status?.answers?.needsReview)key='정답 연결 확인';
  let explanations='해설 미등록';
  if(detail&&(group?.status?.solutions?.needsReview||held))explanations='해설 연결 확인';
  else if(notes)explanations='해설 '+notes+(confirmed?'/'+total:'문항');
  else if(group?.solutions?.length)explanations='해설 PDF · 문항해설 미등록';
  const manual=!paper&&resources?.manualCount?.(d);
  if(manual&&manual<total&&key==='정답 등록')key='정답 일부 '+manual+'/'+total;
  const keyComplete=!held&&confirmed&&(summary?.final===total||manual===total&&!group?.status?.answers?.needsReview);
  const notesComplete=confirmed&&notes===total;
  const bankPending=paper&&!summary;
  if(detail)return [key,explanations].join(' · ');
  // A broken explicit link is distinct from an unverified candidate PDF.
  const broken=field=>group?.status?.[field]?.needsReview&&group.status[field].reason?.startsWith('직접 지정');
  const lines=[
    broken('answers')?'정답 연결 오류':held?'책형 연결 검토':!keyComplete&&(key==='정답 연결 확인'?'정답 연결 검토':key),
    !notesComplete&&explanations,
    broken('solutions')?'해설 연결 오류':!notesComplete&&group?.status?.solutions?.state==='후보 검토'&&'해설 연결 검토'
  ].filter(Boolean);
  if(lines.length===2&&lines[0]==='정답 미등록'&&lines[1]==='해설 미등록')lines.splice(0,2,'정답·해설 미등록');
  return '<small class="library-resources" data-card-status'+(bankPending?' data-bank-key':'')+(lines.length?'':' hidden')+'>'+lines.map(t=>'<span>'+esc(t)+'</span>').join(' · ')+'</small>';
}
export function paperCard(d,group,inTrash,resources,counts,title,{grade='',category='',completed=0,progress=''}={}){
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
    status=paperCardStatus(d,group,resources,counts);
    actions=openButton(d,d.bankOnly&&!paper?.pdfHash?'문항 원문':'문제지')+'<button data-resource="answers">정답·해설</button>';
  }else actions=openButton(d,'원본 열람');
  if(!inTrash)actions+='<button data-card-more aria-haspopup="dialog">더보기</button>';
  const exam=(d.exam||'').replace(/\s*[1-9]\s*급\s*/gu,' ').trim();
  // The PSAT badge takes precedence over its administering agency, including older 7급 PDFs.
  const family=libraryExamCategory(d,paper);
  const symbol=libraryPsatLabel(d,paper)||/PSAT|피셋/i.test([exam,paper?.exam,d.title,d.filename].join(' '))?'PSAT':
    family==='국회'||category==='국회'?'국회':category||family;
  const mark=brandedAgencyMark(symbol)||agencyMark(d,exam);
  // Keep distinguishing labels, including any mismatch. Common titles already
  // carry the exam and grade together, so give the mark its own inline slot.
  const tags=[exam&&!title.includes(exam)?'<span class="card-exam">'+esc(exam)+'</span>':'',
    grade&&!title.includes(grade)?'<span class="card-grade">'+esc(grade)+'</span>':''].filter(Boolean);
  const emblem=mark?'<div class="library-badges library-mark">'+mark+'</div>':'';
  const favorite=d.favorite?'<span class="library-favorite" aria-label="즐겨찾기" title="즐겨찾기">♡</span>':'';
  const stars=completed?'<span class="library-rounds" aria-label="전체 채점 '+completed+'회" title="전체 채점 '+completed+'회">'+('★'.repeat(Math.min(completed,3)))+'</span>':'';
  const cleanTitle=title.replace(/\.pdf$/iu,'').replace(/_+/gu,' ').trim();
  const headline=esc(cleanTitle).replace(/^((?:19|20)\d{2})(?=년|\s)/u,'<span class="card-year">$1</span>');
  const showForm=original&&!inTrash&&booklet(form)&&!cleanTitle.includes(form);
  const meta=(showForm?'<span class="card-form">'+esc(form)+'</span>':'')+
    (progress&&original&&!inTrash?'<span class="card-progress">'+esc(progress)+'</span>':'');
  return '<article class="item material-card" data-card="'+id+'" data-category="'+esc(category)+'">'+
    (tags.length?'<div class="library-badges">'+tags.join('')+'</div>':'')+
    '<div class="toolbar">'+emblem+'<button class="material-title" data-doc="'+id+'"><span><strong>'+headline+'</strong>'+meta+favorite+stars+'</span>'+
    ((inTrash||!original)&&details.length?'<small>'+esc([...new Set(details)].join(' · '))+'</small>':'')+'</button></div>'+status+
    (actions?'<div class="row material-actions">'+actions+'</div>':'')+'</article>';
}

export function cardDetails(d,group,resources,{open,edit,save,read,review,booklet,chooseBooklet,openBooklet,counts,cardMenu}){
  const paper=resources.paperFor(d),local=group?.paper||d;
  const files=[...(group?.answers||[]),...(group?.solutions||[])];
  const copies=resources.originalsFor(d);
  const ref=publicSolution(paper||d),source=paper?.sourceUrl||d.sourceUrl;
  const sourceLink=/^https?:\/\//i.test(source||'')?'<a href="'+esc(source)+'" target="_blank" rel="noopener noreferrer">시험지 출처 ↗</a>':'';
  const panel=modal('<small class="section-meta">자료 정보</small><h2>'+esc(paperDisplayTitle(d))+'</h2>'+
    '<p class="sub">'+esc([d.originalFilename||d.filename||d.title,bookletLabel(d.form||paper?.form),materialKind(d)==='문제지'&&(paper?.count||d.count)+'문항',d.date,d.lawReview].filter(Boolean).join(' · '))+'</p>'+
    '<div class="row">'+(d.hash||paper?.pdfHash?'<button data-save-paper>원본 PDF 저장</button>':'')+
    (!d.bankOnly?'<button data-edit="'+esc(d.id)+'">자료 관리</button>':'')+
    (materialKind(d)==='문제지'?'<button data-read>문항별 읽기</button>':'')+'</div>'+
    (cardMenu?'<button data-card-menu>자료실 동작</button>':'')+
    (materialKind(d)==='문제지'?'<p class="sub">'+esc(paperCardStatus(d,group,resources,counts,{detail:true}))+'</p>':'')+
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
    if(b.hasAttribute('data-card-menu'))return cardMenu();
    if(b.hasAttribute('data-read'))return read();
    if(b.hasAttribute('data-link-review'))return review();
    if(b.dataset.edit)return edit();
    if(b.dataset.openMaterial){document.querySelector('#modal').close();return open(b.dataset.openMaterial,local.id)}
  });
}
