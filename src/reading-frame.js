import {esc} from './ui.js';
import {icon} from './interface.js';
import {bindReadingKeys} from './reading-keys.js';
import {keyDisplay} from './reading-navigation.js';

// The three entry points own their data, actions and numbering. The dialog,
// answer strip and hardware-keyboard behavior are identical in all of them.
export function readingFrame(view,signal,{
  title='돌아가기',headingText='문항 해설',caption='',tabsHtml='',actions='',controls='',
  answersOnly=false,move,go,selectNumber=go,rows
}){
  view.classList.add('mock-reading','practice-dialog');
  view.innerHTML='<div class="mock-head"><button data-review-back>'+icon('back',18)+'<span>'+esc(title)+'</span></button>'+
    '<h2 tabindex="-1" id="mock-read-title">문항 해설</h2>'+
    '<button data-note-size aria-pressed="false">글자 확대</button>'+actions+'</div>'+
    '<div class="mock-tools">'+tabsHtml+
    '<div class="key-caption" hidden><span>'+esc(caption)+'</span><span data-key-count></span></div>'+
    '<button data-key-toggle aria-controls="mock-answers"><span>정답표</span>'+icon('chevron',15)+'</button>'+
    '<span data-read-tally></span>'+controls+
    '<div class="read-navigation"><button data-review-prev aria-label="이전 문항">'+icon('back')+'</button>'+
    '<select data-review-number aria-label="문항 선택"></select><button data-review-next aria-label="다음 문항">'+icon('chevron')+'</button></div>'+
    '<button data-read-jump>해설로</button></div>'+
    '<div class="read-key-area"><div id="mock-answers" role="group"></div>'+
    '<div class="read-track" aria-hidden="true"><i></i></div></div>'+
    '<div class="key-help" hidden><span>번호를 누르면 문항 해설이 열려요.</span><span data-key-legend></span></div>'+
    '<div class="review-page">'+
    '<div class="review-problem" tabindex="0" role="region" aria-label="문제"></div>'+
    '<div class="review-solution" tabindex="0" role="region" aria-label="정답과 해설"></div></div>'+
    '<span role="status" class="visually-hidden" data-read-current></span>';

  const dialog=view.closest('dialog');
  dialog.dataset.presentation='document';
  dialog.setAttribute('aria-labelledby','mock-read-title');
  const find=s=>view.querySelector(s),prev=find('[data-review-prev]'),next=find('[data-review-next]'),
    select=find('[data-review-number]'),size=find('[data-note-size]'),page=find('.review-page'),
    problem=find('.review-problem'),solution=find('.review-solution'),jump=find('[data-read-jump]');

  const back=find('[data-review-back]'),heading=find('h2');
  let overview=answersOnly;
  const key=find('#mock-answers'),toggle=find('[data-key-toggle]'),tally=find('[data-read-tally]');
  const small=matchMedia('(max-width: 640px), (max-height: 580px)');
  const wide=matchMedia('(min-width: 1080px) and (orientation: landscape)');
  const strip=find('.read-key-area');
  let autoFold=true,keyCount=0;
  // A one-item review should not turn the entire answer strip black.
  function arrange(){
    const inline=!answersOnly&&wide.matches&&keyCount>0&&keyCount<=5;
    if(inline&&key.parentElement===strip)toggle.after(key);
    if(!inline&&key.parentElement!==strip)strip.prepend(key);
    view.toggleAttribute('data-inline-answers',inline);
  }
  function setKeyCount(n){
    keyCount=n;
    key.style.setProperty('--key-count',Math.max(1,Math.min(n,25)));
    arrange();
  }
  wide.addEventListener('change',arrange,{signal});
  function keepAnswerVisible(){
    if(key.hidden||key.scrollHeight<=key.clientHeight)return;
    const active=key.querySelector('[aria-current]');
    if(!active)return;
    const item=active.getBoundingClientRect(),box=key.getBoundingClientRect();
    if(item.top<box.top+3)key.scrollTop+=item.top-box.top-4;
    else if(item.bottom>box.bottom-3)key.scrollTop+=item.bottom-box.bottom+4;
  }
  function fold(closed){
    if(overview)closed=false;
    key.hidden=closed;
    if(answersOnly)toggle.querySelector('span').textContent=closed?'표 펼치기':'표 접기';
    toggle.setAttribute('aria-expanded',String(!closed));
    if(!closed)keepAnswerVisible();
  }
  function presentation(show){
    overview=show;
    view.toggleAttribute('data-overview',overview);
    page.hidden=overview;
    size.hidden=overview;
    find('.key-caption').hidden=find('.key-help').hidden=!overview;
    heading.textContent=overview?'정답표':headingText;
    back.querySelector('span').textContent=answersOnly&&!overview?'정답표':title;
    autoFold=true;
    fold(small.matches);
  }
  presentation(answersOnly);
  small.addEventListener('change',()=>{if(autoFold||answersOnly)fold(small.matches)},{signal});
  toggle.onclick=()=>{autoFold=false;fold(!key.hidden)};

  function fillButton(button,item){
    const {symbol,description,check}=keyDisplay(rows.get(item.serial));
    button.lastElementChild.textContent=symbol;
    button.toggleAttribute('data-numeric-key',/^[1-9]$/.test(symbol));
    button.toggleAttribute('data-key-pair',symbol.includes('·'));
    button.toggleAttribute('data-check',Boolean(check));
    button.toggleAttribute('data-missing',symbol==='–');
    button.setAttribute('aria-label',[item.label,description,item.markLabel||item.mark].filter(Boolean).join(' · '));
  }
  function legend(){
    if(!answersOnly)return;
    const lines=[];
    if(key.querySelector('[data-check]'))lines.push('확인 · 정답 검토 필요');
    if(key.querySelector('[data-missing]'))lines.push('– 정답 미등록');
    find('[data-key-legend]').textContent=lines.join('　');
  }
  function keyGrid({subject,items}){
    key.setAttribute('aria-label',(subject?subject+' ':'')+'정답표');
    setKeyCount(items.length);
    key.innerHTML=items.map(r=>'<button data-to="'+r.serial+'" data-mark="'+r.mark+'"><span>'+
      (r.mark?'<i aria-hidden="true">'+(r.mark==='오답'?'●':'△')+'</i>':'')+r.number+'</span><b></b></button>').join('');
    for(const [i,button] of [...key.children].entries())fillButton(button,items[i]);
    find('[data-key-count]').textContent=items.length+'문항';
    legend();
  }

  function mark(item,index,total){
    select.value=String(item.serial);
    prev.disabled=index===0;next.disabled=index===total-1;
    key.querySelector('[aria-current]')?.removeAttribute('aria-current');
    if(!overview)key.querySelector('[data-to="'+item.serial+'"],[data-number="'+item.serial+'"]')?.setAttribute('aria-current','true');
    keepAnswerVisible();
    find('.read-track i').style.transform='scaleX('+((index+1)/total)+')';
    if(!overview)find('[data-read-current]').textContent=[item.label,item.markLabel||item.mark,(index+1)+' / '+total].filter(Boolean).join(' · ');
  }
  function release(){
    for(const d of view.querySelectorAll('.ink-look'))d.dispatchEvent(new Event('release-ink'));
    for(const c of view.querySelectorAll('canvas'))c.width=c.height=1;
  }
  signal.addEventListener('abort',release,{once:true});
  prev.onclick=()=>move(-1);
  next.onclick=()=>move(1);
  select.onchange=()=>{
    selectNumber(Number(select.value));
    if(view.isConnected)heading.focus({preventScroll:true});
  };
  view.addEventListener('click',e=>{
    const link=e.target.closest('[data-to],#mock-answers [data-number]');
    if(!link)return;
    const fromOverview=overview;
    if(fromOverview)presentation(false);
    else if(small.matches){fold(true);autoFold=true}
    go(Number(link.dataset.to||link.dataset.number),fromOverview);
    if(fromOverview||!link.isConnected||key.hidden)heading.focus({preventScroll:true});
  });
  size.onclick=()=>{
    const big=view.classList.toggle('larger');
    size.setAttribute('aria-pressed',String(big));size.textContent=big?'기본 크기':'글자 확대';
  };
  const inSolution=()=>page.scrollTop>0&&(page.scrollTop+page.clientHeight>=page.scrollHeight-2||
    solution.getBoundingClientRect().top<page.getBoundingClientRect().top+page.clientHeight*.47);
  function updateJump(){
    const label=inSolution()?'문제로':'해설로';
    if(jump.textContent!==label)jump.textContent=label;
    jump.disabled=page.scrollHeight<=page.clientHeight+1;
  }
  page.onscroll=updateJump;
  const resize=new ResizeObserver(entries=>{
    updateJump();
    if(entries.some(e=>e.target===key))keepAnswerVisible();
  });
  for(const node of [key,page,problem,solution])resize.observe(node);
  signal.addEventListener('abort',()=>resize.disconnect(),{once:true});
  jump.onclick=()=>{
    const top=inSolution()?0:solution.getBoundingClientRect().top-page.getBoundingClientRect().top+page.scrollTop;
    page.scrollTo({top,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  };
  bindReadingKeys(view,signal,move,()=>!overview&&!find('.resource-originals[open]'));

  heading.focus({preventScroll:true});
  return {find,back,key,select,prev,next,page,problem,solution,tally,heading,jump,release,presentation,mark,
    keepAnswerVisible,keyGrid,setKeyCount,fillButton,legend,get overview(){return overview}};
}
