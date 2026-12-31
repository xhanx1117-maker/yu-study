import {change} from './db.js';
import {guard} from './ui.js';
import {recommendationFilter,ruleEntry,setRule} from './question-scope.js';

export function showScopeButton(problem,row,archive){
  const line=problem.querySelector('.lesson-source'),entry=ruleEntry(row.doc,row.number);
  if(!line||!entry||!archive||!['국어','영어','행정법','행정학'].includes(row.doc.subject))return;
  const b=document.createElement('button');
  b.type='button';b.className='question-rule';
  let record=archive.questionPreferences?.find(r=>r.id===entry.id);
  const auto=()=>recommendationFilter({questions:row.question?[row.question]:[],bankTags:archive.bankTags})(row.doc,row.number,row);
  let reason=record?record.mode==='skip'?'직접 제외':'':auto();
  let off=!!reason;
  function draw(){
    b.textContent=off?'추천 포함':'추천 제외';
    const label='원문 '+row.number+'번을 자동 추천'+(off?'에 다시 포함':'에서 제외');
    b.title=(off&&reason?reason+' · ':'')+label;
    b.setAttribute('aria-label',label);
  }
  draw();
  b.onclick=guard(async e=>{
    e.stopPropagation();
    if(b.disabled||!b.isConnected)return;
    b.disabled=true;
    try{
      let saved;
      await change(s=>{saved=setRule(s,entry,off?'available':'skip',record?.revision)});
      // Synchronize the reader's in-memory copy only after IDB committed.
      archive.questionPreferences=[...(archive.questionPreferences||[]).filter(r=>r.id!==entry.id),saved];
      record=saved;off=saved.mode==='skip';reason=off?'직접 제외':'';draw();
    }finally{b.disabled=false}
  });
  line.append(b);
}
