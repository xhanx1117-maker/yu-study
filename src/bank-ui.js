import {$,esc,guard,modal,notice} from './ui.js';
import {get} from './db.js';
import {download} from './backup.js';
import {bankQuestions,importBank,registerBankPaper} from './official-bank.js';
import {subjects} from './model.js';
import {searchKey} from './search.js';

function questionView(q) {
  const [passage,stem,extra,...choices] = q.parts;
  return '<article class="bank-question"><h3>'+q.number+'번</h3><div class="question-text">'+
    [passage,stem,extra].filter(Boolean).map(t=>'<p>'+esc(t)+'</p>').join('')+
    '<ol>'+choices.map((t,i)=>t?'<li value="'+(i+1)+'">'+esc(t)+'</li>':'').join('')+'</ol></div>'+
    (q.visual?'<p class="sub">그림·수식은 원본 시험지에서 확인하세요.</p>':'')+
    '<details><summary>정답 및 출처</summary><p>'+esc(q.status)+' · '+esc(q.answer||'미확보')+
    '</p><small>'+esc([q.source,q.crosscheck,...q.warnings].filter(Boolean).join(' · '))+'</small></details></article>';
}

async function showPaper(p,openReader,initialNumber) {
  const rows=await bankQuestions(p);
  const dialog=modal('<h2>'+esc(p.title)+'</h2><p class="sub">'+esc(p.sourceExam)+' · '+esc(p.form||'미상')+
    '책형 · 수록 '+p.available+' / '+p.count+'문항</p><div class="row">'+
    (p.pdfHash?'<button id="bank-read" class="primary">시험지 열기·채점</button><button id="bank-pdf">원본 PDF 저장</button>':'<span>원본 문제지 PDF 미확보</span>')+
    (p.answerHash?'<button id="bank-answer">최종 정답표 PDF 저장</button>':'')+
    '</div><label>문항 번호<select id="bank-number">'+rows.map(q=>'<option value="'+q.number+'">'+q.number+'번</option>').join('')+
    '</select></label><div id="bank-question"></div><button id="bank-explain">이 문항의 해설·개념카드</button><p class="sub">출처 · 인사혁신처 공무원 기출문제 데이터셋</p>');
  const select=$('#bank-number',dialog);
  select.value=String(initialNumber||rows[0].number);
  const draw=()=>{$('#bank-question',dialog).innerHTML=questionView(rows.find(q=>q.number===Number(select.value)))};
  select.onchange=draw;draw();
  $('#bank-explain',dialog).onclick=guard(async()=>{
    const question=rows.find(q=>q.number===Number(select.value));
    const {openExchange,officialSource}=await import('./exchange-ui.js');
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
  const papers=[...(archive.officialPapers||[])].sort((a,b)=>b.year.localeCompare(a.year)||a.title.localeCompare(b.title,'ko')||a.form.localeCompare(b.form));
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
        const rows=await bankQuestions(p);if(token!==run)return;
        for(const q of rows)if(searchKey(q.parts.join(' ')).includes(needle))matches.push({p,q});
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
