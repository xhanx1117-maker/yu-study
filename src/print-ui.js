import {printMarker} from './printed-ui.js';
import {printKey,editionHint} from './printed-state.js';
import {originalPapers,practiceBook} from './practice-print.js';
import {roundPrintCopy} from './round-header.js';
import {checkSessionOrder} from './session-format.js';
import {materialKind} from './materials.js';
import {change,get as readStored} from './db.js';
import {cachePrintSources} from './print-review.js';
import {logOutput} from './output-log.js';
import {bindPdfPrint} from './pdf-print-actions.js';
import {$,esc,on,modal,notice,markModalSaved,mayLeaveModal} from './ui.js';
import {orders,sortRows} from './notebook-model.js';
import {printSettings,layouts} from './workbook-layout.js';
import {prepareWorkbook,renderArea} from './workbook-source.js';
import {writeWorkbook} from './export.js';
import {openPdf} from './pdf.js';
import {cropProblem,regionRecord,usableRegion} from './region-records.js';
import {wrongPeriods as periodChoices,wrongDateRange,datedNotebookRows,workbookRowKey} from './workbook-selection.js';
import {studyDay} from './study-events.js';
import {lifetime} from './practice-dialog.js';
import {isDrillPack} from './korean-drill-ui.js';
import {paperBoard} from './ipad-host.js';
import {launchSheet} from './workbook-ui.js';
import {examSource} from './admin-form.js';

const toggles={divider:'중앙 구분선',balance:'마지막 쪽 두 단 높이 맞추기',source:'원본 시험 출처',number:'출처에 원문 번호 표시',serial:'출력 순서로 번호 매기기',theme:'교재 테마',bookPage:'교재 페이지',
  sections:'테마별로 묶고 제목 표시',count:'누적 오답 횟수',memo:'개인 메모',answers:'연결된 정답·해설을 부록에 포함'};
function select(id,values,current){
  return '<select id="'+id+'">'+Object.entries(values).map(([key,name])=>'<option value="'+key+'" '+(key===current?'selected':'')+'>'+name+'</option>').join('')+'</select>';
}

export function openPrint(archive,rows,filters,{readFile:loadFile,saveSettings=true,title:customTitle,origin,onStored,onGraded,wrongPeriods=false,resources,keepOnOutput=false,blindMock=false,daily,searchArchive}={}){
  const excluded=rows.filter(row=>materialKind(row.doc)!=='문제지').length;
  rows=rows.filter(row=>materialKind(row.doc)==='문제지');
  if(!rows.length)return notice(excluded?'현재 선택에는 순수 문제지 문항이 없습니다.':'출력할 문항이 없습니다.');
  const {numbering}=filters;
  // Library search also auto-stores its PDF, but returns to the search
  // selection. Only a grading flow can refresh the view after marking it.
  const directGrading=Boolean(daily||numbering||(keepOnOutput&&onGraded));
  const batchSize=daily?.batchSize>0&&daily.batchSize<rows.length?daily.batchSize:0;
  const drillFormat=!batchSize&&isDrillPack(daily?.training,rows);
  const trainingForm=Boolean(daily?.training&&!batchSize&&!drillFormat);
  const adminFormat=trainingForm||filters.reconstructed&&rows.some(row=>examSource(row.doc));
  if(numbering)checkSessionOrder(numbering,rows.map(row=>row.doc.subject));
  const originals=originalPapers(rows,numbering),allOriginal=originals.length>0&&originals.length*25===rows.length;
  const fixed=blindMock||Boolean(filters.preserveSources),opts=printSettings(archive.printSettings);
  const hiddenHints=blindMock?{theme:false,bookPage:false,memo:false,count:false,source:false,number:false}:{};
  if(archive.printSettings?.settingsVersion!==3)Object.assign(opts,{serial:true,number:false});
  if(fixed)Object.assign(opts,{mode:'two',orientation:'portrait',order:'current',divider:true,number:false,source:true,memo:false,serial:true,sections:false,answers:false});
  const tags=new Map((archive.bankTags||[]).map(t=>[t.id,t]));
  const crops=new Map(rows.map(row=>{
    const record=regionRecord(row.doc,row.question);
    return [row.id,{issue:cropProblem(row.doc,row.question.number,record),pages:record.regions?.length&&record.regions.every(usableRegion)}];
  }));
  let targets=[],missing=[];
  const subjects=[...new Set(rows.map(r=>r.doc.subject).filter(Boolean))];
  const themes=rows.flatMap(r=>r.linked),theme=filters.themeIds?.length===1 && themes.find(t=>t.id===filters.themeIds[0]);
  const group=theme?[theme.number,theme.title].filter(Boolean).join(' '):
    filters.chapter?themes.find(t=>t.chapterId===filters.chapter)?.chapterTitle:
    filters.part?themes.find(t=>t.partId===filters.part)?.partTitle:'';
  const title=customTitle||[filters.subject||subjects.join('·'),group,'오답 문제집'].filter(Boolean).join(' · ');
  const today=studyDay(new Date()),initialPeriod=periodChoices.includes(filters.period)?filters.period:'전체 기간';
  const periodControls=wrongPeriods?'<div class="print-grid"><label>오답 기록 기간 (한국시간)'+select('print-period',Object.fromEntries(periodChoices.map(p=>[p,p])),initialPeriod)+'</label>'+
    '<label>같은 문항'+select('print-repeats',{once:'한 번만 출력',each:'오답 발생 회차별로 출력'},'once')+'</label></div>'+
    '<div id="print-date-fields" hidden><div class="print-grid"><label>시작일<input type="date" id="print-start" placeholder="YYYY-MM-DD" value="'+esc(filters.start||today)+'"></label><label>종료일<input type="date" id="print-end" placeholder="YYYY-MM-DD" value="'+esc(filters.end||today)+'"></label></div></div>':'';
  const section=modal('<h2>시험지형 PDF 출력</h2><p><strong>'+esc(title)+'</strong> · A4</p>'+periodControls+
    '<p id="print-count" role="status"></p>'+
    (batchSize?'<p class="sub">'+batchSize+'문항씩 '+Math.ceil(rows.length/batchSize)+'회분을 한 파일로 만들어요. 각 회는 새 쪽의 1번부터 시작하고 따로 채점할 수 있어요.</p>':
    daily?'<p class="sub">저장하거나 공유하면 맞춤 문제지에 보관돼요. 출력한 번호대로 채점하세요.</p>':
    numbering?'<p class="sub">'+(subjects.length===1?esc(subjects[0])+' ':'과목마다 ')+'1~'+rows.length/subjects.length+'번으로 표시해요. 인쇄된 순서대로 채점하세요.</p>':
    blindMock?'<p class="sub">실전용으로 출력합니다. 교재 테마, 출처, 메모와 정답은 추가하지 않습니다. 출력된 연속 번호로 채점하세요.</p>':'')+
    (excluded?'<small>정답·해설 등 다른 자료의 기존 오답 '+excluded+'문항은 본문에서 제외했습니다.</small>':'')+
    (drillFormat?'<label class="tick"><input id="print-korean-drill" type="checkbox" checked>동형모의고사 서식</label>'+
      '<p class="sub">A4 두 단에 지문과 선택지를 구분해 배치해요. 직접 설정하려면 체크를 해제하세요.</p>':'')+
    (adminFormat?'<label class="tick"><input id="print-admin-form" type="checkbox" checked>'+(trainingForm?'':'기출 재구성 ')+'동형모의고사 서식</label>'+
      '<p class="sub">A4 세로 두 단에 풀이 순서대로 번호를 매겨요. 출처와 원문 번호는 문항 해설에서 확인할 수 있어요.</p>':'')+
    (originals.length?'<label class="tick"><input id="print-authored" type="checkbox" checked>'+esc(originals.map(d=>d.subject).join('·'))+' 원본 배치 유지</label>'+
      '<p id="authored-hint" class="sub">'+(allOriginal?'원본대로 인쇄해요. 배치를 바꾸려면 선택을 해제하세요.':'아래 설정은 기출로 구성한 과목에만 적용돼요.')+'</p>':'')+
    '<div id="print-layout"><div class="print-grid"><label>레이아웃'+select('print-mode',fixed?Object.fromEntries(Object.entries(layouts).filter(([key])=>key!=='original')):layouts,opts.mode)+'</label><label>용지 맞춤 기준 배율 (%)<input id="print-scale" type="number" min="50" max="150" value="'+opts.scale+'"></label></div>'+
    '<details class="print-more"><summary>출력 세부 설정</summary><div class="print-grid"><label>용지 방향'+select('print-orientation',{portrait:'세로',landscape:'가로'},opts.orientation)+'</label><label>페이지 여백 (mm)<input id="print-margin" type="number" min="5" max="24" value="'+opts.margin+'"></label>'+
    '<label>문항 간격'+select('print-gap',Object.fromEntries([...new Set([2,3,6,opts.gap])].sort((a,b)=>a-b).map(n=>[n,({2:'좁게',3:'기본',6:'넓게'}[n]||'사용자 지정')+' · '+n+' mm'])),String(opts.gap))+'</label><label>정렬'+select('print-order',fixed?{current:'확정한 문항 순서'}:{current:'현재 목록 순서',...orders},opts.order)+'</label></div>'+
    '<div class="print-checks">'+Object.entries(toggles).filter(([k])=>!fixed||!(['sections','answers','serial'].includes(k)||Object.hasOwn(hiddenHints,k))).map(([k,v])=>'<label><input data-option="'+k+'" type="checkbox" '+(opts[k]?'checked':'')+'> '+v+'</label>').join('')+'</div></details></div>'+
    '<div id="print-missing" hidden>'+(fixed?'<p id="missing-label"></p>':'<label class="tick"><input id="skip-missing" type="checkbox"><span id="missing-label"></span></label>')+'<small id="missing-examples"></small></div>'+
    '<div class="row"><button id="make-proof" class="primary">미리보기 생성</button><button id="stop-print" hidden>생성 취소</button></div>'+
    '<div class="proof-heading"><div><strong>'+esc(title)+'</strong><p id="print-status" role="status" tabindex="-1"></p></div><button id="proof-settings" hidden>출력 설정</button></div><progress id="print-meter" hidden></progress><div id="proof-result"></div>',{protectEdits:true});
  section.classList.add('print-panel');
  const dialog=$('#modal'),panel=section.closest('.modal-panel'),settings=$('#proof-settings',section);
  function proofStep(preview){
    section.dataset.step=preview?'preview':'settings';
    const heading=preview?$('#print-status',section):section.querySelector('h2');
    heading.tabIndex=-1;heading.focus({preventScroll:true});
    panel.scrollTop=0;
  }
  on('proof-settings',()=>{
    $('#make-proof',section).textContent='미리보기로 돌아가기';
    proofStep(false);
  });
  let controller,proof,url,renderController,revision=0,index=1,readyFile;
  const authored=$('#print-authored',section),drill=$('#print-korean-drill',section),admin=$('#print-admin-form',section);
  function updateSelection(){
    $('#print-layout',section).hidden=Boolean(admin?.checked||drill?.checked||allOriginal&&authored.checked);
    if(admin)admin.closest('label').nextElementSibling.hidden=!admin.checked;
    if(drill)drill.closest('label').nextElementSibling.hidden=!drill.checked;
    if(authored)$('#authored-hint',section).hidden=!authored.checked;
    $('[data-option="balance"]',section).closest('label').hidden=$('#print-mode',section).value!=='two';
    let selection=rows,range=null,period='',occurrences=0,unique=0;
    if(wrongPeriods){
      period=$('#print-period',section).value;
      $('#print-date-fields',section).hidden=period!=='직접 기간 지정';
      try{
        range=wrongDateRange(period,$('#print-start',section).value,$('#print-end',section).value);
      }catch(error){
        targets=[];missing=[];
        $('#print-count',section).textContent=error.message;$('#make-proof',section).disabled=true;$('#print-missing',section).hidden=true;return;
      }
      const matched=datedNotebookRows(rows,range,false);
      occurrences=matched.reduce((n,r)=>n+(r.matchedEvents||r.events).length,0);
      unique=new Set(matched.map(r=>workbookRowKey(r,resources,tags,false))).size;
      selection=range?sortRows(matched,filters.sort):matched;
      if($('#print-repeats',section).value==='each')selection=datedNotebookRows(selection,range,true);
    }
    targets=[];missing=[];
    const seen=new Map(),original=$('#print-mode',section).value==='original';
    for(const row of selection){
      const crop=crops.get(row.id),hasRegion=original?crop.pages:!crop.issue;
      if(!wrongPeriods){(hasRegion?targets:missing).push(row);continue}
      const key=workbookRowKey(row,resources,tags,false);
      const previous=seen.get(key);
      if(!previous||!previous.hasRegion&&hasRegion)seen.set(key,{row,hasRegion});
    }
    for(const {row,hasRegion} of seen.values())(hasRegion?targets:missing).push(row);
    const total=targets.length+missing.length;
    const skip=$('#skip-missing',section)?.checked;
    const shown=skip?targets.length:total;
    $('#print-count',section).textContent=(wrongPeriods?period+(range?' ('+range.join(' ~ ')+')':'')+' · 고유 '+unique+'문항 · 오답 발생 '+occurrences+'회 · ':'')+'출력 대상 '+shown+'문항';
    $('#print-missing',section).hidden=!missing.length;
    $('#missing-label',section).textContent=fixed?'문항 영역 확인 필요 · '+missing.length+'문항. 원본에서 영역을 지정한 뒤 이 권을 다시 여세요.':'원문 영역 확인이 필요한 '+missing.length+'문항 제외';
    $('#missing-examples',section).textContent=missing.map(r=>r.doc.title+' '+r.question.number+'번 ('+crops.get(r.id).issue+')').join(', ');
    $('#make-proof',section).disabled=!targets.length||Boolean(missing.length&&(fixed||!skip));
  }
  updateSelection();
  function discard(){
    controller?.abort();
    renderController?.abort();renderController=null;
    if(proof){proof.destroy().catch(()=>{});proof=null}
    if(url){URL.revokeObjectURL(url);url=null}readyFile=null;
    settings.hidden=true;
    delete section.dataset.step;
    $('#make-proof',section).textContent='미리보기 생성';
    const result=$('#proof-result',section);
    const canvas=result?.querySelector('canvas');if(canvas)canvas.width=canvas.height=1;
    result?.replaceChildren();
  }
  function abort(){revision++;discard();section.removeEventListener('change',optionChanged);section.removeEventListener('input',liveInput)}
  lifetime(section).addEventListener('abort',abort,{once:true});
  function optionChanged(e){
    if(e.target.id==='proof-round')return;
    if(readyFile){discard();$('#print-status').textContent='설정이 변경되었습니다. 미리보기를 다시 생성하세요.'}
    if(['print-period','print-start','print-end','print-repeats','skip-missing','print-mode','print-authored','print-korean-drill','print-admin-form'].includes(e.target.id))updateSelection();
  }
  function liveInput(e){
    // Engines without a native date picker expose type="date" as text.
    if(e.target.matches('input[type=number],input[type=date]'))optionChanged(e);
  }
  section.addEventListener('change',optionChanged);
  section.addEventListener('input',liveInput);
  on('stop-print',()=>{
    controller?.abort();
    renderController?.abort();
  });
  function busy(active){
    section.setAttribute('aria-busy',String(active));
    section.querySelectorAll('select,input,#make-proof').forEach(el=>el.disabled=active||Boolean(origin&&readyFile));
    $('#stop-print').hidden=!active;$('#print-meter').hidden=!active;
  }
  function progress(label,n,total){$('#print-status').textContent=label+' · '+n+' / '+total;const m=$('#print-meter');m.max=Math.max(1,total);m.value=n}
  async function display(){
    const doc=proof,which=index;
    if(!doc)return;
    renderController?.abort();const rendering=new AbortController();renderController=rendering;
    try{
      const p=await doc.getPage(which),canvas=await renderArea(p,{x:0,y:0,w:1,h:1},1.4,rendering.signal,1300000,doc);
      if(proof!==doc||index!==which||!dialog.open||!section.isConnected||rendering.signal.aborted){
        canvas.width=canvas.height=1;return;
      }
      const host=$('#proof-canvas',section),old=host.querySelector('canvas');
      canvas.setAttribute('aria-label','A4 미리보기 '+which+'쪽');
      host.replaceChildren(canvas);if(old)old.width=old.height=1;
      $('#proof-page',section).textContent=which+' / '+doc.numPages;
      $('#proof-prev',section).disabled=which===1;$('#proof-next',section).disabled=which===doc.numPages;p.cleanup();
    }catch(error){if(!rendering.signal.aborted)throw error}
  }
  on('make-proof',async()=>{
    if(readyFile&&section.dataset.step==='settings'){proofStep(true);return}
    discard();
    updateSelection();if($('#make-proof',section).disabled)return;
    const fields=['scale','margin','gap'];
    if(!$('#print-layout',section).hidden&&fields.some(k=>!$('#print-'+k).reportValidity()||!$('#print-'+k).value))return;
    if(missing.length&&(fixed||!$('#skip-missing').checked)){$('#print-status').textContent=fixed?'확정한 문항을 모두 출력하려면 원본 영역을 먼저 지정하세요.':'미지정 문항을 제외하거나 원본에서 영역을 지정하세요.';return}
    if(!targets.length){$('#print-status').textContent='출력 가능한 문항 영역이 없습니다.';return}
    const selected={settingsVersion:3,mode:$('#print-mode').value,orientation:$('#print-orientation').value,order:$('#print-order').value};
    for(const key of fields)selected[key]=Number($('#print-'+key).value);
    section.querySelectorAll('[data-option]').forEach(el=>{selected[el.dataset.option]=el.checked});
    if(fixed)Object.assign(selected,{order:'current',serial:true,sections:false,answers:false},hiddenHints);
    const token=++revision;controller=new AbortController();const signal=controller.signal;busy(true);
    try{
      const config={...filters,blindMock,training:daily?.training,adminForm:admin?.checked};
      const readFile=cachePrintSources(loadFile||((key)=>readStored('files',key)),signal);
      const book=drill?.checked?await (await import('./korean-drill-print.js')).koreanDrillBook({targets,title,signal,progress}):
        authored?.checked?await practiceBook({archive,targets,filters:config,options:selected,signal,progress,readFile,title}):
        batchSize?await (await import('./review-print.js')).reviewBook({archive,targets,filters:config,
        options:selected,signal,progress,readFile,title,size:batchSize}):
        await prepareWorkbook(archive,targets,config,selected,signal,progress,readFile);
      if(fixed&&(book.questionOrder.length!==rows.length||book.questionOrder.some((r,i)=>r.doc!==rows[i].doc.id||r.number!==rows[i].question.number)))throw Error('확정한 문항 순서와 조판 결과가 일치하지 않습니다.');
      let {file,separateNumbers}=book.file?book:await writeWorkbook(book,title,signal,progress,readFile);signal.throwIfAborted();
      if(fixed&&!batchSize)file=new File([file],title.replace(/[\\/:*?"<>|]/g,'_')+'.pdf',{type:'application/pdf'});
      let sheetIds,layout;
      const writable=paperBoard&&(batchSize?book.rounds?.every(r=>r.refs.length<=300):book.questionOrder.length<=300);
      if(writable&&book.plan){
        const {layoutForPrint}=await import('./workbook-pdf.js');
        layout=await layoutForPrint(book,targets,signal,readFile).catch(()=>undefined);
        signal.throwIfAborted();
      }
      if(origin){
        const {storeWorksheet}=await import('./worksheet-ui.js'),{get,state}=await import('./db.js');
        signal.throwIfAborted();
        const kept=await storeWorksheet(title,file,book.questionOrder,origin,false,undefined,false,layout);
        sheetIds=[kept];
        const saved=(await state()).worksheets.find(w=>w.id===kept);
        file=new File([await get('files',saved.hash)],file.name,{type:'application/pdf'});
        if(admin&&archive.worksheets?.some(w=>w.id===kept)){
          const {storedPrintCopy}=await import('./round-header.js');
          file=await storedPrintCopy(file,saved,new Map(archive.documents.map(d=>[d.id,d])),signal,{archive,progress});
        }
        onStored?.(saved);signal.throwIfAborted();
      }
      const archiveFile=file;
      if(authored?.checked)file=await roundPrintCopy(file,originals,signal);
      // Cancelling during the last PDF read must follow the same path as
      // cancelling during layout. A closed modal no longer owns the result.
      signal.throwIfAborted();
      const opened=await openPdf(file);
      if(signal.aborted){opened.destroy().catch(()=>{});signal.throwIfAborted()}
      proof=opened;
      readyFile=file;url=URL.createObjectURL(file);index=1;
      $('#proof-result',section).innerHTML='<div class="row proof-output"><button id="pdfshare" class="primary"></button><button id="pdfsave">PDF 파일 저장</button><a class="btn" id="pdfpreview" rel="noopener" target="_blank">PDF 크게 열기</a></div>'+
        (separateNumbers?.length?'<p class="sub">'+(separateNumbers.length>5?separateNumbers.length+'개 문항':separateNumbers.join('·')+'번')+'은 원문 번호를 유지했어요. 문항 위에 따로 표시한 번호로 채점하세요.</p>':'')+
        (book.warnings?.length?'<p class="proof-alert" role="status">인쇄 전 확인 · '+esc(book.warnings.join(' · '))+'</p>':'')+
        '<p id="pdf-print-status" class="sub" role="status"></p><div class="proof-store"></div>'+
        '<div class="row proof-companions"></div>'+
        '<div class="proof-paging"><button id="proof-prev">이전 쪽</button><span id="proof-page" aria-live="polite"></span><button id="proof-next">다음 쪽</button></div>'+
        '<div id="proof-canvas" class="proof"></div>';
      let keeping;
      async function keepForGrading(){
        keeping??=(daily?import('./review-print.js').then(({storeReviews})=>
          storeReviews(book.rounds||[{title,file,refs:book.questionOrder,layout}],daily.includeHeld,daily.training,signal)):
          import('./worksheet-ui.js').then(async({storeWorksheet})=>
            [await storeWorksheet(title,archiveFile,book.questionOrder,undefined,false,numbering,Boolean(searchArchive),layout)]))
          .then(ids=>{if(daily&&!daily.signal.aborted)daily.onStored?.(ids[0]);if(numbering||keepOnOutput)onStored?.(ids[0]);return ids})
          .catch(error=>{keeping=null;throw error});
        const stored=await keeping;
        sheetIds=stored;
        const button=$('#proof-keep',section);
        if(button&&readyFile===file){
          if(directGrading){
            button.disabled=false;button.textContent=batchSize?'선택한 회차 채점하기':numbering?'보관됨 · 지금 채점하기':'출력 번호로 채점하기';
            button.dataset.gradeSheet=stored[0];
            $('#proof-grade',section)?.remove();
            if(batchSize&&!section.querySelector('#proof-round')){
              const select=document.createElement('select');select.id='proof-round';select.setAttribute('aria-label','채점할 회차');
              for(const [i,id] of stored.entries())select.add(new Option('제'+(i+1)+'회 · '+book.rounds[i].refs.length+'문항',id));
              select.onchange=()=>{
                button.dataset.gradeSheet=select.value;
                const pen=$('#proof-pencil',section);if(pen)pen.textContent='필기 풀이';
                markModalSaved();
              };
              button.before(select);markModalSaved();
            }
          }else{
            button.disabled=true;button.textContent=keepOnOutput?'보관됨 · 출력 번호로 채점':'보관됨 · 맞춤 문제지에서 채점';
          }
        }
      }
      const log=async method=>{
        if(keepOnOutput)await keepForGrading();
        if(!saveSettings)return;
        const {resourcesFor}=await import('./resource-store.js'),r=await resourcesFor(archive),docs=new Map(archive.documents.map(d=>[d.id,d]));
        const ids=book.questionOrder.flatMap(q=>{const p=r.paperFor(docs.get(q.doc));return [q.doc+'#'+q.number,...(p?[p.id+'-Q'+q.number]:[])]});
        const label=batchSize?title+' · '+book.rounds.length+'회분':title;
        return logOutput('문제지',book.questionOrder.length,book.questionOrder.map(q=>docs.get(q.doc)?.subject),ids,{method,title:label,sheetIds});
      };
      const preview=$('#pdfpreview',section),share=$('#pdfshare',section);
      preview.href=url;
      let onOutput=log;
      if(saveSettings){
        const rounds=batchSize?book.rounds:[{refs:book.questionOrder,numbering}];
        const keys=rounds.map(printKey),sources=new Set(book.questionOrder.map(r=>r.doc));
        const edition=editionHint(archive.documents,archive.documents.filter(d=>sources.has(d.id)));
        onOutput=printMarker($('.proof-output',section),{
          parts:()=>keys.map((key,i)=>({key,sheet:sheetIds?.[i]})),edition,output:log,signal,
          keep:!sheetIds&&!keepOnOutput?keepForGrading:null
        });
      }
      const actions=bindPdfPrint(file,share,$('#pdf-print-status',section),onOutput,{preview,signal});
      share.hidden=!actions.shareable;
      $('#pdfsave',section).classList.toggle('primary',!actions.shareable);
      on('pdfshare',actions.start);
      on('pdfsave',actions.savePdf);
      if(keepOnOutput)preview.addEventListener('click',()=>keepForGrading().catch(error=>notice(error.message,'error')));
      if(saveSettings){
        $('.proof-store',section).innerHTML='<button id="proof-keep">재출력·채점용으로 보관</button>';
        const companions=$('.proof-companions',section);
        companions.innerHTML=(writable?'<button id="proof-pencil" class="primary">필기 풀이</button>':'')+'<button id="proof-answers">정답표</button><button id="proof-reading">문항 해설</button>'+
          (numbering?'<button id="proof-grade">채점하기</button>':'');
        const current=()=>dialog.open&&section.isConnected&&!section.hidden&&readyFile===file&&section.dataset.step==='preview';
        if(writable)on('proof-pencil',async()=>{
          const button=$('#proof-pencil',section);
          if(!current()||button.disabled)return;
          button.disabled=true;
          try{if(!sheetIds)await keepForGrading()}finally{button.disabled=false}
          if(!current()||!sheetIds?.[0])return;
          const id=sheetIds[$('#proof-round',section)?.selectedIndex||0];
          if(numbering==='subjects-3-v1'){
            const {openSheet}=await import('./worksheet-ui.js');
            if(current())await openSheet(id,daily?.refresh||onGraded,undefined,current);
            return;
          }
          await launchSheet(button,{id,leave:async result=>{
            if(!current())return;
            button.textContent=result.attempt?.confirmed?'필기 보기':'이어 풀기';
            if(daily?.onStored)daily.onStored(id);
            else await (daily?.refresh||onGraded)?.();
          }});
        });
        for(const id of ['proof-answers','proof-reading'])on(id,async()=>{
          const {openMockReading}=await import('./mock-reading.js');
          if(!current())return;
          const start=1+($('#proof-round',section)?.selectedIndex||0)*batchSize;
          openMockReading(searchArchive||archive,{title,refs:book.questionOrder,numbering,batchSize},
            {owner:section,opener:$('#'+id,section),start,answersOnly:id==='proof-answers'});
        });
        if(numbering)on('proof-grade',async()=>{
          const grade=$('#proof-grade',section);
          grade.disabled=true;
          try{
            await keepForGrading();
            if(current())$('#proof-keep[data-grade-sheet]',section)?.click();
          }finally{grade.disabled=false}
        });
        if(origin){$('#proof-keep',section).disabled=true;$('#proof-keep',section).textContent='보관됨 · 출력 번호로 채점'}
        on('proof-keep',async()=>{
          const button=$('#proof-keep',section);
          if(directGrading&&button.dataset.gradeSheet){
            if(!mayLeaveModal())return;
            const active=()=>!daily?.signal.aborted&&dialog.open&&section.isConnected&&readyFile===file;
            const {openSheet}=await import('./worksheet-ui.js');
            if(active())await openSheet(button.dataset.gradeSheet,daily?.refresh||onGraded,undefined,active);
            return;
          }
          button.disabled=true;
          try{
            await keepForGrading();
          }catch(error){button.disabled=false;throw error}
        });
      }
      on('proof-prev',()=>{index=Math.max(1,index-1);return display()});on('proof-next',()=>{index=Math.min(proof.numPages,index+1);return display()});
      await display();signal.throwIfAborted();
      if(saveSettings&&!fixed){await change(s=>{s.printSettings=selected});archive.printSettings=selected}
      signal.throwIfAborted();
      markModalSaved();
      if(token===revision&&section.isConnected){
        const status=$('#print-status',section);
        status.textContent=(book.questionCount??book.questionOrder.length)+'문항 · '+proof.numPages+'쪽'+(book.code?' · '+book.code:'');
        settings.hidden=Boolean(origin);
        proofStep(true);
      }
    }catch(error){if(token===revision){$('#print-status',section).textContent=signal.aborted?'출력을 취소했습니다.':error.message;discard()}}
    finally{if(token===revision)busy(false)}
  });
  // The session picker already fixed the order and numbering. Opening the
  // preview renders the document but does not print it or save a new round.
  if(numbering)$('#make-proof',section).click();
}
