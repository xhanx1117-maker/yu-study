import {$,esc,guard,notice} from './ui.js';
import {subjects,themes} from './model.js';
import {topicLevels} from './topic-model.js';
import {state,get} from './db.js';
import {selectMock} from './mock-model.js';
import {registerBankPaper,bankQuestions} from './official-bank.js';
import {openPrint} from './print-ui.js';
import {openPdf,detect} from './pdf.js';
import {regionRecord} from './region-records.js';
import {notebookIndex} from './notebook-model.js';

async function printable(questions,active,status){
  const paperMap=new Map(questions.map(r=>[r.p.id,r.p])),ids=new Map();
  for(const p of paperMap.values()){
    if(!active())return;ids.set(p.id,await registerBankPaper(p));
  }
  const s=await state(),index=notebookIndex(s),known=new Map(s.questions.map(q=>[q.id,q])),byDoc=new Map();
  for(const item of questions){
    const id=ids.get(item.p.id);if(!byDoc.has(id))byDoc.set(id,[]);byDoc.get(id).push(item.number);
  }
  for(const [id,numbers] of byDoc){
    if(!active())return;
    const doc=index.docs.get(id);
    if(doc.externalRegions){const cached=await get('meta','auto-regions:'+id+':'+doc.hash);doc.detected={...cached,...doc.detected}}
    if(numbers.every(n=>regionRecord(doc,known.get(id+'#'+n)||{number:n}).regions?.length))continue;
    status.textContent=doc.title+' · 원본에서 문항 위치 확인 중…';
    const pdf=await openPdf(await get('files',doc.hash));let auto;
    try{auto=await detect(pdf,doc.count)}finally{await pdf.destroy()}
    doc.detected={...auto,...doc.detected};
  }
  if(!active())return;
  const rows=questions.map(item=>{
    const doc=index.docs.get(ids.get(item.p.id)),id=doc.id+'#'+item.number;
    const q=known.get(id)||{id,doc:doc.id,number:item.number,regions:[],secondary:[],status:'미복습'};
    return index.byId.get(id)||{id,doc,question:q,linked:[],events:[],count:0,latest:''};
  });
  openPrint({...s,printSettings:{serial:true,...s.printSettings}},rows,{themeIds:[]},{title:[...new Set(questions.map(i=>i.p.subject))].join('·')+' 기출 재구성 모의고사'});
}

export function mountMock(app,s){
  const years=[...new Set((s.officialPapers||[]).map(p=>p.year))].sort().reverse(),max=years[0]||String(new Date().getFullYear());
  const opts=(selected)=>years.map(y=>'<option '+(y===selected?'selected':'')+'>'+y+'</option>').join('');
  const exams=[...new Set((s.officialPapers||[]).map(p=>p.exam))].sort((a,b)=>a.localeCompare(b,'ko'));
  app.innerHTML='<h1>기출 재구성 모의고사</h1><p class="sub">2027 일반행정 9급 기준은 네 과목 각 25문항, 총 100문항·110분입니다. <a href="https://www.mpm.go.kr/mpm/comm/policyPR/mpmFocus/?cntId=191&amp;mode=view" target="_blank" rel="noopener">인사혁신처 개편 안내</a></p>'+
    '<form id="mock-form"><div class="bank-filters"><label>과목<select id="mock-sub">'+subjects.map(v=>'<option>'+v+'</option>').join('')+'<option value="all">네 과목</option></select></label>'+
    '<label>과목당 문항 수<input id="mock-n" type="number" min="1" max="50" value="25"></label><label>시험<select id="mock-exam"><option value="">전체 시험</option>'+exams.map(v=>'<option '+(v==='국가직 9급'?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select></label></div>'+
    '<details class="box"><summary>선별 조건</summary><div class="bank-filters"><label>시작 연도<select id="mock-from">'+opts(years.find(y=>Number(y)<=Number(max)-4)||years.at(-1))+'</select></label><label>끝 연도<select id="mock-to">'+opts(max)+'</select></label>'+
    '<label>문항·선지·세부 개념<input type="search" id="mock-query" placeholder="예: 공정력"></label><label>교재 테마<select id="mock-theme"><option value="">전체</option>'+
    themes({schemaVersion:1,books:s.books}).filter(t=>t.enabled).map(t=>'<option value="'+esc(t.id)+'">'+esc(t.subject+' · '+t.number+' '+t.title)+'</option>').join('')+
    '</select></label><label>내가 평가한 난이도<select id="mock-level"><option value="">전체</option>'+topicLevels.map(v=>'<option>'+v+'</option>').join('')+'</select></label></div>'+
    '<label class="tick"><input type="checkbox" id="mock-unseen" checked>풀이 기록이 없는 문항</label><label class="tick"><input type="checkbox" id="mock-recent" checked>최근 30일 보관한 문제지 제외</label></details>'+
    '<button class="primary" '+(years.length?'':'disabled')+'>문항 선별</button></form><p id="mock-status" role="status">'+(years.length?'':'홈의 공식 문제은행에서 ZIP을 먼저 가져오세요.')+'</p><div id="mock-list"></div>';
  const form=$('#mock-form'),status=$('#mock-status'),list=$('#mock-list');
  const active=()=>form.isConnected;
  let epoch=0;
  form.oninput=()=>{epoch++;list.innerHTML='';status.textContent=''};
  form.onsubmit=guard(async e=>{
    e.preventDefault();const token=++epoch,which=$('#mock-sub').value,requested=which==='all'?subjects:[which],per=Number($('#mock-n').value);
    list.innerHTML='';
    const filters={subjects:requested,exam:$('#mock-exam').value,from:$('#mock-from').value,to:$('#mock-to').value,per,
      unseen:$('#mock-unseen').checked,excludePrinted:$('#mock-recent').checked,query:$('#mock-query').value,theme:$('#mock-theme').value,difficulty:$('#mock-level').value};
    const {selected,counts}=await selectMock(s,filters,async p=>{
      if(!active()||token!==epoch)throw new DOMException('선별을 취소했습니다.','AbortError');return bankQuestions(p);
    },(n,total)=>{status.textContent=n+' / '+total+'책형 확인 중…'}).catch(err=>{if(err.name==='AbortError')return {selected:[],counts:{}};throw err});
    if(!active()||token!==epoch)return;
    status.textContent=requested.map(sub=>sub+' '+Math.min(per,counts[sub])+' / '+per+'문항').join(' · ');
    if(!selected.length){list.innerHTML='<p class="empty">조건에 맞는 문항이 없습니다.</p>';return}
    list.innerHTML='<button id="mock-print" class="primary">선별한 '+selected.length+'문항 A4 미리보기</button><details class="box"><summary>문항과 선정 근거</summary><p>공개 정답, 선택한 과목·시험·연도와 검색 조건을 적용하고 같은 중복그룹에서 한 문항을 뽑았습니다.</p>'+
      selected.map((r,i)=>'<p>'+(i+1)+'. '+esc(r.p.title)+' · '+esc(r.p.form)+'책형 '+r.number+'번</p>').join('')+'</details>';
    $('#mock-print').onclick=guard(async e=>{const b=e.currentTarget;b.disabled=true;
      try{await printable(selected,()=>active()&&token===epoch,status)}finally{b.disabled=false}
    });
  });
}
