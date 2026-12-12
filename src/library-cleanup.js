import {materialKind} from './materials.js';
import {compact} from './exam-identity.js';
import {libraryExamCategory,libraryPsatLabel,isCourtExam,paperDisplayTitle} from './library-labels.js';
import {updateCards} from './library-cards.js';
import {esc,guard,modal,notice} from './ui.js';

const categories=[
  ['해양경찰승진',/(?:해경|해양경찰)(?:청|공무원)?승진/u],
  ['해양경찰간부',/(?:해경|해양경찰)(?:청)?(?:간부|경위공채)/u],
  ['경찰간부',/경찰(?:청)?간부|경위(?:공개경쟁|공채)/u],
  ['경찰승진',/경찰(?:청|공무원)?승진/u],
  ['교육청',/교육청|교육행정직?/u],
  ['전직시험',/전직시험|직종개편전직/u],
  ['고시',/고등고시|입법고시|행정고시|외무고시|고시문제|^고시$|5급공채/u],
  ['기타 유효 시험지',/기타유효시험지/u]
];
export function cleanupGroups(s,index){
  const groups=new Map();
  for(const d of [...s.documents,...index.virtual]){
    if(d.deleted||d.libraryHidden||materialKind(d)!=='문제지')continue;
    const p=index.paperFor(d);
    const fields=x=>x?[x.exam,x.sourceExam,x.title,x.filename,x.originalFilename,x.section,x.subject,x.subjectName,x.track]:[];
    const names=compact([...fields(d),...fields(p)].join(' '));
    if(isCourtExam(d,p)||libraryPsatLabel(d,p)||/PSAT|피셋|언어논리|공직적격성/.test(names))continue;
    const exam=compact(d.exam||p?.exam);
    const label=categories.find(([,pattern])=>pattern.test(exam)||!d.classificationLocked&&pattern.test(names))?.[0];
    const category=libraryExamCategory(d,p);
    if(!label&&category!=='기타 시험')continue;
    const key=label||'기타 시험 · 직접 선택';
    if(!groups.has(key))groups.set(key,{key,checked:!!label,rows:[]});
    groups.get(key).rows.push({d,title:paperDisplayTitle(d,p)||d.title});
  }
  return [...groups.values()].sort((a,b)=>Number(b.checked)-Number(a.checked)||a.key.localeCompare(b.key,'ko'));
}

export function previewCleanup(s,index,confirmTrash,refresh){
  const groups=cleanupGroups(s,index);
  if(!groups.length)return notice('정리할 시험지가 없습니다.');
  const panel=modal('<h2>시험지 일괄 정리</h2><p class="sub">모든 연도의 시험지를 확인합니다. PSAT·언어논리와 숨긴 시험지는 제외했습니다. 기타 시험은 직접 선택해 주세요.</p>'+
    '<div class="cleanup-list">'+groups.map(({key,rows,checked},i)=>
      '<div class="cleanup-group"><input type="checkbox" data-group="'+i+'" aria-label="'+esc(key)+' 전체 선택" '+(checked?'checked':'')+'>'+
      '<details><summary>'+esc(key)+' <span class="sub">'+rows.length+'개</span></summary>'+
      rows.map(({title,d},j)=>'<label><input type="checkbox" data-pick="'+j+'" '+(checked?'checked':'')+'><span>'+esc(title)+(d.form?' · '+esc(d.form)+'책형':'')+'</span></label>').join('')+
      '</details></div>').join('')+'</div>'+
    '<div class="cleanup-actions row"><strong role="status"></strong><button data-cancel>취소</button><button class="danger" data-move>휴지통으로 이동</button></div>');
  const move=panel.querySelector('[data-move]'),status=panel.querySelector('[role=status]');
  const selected=new Set();
  function render(){
    status.textContent=selected.size+'개 선택';move.disabled=!selected.size;
  }
  panel.querySelectorAll('.cleanup-group').forEach((el,i)=>{
    const group=el.querySelector('[data-group]'),picks=[...el.querySelectorAll('[data-pick]')];
    function sync(all){
      let count=0;
      for(const [j,pick] of picks.entries()){
        if(all)pick.checked=group.checked;
        const d=groups[i].rows[j].d;
        if(pick.checked){selected.add(d);count++}else selected.delete(d);
      }
      group.indeterminate=count>0&&count<picks.length;
      group.checked=count===picks.length;render();
    }
    el.onchange=e=>sync(e.target===group);sync(false);
  });
  panel.querySelector('[data-cancel]').onclick=()=>panel.closest('dialog').close();
  move.onclick=guard(async()=>{
    const docs=[...selected];
    if(!docs.length||!confirmTrash(docs,s))return;
    move.disabled=true;panel.setAttribute('aria-busy','true');
    try{
      const {change}=await import('./db.js');
      await change(v=>updateCards(v,docs,'deleted',true));
      panel.closest('dialog').close();await refresh();notice(docs.length+'개를 휴지통으로 옮겼습니다. 휴지통에서 복원할 수 있습니다.');
    }finally{panel.removeAttribute('aria-busy');render()}
  });
}
