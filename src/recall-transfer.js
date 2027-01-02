import {paperLayer} from './paper-layer.js';
import {icon} from './interface.js';
import {esc,guard} from './ui.js';
import {state} from './db.js';
import {openGuide} from './guide-ui.js';
import {topicName,pageLabel} from './guide-catalog.js';
import {sheetReadings} from './sheet-readings.js';
import {loadGroups,related,examSet} from './recall-relations.js';
import {scanSources,originalParts,sourceName,buildLibrary} from './recall-source.js';
import {promptParts} from './recall-prompt.js';
import {errorInk} from './recall-ink.js';
import {oxOptions} from './ox-model.js';
import {screenText} from './explanation-presentation.js';
import {linkedInk} from './choice-ink.js';
import {guideFocus} from './guide-focus.js';
import {openOriginal} from './recall-original.js';
import {changePage} from './practice-dialog.js';

const button=(label,act,value='',attr='')=>'<button type="button" data-transfer="'+act+'" data-num="'+value+'" '+attr+'>'+label+'</button>';
const digits='①②③④⑤';
const caption=item=>[item.source,item.form&&item.form+'책형',item.ref.number+'번'].filter(Boolean).join(' · ');
const old='해설이나 원문이 바뀌어 이 문제는 제외했어요.';
const fix=ink=>ink?'<p class="rc-correction"><span>바로잡기</span><mark><span>'+esc(ink.fix)+'</span></mark></p>':'';
function links(item,index){
  return item.pages.map((t,i)=>button('<span>'+esc(topicName(t))+'</span><small>'+icon('book',15)+pageLabel(t)+
    icon('chevron',14)+'</small>','note',i,'data-side="'+index+'" class="rc-guide"')).join('');
}
function pane(item,index){
  const {text,title,context}=promptParts(item);
  const ink=errorInk(item,text);
  return '<section><div class="rc-verdict"><strong data-value="'+item.verdict+'">'+item.verdict+'</strong>'+
    '<b>'+(index?'비교 선지':'내가 본 선지')+'</b></div>'+
    (title?'<p class="rc-stem">'+esc(title)+'</p>':'')+(context?'<p class="rc-context">'+esc(context)+'</p>':'')+
    '<div class="rc-question">'+(ink?.html||esc(text))+'</div>'+fix(ink)+(ink?.fix===item.reason?'':'<p>'+esc(item.reason)+'</p>')+
    '<div class="rc-cite"><span>'+esc(sourceName(item))+'</span>'+button('원문 문제','original',index)+'</div>'+
    links(item,index)+'</section>';
}

export function examContent(row,target){
  const parts=originalParts(row,target);
  if(!parts||!parts.choices[target.answer-1]||parts.choices.some(x=>!x)||row.visual)return;
  // The selected option is not necessarily the key. The official answer
  // applies even if the learner is practising an incorrect statement.
  const note=row.notes[target.noteIndex];
  if(!note||!parts.choices.every((_,i)=>note.options.some(o=>o.number===i+1&&o.reason?.trim())))return;
  const items=oxOptions(row).items;
  if(note.options.some(o=>!screenText(o.reason)))return;
  const options=note.options.map(o=>({
    number:o.number,ox:o.ox,reason:screenText(o.reason),
    item:items.find(x=>x.ref.option===o.number&&x.noteIndex===target.noteIndex)
  }));
  return {...parts,options};
}

function examFront(target,parts){
  const {shared,stem,passage,choices}=parts;
  return '<div class="rc-cite">'+esc(caption(target))+'</div>'+
    (shared?'<p>'+esc(shared)+'</p>':'')+'<h3>'+esc(stem)+'</h3>'+
    (passage?'<p class="rc-context">'+esc(passage)+'</p>':'')+
    '<div class="rc-test-choices">'+choices.map((t,i)=>button('<b>'+digits[i]+'</b><span>'+esc(t)+'</span>','choose',i+1)).join('')+'</div>';
}
async function examBack(main,pick,pair,parts,signal){
  const {title,other}=pair,answer=other.answer,index=other.ref.option;
  const choices=main.querySelectorAll('[data-transfer="choose"]');
  for(const b of choices){
    b.disabled=true;
    const n=Number(b.dataset.num);
    if(n===answer||n===pick)b.dataset.result=n===answer?'right':'wrong';
  }
  // Correct selection and statement truth are independent (옳지 않은 것은).
  // Wait until the learner has committed, then highlight supported X claims
  // in the linked option, the key and the learner's own choice, once each.
  const paragraphs=await Promise.all([...new Set([index,answer,pick])].map(async n=>{
    const {item,ox,reason}=parts.options.find(o=>o.number===n);
    const ink=ox==='X'&&item?await linkedInk(item).catch(()=>null):null;
    if(ink&&!signal.aborted)choices[n-1].querySelector('span').innerHTML=ink.html;
    const label=[n===index&&'연결 선지',n===answer?'정답':n===pick&&'내 답'].filter(Boolean).join(' · ');
    return '<div class="rc-test-reason"><div class="rc-verdict"><b>'+digits[n-1]+
      '</b><strong data-value="'+ox+'">'+ox+'</strong><small>'+label+'</small></div>'+
      fix(ink)+(ink?.fix===reason?'':'<p>'+esc(reason)+'</p>')+(n===index?links(other,1):'')+'</div>';
  }));
  if(signal.aborted)return;
  const key=pick===answer;
  main.querySelector('.rc-session').insertAdjacentHTML('beforeend','<section class="rc-solution" tabindex="-1" aria-live="polite">'+
    '<div class="rc-verdict"><strong data-value="'+(key?'O':'X')+'">'+(key?'맞혔어요':'틀렸어요')+
    '</strong><b>정답 '+answer+'번</b><span>내 답 '+pick+'번</span></div>'+
    '<h3>'+esc(title)+'</h3>'+paragraphs.join('')+'</section>');
  const solution=main.querySelector('.rc-solution');
  solution.focus({preventScroll:true});
  solution.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  return key;
}

export async function openTransfer(ctx,opener,item,ids,observed){
  const exam=!item;
  const {main,panel,controls,footer,signal,close}=paperLayer(exam?'다른 연도 기출':'유사 선지 비교',opener);
  panel.classList.add('recall-layer','rc-transfer');
  panel.classList.toggle('rc-large',ctx.large);
  footer.className='rc-footer';main.tabIndex=-1;
  main.setAttribute('role','region');
  main.textContent='기출 원문을 대조하고 있어요.';
  controls.innerHTML=button(ctx.large?'기본 크기':'글자 확대','zoom','','aria-pressed="'+ctx.large+'"');
  let library=ctx.library,archive,queue=[],i=0,pair,parts,ready=false,checked=false,busy=false;
  const results=new Map();
  function hintGuides(){
    const sides=[pair.item,pair.other];
    for(const b of main.querySelectorAll('[data-transfer="note"]')){
      const x=sides[Number(b.dataset.side)],t=x.pages[Number(b.dataset.num)];
      const hash=archive.studyGuides?.[t.subject];
      if(!hash)continue;
      void guideFocus(hash,t,x.pages,'option').then(focus=>{
        if(!b.isConnected||!focus?.pages.get(t.start)?.length)return;
        b.dataset.ink='true';
        b.setAttribute('aria-label',topicName(t)+' '+pageLabel(t)+' · 근거 표시');
      }).catch(()=>{});
    }
  }
  function draw(direction=0){
    pair=queue[i];
    const {title,item,other}=pair;
    parts=pair.parts;
    checked=false;
    const count=(i+1)+' / '+queue.length;
    main.innerHTML=exam?'<article class="rc-session rc-test">'+examFront(other,parts)+'</article>':
      '<article class="rc-session rc-side"><h3>'+esc(title)+'</h3><div class="rc-columns rc-solution">'+pane(item,0)+pane(other,1)+'</div></article>';
    footer.innerHTML=exam?'<div class="rc-foot"><span>'+count+'</span><small>정답을 고르세요. 복습 일정은 유지돼요.</small></div>':
      queue.length<2?'':'<div class="rc-foot">'+button('이전','prev','',i?'':'disabled')+'<span>'+count+'</span>'+
        button('다음 선지','next','',i===queue.length-1?'disabled':'')+'</div>';
    main.scrollTop=0;main.focus({preventScroll:true});
    if(!exam)hintGuides();
    if(direction)changePage(main.firstElementChild,direction);
  }
  function finish(){
    const wrong=queue.filter(x=>results.get(x)===false);
    main.innerHTML='<article class="rc-session rc-test"><h3>'+queue.length+'문항 중 '+(queue.length-wrong.length)+'문항 정답</h3>'+
      '<p class="rc-hint">확인용 풀이예요. 시험 점수와 복습 일정은 바뀌지 않아요.</p>'+
      wrong.map(x=>'<div class="rc-test-miss"><b>'+esc(x.title)+'</b><p>'+esc(caption(x.other))+'</p></div>').join('')+'</article>';
    footer.innerHTML='<div class="rc-foot">'+(wrong.length?button('틀린 문제 다시 풀기','retry'):'')+
      button('완료','done','','class="primary"')+'</div>';
    main.scrollTop=0;main.focus({preventScroll:true});ready=false;pair=null;
  }
  const perform=guard(async(b)=>{
    if(busy||signal.aborted||b.disabled)return;
    const act=b.dataset.transfer,n=Number(b.dataset.num);
    if(act==='zoom'){
      const large=panel.classList.toggle('rc-large');
      b.textContent=large?'기본 크기':'글자 확대';b.setAttribute('aria-pressed',String(large));return;
    }
    if(act==='done')return close();
    if(act==='retry'&&!ready){
      queue=queue.filter(x=>results.get(x)===false);results.clear();i=0;ready=true;draw(1);return;
    }
    if(!ready||!pair)return;
    if(act==='choose'&&exam&&!checked&&parts.choices[n-1]){
      busy=true;
      try{results.set(pair,await examBack(main,n,pair,parts,signal))}
      finally{busy=false}
      if(signal.aborted)return;
      checked=true;hintGuides();
      footer.innerHTML='<div class="rc-foot"><span>'+(i+1)+' / '+queue.length+'</span>'+
        button(i+1<queue.length?'다음 문제':'결과 보기','next','','class="primary"')+'</div>';return;
    }
    if(act==='next'&&(!exam||checked)){
      if(i+1<queue.length){i++;draw(1)}
      else if(exam)finish();
      return;
    }
    if(act==='prev'&&!exam&&i>0){i--;draw(-1);return}
    const sides=[pair.item,pair.other];
    busy=true;
    try{
      if(act==='original')await openOriginal(sides[n],b,panel.classList.contains('rc-large'));
      if(act==='note'){
        const x=sides[Number(b.dataset.side)];
        await openGuide(archive,x.pages[n],b,x.pages,'option');
      }
    }finally{busy=false}
  });
  panel.addEventListener('click',e=>{
    const btn=e.target.closest('[data-transfer]');
    if(btn&&btn.isConnected)void perform(btn);
  },{signal});
  window.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||document.hidden||
       [...document.querySelectorAll('.paper-layer[open]')].at(-1)!==panel)return;
    const jump=e.key==='ArrowRight'?'next':e.key==='ArrowLeft'?'prev':'';
    const key=exam&&/^[1-5]$/.test(e.key)?'[data-transfer="choose"][data-num="'+e.key+'"]':
      jump?'[data-transfer="'+jump+'"]':e.code==='KeyG'?'[data-transfer="note"]':'';
    if(!key)return;
    const button=panel.querySelector(key);
    if(button){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)button.click()}
  },{capture:true,signal});
  try{
    const groups=await loadGroups();
    archive=await state();
    if(signal.aborted)return;
    if(ctx.partial)library=buildLibrary(ctx.deck,await scanSources(archive,{signal}),ctx.topics);
    const links=exam?examSet(ids,library,ctx.index.stored,groups):
      related(item,library,ctx.index.stored,groups).filter(link=>!observed||observed.has(link.other.id));
    if(signal.aborted)return;
    // Validate both ends against the current archive. No figure, answer leak,
    // fallback to a sibling booklet, or partial exercise on a lost resource.
    const refs=new Map();
    const key=x=>JSON.stringify([x.ref.doc,x.ref.number]);
    for(const link of links)for(const x of [link.item,link.other])refs.set(key(x),x.ref);
    const rows=await sheetReadings(archive,{refs:[...refs.values()]},{signal});
    if(signal.aborted)return;
    const map=new Map([...refs.keys()].map((k,i)=>[k,rows[i]]));
    for(const pair of links){
      if(!originalParts(map.get(key(pair.item)),pair.item))continue;
      const row=map.get(key(pair.other));
      if(exam){
        const parts=examContent(row,pair.other);
        if(parts)queue.push({...pair,parts});
      }else if(originalParts(row,pair.other))queue.push(pair);
    }
    if(!queue.length){
      main.textContent=links.length?old:'현재 자료에서 대조할 수 있는 선지가 없어요.';return;
    }
    ready=true;draw();
  }catch{if(!signal.aborted)main.textContent='원문을 대조할 수 없어요. 자료실에서 연결 상태를 확인해 주세요.'}
}
