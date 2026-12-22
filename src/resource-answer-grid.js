import {esc} from './ui.js';
import {answerNumbers} from './explanation-presentation.js';

export function resourceAnswerCell(number,answer,heading=number+'번',compact=false){
  const label=answer.status||'미확보',value=String(answer.answer||'');
  const final=['공개 정답','공식 최종 정답'].includes(label);
  const numbers=answerNumbers(value),numeric=numbers.length>0;
  const display=numeric?numbers.join('·'):value;
  const grade=final?'final':label==='개인 해설 · 원본 대조'?'compared':'other';
  return '<button '+(numeric?'data-numeric-key="'+numbers.length+'" ':'')+'data-number="'+number+'" data-key-grade="'+grade+'" aria-label="'+esc(heading+' · '+label+' · '+(value||'—'))+'"><small>'+esc(compact?number:heading)+'</small><strong'+(value?'':' class="key-unavailable"')+'>'+esc(display||'—')+'</strong></button>';
}

