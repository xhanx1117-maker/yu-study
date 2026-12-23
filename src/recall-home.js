import {guard} from './ui.js';
import {icon} from './interface.js';
import {subjects as profile} from './model.js';
import {loadDeck} from './recall-store.js';
import {canResume,live,subjects,todayPlan} from './recall-model.js';

export function mountRecall(anchor,archive){
  const visible=subjects.filter(s=>profile.includes(s));
  if(!visible.length)return ()=>{};
  const section=document.createElement('section');
  section.className='recall-home';section.setAttribute('aria-label','오늘의 암기');
  section.innerHTML='<button type="button" data-rc-home>'+icon('cards',19)+'<strong>오늘의 암기</strong>'+
    '<span class="rc-breakdown"></span>'+icon('chevron',15)+'</button>'+
    '<div class="rc-meter" hidden><span></span><progress></progress></div>'+
    '<button type="button" data-rc-start>카드 찾기</button>';
  anchor.before(section);
  const open=section.firstElementChild,start=section.lastElementChild;
  const meter=section.querySelector('.rc-meter');
  let timer,seq=0,go=false,known;
  const docs=new Map(archive.documents.map(d=>[d.id,d.deleted?null:d.hash]));
  const excluded=new Set((archive.libraryCards||[]).filter(c=>c.deleted||c.excluded).map(c=>c.id));
  for(const paper of archive.officialPapers||[])
    if(!docs.has(paper.id)&&!excluded.has(paper.id))docs.set(paper.id,paper.pdfHash);
  const hashes=new Set(docs.values());
  const available=c=>visible.includes(c.subject)&&(c.kind!=='ox'||
    (known?known.has(c.id):hashes.has(c.ref.hash)));
  const launch=guard(async e=>{
    const direct=e.currentTarget===start&&go,opener=e.currentTarget;
    const {openRecall}=await import('./recall-ui.js');
    if(section.isConnected)await openRecall(opener,{direct});
  });
  open.onclick=launch;start.onclick=launch;
  function render(deck){
    clearTimeout(timer);
    const now=Date.now(),plan=todayPlan(deck,now,available);
    const {day,left,done,next,buckets}=plan;
    const pending=canResume(deck.run,day)&&new Set(deck.run.ids.slice(deck.run.at));
    const resume=pending&&(deck.run.mode==='today'?[...plan.due,...plan.fresh]:deck.cards)
      .some(c=>pending.has(c.id)&&live(c)&&available(c));
    go=Boolean(left||resume);
    open.querySelector('.rc-breakdown').innerHTML=visible.map(s=>'<span>'+s+' <b>'+buckets[s].left+'</b></span>').join('');
    meter.hidden=!done&&!left;
    meter.firstElementChild.textContent=done+' / '+(done+left);
    meter.lastElementChild.max=done+left||1;meter.lastElementChild.value=done;
    meter.lastElementChild.setAttribute('aria-label','오늘 복습한 카드');
    start.textContent=resume?'이어하기':left?'복습 시작':done?'오늘 완료':'카드 찾기';
    const tomorrow=Date.parse(day+'T00:00:00+09:00')+86400000;
    timer=setTimeout(reload,Math.max(200,Math.min(tomorrow,next||tomorrow)-now+100));
  }
  const reload=guard(async()=>{
    const stamp=++seq,value=await loadDeck();
    if(stamp===seq&&section.isConnected)render(value);
  });
  function update(e){seq++;render(e.detail)}
  function checked(e){known=e.detail.ids;seq++;render(e.detail.deck)}
  function visibleAgain(){if(!document.hidden)void reload()}
  window.addEventListener('yu-recall',update);
  window.addEventListener('yu-recall-index',checked);
  window.addEventListener('focus',visibleAgain);
  document.addEventListener('visibilitychange',visibleAgain);
  void reload();
  return ()=>{
    seq++;clearTimeout(timer);
    window.removeEventListener('yu-recall',update);
    window.removeEventListener('yu-recall-index',checked);
    window.removeEventListener('focus',visibleAgain);
    document.removeEventListener('visibilitychange',visibleAgain);
  };
}
