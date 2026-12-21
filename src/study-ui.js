import {covers} from './subject-grading.js';
import {auditRows,auditNote,learningReport} from './learning-report.js';
import {state} from './db.js';
import {effectiveMap,topicLabel} from './b5-types.js';
import {$,esc,guard,modal,options} from './ui.js';
import {subjects,themes} from './model.js';
import {periodRange,studyDay,validDay} from './study-events.js';
import {queryStudy,correctStudy} from './study-query.js';
import {studyReport,reportText,wrongText,reportCsv,occurrenceLabel} from './study-report.js';
import {rangeFor} from './diagnosis-model.js';
import {download} from './backup.js';

const presets=['오늘','어제','최근 7일','최근 30일','이번 주','이번 달','3개월','6개월','전체','직접 날짜 지정'];
const clock=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false});
export function openStudyLog(refresh,archive,{compact=false,period='오늘',subject='전체',range}={}){
  const selectedPeriod=({'7일':'최근 7일','30일':'최근 30일','직접 지정':'직접 날짜 지정'})[period]||period;
  let lookup,queryKey,hasGrades=false;
  function exportState(){
    field('export').disabled=!report||!rows.length&&!(hasGrades&&field('format').value==='JSON');
  }
  const rangeCache={};
  let changed=false,request=0,rows=[],report=null,offset=0,copyTimer;
  const panel=modal('<h2>학습 기록 추출</h2><div class="study-fields"><label>학습 기간<select id="study-period">'+options(presets,selectedPeriod)+
    '</select></label><label>과목<select id="study-subject">'+options(['전체',...subjects,'미분류'],subject||'전체')+'</select></label></div>'+
    '<div class="study-fields" id="study-dates" hidden><label>시작일<input type="date" id="study-from"></label><label>종료일<input type="date" id="study-to"></label></div>'+
    '<p id="study-summary" role="status"></p><p id="study-audit" class="sub"></p><label>기록 구성<select id="study-layout"><option value="full">전체 학습 기록</option><option value="wrong">오답 한 줄 기록</option></select></label><label class="pick-row"><input id="study-prompt" type="checkbox">분석 요청 문구 포함</label>'+
    '<div class="row"><button class="primary" id="study-copy" disabled>ChatGPT 제출용 기록 복사</button><label>파일 형식<select id="study-format">'+options(['텍스트','Markdown','JSON','CSV'],'텍스트')+
    '</select></label><button id="study-export" disabled>파일 저장</button></div><span id="study-feedback" role="status" aria-live="polite"></span>'+
    '<details id="study-history"><summary>날짜별 기록 확인 · 정정</summary><div id="study-list"></div><div class="row" id="study-pages"></div></details>'+
    '<details id="study-preview"><summary>제출용 기록 미리보기</summary><textarea readonly aria-label="제출용 학습 기록"></textarea></details>',
    {isDirty:()=>[...panel.querySelectorAll('.study-correction input')].some(input=>input.value!==input.defaultValue)});
  const field=id=>panel.querySelector('#study-'+id);
  field('layout').value=compact?'wrong':'full';
  const asText=(md=false)=>field('layout').value==='wrong'?wrongText(report,field('prompt').checked):reportText(report,md,field('prompt').checked);
  function setRange(){const p=field('period').value,range=['3개월','6개월','전체'].includes(p)?rangeFor(p):periodRange(p);field('from').value=range[0]||'0001-01-01';field('to').value=range[1]}
  function showPreview(){if(field('preview').open)field('preview').querySelector('textarea').value=report?asText():''}
  function drawHistory(){
    if(!field('history').open)return;
    const items=rows.slice(offset,offset+24);
    field('list').innerHTML=items.map((r,i)=>'<div class="study-entry"><div><strong>'+esc(r.day+' · '+r.subject+' · '+(r.kind==='wrong'?r.number+'번':'풀이 완료'))+'</strong><small>'+
      esc([r.title,validDay(r.time)?'시각 미기록':clock.format(new Date(r.time)),r.sessionNumber+'회차',r.kind==='wrong'?occurrenceLabel(r):''].filter(Boolean).join(' · '))+
      '</small></div><button data-study-edit="'+(offset+i)+'">정정</button></div>').join('')||(report?'<p>이 기간에 저장된 기록이 없습니다.</p>':'');
    field('pages').innerHTML=rows.length>24?'<button data-turn="-1" '+(offset?'':'disabled')+'>이전</button><span>'+Math.floor(offset/24+1)+' / '+Math.ceil(rows.length/24)+'</span><button data-turn="1" '+(offset+24<rows.length?'':'disabled')+'>다음</button>':'';
  }
  function feedback(message){clearTimeout(copyTimer);field('feedback').textContent=message;copyTimer=setTimeout(()=>field('feedback').textContent='',2500)}
  async function load(force=false){
    const from=field('from').value,to=field('to').value,subject=field('subject').value;
    const key=JSON.stringify([from,to,subject]);
    if(!force&&key===queryKey)return;
    queryKey=key;const n=++request;
    field('audit').textContent='';rows=[];report=null;field('copy').disabled=field('export').disabled=true;offset=0;drawHistory();showPreview();
    if(!validDay(from)||!validDay(to)||from>to){field('summary').textContent='시작일과 종료일을 확인하세요.';return}
    field('summary').textContent='학습 기록을 읽는 중…';
    try{
      const result=await queryStudy(from,to,subject==='전체'?'':subject,rangeCache);
      if(n!==request||!panel.closest('dialog[open]'))return;
      if(!archive||force){archive=await state();lookup=null}
      if(n!==request||!panel.closest('dialog[open]'))return;
      if(archive&&result.length){
        const resources=lookup||!archive.officialPapers?.length?null:await (await import('./resource-store.js')).resourcesFor(archive);
        if(n!==request||!panel.closest('dialog[open]'))return;
        lookup??={questions:effectiveMap(archive,resources),themes:new Map(themes({schemaVersion:1,books:archive.books,guide:true}).map(t=>[t.id,topicLabel(t)]))};
        for(const row of result){
          const q=lookup.questions.get(row.q);if(!q)continue;
          const theme=id=>({id,label:lookup.themes.get(id)||id});
          row.current={primary:q.theme?theme(q.theme):null,secondary:(q.secondary||[]).map(theme),status:q.status||''};
        }
      }
      report=studyReport(result,{from,to,subject});rows=result.slice().reverse();
      report.audit=auditRows(archive,result,subject==='전체'?'':subject,[from,to]);
      field('audit').textContent=auditNote(report.audit);
      const s=report.summary;
      const ids=new Map(archive.documents.filter(d=>!d.deleted).map(d=>[d.id,d.subject]));
      const inRange=date=>{const day=studyDay(date);return day>=from&&day<=to};
      const wanted=id=>ids.has(id)&&(subject==='전체'||ids.get(id)===subject);
      hasGrades=!rows.length&&(archive.sessions.some(a=>a.kind!=='worksheet'&&a.grading?.confirmed&&wanted(a.doc)&&inRange(a.solvedAt||a.grading.updated||a.date))||
        archive.worksheets?.some(w=>w.attempts.some(a=>a.confirmed&&inRange(a.confirmedAt||a.updated||a.created)&&w.refs.some((r,i)=>wanted(r.doc)&&covers(w,a,i+1)))));
      field('summary').textContent=rows.length?'고유 오답 '+s.unique+'문항 · 신규 '+s.new+'회 · 반복 '+s.repeated+'회'+(s.uncertain?' · 판정 보류 '+s.uncertain+'회':'')+' · 풀이 완료 시험지 '+s.completedPapers+'개':hasGrades?'이 기간에는 확정 채점만 있어요. JSON으로 성적과 시간을 저장할 수 있어요.':'이 기간에 저장된 학습 기록이 없습니다.';
      field('copy').disabled=!rows.length;exportState();showPreview();drawHistory();
    }catch(error){if(n===request){queryKey=null;field('summary').textContent='기록을 읽지 못했습니다. '+error.message}}
  }
  field('period').onchange=()=>{const custom=field('period').value===presets.at(-1);field('dates').hidden=!custom;if(!custom)setRange();load()};
  for(const name of ['from','to']){
    field(name).oninput=field(name).onchange=()=>load();
  }
  field('subject').onchange=()=>load();
  field('layout').onchange=()=>{if(field('layout').value==='wrong'&&!['텍스트','Markdown'].includes(field('format').value))field('format').value='텍스트';exportState();showPreview()};field('format').onchange=()=>{exportState();if(!['텍스트','Markdown'].includes(field('format').value)){field('layout').value='full';showPreview()}};field('prompt').onchange=field('preview').ontoggle=showPreview;field('history').ontoggle=drawHistory;
  field('pages').onclick=e=>{const b=e.target.closest('[data-turn]');if(b){offset+=Number(b.dataset.turn)*24;drawHistory()}};
  field('copy').onclick=guard(async()=>{
    const text=asText();
    try{await navigator.clipboard.writeText(text);feedback('학습 기록을 복사했습니다.')}
    catch{
      field('preview').open=true;const area=field('preview').querySelector('textarea');area.value=text;area.focus();area.select();area.setSelectionRange(0,text.length);
      feedback(document.execCommand('copy')?'학습 기록을 복사했습니다.':'선택된 학습 기록을 복사해 주세요.');
    }
  });
  field('export').onclick=guard(async()=>{
    const format=field('format').value;
    if(format==='JSON'&&archive){
      const target=report;
      const resources=await (await import('./resource-store.js')).resourcesFor(archive);
      if(!target||target!==report||!panel.isConnected)return;
      target.learning=learningReport(archive,resources,target.subject==='전체'?'':target.subject,[target.from,target.to],archive.paceTargets);
    }
    const [body,ext,mime]=format==='JSON'?[JSON.stringify(report,null,2),'json','application/json']:format==='CSV'?[reportCsv(report),'csv','text/csv']:
      [asText(format==='Markdown'),format==='Markdown'?'md':'txt',format==='Markdown'?'text/markdown':'text/plain'];
    download(new Blob([body],{type:mime+';charset=utf-8'}),'Yu-study-학습기록-'+report.from+'_'+report.to+'.'+ext);
  });
  field('list').onclick=guard(async e=>{
    const edit=e.target.closest('[data-study-edit]'),line=e.target.closest('.study-entry');
    if(edit){
      const i=Number(edit.dataset.studyEdit),row=rows[i];
      line.insertAdjacentHTML('beforeend','<div class="row study-correction"><label>학습 날짜<input type="date" value="'+esc(row.day)+'"></label><button data-save-day="'+i+'">날짜 저장</button><button class="danger" data-withdraw="'+i+'">기록 취소</button><button data-stop>닫기</button></div>');
      edit.disabled=true;return;
    }
    if(e.target.closest('[data-stop]')){drawHistory();return}
    const b=e.target.closest('[data-save-day],[data-withdraw]');if(!b)return;
    const cancel=b.hasAttribute('data-withdraw'),row=rows[Number(cancel?b.dataset.withdraw:b.dataset.saveDay)],date=cancel?null:line.querySelector('input').value;
    if(cancel&&!confirm(row.title+' · '+(row.kind==='wrong'?row.number+'번 오답':'풀이 완료')+' 기록을 취소할까요?'+(row.kind==='wrong'?' 해당 회차의 오답 표시도 해제됩니다.':'')))return;
    await correctStudy(row,date);changed=true;await load(true);feedback(cancel?'기록을 취소했습니다.':'학습 날짜를 정정했습니다.');
  });
  $('#modal').addEventListener('close',()=>{
    request++;rangeCache.range=null;archive=null;lookup=null;report=null;rows=[];
    field('preview').querySelector('textarea').value='';clearTimeout(copyTimer);
    if(changed)refresh?.();
  },{once:true});
  if(range){
    field('from').value=range[0]||'0001-01-01';field('to').value=range[1];
    field('dates').hidden=selectedPeriod!=='직접 날짜 지정';
  }else setRange();
  return load();
}
