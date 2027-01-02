import {offerExam,offerPracticeChecks} from './recall-suggest.js';
import {esc} from './ui.js';
import {icon} from './interface.js';
import {canResume,cardTypes,modes,misses,uncertainPick,isDue,todayPlan} from './recall-model.js';
import {studyDay} from './study-events.js';
import {pageLabel,topicName} from './guide-catalog.js';
import {searchText} from './recall-source.js';
import {reviewGroups,filtered,studyChoices,remaining,topicIds} from './recall-queue.js';
import {practicePools,resumePractice} from './recall-practice.js';
import {masked,promptParts} from './recall-prompt.js';

export const headings={all:'모든 카드',suggest:'추천 카드',topics:'테마별 암기',mine:'내 암기 카드',held:'보류한 카드',missed:'오답·헷갈림',pilots:'필기노트 카드'};
export const btn=(act,label,attr='')=>'<button type="button" data-act="'+act+'" '+attr+'>'+label+'</button>';
export const ghost=(act,type,title,attr='')=>btn(act,icon(type,18),'class="rc-icon" aria-label="'+title+'" title="'+title+'" '+attr);
const disabled=x=>x?'disabled':'';
const group=(name,children)=>'<div class="rc-segment" role="group" aria-label="'+name+'">'+children+'</div>';
const picker=(id,title,choices,value)=>'<select data-field="'+id+'" aria-label="'+title+'">'+
  Object.entries(choices).map(([k,v])=>'<option value="'+k+'"'+(value===k?' selected':'')+'>'+esc(v)+'</option>').join('')+'</select>';
const subs=(ctx,subject,all=true)=>group('과목',(all&&ctx.visible.length>1?['',...ctx.visible]:ctx.visible)
  .map(s=>btn('subject',s||'전체','data-id="'+s+'" aria-pressed="'+(subject===s)+'"')).join(''));
const search=(placeholder,v)=>'<label class="rc-search">'+icon('search',16)+'<input type="search" autocomplete="off" value="'+esc(v.query)+'" data-field="query" placeholder="'+placeholder+'" aria-label="'+placeholder+'"></label>';
const empty=(msg,add='')=>'<div class="rc-empty"><p>'+esc(msg)+'</p>'+add+'</div>';
const clock=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'numeric',minute:'2-digit'});
export function when(time){
  return (studyDay(time)===studyDay(new Date())?'':studyDay(time).slice(5).replace('-','.')+' ')+clock.format(time);
}
function tools(ctx,view){
  const {index,library}=ctx;
  const n=key=>index[key].filter(id=>!view.subject||(library.get(id)||index.stored.get(id)).subject===view.subject).length;
  const links=[['themes','layers','테마별 암기',''],['practice','shuffle','실전 OX',''],['suggest','bookmark','추천 카드',n('suggest')],
    ['missed','history',headings.missed,reviewGroups(index,view.subject).total],['mine','cards','내 암기 카드',n('mine')]];
  return '<div class="rc-links">'+links.map(([name,mark,title,num])=>btn('go',
    icon(mark,18)+'<span>'+title+'</span><small>'+num+'</small>'+icon('chevron',15),'data-id="'+name+'"')).join('')+'</div>';
}
export function dashboard(ctx,v){
  const {deck,index,visible}=ctx;
  const held=index.held.filter(id=>!v.subject||index.stored.get(id).subject===v.subject).length;
  const p=todayPlan(deck,Date.now(),index.available);
  const {done,left,next}=v.subject?p.buckets[v.subject]:p;
  const due=v.subject?p.buckets[v.subject].due.length:p.due.length;
  const run=deck.run,resume=canResume(run,p.day)&&(!v.subject||v.subject===run.subject)&&remaining(run,ctx).length;
  const hasCards=index.mine.some(id=>!v.subject||index.stored.get(id).subject===v.subject);
  const label=resume?'학습 이어하기':left?'복습 시작':hasCards?'카드 둘러보기':'카드 고르기';
  const title=resume?'<b>'+resume+'</b>장 이어서 학습':left?'<b>'+left+'</b>장 남았어요':done?'오늘의 복습을 마쳤어요':hasCards?'지금은 복습할 카드가 없어요':'어떤 내용부터 기억할까요?';
  const meta=resume?'진행 중 · '+modes[run.mode]+' '+run.at+' / '+run.ids.length:
    left?'복습 '+due+'장 · 새 카드 '+(left-due)+'장':next?'다음 복습 '+when(next):
    hasCards?'원하는 테마를 골라 미리 볼 수 있어요.':'기출 선지나 필기노트에서 필요한 카드만 고르세요.';
  ctx.main.innerHTML='<div class="rc-dash">'+subs(ctx,v.subject)+
    '<div class="rc-summary"><div><h3>'+title+'</h3><p>'+meta+'</p></div>'+
    btn(resume?'resume':left?'today':'go',label+icon('arrow',16),'class="primary" data-id="all"')+'</div>'+
    (left+done?'<progress aria-label="오늘 복습한 카드" max="'+(done+left)+'" value="'+done+'"></progress>':'')+
    (!v.subject&&(left||done)?'<div class="rc-subcounts">'+visible.map(name=>btn('subject',name+' <b>'+p.buckets[name].left+'</b>','data-id="'+name+'"')).join('')+'</div>':'')+
    tools(ctx,v)+'<div class="rc-bottom-links">'+btn('go','모든 카드','data-id="all"')+
    btn('go','필기노트 카드','data-id="pilots"')+btn('go','보류 '+held,'data-id="held"')+'</div>'+
    '<p class="rc-hint">모의고사 점수와 오답 기록은 그대로 유지돼요.</p></div>';
}
export function drawPractice(ctx,v){
  const observed=new Set();
  const {bySubject,recent,unanswered}=practicePools(ctx,v.subject,Date.now(),observed),draft=resumePractice(ctx,v.subject);
  const prefer=unanswered.size>0&&!!v.preferUnanswered;
  const pair=bySubject.size===2?Math.min(20,...[...bySubject.values()].map(a=>a.length)):0;
  function choice(key,name,n,detail){
    return btn('practice','<span><b>'+name+'</b><small>'+detail+'</small></span><span>'+
      (n?n+'장':'')+icon('chevron',16)+'</span>','data-id="'+key+'" '+disabled(!n));
  }
  ctx.main.innerHTML='<div class="rc-dash">'+subs(ctx,v.subject)+
    (unanswered.size?btn('practice-priority','<span class="rc-tick">'+(prefer?icon('check',13):'')+'</span>응답 기록 없는 선지 우선',
      'class="rc-priority" aria-pressed="'+prefer+'"'):'')+
    '<div class="rc-practice">'+
    (draft?choice('resume','이어서 풀기',draft.ids.length,(draft.subject||'두 과목')+' · '+(draft.at+1)+'번째 카드부터'):'')+
    (pair?choice('mixed','두 과목 섞기',pair*2,'행정법과 행정학에서 '+pair+'장씩'):'')+
    [...bySubject].map(([s,a])=>choice(s,s,Math.min(20,a.length),a.length?(prefer?'기록 없는 선지부터 최대 20장':'무작위로 최대 20장'):'풀 수 있는 기출 선지가 없어요.')).join('')+
    choice('recent','최근 오답·△',Math.min(recent.length,40),recent.length?'최근 30일에 틀렸거나 △로 답한 선지 중 최대 40장':'최근 30일간 다시 풀 오답이나 △가 없어요.')+
    '</div><p class="rc-hint">필기노트는 답을 고른 뒤에 열려요. 복습 일정과 시험 점수는 그대로예요.</p></div>';
  void offerPracticeChecks(ctx,v,recent,observed).catch(()=>{});
}
function themeList(ctx,v){
  const topics=[...ctx.topics.values()].filter(t=>t.subject===v.subject);
  const query=searchText(v.query);
  const rows=topics.filter(t=>!query||searchText(t.number+t.title+(t.chapterTitle||'')+(t.partTitle||'')).includes(query));
  const recent=!query&&ctx.recent?.topics.map(id=>ctx.topics.get(id))
    .filter(t=>t?.subject===v.subject&&ctx.index.topics.get(t.id)?.length);
  const shortcuts=recent?.length?'<div class="rc-recent"><small>최근 테마</small>'+recent.map(t=>
    btn('recent-topic',esc(t.number+' '+(t.title||'')),'data-id="'+t.id+'" aria-pressed="'+v.chosen.has(t.id)+'"')).join('')+'</div>':'';
  let chapter='';
  return shortcuts+(rows.map(t=>{
    const title=t.chapterTitle||t.partTitle,breakpoint=title&&title!==chapter;
    chapter=title;
    return (breakpoint?'<h4 class="rc-chapter">'+esc(title)+'</h4>':'')+
      btn('pick-topic','<span class="rc-tick">'+icon('check',13)+'</span><span class="rc-topic-n">'+t.number+'</span>'+
      '<span class="rc-topic-name">'+esc(t.title||'테마 '+t.number)+'</span><small>'+pageLabel(t)+'</small>'+
      '<span class="rc-topic-count">'+(ctx.index.topics.get(t.id)?.length||0)+'</span>',
      'class="rc-topic" data-id="'+t.id+'" aria-pressed="'+v.chosen.has(t.id)+'"');
  }).join('')||empty('검색한 테마가 없어요.'));
}
export function drawThemes(ctx,v,partial=false){
  if(!partial){
    ctx.main.innerHTML='<div class="rc-browse"><div class="rc-filters">'+subs(ctx,v.subject,false)+
      search('번호 또는 테마 검색',v)+'</div><div data-results></div></div>';
  }
  ctx.main.querySelector('[data-results]').innerHTML=themeList(ctx,v);
  themeFooter(ctx,v);
}
export function themeFooter(ctx,v){
  const count=topicIds(ctx.index,v.chosen).length;
  ctx.footer.innerHTML='<div class="rc-foot rc-topic-foot"><span aria-live="polite">'+
    (v.chosen.size?v.chosen.size+'개 테마 · '+count+'장':'테마를 선택하세요')+'</span>'+
    btn('clear','선택 해제',disabled(!v.chosen.size))+
    btn('open-topics','카드 보기',disabled(!v.chosen.size))+
    btn('try-topics','바로 풀기','class="primary" title="복습 일정을 바꾸지 않고 미리 풀기" '+disabled(!count))+'</div>';
}
export {masked};
function caseDetails(prompt,id,v){
  if(!prompt?.context)return '';
  if(!prompt.label&&prompt.context.length<=36)return '<small class="rc-condition">'+esc(prompt.context)+'</small>';
  return '<details class="rc-case" data-case="'+id+'"'+(v.expanded?.has(id)?' open':'')+'>'+
    '<summary>'+esc(prompt.label||'사례 보기')+'</summary><p>'+esc(prompt.context)+'</p></details>';
}
function row(ctx,id,v){
  const item=ctx.library.get(id),c=ctx.index.stored.get(id),held=v.group==='held';
  const data=item||c;
  const labels=item?.labels||[];
  const meta=[!v.subject&&data.subject,cardTypes[data.kind],...labels,
    c&&!c.hold&&(c.schedule?(isDue(c,Date.now())?'복습 예정':studyDay(c.schedule.due).slice(5).replace('-','.')+' 복습'):'등록됨'),
    c?.log.at(-1)?.[2]===uncertainPick?'△ 헷갈림':c?.log.at(-1)?.[1]===2?'어려움':c&&misses(c)&&'다시 '+misses(c)+'회',held&&c?.report].filter(Boolean).slice(0,6);
  const prompt=item&&promptParts(item);
  const text=item?masked(item,prompt):'원문과 정오 판정을 다시 확인해야 해요.';
  const mark=!held?'<label class="rc-select"><input type="checkbox" aria-label="카드 선택" aria-describedby="rc-label-'+id+'" data-mark="'+id+'" '+
    (v.checked.has(id)?'checked':'')+'><span class="rc-tick">'+icon('check',13)+'</span></label>':'';
  const attr='data-id="'+id+'" aria-describedby="rc-label-'+id+'"';
  const title=prompt?.framing?'<small class="rc-condition">'+esc(prompt.title)+'</small>':'';
  if(!title&&prompt?.title)meta.push(prompt.title);
  return '<div class="rc-row">'+mark+'<div class="rc-row-body">'+caseDetails(prompt,id,v)+
    btn('inspect',title+'<span id="rc-label-'+id+'">'+esc(text)+'</span><small>'+esc(meta.join(' · '))+'</small>',
    'class="rc-row-text" data-id="'+id+'" title="해설 보기" '+disabled(!item))+'</div>'+
    (held?(item?btn('release','해제',attr):'')+btn('forget','삭제',attr):
      c?ghost('manage','settings','카드 관리',attr):ghost('add','plus','암기 카드 추가',attr))+'</div>';
}

export function drawList(ctx,v,partial=false){
  const {main,topics}=ctx,held=v.group==='held',byTheme=v.group==='topics';
  if(!partial){
    const label=v.topics.map(t=>topicName(topics.get(t))).join(' · ');
    main.innerHTML='<div class="rc-browse">'+(byTheme?'<div class="rc-selected"><h3>'+esc(label)+'</h3>'+
      (v.topics.length===1?btn('topic-guide',icon('book',15)+pageLabel(topics.get(v.topics[0]))):'')+'</div>':'')+
      '<div class="rc-filters">'+(byTheme?'':subs(ctx,v.subject))+search('카드 검색',v)+
      (v.group==='missed'?picker('review','복습 상태',reviewGroups(ctx.index,v.subject).options,v.review):'')+
      picker('kind','카드 형식',{'':'모든 형식',...cardTypes},v.kind)+
      (!['mine','missed','suggest','held'].includes(v.group)?picker('status','등록 상태',{'':'모든 카드',mine:'등록한 카드',free:'미등록 카드'},v.status):'')+
      '</div><div data-results></div></div>';
  }
  const ids=filtered(ctx,v);
  if(v.checked.size){
    const visible=new Set(ids);
    for(const id of v.checked)if(!visible.has(id))v.checked.delete(id);
  }
  v.ids=ids;
  const count=studyChoices(ctx,ids);
  const msg={suggest:'선택한 오답, △ 문항, OX 오답과 책갈피 중 아직 등록하지 않은 선지가 없어요.',
    missed:{missed:'반복해서 놓친 카드가 없어요.',difficult:'마지막에 어려움이나 △를 고른 카드가 없어요.',stable:'아직 이 조건에 맞는 카드가 없어요.'}[v.review],held:'보류한 카드가 없어요.',mine:'아직 등록한 카드가 없어요.',
    topics:'이 테마에 연결할 수 있는 카드가 없어요.'}[v.group]||'표시할 카드가 없어요.';
  const intro=v.group==='suggest'?'등록할 카드를 골라 주세요. △는 문항 전체에 남긴 표시예요.':
    v.group==='held'?'직접 보류했거나 원문과 정오 판정을 확인할 수 없는 카드는 복습에서 빠져요.':
    v.group==='missed'?{missed:'△를 제외하고 두 번 이상 ‘다시’를 고른 카드예요. 안정된 카드는 따로 모아요.',
      difficult:'최근 평가에서 ‘어려움’ 또는 △를 고른 카드예요.',
      stable:'반복 오답 중 서로 다른 세 학습일에 연속으로 알맞음·쉬움을 고른 카드예요. OX는 직접 맞혀야 해요.'}[v.review]:'';
  const list=main.querySelector('[data-results]');
  list.innerHTML=(intro?'<p class="rc-hint">'+intro+'</p>':'')+
    (ids.length?'<div class="rc-list-info"><span>'+ids.length+'장'+(held?'':' · OX '+count.ox+' · 단답 '+count.short+' · 빈칸 '+count.cloze)+'</span>'+
      (!held?btn('select',v.checked.size===ids.length?'선택 해제':'전체 선택'):'')+'</div>'+
      ids.slice(0,v.limit).map(id=>row(ctx,id,v)).join('')+(ids.length>v.limit?btn('more','더 보기','class="rc-more"'):''):
      empty(v.query||v.kind||v.status?'검색 조건에 맞는 카드가 없어요.':msg,
      held||v.group==='missed'?'':btn('compose',icon('plus',15)+'직접 만들기')));
  listFooter(ctx,v);
}
export function listFooter(ctx,v){
  const ids=v.checked.size?[...v.checked]:v.ids;
  if(v.group==='held'||!ids.length){ctx.footer.innerHTML='';return}
  const select=ctx.main.querySelector('[data-act=select]');
  if(select)select.textContent=v.checked.size===v.ids.length?'선택 해제':'전체 선택';
  const counts=studyChoices(ctx,ids);
  const options={preview:modes.preview,all:modes.all,due:modes.due+' '+counts.due.length,missed:modes.missed+' '+counts.missed.length,random:modes.random};
  const n=counts[v.mode]?.length??ids.length;
  const enrol=v.mode==='missed'?counts.missed.some(id=>!ctx.index.stored.has(id)):
    ['all','random'].includes(v.mode)&&counts.fresh.length;
  const canPrint=ids.length<=100&&counts.ox===ids.length&&new Set(ids.map(id=>ctx.library.get(id).subject)).size===1;
  const hint=v.mode==='preview'?'문장을 누르면 해설이 열려요. 미리 풀기는 복습 일정에 반영되지 않아요.':
    v.mode==='due'?'복습할 시각이 된 카드만 열려요.':'학습 후 평가하면 다음 복습일이 정해져요.';
  ctx.footer.innerHTML='<div class="rc-list-footer"><div class="rc-foot"><span aria-live="polite">'+(v.checked.size?'선택 ':'전체 ')+ids.length+'장</span>'+
    (canPrint?ghost('print','print','선지 OX 인쇄'):'')+
    (counts.fresh.length?btn('enroll',icon('plus',15)+'복습 등록 '+counts.fresh.length+'장'):'')+
    picker('mode','학습 방식',options,v.mode)+btn('start',n+'장 '+(enrol?'등록 후 ':'')+'시작','class="primary" '+disabled(!n))+'</div>'+
    '<small>'+hint+'</small></div>';
  void offerExam(ctx,v,ids);
}
