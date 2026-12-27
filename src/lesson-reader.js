import {esc} from './ui.js';
import {icon} from './interface.js';
import {practicePrompt} from './practice-paper.js';
import {lessonCaption,optionHtml} from './lesson-text.js';
import {changePage} from './practice-dialog.js';
import {stepEvidence} from './step-evidence.js';
import {reviewLocation} from './b5-types.js';
import {startCue} from './lesson-starts.js';
import {showKoreanRoute} from './korean-lesson.js';
import {guideSteps} from './guide-focus.js';

const digits='①②③④';
const paragraphs=v=>v.map(line=>'<p>'+esc(line)+'</p>').join('');
const title=(q,name)=>'<div class="review-answer"><b>정답 '+esc(q.answer)+'번</b>'+
  (name?'<h3>'+esc(name)+'</h3>':'<span>'+esc(q.kind)+'</span>')+'</div>';
const compareLink='<button class="lesson-link" data-lesson-go="choices">네 선지 비교하기'+icon('chevron',16)+'</button>';

// Preserve the original text for older papers, even without any headings.
// Only an entire standalone heading is allowed to split the manuscript.
function previous(q,cue,pick){
  const parts=reviewLocation(q.solution).split(/^(빠른 풀이|자세히 보기|헷갈릴 때|전체 해석|구문|표현|다음에 떠올릴 한 줄)\r?$/mu);
  const sections={core:parts[0].trim()?paragraphs([parts[0].trim()]):'',detail:'',syntax:'',translation:''};
  for(let i=1;i<parts.length;i+=2){
    const label=parts[i],body=parts[i+1].trim(),type=label==='빠른 풀이'?'core':
      label==='전체 해석'?'translation':['구문','표현'].includes(label)?'syntax':'detail';
    sections[type]+='<section class="lesson-block'+(label==='다음에 떠올릴 한 줄'?' takeaway':'')+'">'+
      '<h4>'+esc(label)+'</h4>'+paragraphs(body.split(/\r?\n\r?\n/))+'</section>';
  }
  if(!sections.core){
    const first=['detail','syntax','translation'].find(name=>sections[name]);
    if(first){sections.core=sections[first];sections[first]=''}
  }
  const trap=Number.isInteger(pick)&&pick!==Number(q.answer)?rejection(pick,q.optionReasons?.[pick-1],true):'';
  sections.core=title(q)+cue+sections.core+trap+compareLink;
  return sections;
}

function picture(d){
  if(!d)return '';
  return '<div class="lesson-figure fig-'+d.type+'">'+d.items.map(([label,body],i)=>
    (i&&d.type==='steps'?'<i aria-hidden="true">→</i>':'')+
    '<div'+(d.emphasis===i?' class="is-focus"':'')+'><b>'+esc(label)+'</b><span>'+esc(body)+'</span></div>').join('')+'</div>';
}
function evidence(anchor,index){
  if(!anchor)return '';
  return '<button class="lesson-evidence" data-proof="'+index+'" title="문제에서 근거 보기"><b>근거</b><span>'+
    esc(anchor.quote)+'</span>'+icon('arrow',16)+'</button>';
}
export function openerLine(topic,subject){
  const cue=startCue(topic,subject);
  return cue?'<p class="lesson-start"><b>출발점</b> <span>'+esc(cue)+'</span></p>':'';
}

// A chosen answer and a statement's O/X verdict mean different things.
// Use a recorded number only when it differs from the actual answer key.
export function rejection(n,reason,mine){
  const label='①②③④⑤'[n-1];
  if(!label||!reason)return '';
  return '<button class="lesson-trap" type="button" data-reject="'+n+'"><span><b>'+
    (mine?'내 답 ':'')+label+' 탈락</b> '+esc(reason.replace(new RegExp('^'+label+'(?:은|는)? '),''))+
    '</span>'+icon('chevron',15)+'</button>';
}
function core(q,c,cue,pick){
  const mine=Number.isInteger(pick)&&pick>=1&&pick<=4&&pick!==Number(q.answer);
  const {note,goal}=lessonCaption(c.caption);
  const body=title(q,c.title)+cue+'<ol class="lesson-steps">'+c.steps.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ol>'+
    picture(c.diagram)+evidence(c.focus,0)+
    rejection(mine?pick:c.rival,mine?c.reasons[pick-1]:c.why,mine)+
    (note?'<p class="lesson-muted">'+esc(note)+'</p>':'');
  if(!goal)return body+compareLink;
  return '<div>'+body+'</div><div class="lesson-footer">'+compareLink+
    '<span class="lesson-goal">목표 <b>'+esc(goal)+'</b></span></div>';
}
function choices(q,c){
  return q.choices.map((s,i)=>{
    const correct=String(i+1)===q.answer,rival=i+1===c?.rival;
    return '<section class="lesson-option'+(correct?' is-key':'')+'" data-option="'+(i+1)+'">'+
      '<div><b>'+digits[i]+'</b><strong>'+optionHtml(q,s,digits[i])+'</strong><span>'+(correct?'정답':rival?'비교 선지':'오답')+'</span></div>'+
      (c?.meanings?'<p class="lesson-muted">'+esc(c.meanings[i])+'</p>':'')+
      '<p>'+esc((c?.reasons||q.optionReasons)[i])+'</p>'+evidence(c?.links[i],i+1)+'</section>';
  }).join('');
}
function syntax(c){
  const notes=(label,items)=>!items.length?'':'<details><summary>'+label+'</summary>'+
    items.map(v=>'<section class="lesson-word"><strong lang="en">'+esc(v.source)+'</strong><p>'+esc(v.note)+'</p></section>').join('')+'</details>';
  return '<h4>의미 단위로 읽기</h4><dl class="lesson-chunks">'+c.chunks.map(([a,b])=>
    '<div><dt lang="en">'+esc(a)+'</dt><dd>'+esc(b)+'</dd></div>').join('')+'</dl><div class="lesson-tip">'+esc(c.syntax)+'</div>'+
    '<h4>문맥 속 어휘</h4>'+c.lex.map(([word,meaning,note])=>'<div class="lesson-word"><strong lang="en">'+esc(word)+
      '</strong><b>'+esc(meaning)+'</b><p>'+esc(note)+'</p></div>').join('')+
    notes('다른 구문 더 보기',c.moreSyntax)+notes('표현 더 보기',c.morePhrases);
}
function translation(q,c){
  const pair=(source,ko)=>'<div class="lesson-pair"><p lang="en">'+esc(source)+'</p><p>'+esc(ko)+'</p></div>';
  return '<div class="lesson-lang"><h4>전체 해석</h4><button data-english></button></div><p class="lesson-muted">'+esc(c.readingNote)+'</p>'+
    c.translation.map(t=>pair(t.source,t.ko)).join('')+
    (c.omitted?'<h4>흐름에서 뺀 '+digits[Number(q.answer)-1]+'</h4>'+pair(...c.omitted):'');
}
function detail(c){
  const sources=c.sources.map(s=>'<section class="lesson-source-note"><a href="'+esc(s.url)+
    '" rel="noreferrer noopener" target="_blank">'+esc(s.publisher)+' · '+esc(s.title)+' ↗</a><p class="lesson-muted">'+
    [s.kind,s.relationship,s.location,s.checked+' 확인'].map(esc).join(' · ')+'</p>'+paragraphs([s.support,s.limit])+'</section>').join('');
  return '<h4>풀이를 따라가면</h4>'+paragraphs(c.detail.map(reviewLocation))+'<h4>헷갈릴 때</h4>'+paragraphs([c.counter])+
    '<div class="lesson-tip"><b>다음에 떠올릴 한 줄</b>'+esc(c.takeaway)+'</div>'+
    (sources?'<h4>참고 자료와 확인 범위</h4>'+sources:'');
}

// Split the original into non-overlapping intervals. A quotation can cross
// several underlines or an inline choice without breaking their markup.
function promptHtml(q,proof,stem){
  const raw=practicePrompt(q),ranges=q.underlines||[];
  const ends=[0,...ranges.flat(),...proof.flat(),raw.length];
  if(stem)ends.push(stem.at,stem.at+stem.quote.length);
  const points=[...new Set(ends)].sort((a,b)=>a-b);
  let html='',heading='';
  for(let i=1;i<points.length;i++){
    const from=points[i-1],to=points[i];
    let text=esc(raw.slice(from,to));
    if(q.inline)text=text.replace(/[①②③④]/g,n=>'<button class="inline-answer" data-analyze="'+(digits.indexOf(n)+1)+
      '" aria-label="'+(digits.indexOf(n)+1)+'번 선지 분석">'+n+'</button>');
    if(ranges.some(([a,b])=>from>=a&&to<=b))text='<u>'+text+'</u>';
    if(proof.some(([a,b])=>from>=a&&to<=b))text='<mark>'+text+'</mark>';
    if(stem&&from>=stem.at&&to<=stem.at+stem.quote.length)heading+=text;
    else html+=text;
  }
  return heading?'<strong class="lesson-stem">'+heading+'</strong>'+html.trim():html;
}

export function scrollInside(container,node,top=0){
  const delta=node.getBoundingClientRect().top-container.getBoundingClientRect().top;
  container.scrollTop=Math.max(0,container.scrollTop+delta-top);
}
export function lessonPanels(solution,label,content,prefs,format,intro=''){
  const keys=Object.keys(label).filter(k=>content[k]);
  const initial=keys.includes(prefs.tab)?prefs.tab:'core';
  const pages=keys.map(k=>'<div class="lesson-section" data-part="'+k+'"'+(k===initial?'':' hidden')+'>'+content[k]+'</div>').join('');
  solution.innerHTML='<div class="lesson-tabs" role="group" aria-label="해설 구성">'+keys.map(k=>
    '<button data-lesson="'+k+'" aria-pressed="'+(k===initial)+'">'+label[k]+'</button>').join('')+'</div>'+
    '<div class="lesson-content" data-lesson-format="'+format+'">'+intro+pages+'</div>';
  const tabs=solution.querySelector('.lesson-tabs'),area=solution.querySelector('.lesson-content');
  // A tab's position belongs to this question only. On a phone, measure from
  // the start of the explanation because the passage shares its scroll box.
  const stack=solution.parentNode,positions=new Map();
  let active=initial;
  function select(next){
    if(!keys.includes(next))return;
    const paired=getComputedStyle(stack).overflowY==='hidden',box=paired?solution:stack;
    const origin=()=>paired?0:stack.scrollTop+solution.getBoundingClientRect().top-stack.getBoundingClientRect().top;
    const top=origin(),direction=Math.sign(keys.indexOf(next)-keys.indexOf(active));
    positions.set(active,Math.max(0,box.scrollTop-top));
    active=next;
    prefs.onTab?.(next);
    for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.lesson===next));
    for(const p of area.querySelectorAll('[data-part]'))p.hidden=p.dataset.part!==next;
    box.scrollTop=origin()+(positions.get(next)||0);
    if(direction)changePage(area.querySelector('[data-part="'+next+'"]'),direction);
  }
  return {keys,initial,tabs,area,select};
}

export function mountLesson(problem,solution,q,card,prefs,warning='',extra='',onStep,{topic,subject,pick,reviewed}={}){
  const original=problem.querySelector('.review-original'),body=original.querySelector('p');
  const label={core:'핵심 풀이',choices:'선지 분석',syntax:'구문·어휘',translation:'전체 해석',detail:'자세히'};
  const cue=openerLine(topic,subject);
  const content=card?{core:core(q,card,cue,pick),detail:detail(card),syntax:card.syntax?syntax(card):'',
    translation:card.translation?translation(q,card):''}:previous(q,cue,pick);
  content.choices=choices(q,card);
  content.detail+=extra;
  const {keys,initial,tabs,area,select}=lessonPanels(solution,label,content,prefs,card?'guided':'original',warning);
  const stack=problem.parentNode;
  const paired=()=>getComputedStyle(stack).overflowY==='hidden';
  let current=initial,selected,activeProof,steps,passageNav,priorTop,manual=[];
  if(card)Promise.all([stepEvidence(q,card.steps),onStep&&import('./guide-steps.js').catch(()=>null)]).then(([guide,table])=>{
    if(!guide||!solution.contains(area))return;
    steps=guide.spans;
    const start=area.querySelector('.lesson-start span');
    if(start)import('./lesson-start-index.js').then(({default:index})=>{
      if(!solution.contains(start))return;
      const edition=index[guide.key];
      start.textContent=startCue(topic,subject,edition);
      if(reviewed&&!prefs.signal?.aborted)showKoreanRoute(start,topic,guide,edition,table);
    }).catch(()=>{});
    manual=guideSteps(guide.key,steps.length,table);
    area.querySelectorAll('.lesson-steps li').forEach((item,i)=>{
      const button=document.createElement('button');
      button.type='button';button.dataset.step=String(i+1);
      button.title='문제에서 근거 보기';
      button.setAttribute('aria-pressed','false');
      button.setAttribute('aria-label',(i+1)+'단계 근거 보기 · '+guide.labels[i]);
      button.textContent=guide.labels[i];
      item.replaceChildren(button);
    });
  }).catch(()=>{/* The full explanation still works without the optional index. */});
  function indicate(){
    for(const el of original.querySelectorAll('[data-analyze]'))
      el.setAttribute('aria-pressed',String(current==='choices'&&el.dataset.analyze===selected));
    for(const el of area.querySelectorAll('.lesson-option')){
      const active=current==='choices'&&el.dataset.option===selected;
      el.classList.toggle('is-selected',active);
      el.querySelector('[data-compare]').setAttribute('aria-pressed',String(active));
    }
  }
  function activate(next,option){
    if(!keys.includes(next))return;
    if(activeProof)reveal();
    current=next;selected=option;
    select(next);
    indicate();
    if(option){
      const target=area.querySelector('[data-option="'+option+'"]');
      if(target)scrollInside(paired()?solution:stack,target,tabs.offsetHeight+12);
    }
  }
  function english(){
    const button=area.querySelector('[data-english]');
    if(!button)return;
    button.textContent=prefs.english?'해석만 보기':'영문 함께 보기';
    for(const el of area.querySelectorAll('.lesson-pair [lang=en]'))el.hidden=!prefs.english;
  }
  function reveal(button,spans=[]){
    const container=paired()?problem:stack;
    passageNav?.remove();passageNav=null;
    if(!activeProof&&button)priorTop=container.scrollTop;
    if(activeProof)container.scrollTo({top:container.scrollTop,behavior:'auto'});
    activeProof?.setAttribute('aria-pressed','false');
    activeProof=button;
    button?.setAttribute('aria-pressed','true');
    onStep?.(button,manual[Number(button?.dataset.step)-1]);
    const parts=field=>spans.filter(([f])=>f===field).map(([,a,b])=>[a,b]);
    body.innerHTML=promptHtml(q,parts(0),card.stem);
    for(const choice of original.querySelectorAll('.review-choice[data-analyze]')){
      const n=Number(choice.dataset.analyze),text=q.choices[n-1],label=choice.querySelector('span');
      let html='',offset=0;
      for(const [a,b] of parts(n)){
        html+=esc(text.slice(offset,a))+'<mark>'+esc(text.slice(a,b))+'</mark>';
        offset=b;
      }
      label.innerHTML=html+esc(text.slice(offset));
    }
    original.dispatchEvent(new Event('lesson-prompt'));
    indicate();
    const marks=original.querySelectorAll('mark');
    if(!marks.length){
      if(paired()&&priorTop!=null)container.scrollTop=priorTop;
      priorTop=null;
      return;
    }
    const first=marks[0],last=marks[marks.length-1];
    const top=first.getBoundingClientRect().top,bottom=last.getBoundingClientRect().bottom;
    const box=container.getBoundingClientRect();
    if(top>=box.top+6&&bottom<=box.bottom-6)return;
    const room=container.clientHeight-(bottom-top);
    // A long passage and its choices can be more than a screen apart.
    // Keep a single tap to clear, and offer the jump only when needed.
    if(paired()&&button?.dataset.step&&room<0&&marks.length>1){
      const stops=[first];
      let y=top;
      for(const node of marks){
        const rect=node.getBoundingClientRect();
        if(rect.bottom-y>container.clientHeight-32&&rect.top>y+12){
          stops.push(node);y=rect.top;
        }
      }
      if(stops.length>1){
        const jump=passageNav=document.createElement('button');
        jump.type='button';jump.dataset.clueJump='';
        let at=0;
        const label=()=>{jump.textContent=(at===stops.length-1?'첫 근거로':'다음 근거')+'  ·  '+(at+1)+' / '+stops.length};
        label();
        jump.onclick=()=>{
          at=(at+1)%stops.length;
          container.scrollTo({top:Math.max(0,container.scrollTop+stops[at].getBoundingClientRect().top-container.getBoundingClientRect().top-12),
            behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
          label();
        };
        button.after(jump);
      }
    }
    const offset=Math.max(12,Math.min(100,room/2));
    container.scrollTo({top:Math.max(0,container.scrollTop+top-box.top-offset),
      behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  }
  if(q.inline||card?.stem)body.innerHTML=promptHtml(q,[],card?.stem);
  for(const el of area.querySelectorAll('.lesson-option')){
    const head=el.querySelector(':scope>div');
    head.dataset.compare=el.dataset.option;
    head.setAttribute('role','button');head.tabIndex=0;
    head.onkeydown=e=>{
      if(e.key==='Enter'||e.key===' '){e.preventDefault();head.click()}
    };
  }
  english();indicate();
  tabs.onclick=e=>{
    const b=e.target.closest('[data-lesson]');
    if(b)activate(b.dataset.lesson);
  };
  original.onclick=e=>{
    const b=e.target.closest('[data-analyze]');
    if(!b)return;
    if(current==='choices'&&b.dataset.analyze===selected){
      selected=undefined;
      if(activeProof)reveal();
      else indicate();
    }else activate('choices',b.dataset.analyze);
  };
  area.onclick=e=>{
    const b=e.target.closest('button');
    if(!b){
      const option=e.target.closest('.lesson-option')?.dataset.option;
      if(!option)return;
      if(activeProof)reveal();
      selected=selected===option?undefined:option;
      indicate();
      if(selected&&paired())original.querySelector('[data-analyze="'+option+'"]')?.scrollIntoView({block:'nearest'});
      return;
    }
    if(b.hasAttribute('data-english')){prefs.english=!prefs.english;english()}
    if(b.dataset.lessonGo){
      activate(b.dataset.lessonGo);
      tabs.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    }
    if(b.dataset.reject){
      const n=b.dataset.reject;
      activate('choices',n);
      const head=area.querySelector('[data-compare="'+n+'"]');
      head?.focus({preventScroll:true});
      const proof=area.querySelector('[data-proof="'+n+'"]');
      if(proof&&paired())proof.click();
    }
    if(steps&&b.dataset.step){
      if(activeProof===b)reveal();
      else reveal(b,steps[Number(b.dataset.step)-1]);
    }
    if(card&&b.hasAttribute('data-proof')){
      const i=Number(b.dataset.proof),anchor=i?card.links[i-1]:card.focus;
      if(activeProof===b)reveal();
      else{
        // A proof tap can move directly between options without a header tap.
        if(i)selected=b.dataset.proof;
        reveal(b,[[0,anchor.at,anchor.at+anchor.quote.length]]);
      }
    }
  };
}
