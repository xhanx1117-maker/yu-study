import {change} from './db.js';
import {esc,guard,notice} from './ui.js';
import {subjects} from './model.js';
import {setNextPreference} from './next-paper-preferences.js';
import {achievement,coverageIndex,coverageSlice} from './study-coverage.js';
import {startDrill} from './study-drill.js';

const fraction=r=>r?.n?r.correct+' / '+r.n:'—';
const opt=(id,label,selected)=>'<option value="'+esc(String(id))+'" '+(String(id)===String(selected)?'selected':'')+'>'+esc(label)+'</option>';
export function progressReport(result,all,history,actions){
  const rows=achievement(result,all,history,actions);
  if(!rows.length)return '';
  const summary=rows.map(r=>'<tr><th>'+esc(r.subject)+'</th><td>'+fraction(r.clean)+'</td><td>'+fraction(r.transfer)+'</td><td>'+
    fraction(r.inTime)+'</td><td>'+(r.minutes?r.minutes+'분':'—')+'</td></tr>').join('');
  const trend=rows.map(r=>{
    const lines=[];
    if(r.range)lines.push('최근 실전 5회 '+r.range.low+'~'+r.range.high+'점 · 평균 '+r.range.mean+'점');
    else if(r.recent.length)lines.push('실전 '+r.recent.length+' / 5회 · 표본 수집 중');
    if(r.better.length)lines.push('회복 '+r.better.slice(0,2).join(' · '));
    if(r.newTopics.length)lines.push('이번 주 점검 '+r.newTopics.slice(0,2).join(' · '));
    if(!lines.length)return '';
    return '<li><b>'+esc(r.subject)+'</b> '+lines.map(esc).join('<br>')+'</li>';
  }).join('');
  return '<div class="study-insights"><table><thead><tr><th>과목</th><th>△ 제외</th><th>새 문제 적용</th><th>시간 내</th><th>시간 배분</th></tr></thead><tbody>'+summary+'</tbody></table>'+
    (trend?'<ul>'+trend+'</ul>':'')+
    '<p>첫 풀이 중 △ 없이 맞힌 수와 목표 시간 안에 맞힌 수예요. 시간은 측정된 문항만 포함해요. 시간 배분은 오늘 계획의 남은 분량이에요.</p>'+
    '<p>새 문제 적용은 오답 다음 날부터 60일 안에 같은 개념의 다른 문제를 처음 풀어, △나 뚜렷한 지연 없이 맞힌 결과예요.</p>'+
    '<p>실전은 처음 본 9급 국가직·지방직 또는 동형 전 문항을 실전으로 설정하고 혼자 푼 최근 5회예요. 범위는 실제 최고·최저점이에요. 주간 변화는 지난 7일과 그 전 7일을 비교해요.</p></div>';
}

export function loadCoverage(host,{archive,pool,all,pace,at,subject,notebook,hooks,saved,remember}){
  const index=coverageIndex(archive,pool,all,pace,at);
  const s={subject:subject||saved?.subject||subjects.find(v=>index.items.some(r=>r.subject===v))||subjects[0],
    grade:saved?.grade||'9급',period:saved?.period||'recent',theme:saved?.theme||''};
  let data,entries=[],busy=false;
  const selected=new Set();
  const title=t=>{const a=notebook.themeMap.get(t);return a?[a.number,a.title].filter(Boolean).join(' '):'테마 미확인'};
  function draw(){
    selected.clear();
    data=coverageSlice(index,s);
    if(s.theme&&!data.themes.includes(s.theme)){s.theme='';data=coverageSlice(index,s)}
    const {total,done,left,twice,stable,years,themes,newItems,review,estimate,papers}=data;
    const pick=(key,label,options)=>'<label><span class="sr-only">'+label+'</span><select data-sweep="'+key+'">'+
      options.map(([k,name])=>opt(k,name,s[key])).join('')+'</select></label>';
    const controls=pick('subject','회독 과목',subjects.map(v=>[v,v]))+pick('grade','회독 급수',[['9급','9급'],['7급','7급']])+
      pick('period','시행 연도',[['recent','최근 5개년'],['all','전체 연도'],...years.map(y=>[y,y+'년'])])+
      (themes.length?pick('theme','교재 테마',[['','모든 테마'],...themes.map(t=>[t,title(t)]).sort((a,b)=>a[1].localeCompare(b[1],'ko',{numeric:true}))]):'');
    const stats=[['1회 이상',done],['미풀이',left],['2회 이상',twice],['반복 정답',stable]];
    entries=papers.map(p=>p);
    const pending=entries.map((p,i)=>'<label class="sitting-row"><input type="checkbox" data-sitting="'+i+'"><span>'+esc(p.title)+
      '</span><small>'+esc(p.mode==='solved'?'과거 풀이':p.mode==='skip'?'추천 제외':p.mode==='reserved'?'실전용':p.done+' / '+p.total)+'</small></label>').join('');
    const manager=!pending?'':'<details class="sweep-manage" '+(saved?.manage?'open':'')+'><summary>과거 풀이 · 실전용 원본 관리</summary>'+
      '<p>선택한 시험의 모든 책형에 적용해요. 과거 풀이는 접한 기록만 남기고, 점수와 오답은 만들지 않아요. 실전용은 실전 대비 추천에 남겨 둬요.</p>'+
      '<div class="sweep-tools"><button data-sweep-all>목록 전체 선택</button><small role="status">0개 선택</small></div>'+
      '<div class="sweep-list">'+pending+'</div><div class="sweep-tools">'+
      '<button data-policy="solved" disabled>과거 풀이 경험 있음</button><button data-policy="reserved" disabled>실전용 보관</button>'+
      '<button data-policy="available" disabled>표시 해제</button></div></details>';
    const run=(key,rows,label)=>rows.length?'<button data-sweep-run="'+key+'">'+label+' '+Math.min(10,rows.length)+'문항</button>':'';
    host.innerHTML='<div class="sweep-filter">'+controls+'</div>'+
      (total?'<h3>'+done+' / '+total+'문항 · '+Math.round(100*done/total)+'%</h3><div class="accuracy-track"><i style="width:'+(100*done/total)+'%"></i></div>'+
      '<dl class="sweep-stats">'+stats.map(([k,n])=>'<div><dt>'+k+'</dt><dd>'+n+'</dd></div>').join('')+'</dl>'+
      (estimate?'<p>최근 28일의 첫 풀이 속도를 유지하면 '+estimate+' 전후에 1회독할 수 있어요.</p>':'')+
      '<div class="sweep-tools">'+run('new',newItems,'미풀이')+run('review',review,'60일 지난 기출')+'</div>'+
      '<p>시행 연도가 확인된 보유 기출 기준이에요. 같은 시험은 한 책형만 세고, 반복 정답은 서로 다른 날 2회 이상 흔들림 없이 맞힌 기록이에요. 바로 풀기에서는 검토 대상과 보관한 실전용 원본을 제외해요.</p>':
      '<p>이 범위에서 확인되는 원본 기출이 없어요.</p>')+manager;
    remember({...s,manage:!!host.querySelector('.sweep-manage')?.open});
    host.querySelector('.sweep-manage')?.addEventListener('toggle',e=>remember({...s,manage:e.target.open}));
  }
  const update=()=>{
    host.querySelector('.sweep-tools [role=status]').textContent=selected.size+'개 선택';
    for(const b of host.querySelectorAll('[data-policy]'))b.disabled=!selected.size||busy;
    host.querySelector('[data-sweep-all]').textContent=selected.size===entries.length?'선택 해제':'목록 전체 선택';
  };
  host.onchange=e=>{
    const k=e.target.dataset;
    if(k.sweep){
      s[k.sweep]=e.target.value;
      if(['subject','grade'].includes(k.sweep)){s.period='recent';s.theme=''}
      draw();return;
    }
    if('sitting'in k){selected[e.target.checked?'add':'delete'](+k.sitting);update()}
  };
  host.onclick=guard(async e=>{
    const b=e.target.closest('button');
    if(!b||busy||!hooks.active())return;
    const k=b.dataset;
    if('sweepAll'in k){
      const check=selected.size!==entries.length;
      for(const box of host.querySelectorAll('[data-sitting]')){
        box.checked=check;selected[check?'add':'delete'](+box.dataset.sitting);
      }
      update();return;
    }
    if(k.sweepRun){
      const fresh=k.sweepRun==='new';
      const refs=(fresh?data.newItems:data.review).slice(0,10).map(q=>q.id);
      b.disabled=busy=true;
      try{
        return await startDrill({refs,archive,opener:b,title:s.subject+(fresh?' · 미풀이 기출':' · 오래된 기출'),origin:'diagnosis',
          refresh:hooks.refresh,openReader:hooks.openReader});
      }finally{b.disabled=busy=false}
    }
    if(!k.policy||!selected.size)return;
    const changes=[...selected].map(i=>entries[i]);
    if(changes.length>1&&!confirm(changes.length+'개 시험에 표시를 적용할까요? 점수와 오답 기록은 그대로예요.'))return;
    busy=true;update();
    try{
      await change(v=>{
        for(const row of changes){
          const existing=v.nextPaperPreferences?.find(p=>p.subject===row.subject&&p.keys.some(key=>row.keys.includes(key)));
          if(existing?.revision!==row.revision||!v.documents.some(d=>d.id===row.doc&&!d.deleted)&&!pool.catalog.some(d=>d.doc.id===row.doc&&d.doc.bankOnly))
            throw Error('시험지나 설정이 바뀌었어요. 다시 열어 주세요.');
          setNextPreference(v,row,k.policy);
        }
      });
      if(hooks.active()){await hooks.refresh();notice(changes.length+'개 시험을 반영했어요.')}
    }finally{busy=false;if(host.isConnected)update()}
  });
  draw();
}
