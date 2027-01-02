import {findSetting,toggleFinding,focusStudy} from './recall-find.js';
import {state} from './db.js';
import {guard,notice,clearNotice,esc} from './ui.js';
import {icon} from './interface.js';
import {subjects as profile} from './model.js';
import {paperLayer} from './paper-layer.js';
import {openGuide} from './guide-ui.js';
import {studyDay} from './study-events.js';
import {canResume,freshRevision,rate,reviseRun,startRun,subjects,todayPlan,undoRating,validateDeck} from './recall-model.js';
import {loadDeck,loadScheduler,saveDeck,loadRecent,remember} from './recall-store.js';
import {recallTopics,scanSources,buildLibrary,addCards,savedCard} from './recall-source.js';
import {recallIndex,reviewGroups,listView,queueIds,remaining,previewScore,topicIds} from './recall-queue.js';
import {practicePools,practiceIds,practiceSnapshot,resumePractice,responseProof} from './recall-practice.js';
import {openOriginal} from './recall-original.js';
import {headings,btn,ghost,dashboard,drawPractice,drawThemes,themeFooter,drawList,listFooter} from './recall-view.js';
import {renderForm,formChange} from './recall-form.js';
import {arrive,bindSessionKeys,bottom,finish,guideSelection,manage,previewResult,retryIds,reveal,study} from './recall-session.js';

const titles={home:'오늘의 암기',practice:'실전 OX',themes:'테마별 암기',settings:'암기 설정',edit:'새 카드',
  report:'오류 메모',manage:'카드 관리',finish:'학습 완료',summary:'미리 풀기 결과',confirm:'확인'};
const listIds=v=>v.checked.size?[...v.checked]:v.ids;
const ask=(name,message,label,next)=>({page:'confirm',name,message,label,next});
const home=subject=>({page:'home',subject:subject||''});
const isSession=v=>v&&['study','finish','summary'].includes(v.page);
const visible=subjects.filter(s=>profile.includes(s));
const waiting='<div class="rc-empty"><p>원문과 해설을 대조하고 있어요.</p><progress max="1" aria-label="카드 준비"></progress></div>';

function controller(layer){
  const {panel,signal,main,footer}=layer;
  const header=panel.querySelector('header'),title=header.querySelector('h2');
  const tools=layer.controls;
  footer.className='rc-footer';
  const back=document.createElement('button');
  back.type='button';back.dataset.act='back';back.setAttribute('aria-label','뒤로');back.innerHTML=icon('back',19);
  header.prepend(back);
  const ctx={...layer,visible,tools,find:findSetting(),stack:[],large:false,busy:false};
  let timer;
  main.tabIndex=-1;
  function refresh(){
    ctx.library=buildLibrary(ctx.deck,ctx.candidates,ctx.topics);
    ctx.index=recallIndex(ctx.deck,ctx.library,visible);
  }
  async function prepare(only){
    const bar=main.querySelector('progress');
    ctx.candidates=await scanSources(ctx.archive,{signal,only,progress:f=>bar.value=f});
    if(signal.aborted)return;
    ctx.partial=!!only;
    refresh();
    if(!only)window.dispatchEvent(new CustomEvent('yu-recall-index',{detail:{ids:new Set(ctx.library.keys()),deck:ctx.deck}}));
  }
  function showError(error){
    if(!signal.aborted)main.innerHTML='<div class="rc-empty" role="alert"><p>'+esc(error.message)+'</p></div>';
  }
  function render(transition=true){
    if(signal.aborted)return;
    clearNotice();
    const v=ctx.view,run=v.mode==='preview'?v:ctx.deck.run;
    const current=v.page==='study'?ctx.library.get(run.ids[run.at]):null;
    back.hidden=!ctx.stack.length;
    title.textContent=v.page==='summary'&&v.practice?'실전 OX 결과':v.name||headings[v.group]||titles[v.page]||(v.practice?'실전 OX':current?.subject+' · 암기');
    panel.setAttribute('aria-label',title.textContent);
    panel.dataset.view=v.page;
    if(v.page==='home'&&ctx.partial){
      clearTimeout(timer);
      tools.replaceChildren();footer.replaceChildren();main.innerHTML=waiting;
      void prepare().then(()=>render(),showError);
      return;
    }
    tools.innerHTML=v.page==='home'?btn('compose',icon('plus',15)+' 새 카드')+ghost('settings','settings','암기 설정'):
      ['list','themes'].includes(v.page)?btn('compose',icon('plus',15)+' 새 카드'):'';
    footer.replaceChildren();
    if(v.page==='home')dashboard(ctx,v);
    if(v.page==='practice')drawPractice(ctx,v);
    if(v.page==='themes')drawThemes(ctx,v);
    if(v.page==='list')drawList(ctx,v);
    if(v.page==='study')study(ctx,v,transition);
    if(v.page==='finish')finish(ctx);
    if(v.page==='summary')previewResult(ctx,v);
    if(v.page==='manage')manage(ctx,v);
    if(v.page==='confirm')main.innerHTML='<div class="rc-form rc-confirm"><h3>'+esc(v.message)+'</h3><div class="rc-submit">'+
      btn('back','취소')+btn('confirm',esc(v.label),'class="primary"')+'</div></div>';
    if(['settings','edit','report'].includes(v.page))renderForm(ctx,v);
    main.scrollTop=v.y||0;
    focusStudy(main,v);
    if(transition&&!['study','finish'].includes(v.page))arrive(main.firstElementChild);
    nextRefresh();
  }
  function enter(v){
    if(ctx.view){ctx.view.y=main.scrollTop;ctx.stack.push(ctx.view)}
    ctx.view=v;render();
  }
  function goBack(){
    if(!ctx.stack.length){layer.close();return}
    if(isSession(ctx.view))refresh();
    ctx.view=ctx.stack.pop();
    render();
  }
  function toHome(subject=''){
    ctx.stack=[];ctx.view=null;refresh();
    enter(home(subject));
  }
  async function persist(next,{fast=false}={}){
    const saved=await saveDeck(ctx.deck,next);
    ctx.deck=saved;
    if(!fast)refresh();
  }
  function openSession(run,resuming=false){
    const v=run.mode==='preview'?run:{page:'study',mode:run.mode,subject:run.subject};
    v.page='study';
    if(run.mode==='preview'){
      v.responses??=new Map();
      v.revealed=!!v.inspect||v.responses.has(v.ids[v.at]);
      v.pick=v.responses.get(v.ids[v.at]);
    }
    if(resuming)v.resumed=true;
    // A retry replaces the result screen, preserving the originating list's
    // scroll position, search, checkboxes and any open case descriptions.
    if(isSession(ctx.view)){ctx.view=v;render()}
    else enter(v);
  }
  function endPreview(v){
    if(v.practice)remember(ctx,{finished:v.id});
    const score=previewScore(v,ctx.library);
    if(!score.answered&&!score.unsure.length)return goBack();
    const review=new Set([...score.wrong,...score.unsure]);
    ctx.view={page:'summary',mode:'preview',subject:v.subject,practice:v.practice,subset:'all',
      retry:v.ids.filter(id=>review.has(id)),...score};
    render();
  }
  function previewAt(v,at){
    v.at=at;v.y=0;v.finding=null;
    v.revealed=v.responses.has(v.ids[at]);
    v.pick=v.responses.get(v.ids[at]);
    if(v.practice)remember(ctx,{draft:practiceSnapshot(v,ctx.library)});
    render();
  }
  async function start(mode,source,subject='',accepted=false){
    const ids=queueIds(ctx,mode,source,subject);
    if(!ids.length)throw Error('현재 학습할 카드가 없어요.');
    const run=startRun(ids,mode,subject);
    if(mode==='preview'){
      run.practice=!!ctx.view.practice;
      openSession(run);return;
    }
    const previous=ctx.deck.run;
    const toAdd=ids.filter(id=>!ctx.index.stored.has(id));
    const interrupted=canResume(previous,run.day)&&remaining(previous,ctx).length;
    if(!accepted&&(toAdd.length>20||interrupted)){
      enter(ask('학습 시작',[(toAdd.length?'새 카드 '+toAdd.length+'장을 등록해요.':''),
        interrupted?'복습 기록은 유지하고 이어할 목록을 새 학습으로 바꿔요.':'',ids.length+'장을 학습할까요?'].filter(Boolean).join(' '),
        '학습 시작',()=>start(mode,source,subject,true)));
      return;
    }
    const lib=await loadScheduler();
    if(signal.aborted)return;
    ctx.lib=lib;
    const {next}=addCards(ctx.deck,toAdd.map(id=>ctx.library.get(id)));
    await persist({...next,run});
    openSession(run);
  }
  async function resume(){
    const r=ctx.deck.run,pending=remaining(r,ctx);
    if(!pending.length||!canResume(r,studyDay(new Date()))){
      return start('today',[],ctx.view.subject);
    }
    ctx.lib=await loadScheduler();
    if(signal.aborted)return;
    if(pending.length!==r.ids.length-r.at){
      const run={...r,ids:[...r.ids.slice(0,r.at),...pending]};
      await persist({...ctx.deck,run});
    }
    openSession(ctx.deck.run,true);
  }
  function nextCard(){
    const r=ctx.deck.run;
    ctx.view={page:r.at>=r.ids.length?'finish':'study',mode:r.mode,subject:r.subject};
    render();
  }
  async function score(rating){
    const {deck,view:v,lib}=ctx;
    if(v.page!=='study'||v.mode==='preview'||!v.revealed)return;
    const id=deck.run.ids[deck.run.at],c=ctx.index.stored.get(id);
    const next=rate(deck,c,lib,rating,v.pick,Date.now(),responseProof(ctx.library.get(id)));
    await persist(next,{fast:true});
    ctx.index.stored.set(id,next.cards.find(c=>c.id===id));
    nextCard();
  }
  async function enroll(ids,ok=false){
    const {next,added}=addCards(ctx.deck,ids.map(id=>ctx.library.get(id)));
    if(!added){notice('등록된 카드예요.');return}
    if(added>20&&!ok){
      enter(ask('카드 등록',added+'장을 등록할까요? 하루 신규 카드 수에 맞춰 나눠서 복습해요.','등록',()=>enroll(ids,true)));return;
    }
    await persist(next);
    const v=ctx.view;
    if(v.page==='list'){
      if(ids.length>1)v.checked.clear();
      drawList(ctx,v,true);
    }else if(v.page==='study'){
      const id=v.mode==='preview'?v.ids[v.at]:ctx.deck.run.ids[ctx.deck.run.at];
      bottom(ctx,v,ctx.library.get(id),ctx.index.stored.get(id));
    }
    else render(false);
    notice('암기 카드 '+added+'장을 등록했어요.');
  }
  async function changeStatus(id,hold,report){
    const {deck}=ctx;
    const entry=ctx.library.get(id),old=ctx.index.stored.get(id);
    const c=old||savedCard(entry,Date.now(),deck.cards.find(x=>x.id===id));
    let next={...c,...freshRevision(c),hold,report:report??c.report};
    if(hold==='removed'){
      const {front,answer,extra,topic,report,hold,schedule,...stub}=next;
      next={...stub,removed:true,log:[]};
    }
    const cards=deck.cards.filter(x=>x.id!==id);cards.push(next);
    const run=reviseRun(deck.run,id);
    await persist({...deck,cards,run});
    if(hold==='removed')remember(ctx,{id});
    while(['report','manage'].includes(ctx.view?.page))ctx.view=ctx.stack.pop();
    const v=ctx.view;
    if(!v){layer.close();return}
    if(v.page==='study'){
      if(v.mode==='preview'){
        v.ids=v.ids.filter(x=>x!==id);
        v.responses.delete(id);
        if(v.at>=v.ids.length)endPreview(v);
        else previewAt(v,v.at);
      }else if(!run||run.at>=run.ids.length)goBack();else nextCard();
    }else{
      v.checked?.delete(id);render(false);
    }
    notice(hold==='removed'?'암기 카드를 삭제했어요.':hold?'이 카드를 보류했어요.':'보류를 해제했어요.');
  }
  function form(v,subject,draft){
    const topic=v.topics?.length===1?v.topics[0]:'';
    enter({page:'edit',name:draft?.id?'카드 수정':'새 카드',subject:subject||visible[0],draft:draft||{topic}});
  }
  async function submit(formNode){
    const v=ctx.view;
    if(v.page==='report')return changeStatus(v.id,'report',formNode.elements.report.value.trim());
    const next=formChange(ctx,v,formNode);
    validateDeck({...next,revision:'pending'});
    await persist(next);
    if(ctx.stack.at(-1)?.page==='manage')ctx.stack.pop();
    if(ctx.stack.at(-1)?.page==='study'&&v.draft?.id)ctx.stack.pop();
    goBack();
    notice(v.page==='settings'?'복습 설정을 저장했어요.':v.draft?.id?'카드를 수정했어요.':'암기 카드에 추가했어요.');
  }
  async function perform(act,id,el){
    const {view:v,deck}=ctx;
    if(act==='back')return goBack();
    if(act==='confirm'){
      ctx.view=ctx.stack.pop();
      render(false);
      try{await v.next()}catch(e){render(false);throw e}
      return;
    }
    if(act==='home')return toHome(ctx.stack.find(x=>x.page==='home')?.subject);
    if(act==='subject'){
      // Follow an explicit change when returning from a list. Opening the
      // theme picker from '전체' alone should not select its default subject.
      const parent=ctx.stack.at(-1);
      if(parent?.page==='home')parent.subject=id;
      if(v.subject===id)return;
      if(v.group==='missed')v.review=reviewGroups(ctx.index,id).first;
      v.subject=id;v.query='';v.chosen?.clear();v.checked?.clear();v.y=0;
      render(false);return;
    }
    if(act==='settings')return enter({page:'settings'});
    if(act==='compose')return form(v,v.subject);
    if(act==='edit')return form(v,null,ctx.index.stored.get(id));
    if(act==='blank'){
      const field=main.querySelector('[name="front"]');
      const a=field.selectionStart,b=field.selectionEnd;
      if(a===b)throw Error('가릴 말을 먼저 선택해 주세요.');
      field.setRangeText('[['+field.value.slice(a,b)+']]',a,b,'end');
      field.focus({preventScroll:true});return;
    }
    if(act==='go'){
      if(id==='practice')return enter({page:'practice',subject:v.subject});
      if(id==='themes')return enter({page:'themes',subject:v.subject||visible[0],chosen:new Set(),query:''});
      const next=listView(id,v.subject);
      if(id==='missed')next.review=reviewGroups(ctx.index,v.subject).first;
      return enter(next);
    }
    if(act==='practice-priority'&&v.page==='practice'){
      v.preferUnanswered=!v.preferUnanswered;
      drawPractice(ctx,v);
      main.querySelector('[data-act="practice-priority"]')?.focus({preventScroll:true});
      return;
    }
    if(act==='practice'){
      if(id==='resume'){
        const saved=resumePractice(ctx,v.subject);
        if(!saved){render(false);notice('풀던 카드가 바뀌었어요. 새로 시작해 주세요.');return}
        return openSession(saved);
      }
      const pools=practicePools(ctx,v.subject);
      const ids=practiceIds(ctx,pools,id,Math.random,v.preferUnanswered);
      const subject=pools.bySubject.has(id)?id:v.subject;
      const run=startRun(ids,'preview',subject);
      run.practice=true;
      openSession(run);return;
    }
    if(act==='pick-topic'||act==='recent-topic'){
      const yes=!v.chosen.has(id);
      if(yes)v.chosen.add(id);else v.chosen.delete(id);
      for(const b of main.querySelectorAll('button[data-id="'+id+'"]'))b.setAttribute('aria-pressed',String(yes));
      themeFooter(ctx,v);return;
    }
    if(act==='open-topics'||act==='try-topics'){
      const topics=[...v.chosen];
      if(!topics.length)return;
      remember(ctx,{topics:topics.slice().reverse()});
      if(act==='open-topics')return enter(listView('topics',v.subject,topics));
      return start('preview',topicIds(ctx.index,topics),v.subject);
    }
    if(act==='topic-guide')return openGuide(ctx.archive,ctx.topics.get(v.topics[0]),el);
    if(act==='clear'){v.chosen.clear();drawThemes(ctx,v,true);return}
    if(act==='more'){v.limit+=70;drawList(ctx,v,true);return}
    if(act==='select'){v.checked=v.checked.size===v.ids.length?new Set():new Set(v.ids);drawList(ctx,v,true);return}
    if(act==='enroll')return enroll(listIds(v));
    if(act==='subset'){
      v.subset=id;previewResult(ctx,v);
      main.querySelector('.rc-subset [aria-pressed=true]')?.focus({preventScroll:true});return;
    }
    if(act==='enroll-misses')return enroll(retryIds(v).filter(key=>!ctx.index.stored.has(key)));
    if(act==='retry')return start('preview',retryIds(v),v.subject);
    if(act==='add')return enroll([id]);
    if(act==='manage')return enter({page:'manage',id});
    if(act==='pause')return changeStatus(id,'pause');
    if(act==='release')return changeStatus(id,'');
    if(act==='report')return enter({page:'report',id});
    if(act==='forget')return enter(ask('카드 삭제','이 카드와 암기 이력을 삭제할까요? 시험지와 오답 기록은 그대로 남아요.','삭제',()=>changeStatus(id,'removed')));
    if(act==='today')return start('today',[],v.page==='home'?v.subject:'');
    if(act==='resume')return resume();
    if(act==='inspect'){
      const run=startRun([id],'preview',ctx.library.get(id).subject);
      run.inspect=true;run.revealed=true;openSession(run);return;
    }
    if(act==='start')return start(v.mode,listIds(v),v.subject);
    if(act==='print'){
      const {printRecall}=await import('./ox-ui.js');
      const items=listIds(v).map(id=>ctx.library.get(id));
      const label=el.innerHTML;
      el.disabled=true;
      try{
        el.textContent='…';
        await printRecall(items,el,signal,()=>{});
      }finally{el.innerHTML=label;el.disabled=false}
      return;
    }
    if(act==='zoom'){
      ctx.large=!ctx.large;
      panel.classList.toggle('rc-large',ctx.large);
      el.textContent=ctx.large?'기본 크기':'글자 확대';
      el.setAttribute('aria-pressed',String(ctx.large));return;
    }
    if(act==='compare-recent'||act==='verify-recall'){
      if(v.page!=='practice'||ctx.partial)return;
      const [{openTransfer},{contrastId,stableExamples},{loadGroups}]=await Promise.all([
        import('./recall-transfer.js'),import('./recall-suggest.js'),import('./recall-relations.js')]);
      const groups=await loadGroups();
      if(signal.aborted||ctx.view!==v||!el.isConnected)return;
      const observed=new Set(),{recent}=practicePools(ctx,v.subject,Date.now(),observed);
      if(act==='compare-recent'){
        const selected=contrastId(recent,observed,ctx.library,ctx.index.stored,groups);
        if(!selected)return render();
        return openTransfer(ctx,el,ctx.library.get(selected),[],observed);
      }
        const ids=stableExamples(ctx,v.subject,recent);
      if(ids.length)return openTransfer(ctx,el,null,ids);
      return render();
    }
    if(act==='similar'||act==='exam'){
      const item=act==='similar'&&ctx.library.get(id);
      if(act==='similar'&&(!item||v.page!=='study'||!v.revealed))return;
      if(act==='exam'&&(v.group!=='missed'||v.review!=='stable'))return;
      const {openTransfer}=await import('./recall-transfer.js');
      if(!signal.aborted&&el.isConnected)await openTransfer(ctx,el,item,item?[]:listIds(v));
      return;
    }
    if(act==='find')return toggleFinding(ctx,el);
    if(act==='reconsider'&&v.finding){
      lastTap=null;v.finding=null;study(ctx,v,false);main.focus({preventScroll:true});return;
    }
    if(act==='judge'||act==='reveal')return reveal(ctx,v,act==='judge'?id:null);
    if(act==='guide'||act==='original'){
      if(v.page!=='study'||!v.revealed)return;
      const run=v.mode==='preview'?v:deck.run,item=ctx.library.get(run.ids[run.at]);
      if(act==='original')return openOriginal(item,el,ctx.large);
      const target=item.pages[Number(el.dataset.index)];
      return openGuide(ctx.archive,target,el,item.pages,guideSelection(item));
    }
    if(act==='rate')return score(Number(id));
    if(act==='undo'){
      const next=undoRating(ctx.deck);
      await persist(next);nextCard();return;
    }
    if(act==='prev-preview'||act==='next-preview'){
      if(v.mode!=='preview'||v.page!=='study'||act==='next-preview'&&!v.revealed)return;
      if(act==='next-preview'&&v.at===v.ids.length-1)return endPreview(v);
      return previewAt(v,Math.max(0,v.at+(act==='next-preview'?1:-1)));
    }
  }
  const locked=guard(async fn=>{
    if(ctx.busy||signal.aborted||!ctx.view)return;
    ctx.busy=true;
    try{await fn()}finally{ctx.busy=false}
  });
  const act=(name,id,el)=>locked(()=>perform(name,id,el));
  // A second tap at the old button's position can land on a newly drawn
  // rating or the next card. Do not delay keyboard input or distinct taps.
  let lastTap;
  panel.addEventListener('click',e=>{
    const b=e.target.closest('[data-act]');
    if(!b||b.disabled||!b.isConnected)return;
    const name=b.dataset.act;
    if(e.detail&&['practice','start','try-topics','judge','reveal','rate','next-preview','prev-preview','retry','enroll-misses','add'].includes(name)){
      const now=performance.now();
      const canAdvance=['judge','reveal','rate','next-preview','prev-preview','enroll-misses','add'].includes(name);
      if(canAdvance&&lastTap&&lastTap.button!==b&&now-lastTap.at<285&&Math.hypot(e.clientX-lastTap.x,e.clientY-lastTap.y)<24){
        e.preventDefault();return;
      }
      lastTap={at:now,x:e.clientX,y:e.clientY,button:b};
    }
    void act(name,b.dataset.id,b);
  },{signal});
  panel.addEventListener('cancel',e=>{
    if(ctx.view?.finding){e.preventDefault();void act('reconsider');return}
    if(ctx.stack.length||ctx.busy){e.preventDefault();void act('back')}
  },{signal});
  main.addEventListener('submit',e=>{e.preventDefault();void locked(()=>submit(e.target))},{signal});
  const update=e=>{
    const node=e.target,v=ctx.view,k=node.dataset.field;
    if(node.dataset.mark){
      if(node.checked)v.checked.add(node.dataset.mark);else v.checked.delete(node.dataset.mark);
      listFooter(ctx,v);return;
    }
    if(!k)return;
    v[k]=node.value;
    if(k==='mode'){listFooter(ctx,v);return}
    if(k==='review')main.scrollTop=0;
    if(v.page==='themes')drawThemes(ctx,v,true);
    else{v.limit=50;v.checked.clear();drawList(ctx,v,true)}
  };
  panel.addEventListener('input',e=>{if(e.target.type==='search')update(e)},{signal});
  panel.addEventListener('change',e=>{if(e.target.type!=='search')update(e)},{signal});
  main.addEventListener('toggle',e=>{
    const id=e.target.dataset.case,v=ctx.view;
    if(!id||v.page!=='list')return;
    v.expanded??=new Set();
    if(e.target.open)v.expanded.add(id);else v.expanded.delete(id);
  },{capture:true,signal});
  bindSessionKeys(ctx,act);
  function nextRefresh(){
    clearTimeout(timer);
    if(signal.aborted||!['home','finish'].includes(ctx.view?.page))return;
    const now=Date.now(),p=todayPlan(ctx.deck,now,ctx.index.available);
    const midnight=Date.parse(p.day+'T00:00:00+09:00')+86400000;
    timer=setTimeout(refreshHome,Math.max(150,Math.min(midnight,p.next||midnight)-now+40));
  }
  function refreshHome(){
    if(document.hidden||!panel.open||!['home','finish'].includes(ctx.view?.page)||ctx.partial&&ctx.view.page==='home')return;
    if(ctx.busy){timer=setTimeout(refreshHome,250);return}
    const active=main.contains(document.activeElement)&&document.activeElement.dataset;
    if(ctx.view.page==='home')dashboard(ctx,ctx.view);
    else finish(ctx,false);
    if(active?.act){
      const same=[...main.querySelectorAll('[data-act]')].find(b=>b.dataset.act===active.act&&b.dataset.id===active.id);
      (same||main).focus({preventScroll:true});
    }
    nextRefresh();
  }
  signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  document.addEventListener('visibilitychange',refreshHome,{signal});
  return async function init(options){
    const [archive,deck,recent]=await Promise.all([state(),loadDeck(),loadRecent()]);
    if(signal.aborted)return;
    ctx.archive=archive;ctx.deck=deck;ctx.recent=recent;ctx.topics=recallTopics(archive);
    const subject=visible.includes(options.subject)?options.subject:visible.length===1?visible[0]:'';
    ctx.view=home(subject);
    // The home shortcut usually needs only a handful of originals. Fall back
    // to a full lookup when a PDF was replaced or a duplicate moved.
    const active=options.direct?deck.cards.filter(c=>!c.removed&&!c.hold&&c.kind==='ox'):[];
    const only=options.direct&&active.length<=240?active.map(c=>c.ref):undefined;
    await prepare(only);
    if(signal.aborted)return;
    if(only&&active.some(c=>!ctx.index.available(c))){
      await prepare();
      if(signal.aborted)return;
    }
    if(options.direct){
      await locked(async()=>{
        if(canResume(deck.run,studyDay(new Date()))&&remaining(deck.run,ctx).length)return resume();
        if(queueIds(ctx,'today',[],subject).length)return start('today',[],subject);
      });
      if(signal.aborted||ctx.view.page!=='home')return;
    }
    render();
    if(options.draft)return form(ctx.view,subject,options.draft);
    if(subject&&options.page){
      const topics=[...ctx.topics.values()].filter(t=>t.subject===subject&&t.start<=options.page&&t.end>=options.page).map(t=>t.id);
      const selected=options.topic&&ctx.topics.get(options.topic)?.subject===subject?[options.topic]:topics;
      enter({page:'themes',subject,chosen:new Set(selected),query:''});
      if(selected.length)enter(listView('topics',subject,selected));
      return;
    }
  };
}

export async function openRecall(opener,options={}){
  if(!visible.length||document.querySelector('.recall-layer[open]'))return;
  const layer=paperLayer('오늘의 암기',opener);
  layer.panel.classList.add('recall-layer');
  layer.main.innerHTML=waiting;
  try{await controller(layer)(options)}
  catch(error){
    if(!layer.signal.aborted)layer.main.innerHTML='<div class="rc-empty" role="alert"><p>'+esc(error.message)+'</p></div>';
  }
}
