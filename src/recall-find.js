import {esc} from './ui.js';

const preference='yu.recall.find-error';
export function findSetting(){
  try{return localStorage.getItem(preference)==='1'}catch{return false}
}

export function toggleFinding(ctx,button){
  ctx.find=!ctx.find;
  try{localStorage.setItem(preference,ctx.find?'1':'0')}catch{}
  button.setAttribute('aria-pressed',String(ctx.find));
}

// Front-side hit targets are derived from the prompt alone. Both O and X
// use the same path, including imported questions with no reviewed range.
export function findWords(text){
  return [...text.matchAll(/\S+/gu)].filter(m=>/[\p{L}\p{N}]/u.test(m[0]))
    .map(m=>({a:m.index,b:m.index+m[0].length,word:m[0]}));
}
export function findMarkup(text,pick){
  let out='',last=0;
  for(const [i,{a,b,word}]of findWords(text).entries()){
    out+=esc(text.slice(last,a))+'<span role="button" tabindex="'+(i===pick.at?0:-1)+
      '" data-word="'+i+'" aria-pressed="'+pick.words.has(i)+'">'+esc(word)+'</span>';
    last=b;
  }
  return out+esc(text.slice(last));
}

// Browser and iPad keyboard focus can return to the dialog body after
// switching apps. Re-enter at the last word without moving the card.
export function focusStudy(main,v){
  const word=v?.finding&&main.querySelector('[data-word][tabindex="0"]');
  (word||main).focus({preventScroll:true});
}

export function bindWords(ctx,v){
  const block=ctx.main.querySelector('.rc-question'),pick=v.finding;
  block.setAttribute('aria-label','틀린 표현 찾기. 단어를 누르거나 방향키와 Enter로 선택하세요.');
  block.setAttribute('role','group');
  function focusWord(i,focus){
    const node=block.querySelector('[data-word="'+i+'"]');
    if(!node)return;
    block.querySelector('[tabindex="0"]')?.setAttribute('tabindex','-1');
    node.tabIndex=0;pick.at=i;
    node.focus({preventScroll:!focus});
  }
  block.onclick=e=>{
    const word=e.target.closest('[data-word]');
    if(!word||v.finding!==pick)return;
    const i=Number(word.dataset.word);
    if(pick.words.has(i))pick.words.delete(i);
    else pick.words.add(i);
    word.setAttribute('aria-pressed',String(pick.words.has(i)));
    focusWord(i,false);
  };
  block.onkeydown=e=>{
    if(e.metaKey||e.ctrlKey||e.altKey||e.isComposing)return;
    if(e.key==='Enter'){
      e.preventDefault();if(!e.repeat)e.target.closest('[data-word]')?.click();
    }else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();focusWord(pick.at+(e.key==='ArrowLeft'?-1:1),true);
    }
  };
}

// Count reviewed error locations, not taps. A multi-word correction has a
// single target. Neither skipping nor extra guesses change a card's rating.
export function compareWords(text,chosen,ranges=[]){
  const hits=new Set(),selected=[];
  let extra=0;
  for(const [i,part]of findWords(text).entries()){
    if(!chosen.has(i))continue;
    let match=false;
    for(let j=0;j<ranges.length;j+=2){
      if(part.a>=ranges[j+1]||part.b<=ranges[j])continue;
      match=true;hits.add(j);
    }
    if(!match)extra++;
    selected.push({...part,match});
  }
  return {selected,hits:hits.size,count:ranges.length/2,extra};
}

export function comparison(v,item,text,ink){
  const chosen=v.guesses?.get(item.id);
  if(!chosen?.size)return '';
  const {selected,hits,count,extra}=compareWords(text,chosen,ink?.ranges);
  const result=item.verdict==='O'?'이 선지에는 틀린 표현이 없어요.':!ink?'해설과 직접 대조해 보세요.':
    (hits===count&&extra===0?'오류 위치를 모두 찾았어요.':'오류 '+count+'곳 중 '+hits+'곳 확인'+(extra?' · 더 짚은 말 '+extra+'개':''));
  return '<div class="rc-found"><div><b>내가 짚은 말</b> '+
    selected.map(p=>'<span'+(p.match?' data-hit':'')+'>'+esc(p.word)+'</span>').join(' · ')+
    '</div><div>'+esc(result)+'</div></div>';
}
