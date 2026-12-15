import {esc,guard} from './ui.js';
import {icon} from './interface.js';
import {paperDisplayTitle} from './library-labels.js';
import {rankedThemes,themeSubjects} from './theme-history.js';

const percent=r=>Math.round(100*r.missed/r.tested);
const rangeLabel=([a,b])=>!a?'전체 기간':a===b?a:a+' ~ '+b;
const nameFor=r=>r.unit?.title||r.theme?.title||'미분류';
const sortNames={rate:'오답률순',misses:'오답 수순',entries:'오답노트'};
const rowKey=(group,r)=>JSON.stringify([group.subject,r.id??null]);
const hasStats=g=>g.total.tested||g.total.entries;
const comparable=(g,r)=>g.prior&&r.distinct>=3&&r.prior.distinct>=3&&!g.onlyMisses&&!g.priorOnlyMisses;

function detailSummary(g,r,entries){
  if(entries)return '오답 기록 '+r.entries+'회 · 서로 다른 '+r.notebook.size+'문항';
  const results='오답 '+r.missed+'회 / 채점 '+r.tested+'회 · 서로 다른 '+r.distinct+'문항';
  if(!r.theme)return results+'<br>현재 교재의 주 테마가 연결되지 않은 문항이에요.';
  if(r.distinct<3||g.onlyMisses)return results;
  if(!comparable(g,r))return results+(g.prior?'<br>직전 기간에 비교할 기록이 부족해요.':'');
  const before=percent(r.prior),now=percent(r),change=now-before;
  const delta=change?Math.abs(change)+'%p '+(change>0?'상승':'하락'):'변화 없음';
  return results+'<br>직전 '+r.prior.missed+'/'+r.prior.tested+' ('+before+'%) → 이번 '+now+'% · '+
    '<b class="'+(change<0?'th-better':change>0?'th-worse':'')+'">'+delta+'</b>';
}

function coverage(g,entries){
  if(entries)return '오답노트 '+g.total.entries+'회 · '+g.total.notebook.size+'문항';
  if(!g.total.tested)return '전체 채점 없음';
  return '테마 연결 '+g.known+' / '+g.total.tested+'회';
}

function noteFor(g,entries){
  if(entries)return g.total.entries?'':'이 기간에 등록한 오답이 없어요.';
  if(!g.total.tested)return g.total.entries?'전체 채점 전이에요. 오답노트에서 기록을 볼 수 있어요.':'이 기간에 채점한 문제가 없어요.';
  if(!g.known)return '주 테마가 연결되면 이 기간의 기록도 자동으로 정리돼요.';
  if(g.onlyMisses)return '틀린 문제에만 테마가 있어 오답 수로 표시해요.';
  if(g.unclassified.tested)return '분류된 풀이만 반영해요. 미분류에 따라 오답률이 달라질 수 있어요.';
  return '';
}

function rowLabel(r,entries,canRate){
  if(entries)return '<span class="th-count">'+r.notebook.size+'문항</span><b>'+r.entries+'회</b>';
  const sample=!canRate?'':r.distinct<3?'표본 적음':percent(r)+'%';
  return '<span class="th-count"><em>'+r.missed+'</em> / '+r.tested+'</span>'+
    (sample?'<b class="'+(r.distinct<3?'th-small':'')+'">'+sample+'</b>':'');
}

export function mountThemeHistory(host,model,resources,hooks,view){
  let groups=[],range,task;
  const active=()=>host.isConnected&&hooks.active();
  function cancel(){task?.abort();task=null}
  function reset(){
    cancel();
    view.themeOpen=null;
    view.themeMore='';
    view.sourceLimit=5;
  }
  function paint(focus){
    cancel();
    const sort=view.themeSort||'rate',level=view.themeLevel||'theme';
    const actions=[],dual=groups.length>1;
    host.classList.toggle('th-refresh',!focus||focus==='#history-theme-sort');
    function details(g,r,entries,idx){
      const items=[...(entries?r.notebook:r.wrongs).values()].sort((a,b)=>b.day.localeCompare(a.day)||b.count-a.count);
      actions[idx].items=items;
      const limit=view.sourceLimit||5;
      const unit=r.unit;
      const breadcrumb=unit?[r.theme.path.split(' › ')[0],r.theme.partTitle].filter(Boolean).join(' › '):r.theme?.path;
      const sources=items.slice(0,limit).map(({ref,day,count},i)=>{
        const title=esc(paperDisplayTitle(ref.doc,resources?.paperFor(ref.doc))||ref.doc.title);
        const text='<span>'+title+' <b>'+ref.number+'번</b></span><small>'+day.slice(2).replaceAll('-','.')+' · '+count+'회</small>';
        return ref.doc.hash?'<button type="button" data-theme-source="'+i+'">'+text+icon('chevron',14)+'</button>':'<div>'+text+'</div>';
      }).join('');
      return '<div data-theme-detail="'+idx+'" id="th-detail-'+idx+'">'+
        (breadcrumb?'<small>'+esc(breadcrumb)+'</small>':'')+
        (unit?'<p class="th-topics">'+unit.themes.map(t=>esc([t.number,t.title].filter(Boolean).join(' '))).join(' · ')+'</p>':'')+
        '<p>'+detailSummary(g,r,entries)+'</p>'+
        '<div class="th-actions">'+
        (items.length?'<button type="button" data-theme-print>'+icon('print',16)+'오답 '+items.length+'문항 복습지</button>':'')+
        (r.theme?'<button type="button" data-theme-collect>'+(unit?'이 구간':'이 테마')+' 기출 보기'+icon('arrow',15)+'</button>':'')+
        '</div><span class="th-feedback" role="status"></span>'+
        (sources?'<div class="th-sources">'+sources+(limit<items.length?'<button type="button" data-theme-next>원문 더 보기 · '+(items.length-limit)+'문항 남음</button>':'')+'</div>':'')+'</div>';
    }
    function renderGroup(g){
      // If the user only saved notebook entries, start with those papers.
      const fallback=!g.total.tested&&g.total.entries&&sort!=='entries';
      const entries=sort==='entries'||fallback;
      const rows=rankedThemes(g,entries?'entries':sort);
      const expanded=view.themeMore===g.subject;
      const limit=expanded?rows.length:dual?3:5;
      const canRate=!entries&&!g.onlyMisses;
      const note=noteFor(g,entries);
      const titles=new Set(),duplicates=new Set();
      for(const r of rows){
        const title=nameFor(r);
        if(titles.has(title))duplicates.add(title);
        titles.add(title);
      }
      const renderRow=r=>{
        const idx=actions.push({g,r})-1,key=rowKey(g,r),open=view.themeOpen===key;
        const name=nameFor(r),number=!r.unit&&r.theme?.number;
        const book=duplicates.has(name)&&r.theme?r.theme.path:'';
        const rate=canRate&&r.theme&&r.distinct>=3;
        const amount=entries?r.entries:rate?percent(r):null;
        const width=entries?100*amount/Math.max(1,rows[0]?.entries||0,g.unclassified.entries):amount;
        const mark=rate&&comparable(g,r)?'<i style="left:'+percent(r.prior)+'%"></i>':'';
        const track=amount!==null?'<span class="th-bar" aria-hidden="true"><span style="width:'+width+'%"></span>'+mark+'</span>':'';
        return '<div class="th-item'+(r.theme?'':' th-unknown')+'">'+
          '<button type="button" data-theme-row="'+idx+'" aria-expanded="'+open+'"'+(open?' aria-controls="th-detail-'+idx+'"':'')+'>'+
          '<span class="th-text"><span class="th-name">'+(number?'<span class="th-number" data-book-theme>'+esc(number)+'</span>':'')+esc(name)+'</span>'+
          (book?'<small>'+esc(book)+'</small>':'')+track+'</span>'+
          '<span class="th-result">'+rowLabel(r,entries,canRate&&r.theme)+'</span>'+icon('chevron',15)+'</button>'+
          (open?details(g,r,entries,idx):'')+'</div>';
      };
      const u=g.unclassified;
      return '<article data-theme-subject="'+g.subject+'" aria-label="'+g.subject+' 테마 분석">'+
        '<header><h3>'+g.subject+'</h3><span>'+coverage(g,entries)+'</span></header>'+
        (note?'<p class="th-note">'+note+'</p>':'')+
        (rows.length?'<div class="th-labels"><span>'+(level==='unit'?'교재 구간':'주 테마')+'</span><span>'+
          (entries?'문항 수 · 기록 횟수':'오답 / 채점'+(canRate?'　 오답률':''))+'</span></div>':'')+
        rows.slice(0,limit).map(renderRow).join('')+
        (rows.length>(dual?3:5)?'<button type="button" class="th-more" data-theme-more="'+g.subject+'" aria-expanded="'+expanded+'">'+
          (expanded?'간단히 보기':(level==='unit'?'구간':'테마')+' '+rows.length+'개 모두 보기')+icon('chevron',14)+'</button>':'')+
        ((entries?u.entries:u.tested)?renderRow(u):'')+
        '</article>';
    }
    const compare=sort!=='entries'&&groups.some(g=>g.rows.some(r=>comparable(g,r)));
    const allNotes=groups.every(g=>!g.total.tested)&&groups.some(g=>g.total.entries);
    const displaySort=allNotes?'entries':sort;
    host.innerHTML='<div class="th-heading"><h2>테마 분석</h2>'+
      '<div class="th-options"><div class="th-levels" role="group" aria-label="테마 묶기">'+
      ['theme','unit'].map((id,i)=>'<button type="button" data-theme-level="'+id+'" aria-pressed="'+(level===id)+'">'+(i?'구간별':'테마별')+'</button>').join('')+
      '</div><select id="history-theme-sort" aria-label="테마 분석 기준">'+
      Object.entries(sortNames).map(([v,t])=>'<option value="'+v+'" '+(v===displaySort?'selected':'')+(allNotes&&v!=='entries'?' disabled':'')+'>'+t+'</option>').join('')+
      '</select></div></div>'+
      '<div class="th-groups">'+groups.map(renderGroup).join('')+'</div>'+
      '<details class="th-method"><summary>집계 기준'+(compare&&!allNotes?' · 세로선은 직전 기간 오답률':'')+'</summary>'+
      '<p>'+rangeLabel(range)+(compare&&!allNotes?' · 직전 '+rangeLabel(groups[0].prior):'')+' (한국 시간)</p>'+
      '<p>전체 채점을 마친 회차에서 틀린 횟수를 푼 횟수로 나눠요. △는 정답이고 다시 푼 회차도 포함해요. 같은 원문을 반복해도 서로 다른 문제가 3개 미만이면 오답률을 표시하지 않아요.</p>'+
      '<p>오답노트는 전체 채점과 별도로, 표시만 저장한 오답과 직접 기록한 오답까지 등록일에 따라 세요. 한 원문은 복습지에 한 번만 실려요.</p>'+
      '<p>현재 주 테마만 반영해요. 구간별로 보면 교재의 장으로 묶고 장이 없는 교재는 테마 번호 10개씩 묶어요. 기출 보기는 풀이 기간과 무관하게 보조 테마까지 찾아요.</p></details>';
    if(focus){
      const target=host.querySelector(focus);
      target?.focus({preventScroll:true});
    }
    host.onchange=e=>{
      if(e.target.id!=='history-theme-sort')return;
      view.themeSort=e.target.value;reset();paint('#history-theme-sort');
    };
    host.onclick=guard(async e=>{
      const b=e.target.closest('button');
      if(!b||b.disabled)return;
      const d=b.dataset;
      if(d.themeLevel){
        if(level===d.themeLevel)return;
        view.themeLevel=d.themeLevel;reset();update();host.querySelector('[data-theme-level="'+d.themeLevel+'"]').focus({preventScroll:true});return;
      }
      if(d.themeMore){
        const more=view.themeMore!==d.themeMore;
        reset();view.themeMore=more?d.themeMore:'';
        paint('[data-theme-more="'+d.themeMore+'"]');
        if(!more)host.querySelector('[data-theme-subject="'+d.themeMore+'"]').scrollIntoView({block:'nearest'});
        return;
      }
      if(d.themeRow!==undefined){
        const {g,r}=actions[+d.themeRow],key=rowKey(g,r),y=b.getBoundingClientRect().top;
        view.themeOpen=view.themeOpen===key?null:key;view.sourceLimit=5;
        const selector='[data-theme-row="'+d.themeRow+'"]';
        paint(selector);
        const top=host.querySelector(selector).getBoundingClientRect().top;
        if(top<y-4)window.scrollBy(0,top-y);
        return;
      }
      const detail=b.closest('[data-theme-detail]');if(!detail)return;
      const {g,r,items}=actions[+detail.dataset.themeDetail];
      if(d.themeNext!==undefined){
        const n=view.sourceLimit||5;
        view.sourceLimit=n+10;paint('[data-theme-source="'+n+'"]');return;
      }
      if(d.themeSource!==undefined){
        const ref=items[+d.themeSource].ref;
        return hooks.openReader(ref.doc.id,null,ref.number);
      }
      if(d.themeCollect!==undefined)return hooks.collect(g.subject,r.unit?r.unit.themes.map(t=>t.id):[r.theme.id]);
      if(d.themePrint===undefined)return;
      const progress=detail.querySelector('.th-feedback');
      const controller=new AbortController(),{signal}=controller;
      cancel();task=controller;
      const hits=items.map(({ref})=>({doc:ref.doc,titleDoc:ref.doc,paper:resources?.paperFor(ref.doc),number:ref.number,key:ref.key}));
      b.disabled=true;progress.textContent='원문 확인 중…';
      try{
        const {printSearchQuestions}=await import('./library-search-print.js');
        if(!active()||signal.aborted)return;
        await printSearchQuestions(hits,'',signal,t=>{if(active()&&!signal.aborted)progress.textContent=t},hooks.openReader,
          {title:g.subject+' · '+nameFor(r)+' 오답 복습지',onGraded:hooks.refresh});
      }catch(err){if(!signal.aborted)throw err}
      finally{b.disabled=false;progress.textContent='';if(task===controller)task=null}
    });
  }
  function update(){
    groups=themeSubjects.filter(s=>!view.subject||s===view.subject).map(s=>model.select(s,range,view.themeLevel));
    if(!view.subject)groups=groups.filter(hasStats);
    host.hidden=!groups.length;
    if(host.hidden){cancel();host.replaceChildren();host.onclick=host.onchange=null;return}
    paint();
  }
  return {show(next,changed){
    if(changed)reset();
    range=next;update();
  },cancel};
}
