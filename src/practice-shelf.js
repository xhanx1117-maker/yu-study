import {covers} from './subject-grading.js';
import {esc,guard,modal} from './ui.js';
import {nextPractice} from './practice-learning.js';
import {editionKey,versionOf,paperKey,latestPractice} from './practice-versions.js';
import {practiceName} from './practice-paper.js';

function correctionText(archive,keys){
  const editions=archive.documents.filter(d=>d.practicePaper&&keys.has(paperKey(d.practicePaper))&&versionOf(d.practicePaper)>1)
    .sort((a,b)=>versionOf(b.practicePaper)-versionOf(a.practicePaper)||a.subject.localeCompare(b.subject,'ko'));
  return '<p class="sub">새로 구성하는 문제지에는 최신 판본을 써요. 이미 보관한 시험지와 채점 기록은 당시 판본을 유지해요.</p>'+
    editions.map(d=>{
      const p=d.practicePaper;
      return '<div class="revision-block"><h3>'+esc(practiceName(p))+' · '+esc(d.subject)+' '+versionOf(p)+'판</h3>'+
        p.corrections.slice().sort((a,b)=>a.number-b.number).map(c=>'<p><b>'+c.number+'번</b><span>'+esc(c.note)+'</span></p>').join('')+'</div>';
    }).join('');
}
function corrections(archive,keys){
  const panel=modal('<h2>창작 모의고사 정오표</h2>'+correctionText(archive,keys));
  panel.classList.add('practice-dialog');
}

// Do not regrade a sheet against updated answers. Make its errata available
// at the point where the original marks are viewed.
export function revisionNotice(host,sheet,archive,docs){
  const keys=new Set(),latest=latestPractice(archive.documents);
  for(const id of new Set(sheet.refs.map(r=>r.doc))){
    const p=docs.get(id)?.practicePaper;
    if(!p)continue;
    const key=paperKey(p),current=latest.get(key)?.practicePaper;
    if(current&&versionOf(current)>versionOf(p))keys.add(key);
  }
  if(!keys.size)return;
  // Keep the active marking form and any unsaved marks in place.
  const details=document.createElement('details');
  details.dataset.revisionAlert='';
  details.innerHTML='<summary>이전 판본으로 채점해요 · 정오표 보기</summary>'+correctionText(archive,keys);
  host.append(details);
}

export function practiceShelf(host,archive,editions,openPractice,refresh,openReader,remember,subject){
  const upcoming=nextPractice(editions);
  const start=editions.some(e=>e.key===remember.key)?remember.key:editions.find(e=>upcoming.some(item=>item.entry===e))?.key;
  const ids=new Set(editions.flatMap(e=>[...e.papers.values()].map(d=>d.id)));
  const hasGrades=archive.worksheets?.some(w=>w.attempts.some(a=>a.confirmed&&w.refs.some((r,i)=>ids.has(r.doc)&&covers(w,a,i+1))))||
    archive.sessions?.some(a=>a.grading?.confirmed&&ids.has(a.doc));
  const nextLine=upcoming.length?'<div class="shelf-next"><small>다음 실전</small>'+
    upcoming.map(({doc,entry},i)=>'<button data-next-practice="'+i+'" aria-label="'+esc(entry.title)+' '+doc.subject+' 선택">'+doc.subject+' '+doc.practicePaper.round+'회 <span aria-hidden="true">›</span></button>').join('')+'</div>':'';
  host.innerHTML='<h3>창작 서재 <span>'+editions.length+'회</span></h3>'+
    '<select data-edition aria-label="창작 모의고사 회차">'+editions.map((e,i)=>
      '<option value="'+i+'" '+(e.key===start?'selected':'')+'>'+esc(e.title)+([...e.papers.values()].some(d=>versionOf(d.practicePaper)>1)?' · 수정판':'')+
        (subject?' · '+esc(e.status.get(e.papers.get(subject).id).label):'')+'</option>').join('')+
      '</select><div class="shelf-tools">'+(hasGrades?'<button data-weak>유형별 복습</button>':'')+
      '<button data-print-batch>여러 회 인쇄</button><button data-edition-reading>문항 해설</button>'+
      '<button class="primary" data-use-edition>과목 선택</button></div>'+
    '<div class="shelf-line"><div data-edition-status></div>'+nextLine+'</div>';
  const find=k=>host.querySelector(k),select=find('[data-edition]'),status=find('[data-edition-status]');
  const chosen=()=>editions[Number(select.value)];
  const read=find('[data-edition-reading]');
  read.onclick=guard(async()=>{
    const {readEdition}=await import('./mock-reading.js');
    readEdition(archive,chosen(),read);
  });
  function update(){
    const entry=chosen();remember.key=entry.key;
    const papers=[...entry.papers.values()];
    status.replaceChildren();
    for(const doc of papers){
      const item=entry.status.get(doc.id),version=versionOf(doc.practicePaper);
      const label=document.createElement(item.link?'button':'span');
      label.textContent=doc.subject+' · '+item.label+(version>1?' · '+version+'판':'');
      if(item.link){
        label.dataset.progress=doc.subject;
        label.onclick=guard(async()=>{
          if(item.link.sheet){
            const {openSheet}=await import('./worksheet-ui.js');
            return openSheet(item.link.sheet,refresh,undefined,()=>label.isConnected,doc.subject);
          }
          return openReader(doc.id,null,null,null,item.link.session);
        });
      }
      status.append(label);
    }
    if(papers.some(d=>versionOf(d.practicePaper)>1)){
      const button=document.createElement('button');
      button.dataset.errata='';button.textContent='정오표';
      button.onclick=()=>corrections(archive,new Set(papers.map(d=>paperKey(d.practicePaper))));
      status.append(button);
    }
  }
  select.onchange=update;update();
  find('[data-use-edition]').onclick=guard(()=>openPractice(archive,{key:chosen().key,subjects:[...chosen().papers.keys()]}));
  for(const b of host.querySelectorAll('[data-next-practice]'))b.onclick=guard(()=>{
    const {doc}=upcoming[Number(b.dataset.nextPractice)];
    return openPractice(archive,{key:editionKey(doc.practicePaper),subjects:[doc.subject]});
  });
  find('[data-print-batch]').onclick=guard(async()=>{
    const {openBatch}=await import('./practice-batch-ui.js');
    if(host.isConnected)openBatch(editions,refresh);
  });
  if(hasGrades)find('[data-weak]').onclick=guard(async()=>{
    const {weakReview}=await import('./practice-weak-ui.js');
    if(host.isConnected)weakReview(archive,refresh,subject);
  });
}
