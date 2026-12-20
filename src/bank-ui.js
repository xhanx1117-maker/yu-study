import {readingParts} from './official-shared-prompts.js';
import {readingHtml,explanationState,paintReadingOriginal} from './question-reading.js';
import {bindOptionGuides} from './option-guide-ui.js';
import {sourceHtml} from './question-markup.js';
import {publishedReading} from './published-reading.js';
import {resourceIndex} from './study-resources.js';
import {resourcesFor} from './resource-store.js';
import {materialIndex} from './materials.js';
import {$,esc,guard,modal,notice} from './ui.js';
import {get,state,change} from './db.js';
import {download} from './backup.js';
import {bankQuestions,importBank,registerBankPaper} from './official-bank.js';
import {subjects,themes} from './model.js';
import {topicLevels} from './topic-model.js';
import {searchKey} from './search.js';

function questionView(q,p) {
  const [passage,stem,extra,...choices] = readingParts(p,q.number,q.parts);
  return '<article class="bank-question"><h3>'+q.number+'번</h3><div class="question-text">'+
      [passage,stem,extra].filter(Boolean).map(t=>'<div class="source-block">'+sourceHtml(t)+'</div>').join('')+
      '<ol>'+choices.map((t,i)=>t?'<li value="'+(i+1)+'">'+sourceHtml(t)+'</li>':'').join('')+'</ol></div>'+
    (q.visual?'<p class="sub">그림·수식은 원본 시험지에서 확인하세요.</p>':'')+
    '</article>';
}

export async function showRelated(box,p,question,openReader,active=()=>box.isConnected){
    box.textContent='같은 과목의 다른 시험을 확인하는 중…';
    const {relatedQuestions}=await import('./bank-search.js');
    const hits=await relatedQuestions(await state(),p,question,active);if(!active())return;
    box.innerHTML=hits.length?hits.map((h,i)=>'<button class="bank-row" data-related="'+i+'"><strong>'+esc(h.paper.title)+' · '+h.number+'번</strong><small>'+esc(h.reason)+'</small></button>').join(''):'<p class="sub">다른 시험에서 같은 개념을 뒷받침할 문항을 찾지 못했습니다.</p>';
    box.onclick=guard(e=>{const b=e.target.closest('[data-related]');if(b){const item=hits[+b.dataset.related];return showPaper(item.paper,openReader,item.number)}});
}

export async function showPaper(p,openReader,initialNumber) {
  const [rows,archive]=await Promise.all([bankQuestions(p,{verifyReading:true}),state()]);
  const lookup=await resourcesFor(archive),doc=lookup.originalFor(p)||{...p,bankOnly:true,hash:p.pdfHash,officialPaperId:p.id},group=materialIndex(archive.documents).groupFor(doc.id);
  const dialog=modal('<h2>'+esc(p.title)+'</h2><p class="sub">'+esc(p.sourceExam)+' · '+esc(p.form||'미상')+
    '책형 · 수록 '+p.available+' / '+p.count+'문항</p><div class="row">'+
    (p.pdfHash?'<button id="bank-read" class="primary">시험지 열기·채점</button><button id="bank-pdf">원본 PDF 저장</button>':'<span>원본 문제지 PDF 미확보</span>')+
    '<button id="bank-key-table">문항별 정답표</button>'+
    (p.answerHash?'<button id="bank-answer">최종 정답표 PDF 저장</button>':'')+
    '</div><label>문항 번호<select id="bank-number">'+rows.map(q=>'<option value="'+q.number+'">'+q.number+'번</option>').join('')+
    '</select></label><div id="bank-question"></div><div class="row"><button id="bank-explain">이 문항 해설</button><button id="bank-classify">테마·개념 분류</button><button id="bank-related">관련 기출 찾기</button></div><div id="related-results" role="status"></div>',{swipeClose:true});
  const select=$('#bank-number',dialog);
  select.value=String(initialNumber||rows[0].number);
  const draw=()=>{
    const row=rows.find(q=>q.number===Number(select.value)),box=$('#bank-question',dialog);
    const notes=[...(lookup.notesFor(doc).get(row.number)?.values()||[])];
    $('#bank-explain',dialog).textContent=notes.length?'이 문항 해설':'해설 원고 등록';
    box.innerHTML=questionView(publishedReading(row,notes),p)+readingHtml(row,notes,explanationState(lookup,doc,group));void paintReadingOriginal(box,notes);
    void bindOptionGuides(box,archive,{doc,number:row.number,notes,paperHash:p.pdfHash});
  };
  select.onchange=()=>{draw();$('#related-results',dialog).replaceChildren()};draw();
  $('#bank-related',dialog).onclick=guard(()=>{
    const n=Number(select.value),box=$('#related-results',dialog);
    return showRelated(box,p,rows.find(q=>q.number===n),openReader,()=>box.isConnected&&select.value===String(n));
  });
  $('#bank-classify',dialog).onclick=guard(async()=>{
    const q=rows.find(q=>q.number===Number(select.value)),s=await state(),old=s.bankTags?.find(t=>t.id===q.id);
    const catalog=themes({schemaVersion:1,books:s.books,guide:true}).filter(t=>t.enabled&&t.subject===p.subject);
    const panel=modal('<h2>'+esc(p.subject)+' '+q.number+'번 분류</h2><label>교재 테마<select id="bank-theme"><option value="">미분류</option>'+
      catalog.map(t=>'<option value="'+esc(t.id)+'" '+(t.id===old?.theme?'selected':'')+'>'+esc([t.path,t.number,t.title].filter(Boolean).join(' · '))+'</option>').join('')+'</select></label>'+
      '<label>세부 개념<input maxlength="100" id="bank-concept" value="'+esc(old?.concept||'')+'" placeholder="예: 행정행위의 공정력"></label>'+
      '<label>내가 평가한 난이도<select id="bank-level"><option value="">미평가</option>'+topicLevels.map(v=>'<option '+(v===old?.difficulty?'selected':'')+'>'+v+'</option>').join('')+'</select></label><button id="bank-tag-save">분류 저장</button>',{protectEdits:true});
    $('#bank-tag-save',panel).onclick=guard(async()=>{
      const theme=$('#bank-theme',panel).value,concept=$('#bank-concept',panel).value.trim(),difficulty=$('#bank-level',panel).value;
      await change(a=>{const list=a.bankTags??=[],previous=list.find(t=>t.id===q.id);
        if(previous?.revision!==old?.revision)throw Error('다른 창에서 문항 분류가 변경되었습니다.');
        const t={id:q.id,paperId:p.id,number:q.number,subject:p.subject,group:q.group,theme,concept,difficulty,...(previous?.secondary&&{secondary:previous.secondary.filter(id=>id!==theme)}),
          revision:crypto.randomUUID(),parents:old?[...(old.parents||[]),old.revision]:[]};
        if(previous)Object.assign(previous,t);else list.push(t);
      });await showPaper(p,openReader,q.number);notice('문항 분류를 저장했습니다.');
    });
  });
  $('#bank-key-table',dialog).onclick=guard(async()=>{const {showResource}=await import('./resource-ui.js');return showResource(doc,'answers',openReader)});
  $('#bank-explain',dialog).onclick=guard(async()=>{
    const question=rows.find(q=>q.number===Number(select.value));
    const {openExchange,officialSource}=await import('./exchange-ui.js');
    if(lookup.notesFor(doc).has(question.number))return (await import('./resource-ui.js')).showResource(doc,'notes',openReader,question.number);
    return openExchange([officialSource(p,question)]);
  });
  const original=$('#bank-read',dialog);
  if(original)original.onclick=guard(async()=>{
    const id=await registerBankPaper(p);
    $('#modal').close();await openReader(id,undefined,Number(select.value));
  });
  for(const [selector,key,suffix] of [['#bank-pdf',p.pdfHash,'문제'],['#bank-answer',p.answerHash,'최종정답']]){
    const button=$(selector,dialog);if(!button)continue;
    button.onclick=guard(async()=>{
      const blob=await get('files',key);if(!blob)throw Error('저장된 원본을 찾을 수 없습니다.');
      download(blob,p.title+' '+p.form+' '+suffix+'.pdf');
    });
  }
}

export function mountBank(app,archive,{openReader,refresh,back}) {
  let run=0,limit=32;
  const index=resourceIndex(archive);
  const papers=(archive.officialPapers||[]).filter(p=>!index.trashedPapers.has(p.id)||index.members.has(p.id)).sort((a,b)=>b.year.localeCompare(a.year)||a.title.localeCompare(b.title,'ko')||a.form.localeCompare(b.form));
  app.innerHTML='<div class="toolbar"><h1>공식 문제은행</h1><button id="bank-back">‹ 뒤로</button></div>'+
    '<div class="row bank-tools"><label class="btn primary file-picker"><span>문제은행 ZIP 가져오기</span><input type="file" id="bank-file" accept=".zip" aria-label="문제은행 ZIP 가져오기"></label>'+
    '<span role="status" id="bank-progress"></span></div>'+
    '<form id="bank-filters" class="bank-filters"><label>과목<select id="bank-subject"><option value="">전체 과목</option>'+
    subjects.map(v=>'<option>'+v+'</option>').join('')+'</select></label>'+
    '<label>연도<select id="bank-year"><option value="">전체 연도</option>'+[...new Set(papers.map(p=>p.year))].map(y=>'<option>'+y+'</option>').join('')+
    '</select></label><label>검색<input type="search" id="bank-search" placeholder="시험명·책형 또는 문항 본문"></label>'+
    '<label class="tick"><input type="checkbox" id="bank-full">문항 본문</label><button>검색</button></form>'+
    '<p class="sub" id="bank-count" role="status"></p><div id="bank-list" class="bank-list"></div><button id="bank-more" hidden>더 보기</button>';
  $('#bank-back').onclick=guard(back);
  const progress=$('#bank-progress');
  $('#bank-file').onchange=guard(async e=>{
    const field=e.target,file=field.files[0];if(!file)return;
    field.disabled=true;progress.textContent='파일 목록 확인 중…';
    try{
      const {readPsatPackage,showPsatPreview}=await import('./psat-package.js');
      const plan=await readPsatPackage(file);
      if(plan){
        if(!app.contains(progress))return;
        return await showPsatPreview(plan,async()=>{document.querySelector('#modal').close();await refresh()});
      }
      const result=await importBank(file,(n,total)=>{progress.textContent=n+' / '+total+'책형 저장 중'});
      if(app.contains(progress))await refresh();
      notice('문제은행 '+result.added+'책형 등록 · 기존 '+result.existing+'책형');
    }catch(error){
      if(app.contains(progress))await refresh();
      throw Error(error.message+' 저장을 마친 책형은 다시 가져올 때 건너뜁니다.');
    }finally{field.disabled=false;field.value=''}
  });
  let results=[];
  function draw(){
    $('#bank-count').textContent='검색 결과 '+results.length.toLocaleString('ko')+($('#bank-full').checked&&$('#bank-search').value.trim()?'문항':'책형');
    $('#bank-list').innerHTML=results.slice(0,limit).map(({p,q},i)=>'<button class="bank-row" data-bank-row="'+i+'"><small>'+
      esc(p.subject)+' · '+esc(p.form||'미상')+'책형</small><strong>'+esc(p.title)+(q?' · '+q.number+'번':'')+
      '</strong><span>'+esc(q?q.parts[1].slice(0,90):p.available+'문항'+(p.pdfHash?' · 원본 PDF':''))+'</span></button>').join('')||
      '<p class="empty">'+(papers.length?'조건에 맞는 자료가 없습니다.':'파일 앱에서 Yu-study-MPM.zip을 선택하면 네 과목의 기출문항을 열 수 있습니다.')+'</p>';
    $('#bank-more').hidden=limit>=results.length;
  }
  async function search(){
    const token=++run,sub=$('#bank-subject').value,year=$('#bank-year').value,needle=searchKey($('#bank-search').value).trim();
    const subset=papers.filter(p=>(!sub||p.subject===sub)&&(!year||p.year===year));limit=32;
    if(!needle||!$('#bank-full').checked){
      results=subset.filter(p=>!needle||searchKey([p.title,p.sourceExam,p.form,p.subjectName].join(' ')).includes(needle)).map(p=>({p}));
    }else{
      const matches=[];$('#bank-count').textContent='문항 검색 중…';
      for(const p of subset){
        const {searchBook}=await import('./bank-search.js'),rows=await searchBook(p);if(token!==run)return;
        for(const q of rows)if(q.text.includes(needle))matches.push({p,q:{number:q.number,parts:['',q.title]}});
      }
      results=matches;
    }
    if(token===run)draw();
  }
  $('#bank-filters').onsubmit=e=>{e.preventDefault();guard(search)()};
  for(const id of ['#bank-subject','#bank-year','#bank-full'])$(id).onchange=guard(search);
  $('#bank-more').onclick=()=>{limit+=32;draw()};
  $('#bank-list').onclick=guard(e=>{
    const button=e.target.closest('[data-bank-row]');if(!button)return;
    const {p,q}=results[Number(button.dataset.bankRow)];return showPaper(p,openReader,q?.number);
  });
  guard(search)();
  return ()=>{run++};
}
