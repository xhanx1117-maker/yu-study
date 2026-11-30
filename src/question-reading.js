import {esc} from './ui.js';
import {explanationView} from './explanation-presentation.js';

function renderNote(note, i, cards){
  const v=explanationView(note);
  const options=v.options.length ? '<details open><summary>선지별 해설</summary>'+v.options.map(o=>
    '<p><strong>'+esc(o.number)+'번 선지 · '+esc(o.ox)+'</strong> '+esc(o.reason)+'</p>').join('')+'</details>' : '';
  const references=[...v.dates,...v.sources];
  return '<article class="reading-note"><small>'+esc(v.credit)+'</small><h3>'+esc(v.title)+'</h3><p>'+esc(v.body)+'</p>'+
    options+v.law.map(line=>'<p>'+esc(line)+'</p>').join('')+
    (v.takeaway?'<h4>학습 정리</h4><p>'+esc(v.takeaway)+'</p>':'')+
    (references.length?'<details'+(v.personal?'':' open')+'><summary>근거와 검토 정보</summary>'+references.map(t=>'<small class="source-line">'+esc(t)+'</small>').join('')+'</details>':'')+
    (cards?'<button data-note-card="'+i+'">개념카드로 저장</button>':'')+'</article>';
}

export function readingHtml(question, notes, emptyState, {cards=false,original=true}={}){
  const personal=notes.find(n=>n.personalExplanation);
  const reviewedKey=personal?.answerComparison&&personal.answer===question?.answer;
  const proposed=question?.status==='검토 필요'?null:notes.find(n=>n.answer);
  const official=question?.answer, raw=String(official||proposed?.answer||'').trim();
  const status=question?.status||'';
  const label=reviewedKey?'출제 당시 정답 · 원본 대조':official?status||'공식 정답':proposed?.personalExplanation?'제작 시 대조한 출제 당시 정답':proposed?(proposed.origin||'사용자')+' 제시 답':status||'정답 미확보';
  const normalized=raw.normalize('NFKC');
  const numeric=/^[1-9](?:\s*[,·/및와과+ ]\s*[1-9])*$/.test(normalized);
  const answer=numeric?[...new Set(normalized.match(/[1-9]/g))].map(n=>'<b class="correct-number">'+n+'</b>').join(' '):esc(raw);
  const regions=original&&personal?.sourceFileHash&&personal.originalRegions?.length?
    '<details class="reading-original" open><summary>원본 지문·그림</summary><div class="crops" data-reading-original role="status">원본을 불러오는 중…</div></details>':'';
  return regions+'<div class="reading-answer"><strong>정답</strong> '+answer+' <small>'+esc(label)+'</small></div>'+
    (personal?'':'<p class="sub">개인 해설 미등록'+(notes.length?' · 아래는 기존 해설입니다.':'')+'</p>')+
    (notes.length?notes.map((n,i)=>renderNote(n,i,cards)).join(''):'<p class="sub">'+esc(emptyState)+'</p>');
}

export async function paintReadingOriginal(root,notes){
  const box=root.querySelector('[data-reading-original]');
  if(!box)return;
  const note=notes.find(n=>n.personalExplanation&&n.originalRegions?.length);
  if(!note)return;
  let pdf;
  try{
    const [{get},{openPdf,paint}]=await Promise.all([import('./db.js'),import('./pdf.js')]);
    const file=await get('files',note.sourceFileHash);
    if(!box.isConnected)return;
    if(!file)throw Error('보관된 원본 PDF를 확인하세요.');
    pdf=await openPdf(file);
    for(const region of note.originalRegions){
      if(!box.isConnected)return;
      if(region.page>pdf.numPages)throw Error('원본 PDF의 쪽 번호를 확인하세요.');
      const canvas=document.createElement('canvas');
      await paint(pdf,region.page,canvas,1450,region);
      if(!box.isConnected){canvas.width=canvas.height=1;return}
      if(!box.querySelector('canvas'))box.replaceChildren();
      canvas.setAttribute('aria-label','문제 원본 '+region.page+'쪽 지문·그림');box.append(canvas);
    }
  }catch(error){if(box.isConnected)box.textContent=error.message||'원본 PDF를 확인하세요.'}
  finally{if(pdf)await pdf.destroy()}
}
export function explanationState(index,d,group,manual){
  if(index.holds.has(d.id)||group?.status?.solutions?.state==='판정 보류')return '시험·책형 대응 검토 필요';
  if(manual||group?.solutions?.length)return '해설 PDF 보유 · 문항별 텍스트 변환 필요';
  if(group?.status?.solutions?.candidates?.length||group?.review)return '자료 연결 검토 필요';
  return '해설 자료 미보유';
}
