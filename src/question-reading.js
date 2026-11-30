import {esc} from './ui.js';

export function readingHtml(question, notes, emptyState, {cards=false}={}){
  const proposed=question?.status==='검토 필요'?null:notes.find(n=>n.answer);
  const official=question?.answer, raw=String(official||proposed?.answer||'').trim();
  const status=question?.status||'';
  const label=official?status||'공식 정답':proposed?(proposed.origin||'사용자')+' 제시 답':status||'정답 미확보';
  const normalized=raw.normalize('NFKC');
  const numeric=/^[1-9](?:\s*[,·/및와과+ ]\s*[1-9])*$/.test(normalized);
  const answer=numeric?[...new Set(normalized.match(/[1-9]/g))].map(n=>'<b class="correct-number">'+n+'</b>').join(' '):esc(raw);
  return '<div class="reading-answer"><strong>정답</strong> '+answer+' <small>'+esc(label)+'</small></div>'+
    (notes.length?notes.map((n,i)=>'<article class="reading-note"><small>'+esc(n.origin||'사용자')+' · '+(n.verified?'검토 완료':'검토 전')+'</small><h3>'+esc(n.title||'핵심 해설')+'</h3><p>'+esc(n.body)+'</p>'+
    (n.options?.length?'<details open><summary>선지별 해설</summary>'+n.options.map(o=>'<p><strong>'+esc(o.number)+'번 선지 · '+esc(o.ox)+'</strong> '+esc(o.reason)+'</p>').join('')+'</details>':'')+
    (n.law?'<p>출제 당시 · '+esc(n.law.atExam||'미확인')+'<br>현행 기준 · '+esc(n.law.current||'미확인')+'</p><small>'+esc([n.law.status,n.law.checkedAt].filter(Boolean).join(' · '))+'</small>':'')+
    [n.asOf,...(n.sources||[])].filter(Boolean).map(t=>'<small class="source-line">'+esc(t)+'</small>').join('')+
    (cards?'<button data-note-card="'+i+'">개념카드로 저장</button>':'')+'</article>').join(''):'<p class="sub">'+esc(emptyState)+'</p>');
}
export function explanationState(index,d,group,manual){
  if(index.holds.has(d.id)||group?.status?.solutions?.state==='판정 보류')return '시험·책형 대응 검토 필요';
  if(manual||group?.solutions?.length)return '해설 PDF 보유 · 문항별 텍스트 변환 필요';
  if(group?.status?.solutions?.candidates?.length||group?.review)return '자료 연결 검토 필요';
  return '해설 자료 미보유';
}
