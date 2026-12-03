import {localAnswers,questionAnswer} from './reading-answers.js';
import {readingHtml,explanationState,paintReadingOriginal} from './question-reading.js';
import {esc,modal,guard,notice} from './ui.js';
import {state,get,transaction} from './db.js';
import {logOutput} from './output-log.js';
import {download} from './backup.js';
import {themes} from './model.js';
import {bankQuestions} from './official-bank.js';
import {resourcesFor,summaries,fillSummaries,verifyOrders} from './resource-store.js';
import {materialIndex,materialKind} from './materials.js';
import {publicSolution} from './public-solutions.js';
import {explanationBlocks} from './explanation-presentation.js';
import {sourceHtml} from './question-markup.js';
import {linkedCardGroup} from './library-card.js';
import {bookletLabel} from './exam-identity.js';
import {paperDisplayTitle} from './library-labels.js';
import {supplementaryKeyHash} from './official-supplement.js';
import {inventorySources,readableNoteNumbers} from './study-resources.js';

export function resourceAnswerTitle(count,total){
  if(!count)return '문항별 정답';
  if(count.unreadable)return '정답 자료 확인';
  if(count.final)return '공식 정답 '+count.final+'/'+total;
  if(count.site)return '사이트 수록 정답 '+count.site+'문항';
  if(count.preliminary)return '가답안 '+count.preliminary+'문항';
  if(count.review)return '정답 검토 '+count.review+'문항';
  return '정답 현황';
}
export function resourceButtons(d,index,counts,group){
  if(materialKind(d)!=='문제지')return '';
  const p=index.paperFor(d),count=p&&counts.get(p.contentHash),total=p?.count||d.count;
  const notes=readableNoteNumbers(index.notesFor(d),total).size,files=p&&index.members.get(p.id);
  const out=[];
  if(p){
    const title=resourceAnswerTitle(count,total);
    out.push('<button data-resource="answers">'+esc(title)+'</button>');
  }
  if(!notes)out.push('<button data-resource="notes">문항 읽기</button>');
  if(notes)out.push('<button data-resource="notes">'+(notes<total?'일부 해설':'문항별 해설')+' '+notes+'/'+total+'</button>');
  if(files?.length>1)out.push('<button data-resource="copies">관련 원본 '+files.length+'개</button>');
  if(!group?.solutions.length&&!notes&&!group?.status?.solutions?.needsReview&&p)out.push('<span class="resource-missing">해설 미보유</span>');
  const ref=publicSolution(p||d);
  if(ref)out.push('<a class="publisher-link" href="'+esc(ref[5])+'" target="_blank" rel="noopener noreferrer" aria-label="'+esc(ref[4])+' 공개 해설 출처 열기">공개 해설 출처 ↗</a>');
  return out.join('');
}

async function printEntries(title,entries,type,count,subject){
  const {handout}=await import('./handout.js');const file=await handout(title,entries);download(file,file.name);await logOutput(type,count,[subject]);
}
function lastGradeText(attempt,number){
  if(!attempt)return '';
  const grade=attempt.grading,mark=grade.details?.[number];
  const result=grade.wrong.includes(number)?'오답':mark?.state||(grade.confirmed?'정답':'미채점');
  return ['내 최근 기록 · '+result,mark?.choice?'내가 고른 '+mark.choice+'번':'선택 선지 미기록',mark?.reason].filter(Boolean).join(' · ');
}

export async function showResource(d,mode,open,initial=0){
  const s=await state(),index=await resourcesFor(s),p=index.paperFor(d),notes=index.notesFor(d);
  if(mode==='copies'){
    const files=index.members.get(p?.id)||[];
    const panel=modal('<h2>관련 원본</h2>'+files.map((f,i)=>'<button class="bank-row" data-copy="'+i+'"><strong>'+esc(f.title)+'</strong><small>'+esc(index.local.get(f.id)?.reason)+'</small></button>').join(''));
    panel.onclick=guard(e=>{const b=e.target.closest('[data-copy]');if(b){document.querySelector('#modal').close();return open(files[+b.dataset.copy].id)}});return;
  }
  let dataError='';
  const keyHash=p?.answerHash||supplementaryKeyHash(p);
  const [rows,external,keyFile]=await Promise.all([p?bankQuestions(p).catch(error=>{dataError=error.message;return []}):[],!p&&d.externalRegions?get('meta','auto-regions:'+d.id+':'+d.hash):null,
    keyHash?transaction(['files'],'readonly',({files},read,done)=>read(files.getKey(keyHash),done)):null]);
  const byNum=new Map(rows.map(q=>[q.number,q]));
  const material=materialIndex([...s.documents,...index.virtual]),group=linkedCardGroup(d,index,material);
  const mapped=rows.length===(p?.count||d.count)&&rows.every(q=>q.answer)?new Map():await localAnswers(d,group).catch(()=>new Map());
  const held=index.holds.get(d.id),keyStatus=group?.status?.answers;
  const checkHint=held?.reason||(keyStatus?.needsReview||keyStatus?.state==='연결 해제'?[keyStatus.state,keyStatus.reason].filter(Boolean).join(' · '):'');
  const candidates=held?.candidates||[];
  const candidateList=candidates.length?'<details><summary>대조할 공식 책형 '+candidates.length+'개</summary><p class="sub">아래 자료는 이 PDF와의 문항 순서가 확인되지 않았습니다.</p>'+candidates.map(candidate=>'<p class="sub">'+esc([paperDisplayTitle(candidate),bookletLabel(candidate.form),candidate.count+'문항'].filter(Boolean).join(' · '))+'</p>').join('')+'</details>':'';
  const fileButtons=(group?.answers||[]).filter(key=>key.hash!==keyHash).map(key=>'<button data-answer-file="'+esc(key.id)+'">연결 정답 PDF · '+esc(key.title)+'</button>').join('');
  const title=(p||d).title,form=(p||d).form;
  const localIds=new Set([d.id,...index.originalsFor(d).map(doc=>doc.id)]);
  if(p)localIds.add(p.id);
  const localQuestions=new Map(),manualAnswers=new Map();
  for(const q of s.questions)if(localIds.has(q.doc)){
    if(!localQuestions.has(q.number)||q.doc===d.id)localQuestions.set(q.number,q);
    if(q.solution?.answer){
      if(!manualAnswers.has(q.number))manualAnswers.set(q.number,new Set());
      manualAnswers.get(q.number).add(String(q.solution.answer).trim());
    }
  }
  const attempts=s.sessions.filter(a=>localIds.has(a.doc)&&a.grading).sort((a,b)=>b.grading.updated.localeCompare(a.grading.updated));
  const latestGrade=n=>lastGradeText(attempts.find(a=>a.grading.confirmed||a.grading.wrong.includes(n)||a.grading.details?.[n]),n);
  const available=Array.from({length:p?.count||d.count},(_,i)=>i+1);
  const answerAt=n=>questionAnswer(byNum.get(n),mapped.get(n),manualAnswers.get(n),d.generatedItem,notes.get(n)?.values()||[]);
  const themeList=new Map(themes({schemaVersion:1,books:s.books}).map(t=>[t.id,t]));
  const caption=[p?.date||(p||d).year,(p||d).subject,d.schedule,p?.section,p?.agency,bookletLabel(form)].filter(Boolean).join(' · ');
  const panel=modal('<small class="section-meta">'+esc(caption)+'</small><h2>'+esc(title)+'</h2><div class="resource-tabs">'+
    (p||mode==='answers'||mapped.size||fileButtons||checkHint||index.hasManualAnswers(d)||index.hasNoteAnswers(d)?'<button data-section="answers">정답표</button>':'')+'<button data-section="notes">문항별 해설</button></div><div id="res-body"></div>');
  const readable=readableNoteNumbers(notes,available.length);
  let number=initial||[...readable].sort((a,b)=>a-b)[0]||1;
  function display(){
    for(const button of panel.querySelectorAll('[data-section]'))button.setAttribute('aria-pressed',String(button.dataset.section===mode));
    const body=panel.querySelector('#res-body');
    if(mode==='answers'){
      if(checkHint&&!p&&!mapped.size&&!manualAnswers.size&&!fileButtons&&!d.generatedItem?.answer&&!index.hasNoteAnswers(d)){
        body.innerHTML='<p class="sub">정답 연결 확인 · '+esc(checkHint)+'</p>'+candidateList+'<p class="sub">자료실의 자료 관리 도구 → 연결 현황에서 이 원본의 판본을 확인할 수 있습니다.</p>';
        return;
      }
      const totals=new Map();
      const sourceLines=available.map(n=>{
        const item=answerAt(n),status=item.status||'미확보';
        totals.set(status,(totals.get(status)||0)+1);
        return [n+'번',status,item.source,item.crosscheck,...(item.warnings||[])].filter(Boolean).join(' · ');
      });
      body.innerHTML=(dataError?'<p role="status">문항 데이터 확인 필요 · '+esc(dataError)+'</p>':'')+
        (checkHint?'<p class="sub">정답 연결 확인 · '+esc(checkHint)+'</p>':'')+
        (fileButtons?'<div class="row">'+fileButtons+'</div>':'')+
        '<p class="sub">'+esc([...totals].map(([status,n])=>status+' '+n).join(' · '))+'</p><div class="answer-grid">'+available.map(n=>{
        const q=answerAt(n);return '<button data-number="'+n+'"><small>'+n+'번</small><strong>'+esc(p?.track==='psat-verbal'&&/^[1-5]$/.test(q.answer||'')?'①②③④⑤'[Number(q.answer)-1]:q.answer||'—')+'</strong><span>'+esc(q.status||'미확보')+'</span></button>';
      }).join('')+'</div><details><summary>문항별 정답 출처·검증 상태</summary>'+sourceLines.map(line=>'<p class="sub">'+esc(line)+'</p>').join('')+'</details><div class="row"><button id="res-print">정답표 A4 PDF</button>'+(keyFile?'<button id="res-original">공식 정답 원본 PDF</button>':p?.officialEvidenceHash?'<button id="res-evidence">공식 정답 공고 원문 저장</button>':keyHash?'<small>기기에 공식 정답 PDF 원본 없음</small>':'')+'</div>';
      if(p?.track==='psat-verbal'){
        const info=document.createElement('details'),summary=document.createElement('summary');summary.textContent='원본 및 정답 출처';info.append(summary);
        for(const [label,url] of [['문제지',p.sourceUrl],['사이트 정답',p.answerSourceUrl],['공식 최종정답',p.finalSourceUrl],['정답 원본',p.finalSourceRecord],['시험일 공고',p.dateSourceUrl],['시행 기관',p.agencySourceUrl]]){
          if(!url)continue;const line=document.createElement('p');line.textContent=label+' · '+url;info.append(line);
        }
        body.append(info);
      }
      body.querySelector('#res-print').onclick=guard(()=>printEntries(title+' '+(form||'')+' 정답표',[{heading:caption,lines:[...(p?.track==='psat-verbal'?['정답 출처 · '+[p.answerSourceUrl,p.finalSourceUrl,p.finalSourceRecord].filter(Boolean).join(' · ')]:[]),...available.map(n=>{const q=answerAt(n);return n+'번　'+(q.answer||'—')+'　'+(q.status||'미확보')+(q.source?' · '+q.source:'')})]}],'정답표',available.length,d.subject));
      const evidence=body.querySelector('#res-evidence');if(evidence)evidence.onclick=guard(async()=>{
        const file=await get('files',p.officialEvidenceHash);if(!file)throw Error('정답 공고 원본을 확인해 주세요.');
        download(new Blob([file],{type:'text/plain'}),title+' 정답 공고 원문.txt');
      });
      const original=body.querySelector('#res-original');if(original)original.onclick=guard(async()=>{const blob=await get('files',keyHash);if(!blob)throw Error('원본 파일을 확인해 주세요.');download(blob,title+' 공식 정답.pdf')});
    }else{
      const q=byNum.get(number),items=[...(notes.get(number)?.values()||[])];
      const gradeText=latestGrade(number),tag=q&&s.bankTags?.find(t=>t.id===q.id);
      const local=localQuestions.get(number),detected=d.detected?.[number]||external?.[number];
      const crop=local?.regions?.length?local:detected?.regions?.length?detected:local?.text?local:detected;
      const theme=themeList.get(tag?.theme||local?.theme);
      const labels=[theme&&[theme.number,theme.title].filter(Boolean).join(' '),tag?.concept,tag?.difficulty].filter(Boolean);
      const originalContent=q?'<article class="question-read"><h3>'+number+'번</h3>'+q.parts.slice(0,3).filter(Boolean).map(t=>'<div class="source-block">'+sourceHtml(t,items.some(n=>n.originalRegions?.length))+'</div>').join('')+
        '<ol>'+q.parts.slice(3).map((t,i)=>t||items.find(n=>n.originalChoices?.[i])?.originalChoices[i]).map((t,i)=>t?'<li value="'+(i+1)+'">'+sourceHtml(t)+'</li>':'').join('')+'</ol>'+(q.visual&&(d.hash||p?.pdfHash)?'<button id="res-figure">그림·표가 있는 원본 열기</button>':'')+'</article>':
        crop?.regions?.length?'<div class="crops" id="res-crop"></div>':crop?.text?'<p class="reading-note">'+esc(crop.text)+'</p>':'<p class="sub">문제 원문은 연결된 PDF에서 확인하세요.</p>';
      body.innerHTML='<label>문항 선택<select id="res-number">'+available.map(n=>'<option value="'+n+'" '+(n===number?'selected':'')+'>'+n+'번'+(readable.has(n)?' · 해설 있음':'')+'</option>').join('')+'</select></label>'+
        (labels.length?'<p class="section-meta">'+esc(labels.join(' · '))+'</p>':'')+
        readingHtml(answerAt(number),items,explanationState(index,d,group,local?.solution?.doc),{cards:true,originalContent,parts:q?.parts,text:crop?.text||''})+
        (gradeText?'<p>'+esc(gradeText)+'</p>':'')+
        '<div class="row"><button data-move="-1" '+(number<=1?'disabled':'')+'>이전 문항</button><button data-move="1" '+(number>=available.length?'disabled':'')+'>다음 문항</button></div>'+
        '<div class="row">'+(q||local?'<button id="res-exchange">ChatGPT 해설 요청·등록</button>':'')+(q?'<button id="res-related">관련 기출 찾기</button>':'')+(group?.solutions?.length===1&&!items.some(n=>n.personalExplanation)?'<button id="res-source-pdf">해설 PDF 열기</button>':'')+(notes.size?'<button id="res-print">저장된 해설 A4 PDF</button>':'')+'</div><div id="res-related-list" role="status"></div>';
      if(!items.length&&candidateList)body.insertAdjacentHTML('beforeend',candidateList);
      if(dataError){const warning=document.createElement('p');warning.textContent='문항 데이터 확인 필요 · '+dataError;body.prepend(warning)}
      const source=body.querySelector('.reading-original');
      source.ontoggle=()=>{
        if(!source.open||!source.isConnected)return;
        source.ontoggle=null;
        void paintReadingOriginal(source,items);
        const cropBox=source.querySelector('#res-crop');
        if(cropBox)import('./notebook-detail.js').then(({renderRegions})=>renderRegions(cropBox,{doc:s.documents.find(d=>d.id===local?.doc)||d,question:{...crop,number}})).catch(e=>{if(cropBox.isConnected)cropBox.textContent=e.message});
      };
      body.querySelector('#res-number').onchange=e=>{number=Number(e.target.value);display()};
      const figure=body.querySelector('#res-figure');
      if(figure)figure.onclick=guard(async()=>{
        const id=d.bankOnly?await (await import('./official-bank.js')).registerBankPaper(p):d.id;
        document.querySelector('#modal').close();return open(id,undefined,number);
      });
      const print=body.querySelector('#res-print');
      if(print)print.onclick=guard(()=>{
        const entries=[...notes].sort(([a],[b])=>a-b).flatMap(([n,items])=>
          [...items.values()].map(item=>({heading:n+'번',original:item,lines:explanationBlocks(item,
            byNum.get(n)?.answer?answerAt(n):{...byNum.get(n),...answerAt(n)},
            {includeStem:true,grade:latestGrade(n)})})));
        const covered=new Set([...notes].filter(([,slot])=>[...slot.values()].some(n=>n.personalExplanation)).map(([n])=>n));
        const pending=available.filter(n=>!covered.has(n));
        if(pending.length)entries.unshift({heading:'개인 해설 수록 범위',lines:['전체 '+available.length+'문항 중 개인 해설 '+covered.size+'문항',
          '개인 해설 미등록 · '+pending.join(', ')+'번',...(notes.size>covered.size?['미등록 문항에 저장된 기존 해설은 작성 출처와 함께 표시합니다.']:[])]});
        const edition=covered.size?'Yu: study 개인 학습 해설':'Yu: study 저장 해설';
        return printEntries(edition+' · '+[title,form].filter(Boolean).join(' '),entries,'문항별 해설',notes.size,d.subject);
      });
      for(const button of body.querySelectorAll('[data-note-card]'))button.onclick=guard(async()=>{
        const note=items[Number(button.dataset.noteCard)],{openNoteEditor}=await import('./exchange-ui.js');
        openNoteEditor({...note,subjects:note.subjects?.length?note.subjects:[d.subject]},true,()=>showResource(d,'notes',open,number));
      });
      const related=body.querySelector('#res-related');if(related)related.onclick=guard(async()=>{
        const box=body.querySelector('#res-related-list'),{showRelated}=await import('./bank-ui.js');
        await showRelated(box,p,q,open,()=>box.isConnected&&box.closest('dialog')?.open);
      });
      const linked=body.querySelector('#res-source-pdf');if(linked)linked.onclick=guard(()=>{document.querySelector('#modal').close();return open(group.solutions[0].id,d.id)});
      const exchange=body.querySelector('#res-exchange');if(exchange)exchange.onclick=guard(async()=>{const {openExchange,officialSource,notebookSources}=await import('./exchange-ui.js');await openExchange(q?[officialSource(p,q)]:await notebookSources(s,[{question:local,doc:s.documents.find(d=>d.id===local.doc),events:[],linked:[]}]),'explanation','',{returnTo:()=>showResource(d,'notes',open,number)})});
    }
  }
  panel.onclick=guard(e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.answerFile){const id=b.dataset.answerFile;const owner=material.parents.get(id)?.find(parent=>index.originalsFor(d).some(copy=>copy.id===parent.id));document.querySelector('#modal').close();return open(id,owner?.id||d.id)}
    if(b.dataset.move){number+=Number(b.dataset.move);display();return}
    if(b.dataset.section){mode=b.dataset.section;display()}
    if(b.dataset.number){number=Number(b.dataset.number);mode='notes';display()}
  });
  display();
}

export async function showResourceAudit(refresh){
  const s=await state(),resources=await resourcesFor(s),all=[...s.documents,...resources.virtual];
  const materials=materialIndex(all),docs=all.filter(d=>!d.deleted&&!resources.aliases.has(d.id)&&!resources.exactCopies.has(d.id)&&materialKind(d)==='문제지');
  const panel=modal('<h2>학습 자료 연결</h2><p class="sub">원본 파일, 공식 문항 정답과 저장한 해설을 책형별로 확인합니다.</p><p role="status">정답 확인 중…</p><div id="resource-audit"></div>');
  const active=()=>panel.isConnected&&panel.closest('dialog').open;
  const map=await summaries();await fillSummaries([...resources.byPaper.values()],map,active);
  if(!panel.isConnected)return;
  const totals={papers:docs.length,bank:resources.byPaper.size,linked:resources.local.size,aliases:resources.aliases.size,final:0,preliminary:0,reviewAnswers:0,unreadable:0,answerPdf:0,solutionPdf:0,notePapers:0,noteQuestions:0,holds:resources.holds.size};
  for(const [kind,total,unlinked] of [['정답지','storedAnswerPdfs','unlinkedAnswerPdfs'],['해설지','storedSolutionPdfs','unlinkedSolutionPdfs']]){
    const files=s.documents.filter(d=>!d.deleted&&materialKind(d)===kind);
    totals[total]=files.length;totals[unlinked]=files.filter(d=>!materials.parents.has(d.id)).length;
  }
  const subjects={},reasons={};
  for(const d of docs){
    const p=resources.paperFor(d),counts=p&&map.get(p.contentHash),group=linkedCardGroup(d,resources,materials),notes=resources.notesFor(d);
    const readableCount=readableNoteNumbers(notes,p?.count||d.count).size;
    const sub=subjects[d.subject]??={papers:0,officialAnswers:0,explained:0};sub.papers++;sub.officialAnswers+=counts?.final||0;sub.explained+=readableCount;
    totals.final+=counts?.final||0;totals.preliminary+=counts?.preliminary||0;totals.reviewAnswers+=counts?.review||0;
    if(counts?.unreadable)totals.unreadable++;
    if(group?.answers.length||p?.answerHash)totals.answerPdf++;
    if(group?.solutions.length)totals.solutionPdf++;
    if(readableCount){totals.notePapers++;totals.noteQuestions+=readableCount}
  }
  for(const h of resources.holds.values())reasons[h.reason]=(reasons[h.reason]||0)+1;
  const report={format:'yu-study-resource-summary',version:1,generated:new Date().toISOString(),totals,subjects,reasons};
  panel.querySelector('[role=status]').textContent='대표 시험 '+totals.papers+'개 · 기존 원본 연결 '+totals.linked+'개 · 관련 원본 '+totals.aliases+'개';
  const box=panel.querySelector('#resource-audit');
  box.innerHTML='<dl class="audit-summary">'+[['공개 정답',totals.final+'문항'],['가답안',totals.preliminary+'문항'],['정답 검토',totals.reviewAnswers+'문항'],['정답 PDF',totals.answerPdf+'책형'],['해설 PDF',totals.solutionPdf+'책형'],['문항별 해설',totals.noteQuestions+'문항 / '+totals.notePapers+'책형']].map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')+'</dl>'+
    '<p>개별 등록한 정답지 '+totals.storedAnswerPdfs+'개 중 연결 대기 '+totals.unlinkedAnswerPdfs+'개 · 해설지 '+totals.storedSolutionPdfs+'개 중 연결 대기 '+totals.unlinkedSolutionPdfs+'개</p>'+
    '<h3>과목별 보유량</h3>'+Object.entries(subjects).map(([sub,v])=>'<p>'+esc(sub)+' · 시험 '+v.papers+'개 · 공개 정답 '+v.officialAnswers+'문항 · 해설 '+v.explained+'문항</p>').join('')+
    '<details><summary>책형 연결 확인 '+totals.holds+'건</summary>'+[...resources.holds].map(([id,h])=>'<p>'+esc(materials.byId.get(id)?.title)+' · '+esc(h.reason)+'<br><small>'+esc(h.candidates.map(p=>p.title+' '+p.form+'형').join(' / '))+'</small></p>').join('')+'</details>'+
    (totals.unreadable?'<p>저장 파일을 확인할 책형 '+totals.unreadable+'개</p>':'')+
    '<div class="row"><button id="res-diagnostic">시험지별 진단 JSON 저장</button><button id="res-recheck">미확정 원본 대조</button><button id="res-legacy">개별 PDF 연결 관리</button></div>';
  box.querySelector('#res-diagnostic').onclick=guard(async e=>{
    const button=e.currentTarget,line=panel.querySelector('[role=status]'),message=line.textContent;
    button.disabled=true;
    try{
      const {deviceInventory}=await import('./resource-inventory.js');
      const papers=await deviceInventory(s,docs,resources,materials,{active,progress:(i,n)=>{line.textContent='기기의 정답·해설 대조 '+i+' / '+n}});
      if(papers&&active()){
        const sources=inventorySources(s.documents,resources,materials,papers);
        download(new Blob([JSON.stringify({...report,version:2,papers,...sources})],{type:'application/json'}),'Yu-study-연결진단.json');
      }
    }finally{button.disabled=false;line.textContent=message}
  });
  box.querySelector('#res-legacy').onclick=guard(async()=>{const {coverage}=await import('./material-ui.js');return coverage(materialIndex(s.documents),'',refresh)});
  box.querySelector('#res-recheck').onclick=guard(async e=>{
    e.currentTarget.disabled=true;
    const line=panel.querySelector('[role=status]');line.textContent='미확정 원본을 확인하고 있습니다.';
    const result=await verifyOrders(s,{scan:true,active,progress:(i,n)=>line.textContent='문항·선지 대조 '+i+' / '+n});
    if(!panel.isConnected)return;
    await refresh();await showResourceAudit(refresh);notice('문항 대조 '+result.checked+'건 · 순서 일치 '+result.found+'건 · 읽기 실패 '+result.unreadable+'건');
  });
}
