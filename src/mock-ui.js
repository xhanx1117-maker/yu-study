import {$,esc,guard,notice} from './ui.js';
import {subjects,themes} from './model.js';
import {topicLevels} from './topic-model.js';
import {resourcesFor} from './resource-store.js';
import {icon} from './interface.js';
import {localPractice} from './local-practice.js';
import {state,get,putMeta} from './db.js';
import {selectMock} from './mock-model.js';
import {selectGenerated} from './generated-model.js';
import {registerBankPaper,bankQuestions} from './official-bank.js';
import {openPrint} from './print-ui.js';
import {openPdf,detect} from './pdf.js';
import {regionRecord} from './region-records.js';
import {notebookIndex} from './notebook-model.js';

export async function printable(questions,active,status,customTitle){
  const paperMap=new Map(questions.filter(r=>!r.note&&!r.docId).map(r=>[r.p.id,r.p])),ids=new Map();
  for(const p of paperMap.values()){
    if(!active())return;ids.set(p.id,await registerBankPaper(p));
  }
  const generated=questions.filter(r=>r.note);
  if(generated.length){
    const {registerGenerated}=await import('./generated-source.js');
    for(const item of generated){if(!active())return;status.textContent=item.note.title+' · 검토한 문항 준비 중';ids.set(item.note.id,await registerGenerated(item.note))}
  }
  const docId=item=>item.docId||ids.get(item.note?.id||item.p.id);
  const s=await state(),index=notebookIndex(s),known=new Map(s.questions.map(q=>[q.id,q])),byDoc=new Map();
  for(const item of questions){
    const id=docId(item);if(!byDoc.has(id))byDoc.set(id,[]);byDoc.get(id).push(item.number);
  }
  for(const [id,numbers] of byDoc){
    if(!active())return;
    const doc=index.docs.get(id);
    const cached=await get('meta','auto-regions:'+id+':'+doc.hash);if(cached)doc.detected={...cached,...doc.detected};
    if(numbers.every(n=>regionRecord(doc,known.get(id+'#'+n)||{number:n}).regions?.length))continue;
    status.textContent=doc.title+' · 원본에서 문항 위치 확인 중…';
    const pdf=await openPdf(await get('files',doc.hash));let auto;
    try{auto=await detect(pdf,doc.count)}finally{await pdf.destroy()}
    doc.detected={...auto,...doc.detected};
  }
  if(!active())return;
  const rows=questions.map(item=>{
    const doc=index.docs.get(docId(item)),id=doc.id+'#'+item.number;
    const q=known.get(id)||{id,doc:doc.id,number:item.number,regions:[],secondary:[],status:'미복습'};
    return index.byId.get(id)||{id,doc,question:q,linked:[],events:[],count:0,latest:''};
  });
  const type=generated.length===questions.length?'검토한 신규·변형':generated.length?'기출·신규 혼합':'기출 재구성';
  openPrint({...s,printSettings:{...s.printSettings,serial:true}},rows,{themeIds:[]},{title:customTitle||[...new Set(questions.map(i=>i.p.subject))].join('·')+' '+type+' 모의고사'});
}

export async function storedRegions(doc){
  const cache='auto-regions:'+doc.id+':'+doc.hash;
  const known=Object.keys(doc.detected||{}).length;
  if(known&&!doc.externalRegions)return doc.detected;
  const cached=await get('meta',cache);if(cached)return cached;
  if(doc.scanned||doc.fileMissing)return {};
  const file=await get('files',doc.hash);if(!file)return {};
  const pdf=await openPdf(file);try{const areas=await detect(pdf,doc.count);await putMeta(cache,areas);return areas}finally{await pdf.destroy()}
}
export function mountMock(app,s){
  const catalog=[...(s.officialPapers||[]),...s.documents.filter(d=>!d.deleted)];
  const styles=['자유 구성','국가직형','지방직형','약점집중형','고난도 만점대비형','최근 기출 경향형','미풀이 우선형'];
  const years=[...new Set(catalog.map(p=>p.year).filter(Boolean))].sort().reverse(),max=years[0]||String(new Date().getFullYear());
  const opts=(selected)=>years.map(y=>'<option '+(y===selected?'selected':'')+'>'+y+'</option>').join('');
  const exams=[...new Set(catalog.map(p=>p.exam).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'));
  app.innerHTML='<header class="mock-hero"><div><h1>실전 동형 모의고사</h1><p>종이로 풀고, 채점한 뒤 같은 개념을 다시 연습하세요.</p><a href="https://www.mpm.go.kr/mpm/comm/policyPR/mpmFocus/?cntId=191&amp;mode=view" target="_blank" rel="noopener">2027 일반행정 9급 개편 안내 ↗</a></div><div class="paper-cover" aria-label="모의고사 출력 구성"><div class="cover-spine"></div><small>Yu: study</small><strong>실전 연습</strong><i></i><span>A4 문제지</span></div></header>'+
    '<h2 class="mock-caption">시험 구성</h2><div class="mock-subject-picks">'+['행정법','행정학','all'].map(v=>'<button data-mock-sub="'+v+'"><span>'+icon(v==='all'?'library':'book',17)+'</span><b>'+(v==='all'?'전과목':v)+'</b><small>'+(v==='all'?'국어 · 영어 · 행정법 · 행정학':'과목 모의고사')+'</small></button>').join('')+'</div><h2 class="mock-caption">문항 선별 방식</h2>'+
    '<div class="mock-styles" aria-label="모의고사 유형">'+styles.map((v,i)=>'<button data-mock-style="'+i+'" aria-pressed="'+(!i)+'">'+v+'</button>').join('')+'</div><form id="mock-form"><div class="bank-filters"><label>과목<select id="mock-sub">'+subjects.map(v=>'<option>'+v+'</option>').join('')+'<option value="all">네 과목</option></select></label>'+
    '<label>과목당 문항 수<input id="mock-n" type="number" min="1" max="50" value="25"></label><label>구성<select id="mock-kind"><option value="official">공식 기출 재구성</option><option value="local">등록한 PDF 재구성</option><option value="generated">검토한 신규·변형</option><option value="mixed">기출·신규 혼합</option></select></label><label id="mock-mix-label" hidden>과목당 신규·변형 수<input id="mock-mix" type="number" min="1" max="49" value="5"></label><label>기출 시험<select id="mock-exam"><option value="">전체 시험</option>'+exams.map(v=>'<option '+(v==='국가직 9급'?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select></label></div>'+
    '<details class="box"><summary>선별 조건</summary><div class="bank-filters"><label>시작 연도<select id="mock-from">'+opts(years.find(y=>Number(y)<=Number(max)-4)||years.at(-1))+'</select></label><label>끝 연도<select id="mock-to">'+opts(max)+'</select></label>'+
    '<label>문항·선지·세부 개념<input type="search" id="mock-query" placeholder="예: 공정력"></label><label>교재 테마<select id="mock-theme"><option value="">전체</option>'+
    themes({schemaVersion:1,books:s.books}).filter(t=>t.enabled).map(t=>'<option value="'+esc(t.id)+'">'+esc(t.subject+' · '+t.number+' '+t.title)+'</option>').join('')+
    '</select></label><label>내가 평가한 난이도<select id="mock-level"><option value="">전체</option>'+topicLevels.map(v=>'<option>'+v+'</option>').join('')+'</select></label></div>'+
    '<label class="tick"><input type="checkbox" id="mock-weight" checked>선택 기간의 테마별 기출 비중 반영</label><label class="tick"><input type="checkbox" id="mock-unseen" checked>풀이 기록이 없는 문항</label><label class="tick"><input type="checkbox" id="mock-recent" checked>최근 30일 보관한 문제지 제외</label></details>'+
    '<button class="primary mock-submit">문항 선별 '+icon('arrow',15)+'</button></form><p id="mock-status" role="status">'+(years.length?'':'공식 기출은 문제은행 ZIP을, 신규 문항은 검토를 마친 개념노트 자료를 사용합니다.')+'</p><div id="mock-list"></div>';
  const form=$('#mock-form'),status=$('#mock-status'),list=$('#mock-list');
  const active=()=>form.isConnected;
  if(!s.officialPapers?.length&&s.documents.length)$('#mock-kind').value='local';
  $('#mock-sub').value=subjects.includes('행정법')?'행정법':subjects[0];
  let epoch=0;
  const subjectPicks=[...app.querySelectorAll('[data-mock-sub]')];
  function markSubject(){subjectPicks.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mockSub===$('#mock-sub').value)))}
  subjectPicks.forEach(b=>b.onclick=()=>{$('#mock-sub').value=b.dataset.mockSub;markSubject();form.dispatchEvent(new Event('input'))});
  $('#mock-sub').onchange=markSubject;markSubject();
  let style=0;
  app.querySelectorAll('[data-mock-style]').forEach(b=>b.onclick=()=>{
    style=+b.dataset.mockStyle;app.querySelectorAll('[data-mock-style]').forEach(x=>x.setAttribute('aria-pressed',String(b===x)));
    const family=['','국가직','지방직'][style];
    $('#mock-exam').value=(family&&exams.find(x=>x===family+' 9급'))||'';
    $('#mock-level').value=style===4?'고난도':'';$('#mock-unseen').checked=style===6;$('#mock-weight').checked=style===5;
    $('#mock-theme').value='';$('#mock-query').value='';$('#mock-recent').checked=true;
    $('#mock-from').value=(style===5?years.find(y=>+y<=+max-4):null)||years.at(-1)||'';
    $('#mock-to').value=max;form.dispatchEvent(new Event('input'));
  });
  $('#mock-kind').onchange=()=>{$('#mock-mix-label').hidden=$('#mock-kind').value!=='mixed'};
  form.oninput=()=>{epoch++;list.innerHTML='';status.textContent=''};
  form.onsubmit=guard(async e=>{
    e.preventDefault();const token=++epoch,which=$('#mock-sub').value,requested=which==='all'?subjects:[which],per=Number($('#mock-n').value);
    list.innerHTML='';
    const resources=await resourcesFor(s);if(!active()||token!==epoch)return;
    const filters={resources,subjects:requested,exam:$('#mock-exam').value,from:$('#mock-from').value,to:$('#mock-to').value,per,
      unseen:$('#mock-unseen').checked,excludePrinted:$('#mock-recent').checked,query:$('#mock-query').value,theme:$('#mock-theme').value,difficulty:$('#mock-level').value,weightTopics:$('#mock-weight').checked};
    if((style===1||style===2)&&!filters.exam)filters.examFamily=style===1?'국가직':'지방직';
    if(style===3){
      const {diagnosisIndex,rankedGroups,rangeFor}=await import('./diagnosis-model.js');
      const model=diagnosisIndex(s,notebookIndex(s),resources);
      filters.weakTopics=new Set(requested.flatMap(sub=>rankedGroups(model.select(sub,...rangeFor('3개월')),'top').slice(0,4).map(g=>g.unit.concept||g.unit.theme)));
    }
    const kind=$('#mock-kind').value,mix=kind==='mixed'?Number($('#mock-mix').value):kind==='generated'?per:0;
    if(!Number.isInteger(mix)||mix<0||kind==='mixed'&&(mix<1||mix>=per))throw Error('혼합 구성의 신규 문항 수는 전체보다 작아야 합니다.');
    const localProgress=(i,n)=>{if(!active()||token!==epoch)throw new DOMException('선별을 취소했습니다.','AbortError');status.textContent=i+' / '+n+'개 자료 확인 중'};
    const official=kind==='local'?await localPractice(s,filters,storedRegions,localProgress):per>mix?await selectMock(s,{...filters,per:per-mix},async p=>{
      if(!active()||token!==epoch)throw new DOMException('선별을 취소했습니다.','AbortError');return bankQuestions(p);
    },(n,total)=>{status.textContent=n+' / '+total+'책형 확인 중…'}).catch(err=>{if(err.name==='AbortError')return {selected:[],counts:{}};throw err}):{selected:[]};
    if(!active()||token!==epoch)return;
    const generated=mix?selectGenerated(s,{...filters,per:mix}):{selected:[]},selected=requested.flatMap(sub=>[...official.selected,...generated.selected].filter(r=>r.p.subject===sub));
    status.textContent=requested.map(sub=>sub+' '+selected.filter(r=>r.p.subject===sub).length+' / '+per+'문항').join(' · ');
    if(!selected.length){list.innerHTML='<p class="empty">조건에 맞는 문항이 없습니다.</p>';return}
    list.innerHTML='<button id="mock-print" class="primary">선별한 '+selected.length+'문항 A4 미리보기</button><details class="box"><summary>문항과 선정 근거</summary><p>'+(kind==='local'?'등록한 PDF에서 인쇄할 영역을 확인한 문항입니다. 정답·해설 보유 여부는 원본별로 다릅니다.':'기출은 원본과 공개 정답이 있는 책형, 신규·변형은 선지별 근거를 검토한 문항에서 선별했습니다.')+'</p>'+
      selected.map((r,i)=>'<p>'+(i+1)+'. '+esc(r.p.title)+' · '+(r.note?'ChatGPT '+esc(r.note.variant||'신규')+' · 사용자 검토':(r.p.form?esc(r.p.form)+'책형 ':'')+r.number+'번')+'</p>').join('')+'</details>';
    if(official.trend?.length){
      const labels=new Map(themes({schemaVersion:1,books:s.books}).map(t=>[t.id,t.title]));
      list.insertAdjacentHTML('beforeend','<details class="box"><summary>선택 기간의 기출 경향</summary><p class="sub">원본 PDF가 있는 책형에서 중복 문항을 합산했습니다. 분류 비중은 직접 연결한 테마·개념을 기준으로 합니다.</p>'+
        official.trend.map(g=>'<h3>'+esc(g.subject)+'</h3><p>고유 '+g.total+'문항 · 테마·개념 분류 '+g.classified+' / '+g.total+'문항</p><p>지문 평균 '+(g.withStem?Math.round(g.stemLength/g.withStem)+'자 ('+g.withStem+'문항)':'자료 없음')+
          ' · 선지 평균 '+(g.withChoices?(g.choiceCount/g.withChoices).toFixed(1)+'개 ('+g.withChoices+'문항)':'자료 없음')+'</p>'+
          [...g.topics].sort((a,b)=>b[1]-a[1]).slice(0,6).map(([id,n])=>'<p>'+esc(labels.get(id)||id)+' · '+n+'문항 ('+Math.round(n*100/g.total)+'%)</p>').join('')).join('')+'</details>');
    }
    $('#mock-print').onclick=guard(async e=>{const b=e.currentTarget;b.disabled=true;
      try{await printable(selected,()=>active()&&token===epoch,status)}finally{b.disabled=false}
    });
  });
}
