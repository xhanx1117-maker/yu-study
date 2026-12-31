import {findMarkup,bindWords,comparison,focusStudy} from './recall-find.js';
import {offerComparison} from './recall-suggest.js';
import {icon} from './interface.js';
import {esc} from './ui.js';
import {cardTypes,defaults,interval,again,misses,uncertainPick,modes,predictions,ratingNames,todayPlan} from './recall-model.js';
import {topicName,pageLabel} from './guide-catalog.js';
import {guideFocus} from './guide-focus.js';
import {sourceName} from './recall-source.js';
import {btn,ghost,when} from './recall-view.js';
import {masked,promptParts} from './recall-prompt.js';
import {errorInk} from './recall-ink.js';
import {practiceSnapshot,responseProof} from './recall-practice.js';
import {remember} from './recall-store.js';
import {studyDay} from './study-events.js';

const animate=(node,frames,duration)=>{
  if(node?.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches)
    node.animate(frames,{duration,easing:'cubic-bezier(.22,.75,.22,1)'});
};
export const arrive=node=>animate(node,[{opacity:0,transform:'translateY(5px)'},{opacity:1,transform:'none'}],195);
const showActions=node=>animate(node,[{opacity:.58},{opacity:1}],145);
const displayDate=s=>s.scheduled_days?studyDay(s.due).replaceAll('-','.'):when(s.due);
const getAnswer=item=>item.kind==='ox'?item.verdict:item.answer;
const badPick=(item,v)=>v.pick&&v.pick!==item.verdict;
export const guideSelection=item=>item.kind==='ox'?'option':item.line?{recallLine:item.line}:undefined;
// Use exactly the reader's test for the connected edition. An ordinary link
// to a printed page should not promise an underlined answer.
function markGuides(ctx,item){
  void offerComparison(ctx,item);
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
export function displayPrompt(item,ink){
  // A blank can wrap, but a trailing comma or short Korean particle belongs
  // on its line. The hidden answer must never appear in the front-side DOM.
  const {text,title,context}=promptParts(item),question=ink?.html??esc(text);
  const body=item.kind==='cloze'?question.replace(/\[\[[^\[\]\n]+\]\]((?:[가-힣]{1,4}(?![가-힣]))?[,\.!?…。]?)/gu,
    '<span class="rc-gap"><span class="rc-blank" aria-label="빈칸"></span>$1</span>'):question;
  return (title?'<p class="rc-stem">'+esc(title)+'</p>':'')+
    (context?'<p class="rc-context">'+esc(context)+'</p>':'')+
    '<div class="rc-question">'+body+'</div>';
}
function solution(item,v,ink){
  const ox=item.kind==='ox',answer=getAnswer(item);
  const wrong=badPick(item,v);
  const source=ox?sourceName(item):item.basis;
  const unsure=v.pick===uncertainPick;
  const explanation=ox?item.reason:item.extra;
  const original=ox&&promptParts(item).edited?
    '<details class="rc-original"><summary>원문 선지</summary><p>'+esc(item.heading)+'<br>'+esc(item.statement)+'</p></details>':'';
  return '<div class="rc-solution" aria-live="polite"><div class="rc-verdict">'+
    (ox?'<strong data-value="'+answer+'">'+answer+'</strong> <b>'+(answer==='O'?'옳은 선지':'틀린 선지')+'</b>'+
      (unsure?'<span data-outcome="unsure">△ 헷갈림</span>':v.pick?'<span data-outcome="'+(wrong?'miss':'hit')+'">내 답 '+v.pick+' · '+(wrong?'오답':'정답')+'</span>':''):
      '<span>정답</span> <b>'+esc(answer)+'</b>')+'</div>'+
    comparison(v,item,promptParts(item).text,ink)+
    (ink?'<p class="rc-correction"><span>바로잡기</span> <mark><span>'+esc(ink.fix)+'</span></mark></p>':'')+
    (explanation&&ink?.fix!==explanation?'<p>'+esc(explanation)+'</p>':'')+
    (source?'<div class="rc-cite"><span>'+esc(source)+(item.checkedAt?' · '+esc(item.checkedAt.replaceAll('-','.'))+' 검토':'')+'</span>'+
      (ox?btn('original',icon('file',15)+'원문 문제', 'title="원문 문제 보기 (R)" aria-keyshortcuts="R"'):'')+'</div>':'')+
    hintLinks(item)+original+'</div>';
}
function frontFooter(item,v){
  if(v.finding)return '<div class="rc-front-choices rc-finding">'+
    '<small>틀렸다고 생각한 말을 짚으세요. 여러 곳을 고르거나 한 번 더 눌러 해제할 수 있어요.</small>'+
    '<div>'+btn('reconsider','답 바꾸기')+btn('reveal','<kbd>Space</kbd> 정답 확인','class="primary"')+'</div></div>';
  const show=btn('reveal','<kbd>Space</kbd> 정답 확인','class="rc-space"');
  const prev=v.mode==='preview'&&v.at?btn('prev-preview',icon('back',17),'class="rc-prev" aria-label="이전 카드"'):'';
  return '<div class="rc-front-choices">'+(item.kind==='ox'?
    '<div>'+['O','X',uncertainPick].map((s,i)=>btn('judge',s,'data-id="'+s+'" aria-keyshortcuts="'+
      ['O','X','D'][i]+'" aria-label="'+['O, 옳은 선지','X, 틀린 선지','△, 헷갈림'][i]+'"'+
      (i===2?' title="헷갈림 (D)"':''))).join('')+'</div>'+show+prev:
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
    (v.pick===uncertainPick?'△는 정오와 구분하고 ‘다시’로 복습해요.':wrong?'놓친 카드는 ‘다시’로 복습해요.':'얼마나 잘 떠올렸나요?')+
    (item.pages.length?'<span><kbd>G</kbd> 필기노트</span>':'')+'</div><div>'+
    [1,2,3,4].map(i=>btn('rate','<span><kbd>'+i+'</kbd>'+ratingNames[i]+'</span><small>'+interval(times[i])+'</small>',
      'data-id="'+i+'" '+(wrong&&i!==1?'disabled':'')+(i===3&&!wrong||i===1&&wrong?' class="rc-preferred"':''))).join('')+'</div></div>';
}

export function study(ctx,v,fresh=true){
  const {main,deck,tools}=ctx,preview=v.mode==='preview',run=preview?v:deck.run;
  const id=run.ids[run.at],item=ctx.library.get(id),card=ctx.index.stored.get(id);
  const ink=v.revealed?errorInk(item,promptParts(item).text):null;
  tools.innerHTML=(run.undo?btn('undo','되돌리기','title="직전 평가 취소 (Z)"'):'')+
    btn('zoom',ctx.large?'기본 크기':'글자 확대','aria-pressed="'+ctx.large+'"')+
    ghost('manage','settings','카드 관리','data-id="'+id+'"');
  main.innerHTML='<article class="rc-session"><div class="rc-session-meta"><span>'+cardTypes[item.kind]+
    '</span>'+(item.kind==='ox'&&!v.revealed&&!v.finding?
      btn('find','X 직접 찾기','class="rc-find" aria-pressed="'+ctx.find+'" title="X를 고른 뒤 틀린 표현을 직접 짚기"'):'')+
    '<span>'+(v.inspect?'해설':v.practice?'':modes[v.mode])+(v.practice?'':'　')+(run.at+1)+' / '+run.ids.length+'</span></div>'+
    '<progress max="'+run.ids.length+'" value="'+(run.at+Number(!!v.revealed))+'" aria-label="학습 진행"></progress>'+
    '<div class="rc-stage"><div class="rc-copy"><div class="rc-prompt">'+displayPrompt(item,ink)+'</div>'+
    (v.revealed?solution(item,v,ink):'')+'</div></div></article>';
  bottom(ctx,v,item,card);
  if(v.revealed)markGuides(ctx,item);
  else if(v.finding){
    main.querySelector('.rc-question').innerHTML=findMarkup(promptParts(item).text,v.finding);
    bindWords(ctx,v);
  }
  main.scrollTop=0;
  if(fresh){
    const next=main.querySelector('.rc-copy');
    if(run.at)animate(next,[{opacity:.55,transform:'translateY(3px)'},{opacity:1,transform:'none'}],165);
    else arrive(next);
    showActions(ctx.footer.firstElementChild);
  }
}
export function reveal(ctx,v,pick){
  if(v.revealed)return;
  const {main,deck}=ctx;
  const run=v.mode==='preview'?v:deck.run;
  const id=run.ids[run.at],item=ctx.library.get(id);
  if(pick&&item.kind!=='ox')return;
  const question=main.querySelector('.rc-question'),text=promptParts(item).text;
  if(v.finding){
    if(v.finding.id!==id||pick)return;
    pick='X';
    v.guesses??=new Map();v.guesses.set(id,v.finding.words);v.finding=null;
    question.removeAttribute('role');question.removeAttribute('aria-label');
    question.onclick=question.onkeydown=null;
    question.textContent=text;
  }else if(pick==='X'&&ctx.find){
    v.finding={id,at:0,words:new Set()};
    question.innerHTML=findMarkup(text,v.finding);
    main.querySelector('.rc-find')?.remove();
    bindWords(ctx,v);bottom(ctx,v,item);
    const first=question.querySelector('[data-word]');
    first?.focus({preventScroll:true});first?.scrollIntoView({block:'nearest'});
    showActions(ctx.footer.firstElementChild);return;
  }
  main.querySelector('.rc-find')?.remove();
  v.revealed=true;v.pick=pick;
  main.querySelector('progress').value=run.at+1;
  if(v.mode==='preview'){
    v.responses.set(id,pick);
    if(pick||v.practice)remember(ctx,{...(pick?{id,pick,verdict:item.verdict,proof:responseProof(item)}:{}),draft:practiceSnapshot(v,ctx.library)});
  }
  const block=main.querySelector('.rc-prompt'),copy=block.parentElement;
  const top=block.getBoundingClientRect().top,opacity=getComputedStyle(copy).opacity;
  for(const motion of copy.getAnimations?.()||[])motion.cancel();
  const ink=errorInk(item,promptParts(item).text);
  if(ink)block.querySelector('.rc-question').innerHTML=ink.html;
  block.insertAdjacentHTML('afterend',solution(item,v,ink));
  const answer=block.nextElementSibling;
  markGuides(ctx,item);
  bottom(ctx,v,item,ctx.index.stored.get(id));
  // Move the question and answer on one track. Animating the prompt alone
  // allows the answer to cross it when the centered content grows.
  const moved=top-block.getBoundingClientRect().top;
  const bounds=main.getBoundingClientRect(),target=answer.getBoundingClientRect().top;
  const point=block.querySelector('mark')?.getBoundingClientRect().top;
  const start=point==null?target-70:Math.min(point-35,target-70);
  if(Math.abs(moved)>1||opacity!=='1')
    animate(copy,[{opacity,transform:'translateY('+moved+'px)'},{opacity:1,transform:'none'}],245);
  animate(answer,[{opacity:0},{opacity:0,offset:.14},{opacity:1}],260);
  showActions(ctx.footer.firstElementChild);
  if(target>bounds.bottom-112||point!=null&&point<bounds.top)
    main.scrollTo({top:main.scrollTop+start-bounds.top,
      behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}

export function retryIds(v){
  return v.subset==='unsure'?v.unsure:v.subset==='wrong'?v.wrong:v.retry;
}
export function previewResult(ctx,v){
  const ids=retryIds(v),fresh=ids.filter(id=>!ctx.index.stored.has(id));
  const both=v.wrong.length&&v.unsure.length;
  const back=({themes:'테마 선택으로',practice:'실전 OX로'})[ctx.stack.at(-1)?.page]||'목록으로';
  const select=both?'<div class="rc-segment rc-subset" role="group" aria-label="다시 풀 카드">'+
    [['all','모두'],['wrong','오답 '+v.wrong.length],['unsure','△ '+v.unsure.length]].map(([k,label])=>
      btn('subset',label,'data-id="'+k+'" aria-pressed="'+(v.subset===k)+'"')).join('')+'</div>':'';
  const label=v.subset==='wrong'||!v.unsure.length?'틀린 ':v.subset==='unsure'||!v.wrong.length?'헷갈린 ':'';
  const result=v.answered?'OX '+v.answered+'장 중 '+(v.answered-v.wrong.length)+'장 정답':'OX 학습을 마쳤어요';
  ctx.main.innerHTML='<div class="rc-finished rc-preview-result"><span>'+icon(ids.length?'cards':'check',24)+'</span>'+
    '<h3>'+result+'</h3><p>'+(v.unsure.length?'△ 헷갈림 '+v.unsure.length+'장은 정오 집계에서 제외했어요.<br>':'')+
    (v.skipped?'정답만 본 OX '+v.skipped+'장은 제외했어요.<br>':'')+'미리 풀기 결과는 복습 일정에 반영되지 않아요.</p>'+
    select+(ids.length?btn('retry',label+ids.length+'장 다시 풀기','class="primary"'):'')+
    (fresh.length?btn('enroll-misses',icon('plus',15)+(v.unsure.length?'':'오답 ')+fresh.length+'장 복습 등록'):
      ids.length?'<p>선택한 카드는 모두 복습에 등록돼 있어요.</p>':'')+
    btn('back',back,ids.length?'':'class="primary"')+'</div>';
}

export function finish(ctx,animateEntry=true){
  const {main,footer,deck,index,tools}=ctx;
  const plan=todayPlan(deck,Date.now(),index.available),r=deck.run;
  const recent=r.ids.map(id=>index.stored.get(id)?.log.at(-1));
  const unsure=recent.filter(a=>a?.[2]===uncertainPick).length;
  const repeated=recent.filter(a=>a?.[1]===1&&a[2]!==uncertainPick).length;
  const time=plan.next?'<p>다음 분 단위 복습은 '+when(plan.next)+'에 열려요.</p>':'';
  main.innerHTML='<div class="rc-finished"><span>'+icon('check',24)+'</span><h3>이번 학습을 마쳤어요.</h3>'+
    '<p>'+r.at+'장 복습'+(repeated?' · 다시 '+repeated+'장':'')+(unsure?' · △ '+unsure+'장':'')+'</p>'+time+
    (plan.left?btn('today','지금 복습할 카드 '+plan.left+'장','class="primary"'):'')+btn('home','암기 홈으로')+'</div>';
  tools.innerHTML=r.undo?btn('undo','되돌리기','title="직전 평가 취소 (Z)"'):'';
  footer.replaceChildren();
  if(animateEntry)arrive(main.firstElementChild);
}
export function manage(ctx,v){
  const item=ctx.library.get(v.id),card=ctx.index.stored.get(v.id);
  const attr='data-id="'+v.id+'"';
  const failed=misses(card),uncertain=again(card)-failed;
  const {title,context}=promptParts(item);
  ctx.main.innerHTML='<div class="rc-form"><div class="rc-hint">'+esc(item.subject+' · '+cardTypes[item.kind])+'</div>'+
    (title?'<p>'+esc(title)+'</p>':'')+(context?'<p class="rc-context">'+esc(context)+'</p>':'')+
    '<h3>'+esc(masked(item))+'</h3>'+
    (card?'<p>복습 '+card.log.length+'회 · 다시 '+failed+'회'+(uncertain?' · △ '+uncertain+'회':'')+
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
    if(top()&&['study','finish'].includes(ctx.view?.page))focusStudy(main,ctx.view);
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
    if(!top()||e.defaultPrevented||e.isComposing||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)return;
    const v=ctx.view;
    if(!v||!['study','finish'].includes(v.page)||e.target?.closest?.('input,textarea,select,[contenteditable=true]'))return;
    if(v.finding&&['ArrowLeft','ArrowRight'].includes(e.key))return;
    if(v.mode==='preview'&&(e.key==='ArrowLeft'&&v.at||e.key==='ArrowRight'&&v.revealed)){
      e.preventDefault();e.stopImmediatePropagation();
      if(!e.repeat&&!ctx.busy)action(e.key==='ArrowLeft'?'prev-preview':'next-preview');
      return;
    }
    const key=/^Key[A-Z]$/.test(e.code)?e.code.slice(3):e.key?.toUpperCase();
    const space=e.code==='Space'||e.key===' ';
    if(space&&e.target?.closest?.('summary,.rc-find,[data-act="reconsider"]'))return;
    if(!space&&!['O','X','D','Z','G','R','1','2','3','4'].includes(key))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(e.repeat||ctx.busy)return;
    if(v.finding&&!space)return;
    if(key==='Z'&&v.mode!=='preview'&&ctx.deck.run?.undo)return action('undo');
    if(v.page!=='study')return;
    if(space){
      if(!v.revealed)return action('reveal');
      if(v.mode==='preview')return action('next-preview');
      return;
    }
    if(!v.revealed&&['O','X','D'].includes(key))return action('judge',key==='D'?uncertainPick:key);
    if(v.revealed&&key==='R')main.querySelector('[data-act="original"]')?.click();
    if(v.revealed&&key==='G')main.querySelector('[data-act="guide"]')?.click();
    else if(v.revealed&&/^[1-4]$/.test(key))ctx.footer.querySelector('[data-act="rate"][data-id="'+key+'"]:enabled')?.click();
  },{capture:true,signal});
}
