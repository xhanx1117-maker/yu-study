import {bookletGroups,collapseBooklets} from './booklet-views.js';
import {localAnswers,printedAnswerTable,questionAnswer} from './reading-answers.js';
import {printedSolutionPages} from './printed-pages.js';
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
import {readingBookletRows} from './reading-booklet.js';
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
  const out=['<button data-resource="notes" title="'+esc(resourceAnswerTitle(count,total))+'">정답·해설'+(notes?' <small>'+notes+'/'+total+'</small>':'')+'</button>'];
  if(files?.length>1)out.push('<button data-resource="copies">관련 원본 '+files.length+'개</button>');
  const ref=publicSolution(p||d);
  if(ref)out.push('<a class="publisher-link" href="'+esc(ref[5])+'" target="_blank" rel="noopener noreferrer" aria-label="'+esc(ref[4])+' 공개 해설 출처 열기">공개 해설 출처 ↗</a>');
  return out.join('');
}

async function printEntries(title,entries,type,count,subject){
  const {handout}=await import('./handout.js');const file=await handout(title,entries);download(file,file.name);await logOutput(type,count,[subject],undefined,{title});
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
  const [rows,external,keyFile]=await Promise.all([p?bankQuestions(p,{verifyReading:true,notes:s.studyNotes}).catch(error=>{dataError=error.message;return []}):[],!p&&d.externalRegions?get('meta','auto-regions:'+d.id+':'+d.hash):null,
    keyHash?transaction(['files'],'readonly',({files},read,done)=>read(files.getKey(keyHash),done)):null]);
  const byNum=new Map(readingBookletRows(rows).map(q=>[q.number,q]));
  const rawByNum=new Map(rows.map(q=>[q.number,q]));
  const material=materialIndex([...s.documents,...index.virtual]),group=linkedCardGroup(d,index,material);
  const mapped=rows.length===(p?.count||d.count)&&rows.every(q=>q.answer)?new Map():await localAnswers(d,group).catch(()=>new Map());
  const printed=p?null:await printedAnswerTable(d,group).catch(()=>null);
  const printedSolution=await printedSolutionPages(d,group,printed).catch(()=>null);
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
  const available=Array.from({length:p?.count||d.count},(_,i)=>i+1);
  const readable=readableNoteNumbers(notes,available.length);
  const themeList=new Map(themes({schemaVersion:1,books:s.books}).map(t=>[t.id,t]));
  const tags=new Map((s.bankTags||[]).map(tag=>[tag.id,tag]));
  const questionRows=available.map(number=>{
    const items=Array.from(notes.get(number)?.values()||[]),q=byNum.get(number);
    const local=localQuestions.get(number),detected=d.detected?.[number]||external?.[number];
    const crop=local?.regions?.length?local:detected?.regions?.length?detected:local?.text?local:detected;
    const tag=q&&tags.get(q.id),theme=themeList.get(tag?.theme||local?.theme);
    const labels=[theme&&[theme.number,theme.title].filter(Boolean).join(' '),tag?.concept,tag?.difficulty].filter(Boolean);
    const answer=questionAnswer(rawByNum.get(number),mapped.get(number),manualAnswers.get(number),d.generatedItem,items);
    return {number,q,items,local,crop,labels,answer};
  });
  const caption=[p?.date,d.schedule,p?.section,p?.agency,bookletLabel(form)].filter(Boolean).join(' · ');
  const panel=modal('<h2>'+esc(paperDisplayTitle(d,p))+'</h2>'+(caption?'<p class="section-meta">'+esc(caption)+'</p>':'')+
    '<div id="res-body"></div>'),body=panel.querySelector('#res-body');
  panel.closest('dialog').dataset.presentation='document';
  const keyDetails=questionRows.map(({number,answer})=>'<p class="sub">'+esc([number+'번',answer.status||'미확보',
    answer.source,answer.crosscheck,...(answer.warnings||[])].filter(Boolean).join(' · '))+'</p>').join('');
  const sourceLinks=p?.track==='psat-verbal'?[
    ['문제지',p.sourceUrl],['사이트 정답',p.answerSourceUrl],['공식 최종정답',p.finalSourceUrl],
    ['정답 원본',p.finalSourceRecord],['시험일 공고',p.dateSourceUrl],['시행 기관',p.agencySourceUrl]
  ].filter(([,url])=>url).map(([label,url])=>'<p class="sub">'+esc(label+' · '+url)+'</p>').join(''):'';
  const solutionFiles=(group?.solutions||[]).map(key=>'<button data-linked-file="'+esc(key.id)+'">해설 원본 · '+esc(key.title)+'</button>').join('');
  const printedGrid=printed?'<section aria-label="원문 번호 정답표"><h3>원문 번호 정답표</h3><p class="section-meta">'+
    esc(printed.status+' · '+printed.first+'~'+printed.last+'번 · '+printed.numbers.size+'문항')+
    (printedSolution?' · 문항을 누르면 해당 해설을 엽니다.':'')+
    '</p><div class="answer-grid printed-key">'+Array.from(printed.numbers).sort((a,b)=>a[0]-b[0]).map(([n,value])=>{
      const cell='<small>'+n+'번</small><strong>'+esc(value.split(',').map(v=>'①②③④⑤'[Number(v)-1]).join('·'))+'</strong>';
      const page=printedSolution?.pages.get(n);
      return page?'<button data-printed-number="'+n+'" aria-label="'+esc(n+'번 정답 '+value+' · 해설 PDF '+page+'쪽 열기')+'">'+cell+'</button>':'<div>'+cell+'</div>';
    }).join('')+
    '</div></section>':'';
  const manuscriptLabel='제작 시 대조한 출제 당시 정답';
  const originalLabel='개인 해설 · 원본 대조';
  const manuscriptLegend=questionRows.some(r=>r.answer.status===manuscriptLabel)?
    '<p class="section-meta">대조 · 해설을 만들 때 확인한 출제 당시 정답</p>':'';
  const originalLegend=questionRows.some(r=>r.answer.status===originalLabel)?
    '<p class="section-meta">원본 · 개인 해설 작성 시 시험지와 최종정답표를 대조한 문항</p>':'';
  body.innerHTML=(dataError?'<p role="status">문항 데이터 확인 필요 · '+esc(dataError)+'</p>':'')+
    (checkHint?'<p class="sub">정답 연결 확인 · '+esc(checkHint)+'</p>'+candidateList:'')+
    printedGrid+(printed?'<details><summary>기존 자료실 번호와 정답</summary>':'')+
    '<h3>'+(printed?'자료실 번호':'정답표')+'</h3>'+manuscriptLegend+originalLegend+'<div class="answer-grid resource-key">'+questionRows.map(({number,answer})=>{
      const label=answer.status||'미확보',value=String(answer.answer||'');
      const final=['공개 정답','공식 최종 정답'].includes(label);
      const symbol=value.normalize('NFKC').replace(/[1-9]/g,n=>'①②③④⑤⑥⑦⑧⑨'[Number(n)-1]);
      // Preserve nonnumeric published decisions, including a voided question.
      const display=/^[1-9,·/및와과+\s]+$/u.test(value.normalize('NFKC'))?symbol:value;
      const compact=label===manuscriptLabel?'대조':label===originalLabel?'원본':label;
      return '<button data-number="'+number+'" data-key-grade="'+(final?'final':label===originalLabel?'compared':'other')+'" aria-label="'+esc(number+'번 · '+label+' · '+(value||'—'))+'"><small>'+number+'번</small><strong>'+esc(display||'—')+'</strong>'+
        (final?'':'<span>'+esc(compact)+'</span>')+'</button>';
    }).join('')+'</div>'+(printed?'</details>':'')+'<details class="resource-originals"><summary>원본·출처 및 인쇄</summary>'+
    '<div class="row"><button id="res-print">정답표 A4 PDF</button>'+
    (readable.size?'<button id="res-print-notes">해설집 A4 PDF</button>':'')+fileButtons+solutionFiles+
    (keyFile?'<button id="res-original">공식 정답 원본 PDF</button>':p?.officialEvidenceHash?'<button id="res-evidence">공식 정답 공고 원문 저장</button>':
      keyHash?'<small>기기에 공식 정답 PDF 원본 없음</small>':'')+'</div>'+sourceLinks+keyDetails+'</details>'+
    (available.length?'<div class="resource-navigation"><label>문항 선택<select id="res-number">'+available.map(n=>
      '<option value="'+n+'">'+n+'번'+(readable.has(n)?' · 해설 있음':'')+'</option>').join('')+'</select></label></div>':'')+
    questionRows.map(({number,q,items,local,crop,labels,answer})=>'<section class="resource-question" data-reading-number="'+number+'" aria-labelledby="res-question-'+number+'">'+
      '<h3 id="res-question-'+number+'">'+number+'번</h3>'+(labels.length?'<p class="section-meta">'+esc(labels.join(' · '))+'</p>':'')+
      readingHtml(answer,items,explanationState(index,d,group,local?.solution?.doc),{originalContent:'<div data-source-slot></div>',parts:q?.parts,text:crop?.text||''})+'</section>').join('');

  // Decode and paint an original only when its own disclosure is opened.
  for(const original of body.querySelectorAll('.reading-original'))original.ontoggle=guard(async()=>{
    if(!original.open||!original.isConnected)return;
    original.ontoggle=null;
    const {number,q,items,local,crop}=questionRows[Number(original.closest('[data-reading-number]').dataset.readingNumber)-1];
    const slot=original.querySelector('[data-source-slot]');
    if(q){
      const hasRegions=items.some(n=>n.originalRegions?.length);
      const stem=q.parts.slice(0,3).filter(Boolean).map(t=>'<div class="source-block">'+sourceHtml(t,hasRegions)+'</div>').join('');
      const choices=q.parts.slice(3).map((t,i)=>t||items.find(n=>n.originalChoices?.[i])?.originalChoices[i]);
      slot.innerHTML='<article class="question-read">'+stem+'<ol>'+choices.map((t,i)=>t?'<li value="'+(i+1)+'">'+sourceHtml(t)+'</li>':'').join('')+'</ol>'+
        (q.visual&&(d.hash||p?.pdfHash)?'<button data-original-number="'+number+'">그림·표가 있는 원본 열기</button>':'')+'</article>';
    }else if(crop?.regions?.length){
      slot.className='crops';
      const {renderRegions}=await import('./notebook-detail.js');
      if(slot.isConnected)await renderRegions(slot,{doc:s.documents.find(doc=>doc.id===local?.doc)||d,question:{...crop,number}});
    }else slot.textContent=crop?.text||'문제 원문은 연결된 PDF에서 확인하세요.';
    await paintReadingOriginal(original,items);
  });
  const select=body.querySelector('#res-number');
  const goTo=select?bindReadingPosition(panel,select):()=>{};
  panel.onclick=guard(async e=>{
    const b=e.target.closest('button');
    if(!b)return;
    if(b.dataset.printedNumber){
      const page=printedSolution?.pages.get(Number(b.dataset.printedNumber));
      if(!page)return;
      panel.closest('dialog').close();return open(printedSolution.id,d.id,undefined,page);
    }
    if(b.dataset.number)return goTo(Number(b.dataset.number));
    const fileId=b.dataset.answerFile||b.dataset.linkedFile;
    if(fileId){
      const owner=material.parents.get(fileId)?.find(parent=>index.originalsFor(d).some(copy=>copy.id===parent.id));
      panel.closest('dialog').close();return open(fileId,owner?.id||d.id);
    }
    if(b.dataset.originalNumber){
      const id=d.bankOnly?await (await import('./official-bank.js')).registerBankPaper(p):d.id;
      panel.closest('dialog').close();return open(id,undefined,Number(b.dataset.originalNumber));
    }
    if(b.id==='res-evidence'||b.id==='res-original'){
      const evidence=b.id==='res-evidence',file=await get('files',evidence?p.officialEvidenceHash:keyHash);
      if(!file)throw Error('원본 파일을 확인해 주세요.');
      return download(evidence?new Blob([file],{type:'text/plain'}):file,title+(evidence?' 정답 공고 원문.txt':' 공식 정답.pdf'));
    }
    if(b.id==='res-print'){
      if(printed){
        const lines=[...printed.numbers].sort((a,b)=>a[0]-b[0]).map(([n,a])=>n+'번　'+a);
        return printEntries([title,bookletLabel(form),'원문 번호 정답표'].filter(Boolean).join(' '),[{heading:printed.status,lines}],'정답표',lines.length,d.subject);
      }
      const lines=questionRows.map(({number,answer})=>[number+'번',answer.answer||'—',answer.status||'미확보',answer.source].filter(Boolean).join('　'));
      if(p?.track==='psat-verbal')lines.unshift('정답 출처 · '+[p.answerSourceUrl,p.finalSourceUrl,p.finalSourceRecord].filter(Boolean).join(' · '));
      return printEntries([title,bookletLabel(form),'정답표'].filter(Boolean).join(' '),[{heading:caption,lines}],'정답표',available.length,d.subject);
    }
    if(b.id==='res-print-notes'){
      const attempts=s.sessions.filter(a=>localIds.has(a.doc)&&a.grading).sort((a,b)=>b.grading.updated.localeCompare(a.grading.updated));
      const entries=questionRows.flatMap(({number,q,items,answer})=>{
        const last=attempts.find(a=>a.grading.confirmed||a.grading.wrong.includes(number)||a.grading.details?.[number]);
        return items.map(item=>({heading:number+'번',original:item,lines:explanationBlocks(item,q?.answer?answer:{...q,...answer},
          {includeStem:true,grade:lastGradeText(last,number)})}));
      });
      const covered=questionRows.filter(row=>row.items.some(n=>n.personalExplanation)).length;
      const pending=questionRows.filter(row=>!row.items.some(n=>n.personalExplanation)).map(row=>row.number);
      if(pending.length)entries.unshift({heading:'개인 해설 수록 범위',lines:['전체 '+available.length+'문항 중 개인 해설 '+covered+'문항',
        '개인 해설 미등록 · '+pending.join(', ')+'번']});
      const edition=covered?'Yu: study 개인 학습 해설':'Yu: study 저장 해설';
      return printEntries(edition+' · '+[title,form].filter(Boolean).join(' '),entries,'문항별 해설',readable.size,d.subject);
    }
  });
  if(mode==='notes'&&available.includes(Number(initial)))goTo(Number(initial));
}

function bindReadingPosition(panel,select){
  const scroller=panel.closest('.modal-panel'),dialog=panel.closest('dialog');
  const nav=select.closest('.resource-navigation'),sections=Array.from(panel.querySelectorAll('[data-reading-number]'));
  const control=new AbortController();
  // offsetTop and scrollTop share the panel's unscaled layout coordinates,
  // including while WebKit animates the first frame of the dialog.
  const inset=()=>parseFloat(getComputedStyle(scroller).paddingTop)+nav.offsetHeight+4;
  let target=null,settling=0;
  function align(){
    if(!target||!panel.isConnected)return;
    scroller.scrollTop=target.offsetTop-inset();
    select.value=target.dataset.readingNumber;
  }
  function release(){cancelAnimationFrame(settling);settling=0;target=null}
  function mark(){
    if(target){align();return}
    // Locate the last heading above the sticky number chooser. No question is re-rendered while scrolling.
    let lo=0,hi=sections.length;
    // The heading has top padding; a few pixels of font/layout settling still
    // leave it fully visible below the chooser on both iOS orientations.
    const line=scroller.scrollTop+inset()+8;
    while(lo<hi){
      const mid=Math.floor((lo+hi)/2);
      if(sections[mid].offsetTop<=line)lo=mid+1;
      else hi=mid;
    }
    select.value=String(Math.max(1,lo));
  }
  const cleanup=()=>{release();control.abort();size.disconnect();replacement.disconnect()};
  const size=new ResizeObserver(()=>{
    const tail=Math.max(0,scroller.clientHeight-inset());
    panel.style.setProperty('--reading-last-height',tail+'px');mark();
  });
  const replacement=new MutationObserver(()=>{if(!panel.isConnected)cleanup()});
  replacement.observe(scroller,{childList:true});
  size.observe(scroller);size.observe(nav);
  dialog.addEventListener('close',cleanup,{signal:control.signal});
  scroller.addEventListener('scroll',mark,{passive:true,signal:control.signal});
  for(const event of ['wheel','touchstart','pointerdown','keydown'])scroller.addEventListener(event,release,{passive:true,signal:control.signal});
  function goTo(number){
    const current=sections[number-1];
    if(!current)return;
    panel.style.setProperty('--reading-last-height',Math.max(0,scroller.clientHeight-inset())+'px');
    release();target=current;align();
    // WebKit may size the dialog after showModal and the first ResizeObserver delivery.
    // Keep a direct jump aligned through that layout, then resume scroll tracking.
    settling=requestAnimationFrame(()=>{align();settling=requestAnimationFrame(()=>{align();release()})});
  }
  select.onchange=()=>goTo(Number(select.value));
  return goTo;
}

export async function showResourceAudit(refresh){
  const s=await state(),resources=await resourcesFor(s),all=[...s.documents,...resources.virtual];
  const materials=materialIndex(all),docs=all.filter(d=>!d.deleted&&!resources.aliases.has(d.id)&&!resources.exactCopies.has(d.id)&&materialKind(d)==='문제지');
  const panel=modal('<h2>학습 자료 연결</h2><p class="sub">원본 파일, 공식 문항 정답과 저장한 해설을 책형별로 확인합니다.</p><p role="status">정답 확인 중…</p><div id="resource-audit"></div>');
  const active=()=>panel.isConnected&&panel.closest('dialog').open;
  const map=await summaries();
  const {automaticBooklets}=await import('./automatic-booklet-store.js');
  const [automatic]=await Promise.all([automaticBooklets(s,{active}).catch(()=>[]),fillSummaries([...resources.byPaper.values()],map,active)]);
  if(!active())return;
  const rows=docs.map(d=>({d})),booklets=bookletGroups(rows,s,resources,map,automatic);
  const representatives=collapseBooklets(rows,booklets).map(({d})=>d);
  const totals={papers:representatives.length,alternateBooklets:docs.length-representatives.length,bank:resources.byPaper.size,linked:resources.local.size,aliases:resources.aliases.size,final:0,preliminary:0,reviewAnswers:0,unreadable:0,answerPdf:0,solutionPdf:0,notePapers:0,noteQuestions:0,holds:resources.holds.size};
  for(const [kind,total,unlinked] of [['정답지','storedAnswerPdfs','unlinkedAnswerPdfs'],['해설지','storedSolutionPdfs','unlinkedSolutionPdfs']]){
    const files=s.documents.filter(d=>!d.deleted&&materialKind(d)===kind);
    totals[total]=files.length;totals[unlinked]=files.filter(d=>!materials.parents.has(d.id)).length;
  }
  const subjects={},reasons={};
  for(const d of representatives){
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
  panel.querySelector('[role=status]').textContent='대표 시험 '+totals.papers+'개 · 검증된 다른 책형 '+totals.alternateBooklets+'개 · 기존 원본 연결 '+totals.linked+'개 · 관련 원본 '+totals.aliases+'개';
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
        for(const entry of papers){
          const representative=booklets.get(entry.id)?.representative.id;
          if(representative&&entry.id!==representative){
            entry.duplicateBookletOf=representative;entry.excludeFromExplanationBackfill=true;
          }
        }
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
