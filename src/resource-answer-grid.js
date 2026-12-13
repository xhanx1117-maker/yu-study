import {esc} from './ui.js';

export function resourceAnswerCell(number,answer,heading=number+'번'){
  const label=answer.status||'미확보',value=String(answer.answer||'');
  const final=['공개 정답','공식 최종 정답'].includes(label);
  const normalized=value.normalize('NFKC');
  // Keep special published outcomes as text, including a voided question.
  const numeric=/^[1-9,·/및와과+\s]+$/u.test(normalized);
  const display=numeric?
    normalized.replace(/[1-9]/g,n=>'①②③④⑤⑥⑦⑧⑨'[Number(n)-1]):value;
  const grade=final?'final':label==='개인 해설 · 원본 대조'?'compared':'other';
  return '<button '+(numeric?'data-numeric-key ':'')+'data-number="'+number+'" data-key-grade="'+grade+'" aria-label="'+esc(heading+' · '+label+' · '+(value||'—'))+'"><small>'+esc(heading)+'</small><strong'+(value?'':' class="key-unavailable"')+'>'+esc(display||'—')+'</strong></button>';
}

