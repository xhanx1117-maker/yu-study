import {choiceKey} from './choice-review.js';
import {splitLocalChoices} from './library-question-duplicates.js';

// Restrict local splitting to a complete printed sequence. An inline
// grammar exercise has no row boundaries that can be trusted.
export function separateChoices(text,notes){
  const parts=splitLocalChoices(text);
  if(![4,5].includes(parts.choices.length)||parts.choices.some(t=>!t)||
    !notes.some(n=>n.options?.length===parts.choices.length))return;
  return parts;
}

export function pairedOption(li){
  const n=Number(li.dataset.option);
  if(!Number.isInteger(n)||n<1||n>5)return;
  return li.closest('.review-page')?.querySelector('.review-problem [data-pair="'+n+'"],.review-problem .question-read li[value="'+n+'"]');
}

// Keep the statement verdict (O/X) independent of the user's pick. A small
// number badge carries the answer, even for "옳지 않은 것은" and multiple keys.
export function compareChoices(problem,solution,row,choice,mark){
  const keys=mark?choiceKey(row):[];
  const label={answer:'정답',wrong:'내 답',same:'내 답 · 정답',flag:'내 답'};
  function paint(el,n){
    if(!mark)return;
    const mine=choice===Number(n);
    const state=keys.includes(Number(n))?(mine?'same':'answer'):mine?(mark==='wrong'?'wrong':'flag'):'';
    if(!state)return;
    el.dataset.choiceResult=state;
    el.dataset.choiceLabel=label[state];
    el.setAttribute('aria-description',label[state]);
    if(mine&&el.classList.contains('lesson-option'))el.querySelector(':scope>div>span').textContent=label[state];
  }
  function left(){
    for(const item of problem.querySelectorAll('[data-pair],[data-analyze],.question-read>ol>li[value]'))
      paint(item,item.dataset.pair||item.dataset.analyze||item.value);
  }
  for(const item of solution.querySelectorAll('.reading-options li[data-option],.lesson-option[data-option]'))
    paint(item,item.dataset.option);
  left();
  problem.querySelector('.review-original')?.addEventListener('lesson-prompt',left);
}

// Number controls stay usable for image-only originals with or without verified marks.
export function scanChoices(problem,notes){
  const options=notes.find(n=>n.options?.length)?.options;
  if(!options||![4,5].includes(options.length)||!options.every((o,i)=>o.number===i+1))return;
  const group=document.createElement('div');
  group.className='scan-choices';
  group.innerHTML='<small>선지 비교</small>'+options.map((_,i)=>
    '<button type="button" data-pair="'+(i+1)+'">'+'①②③④⑤'[i]+'</button>').join('');
  problem.append(group);
}
