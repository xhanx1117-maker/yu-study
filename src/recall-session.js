import {icon} from './interface.js';
import {esc} from './ui.js';
import {cardTypes,defaults,interval,misses,modes,predictions,ratingNames,todayPlan} from './recall-model.js';
import {topicName,pageLabel} from './guide-catalog.js';
import {guideFocus} from './guide-focus.js';
import {sourceName} from './recall-source.js';
import {btn,ghost,when} from './recall-view.js';
import {masked,promptParts} from './recall-prompt.js';
import {studyDay} from './study-events.js';

const animate=(node,frames,duration)=>{
  if(node?.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches)
    node.animate(frames,{duration,easing:'cubic-bezier(.22,.75,.22,1)'});
};
export const arrive=node=>animate(node,[{opacity:0,transform:'translateY(5px)'},{opacity:1,transform:'none'}],195);
const showActions=node=>animate(node,[{opacity:.18},{opacity:1}],155);
const displayDate=s=>s.scheduled_days?studyDay(s.due).replaceAll('-','.'):when(s.due);
const getAnswer=item=>item.kind==='ox'?item.verdict:item.answer;
const badPick=(item,v)=>v.pick&&v.pick!==item.verdict;
export const guideSelection=item=>item.kind==='ox'?'option':item.line?{recallLine:item.line}:undefined;
// Use exactly the reader's test for the connected edition. An ordinary link
// to a printed page should not promise an underlined answer.
function markGuides(ctx,item){
  const selection=guideSelection(item);
  if(!selection)return;
  for(const button of ctx.main.querySelectorAll('.rc-guide')){
    const topic=item.pages[button.dataset.index],hash=ctx.archive.studyGuides?.[topic.subject];
    if(!hash)continue;
    void guideFocus(hash,topic,item.pages,selection).then(focus=>{
      if(!button.isConnected||!focus?.pages.get(topic.start)?.length)return;
      button.dataset.ink='true';
      button.setAttribute('aria-label',topicName(topic)+' '+pageLabel(topic)+' · 근거 표시');
    }).catch(()=>{}); // An unavailable optional index must not block review.
  }
}
export function hintLinks(item){
  return item.pages.map((t,i)=>btn('guide','<span>'+esc(topicName(t))+'</span><small>'+icon('book',15)+pageLabel(t)+
    icon('chevron',14)+'</small>','data-index="'+i+'" class="rc-guide"')).join('');
}
export function displayPrompt(item){
  // A blank can wrap, but a trailing comma or short Korean particle belongs
  // on its line. The hidden answer must never appear in the front-side DOM.
  const {text,title,context}=promptParts(item),question=esc(text);
  const body=item.kind==='cloze'?question.replace(/\[\[[^\[\]\n]+\]\]((?:[가-힣]{1,4}(?![가-힣]))?[,\.!?…。]?)/gu,
    '<span class="rc-gap"><span class="rc-blank" aria-label="빈칸"></span>$1</span>'):question;
  return (title?'<p class="rc-stem">'+esc(title)+'</p>':'')+
    (context?'<p class="rc-context">'+esc(context)+'</p>':'')+
    '<div class="rc-question">'+body+'</div>';
}
function solution(item,v){
  const ox=item.kind==='ox',answer=getAnswer(item);
  const wrong=badPick(item,v);
  const source=ox?sourceName(item):item.basis;
  const explanation=ox?item.reason:item.extra;
  const original=ox&&promptParts(item).edited?
    '<details class="rc-original"><summary>원문 선지</summary><p>'+esc(item.heading)+'<br>'+esc(item.statement)+'</p></details>':'';
  return '<div class="rc-solution" aria-live="polite"><div class="rc-verdict">'+
    (ox?'<strong data-value="'+answer+'">'+answer+'</strong> <b>'+(answer==='O'?'옳은 선지':'틀린 선지')+'</b>'+
      (v.pick?'<span data-outcome="'+(wrong?'miss':'hit')+'">내 답 '+v.pick+' · '+(wrong?'오답':'정답')+'</span>':''):
      '<span>정답</span> <b>'+esc(answer)+'</b>')+'</div>'+
    (explanation?'<p>'+esc(explanation)+'</p>':'')+
    (source?'<div class="rc-cite">'+esc(source)+(item.checkedAt?' · '+esc(item.checkedAt.replaceAll('-','.'))+' 검토':'')+'</div>':'')+
    hintLinks(item)+original+'</div>';
}
function frontFooter(item,v){
  const show=btn('reveal','<kbd>Space</kbd> 정답 확인','class="rc-space"');
  const prev=v.mode==='preview'&&v.at?btn('prev-preview',icon('back',17),'class="rc-prev" aria-label="이전 카드"'):'';
  return '<div class="rc-front-choices">'+(item.kind==='ox'?
    '<div>'+['O','X'].map(s=>btn('judge',s,'data-id="'+s+'" aria-label="'+(s==='O'?'O, 옳은 선지':'X, 틀린 선지')+'"')).join('')+'</div>'+show+prev:
    prev+btn('reveal','<kbd>Space</kbd> 정답 확인','class="primary rc-reveal"'))+'</div>';
}
export function bottom(ctx,v,item,card){
  const {deck,footer,lib}=ctx;
  const preview=v.mode==='preview';
  if(!v.revealed){footer.innerHTML=frontFooter(item,v);return}
  if(preview){
    footer.innerHTML='<div class="rc-foot">'+(v.inspect?'':btn('prev-preview','이전',v.at?'':'disabled'))+
      (card?'<span>'+(card.hold?'복습 보류 중':'복습 등록됨')+'</span>':btn('add',icon('plus',15)+'복습 등록','data-id="'+item.id+'"'))+
      btn('next-preview',v.inspect?'목록으로':v.at+1===v.ids.length?'완료':'다음 '+icon('chevron',15),'class="primary"')+'</div>';
    return;
  }
  const times=predictions(lib,card,(deck.settings||defaults).retention,Date.now());
  const wrong=badPick(item,v);
  footer.innerHTML='<div class="rc-ratings"><div class="rc-hint">'+
    (wrong?'놓친 카드는 ‘다시’로 복습해요.':'얼마나 잘 떠올렸나요?')+
    (item.pages.length?'<span><kbd>G</kbd> 필기노트</span>':'')+'</div><div>'+
    [1,2,3,4].map(i=>btn('rate','<span><kbd>'+i+'</kbd>'+ratingNames[i]+'</span><small>'+interval(times[i])+'</small>',
      'data-id="'+i+'" '+(wrong&&i!==1?'disabled':'')+(i===3&&!wrong||i===1&&wrong?' class="rc-preferred"':''))).join('')+'</div></div>';
}

export function study(ctx,v,fresh=true){
  const {main,deck,tools}=ctx,preview=v.mode==='preview',run=preview?v:deck.run;
  const id=run.ids[run.at],item=ctx.library.get(id),card=ctx.index.stored.get(id);
  tools.innerHTML=(run.undo?btn('undo','되돌리기','title="직전 평가 취소 (Z)"'):'')+
    btn('zoom',ctx.large?'기본 크기':'글자 확대','aria-pressed="'+ctx.large+'"')+
    ghost('manage','settings','카드 관리','data-id="'+id+'"');
  main.innerHTML='<article class="rc-session"><div class="rc-session-meta"><span>'+cardTypes[item.kind]+
    '</span><span>'+(v.inspect?'해설':modes[v.mode])+'　'+(run.at+1)+' / '+run.ids.length+'</span></div>'+
    '<progress max="'+run.ids.length+'" value="'+(run.at+Number(!!v.revealed))+'" aria-label="학습 진행"></progress>'+
    '<div class="rc-stage"><div class="rc-copy"><div class="rc-prompt">'+displayPrompt(item)+'</div>'+
    (v.revealed?solution(item,v):'')+'</div></div></article>';
  bottom(ctx,v,item,card);
  if(v.revealed)markGuides(ctx,item);
  main.scrollTop=0;
  if(fresh){
    arrive(main.querySelector('.rc-copy'));
    showActions(ctx.footer.firstElementChild);
  }
}
export function reveal(ctx,v,pick){
  if(v.revealed)return;
  const {main,deck}=ctx;
  const run=v.mode==='preview'?v:deck.run;
  const id=run.ids[run.at],item=ctx.library.get(id);
  if(pick&&item.kind!=='ox')return;
  v.revealed=true;v.pick=pick;
  main.querySelector('progress').value=run.at+1;
  if(v.mode==='preview')v.responses.set(id,pick);
  const block=main.querySelector('.rc-prompt'),copy=block.parentElement;
  const top=block.getBoundingClientRect().top,opacity=getComputedStyle(copy).opacity;
  for(const motion of copy.getAnimations?.()||[])motion.cancel();
  block.insertAdjacentHTML('afterend',solution(item,v));
  const answer=block.nextElementSibling;
  markGuides(ctx,item);
  bottom(ctx,v,item,ctx.index.stored.get(id));
  // Move the question and answer on one track. Animating the prompt alone
  // allows the answer to cross it when the centered content grows.
  const moved=top-block.getBoundingClientRect().top;
  const bounds=main.getBoundingClientRect(),target=answer.getBoundingClientRect().top;
  if(Math.abs(moved)>1||opacity!=='1')
    animate(copy,[{opacity,transform:'translateY('+moved+'px)'},{opacity:1,transform:'none'}],245);
  animate(answer,[{opacity:0},{opacity:0,offset:.14},{opacity:1}],260);
  showActions(ctx.footer.firstElementChild);
  if(target>bounds.bottom-96)
    main.scrollTo({top:main.scrollTop+target-bounds.top-70,
      behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}

export function previewResult(ctx,v){
  const fresh=v.wrong.filter(id=>!ctx.index.stored.has(id));
  const back=ctx.stack.at(-1)?.page==='themes'?'테마 선택으로':'목록으로';
  ctx.main.innerHTML='<div class="rc-finished rc-preview-result"><span>'+icon(v.wrong.length?'cards':'check',24)+'</span>'+
    '<h3>OX '+v.answered+'장 중 '+(v.answered-v.wrong.length)+'장 정답</h3>'+
    '<p>'+(v.skipped?'정답만 본 OX '+v.skipped+'장은 제외했어요.<br>':'')+'미리 풀기 결과는 복습 일정에 반영되지 않아요.</p>'+
    (v.wrong.length?btn('retry','틀린 '+v.wrong.length+'장 다시 풀기','class="primary"'):'')+
    (fresh.length?btn('enroll-misses',icon('plus',15)+'오답 '+fresh.length+'장 복습 등록'):
      v.wrong.length?'<p>틀린 카드는 모두 복습에 등록돼 있어요.</p>':'')+
    btn('back',back,v.wrong.length?'':'class="primary"')+'</div>';
}

export function finish(ctx,animateEntry=true){
  const {main,footer,deck,index,tools}=ctx;
  const plan=todayPlan(deck,Date.now(),index.available),r=deck.run;
  const repeated=r.ids.filter(id=>index.stored.get(id)?.log.at(-1)?.[1]===1).length;
  const time=plan.next?'<p>다음 분 단위 복습은 '+when(plan.next)+'에 열려요.</p>':'';
  main.innerHTML='<div class="rc-finished"><span>'+icon('check',24)+'</span><h3>이번 학습을 마쳤어요.</h3>'+
    '<p>'+r.at+'장 복습'+(repeated?' · 다시 '+repeated+'장':'')+'</p>'+time+
    (plan.left?btn('today','지금 복습할 카드 '+plan.left+'장','class="primary"'):'')+btn('home','암기 홈으로')+'</div>';
  tools.innerHTML=r.undo?btn('undo','되돌리기','title="직전 평가 취소 (Z)"'):'';
  footer.replaceChildren();
  if(animateEntry)arrive(main.firstElementChild);
}
export function manage(ctx,v){
  const item=ctx.library.get(v.id),card=ctx.index.stored.get(v.id);
  const attr='data-id="'+v.id+'"';
  const {title,context}=promptParts(item);
  ctx.main.innerHTML='<div class="rc-form"><div class="rc-hint">'+esc(item.subject+' · '+cardTypes[item.kind])+'</div>'+
    (title?'<p>'+esc(title)+'</p>':'')+(context?'<p class="rc-context">'+esc(context)+'</p>':'')+
    '<h3>'+esc(masked(item))+'</h3>'+
    (card?'<p>복습 '+card.log.length+'회 · 다시 '+misses(card)+'회'+
      (card.schedule?' · 다음 복습 '+displayDate(card.schedule):'')+'</p>':'')+
    (card?.report?'<p>'+esc(card.report)+'</p>':'')+
    '<div class="rc-actions">'+(!card?btn('add','암기 카드에 추가',attr):'')+
    (card?.id.startsWith('mine-')?btn('edit','카드 수정',attr):'')+
    (card?.hold?btn('release','보류 해제',attr):btn('pause','출제 보류',attr))+
    btn('report','오류 메모 및 보류',attr)+
    (card?btn('forget','암기 카드 삭제',attr+' class="rc-danger"'):'')+'</div>'+
    '<p>카드만 보류하거나 삭제해도 기출 원문과 책갈피, 시험 점수는 유지돼요.</p></div>';
}

export function bindSessionKeys(ctx,action){
  const {panel,main,signal}=ctx;
  const top=()=>panel.open&&[...document.querySelectorAll('.paper-layer[open]')].at(-1)===panel&&!document.hidden;
  function focus(){
    if(top()&&['study','finish'].includes(ctx.view?.page))main.focus({preventScroll:true});
  }
  let frame;
  const resume=()=>{
    if(!top())return;
    focus();cancelAnimationFrame(frame);frame=requestAnimationFrame(focus);
  };
  signal.addEventListener('abort',()=>cancelAnimationFrame(frame),{once:true});
  window.addEventListener('focus',resume,{signal});
  document.addEventListener('visibilitychange',resume,{signal});
  window.addEventListener('pageshow',resume,{signal});
  window.addEventListener('keydown',e=>{
    if(!top()||e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)return;
    const v=ctx.view;
    if(!v||!['study','finish'].includes(v.page)||e.target?.closest?.('input,textarea,select,[contenteditable=true]'))return;
    if(v.mode==='preview'&&(e.key==='ArrowLeft'&&v.at||e.key==='ArrowRight'&&v.revealed)){
      e.preventDefault();e.stopImmediatePropagation();
      if(!e.repeat&&!ctx.busy)action(e.key==='ArrowLeft'?'prev-preview':'next-preview');
      return;
    }
    const key=/^Key[A-Z]$/.test(e.code)?e.code.slice(3):e.key?.toUpperCase();
    const space=e.code==='Space'||e.key===' ';
    if(space&&e.target?.closest?.('summary'))return;
    if(!space&&!['O','X','Z','G','1','2','3','4'].includes(key))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(e.repeat||ctx.busy)return;
    if(key==='Z'&&v.mode!=='preview'&&ctx.deck.run?.undo)return action('undo');
    if(v.page!=='study')return;
    if(space){
      if(!v.revealed)return action('reveal');
      if(v.mode==='preview')return action('next-preview');
      return;
    }
    if(!v.revealed&&['O','X'].includes(key))return action('judge',key);
    if(v.revealed&&key==='G')main.querySelector('[data-act="guide"]')?.click();
    else if(v.revealed&&/^[1-4]$/.test(key))ctx.footer.querySelector('[data-act="rate"][data-id="'+key+'"]:enabled')?.click();
  },{capture:true,signal});
}
