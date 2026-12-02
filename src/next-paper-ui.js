import {subjects} from './model.js';
import {isPsatVerbal} from './psat-scope.js';
import {transaction,get,change,entries,putMeta,state} from './db.js';
import {resourcesFor} from './resource-store.js';
import {nextPapers} from './next-paper.js';
import {setNextPreference} from './next-paper-preferences.js';
import {registerBankPaper} from './official-bank.js';
import {esc,guard} from './ui.js';
import {download} from './backup.js';
import {materialIndex,materialKind} from './materials.js';
import {paperDisplayTitle} from './library-labels.js';
import {bookletLabel} from './exam-identity.js';

function reason(item){
  if(item.repeated)return '최근 90일에 반복해서 틀린 테마가 '+item.repeated+'문항에 나와요.';
  if(item.matches)return '최근 오답과 같은 테마를 '+item.matches+'문항에서 연습할 수 있어요.';
  if(item.targetMatch)return '설정한 목표 시험과 같은 종류의 기출이에요.';
  if(item.breadth)return '최근 30일 동안 다루지 않은 테마가 포함돼 있어요.';
  return '같은 과목에서 이어 풀 수 있는 시험이에요.';
}

export async function mountNextPage(app,s,restoredSubject,open,back){
  const docs=new Map(s.documents.filter(d=>!d.deleted&&!isPsatVerbal(d)&&materialKind(d)==='문제지').map(d=>[d.id,d]));
  const latest=new Map();
  for(const a of s.sessions){
    const d=docs.get(a.doc);
    if(!d||a.kind==='worksheet'||!(a.grading?a.grading.confirmed:a.solvedAt))continue;
    const at=a.solvedAt||a.grading?.updated||a.date||'';
    if(!latest.has(d.subject)||latest.get(d.subject).at<at)latest.set(d.subject,{d,at});
  }
  const recent=[...latest.values()].sort((a,b)=>b.at.localeCompare(a.at))[0]?.d.subject;
  const available=new Set([...docs.values(),...(s.officialPapers||[])].filter(d=>!isPsatVerbal(d)&&(d.hash||d.pdfHash)).map(d=>d.subject));
  const first=subjects.includes(restoredSubject)?restoredSubject:recent||subjects.find(sub=>available.has(sub))||subjects[0];
  app.innerHTML='<div class="toolbar"><h1>다음 시험지 추천</h1><button id="next-back">‹ 뒤로</button></div>'+
    '<div class="subject-tabs" aria-label="추천 과목">'+subjects.map(sub=>'<button data-next-subject="'+sub+'">'+sub+'</button>').join('')+'</div><div id="next-results"></div>';
  const tabs=app.querySelector('.subject-tabs'),results=app.querySelector('#next-results');
  let firstPick=true;
  async function pick(subject){
    const current=firstPick?s:null;firstPick=false;
    for(const button of tabs.children)button.setAttribute('aria-pressed',String(button.dataset.nextSubject===subject));
    const slot=document.createElement('div');results.replaceChildren(slot);
    slot.innerHTML='<p class="sub" role="status">추천할 시험지를 찾는 중…</p>';
    slot.setAttribute('aria-busy','true');
    try{await mountNext(slot,s,latest.get(subject)?.d||{subject},open,current)}
    finally{slot.removeAttribute('aria-busy')}
  }
  app.querySelector('#next-back').onclick=back;
  tabs.onclick=guard(e=>{const b=e.target.closest('[data-next-subject]');if(b&&b.getAttribute('aria-pressed')!=='true')return pick(b.dataset.nextSubject)});
  await pick(first);
}

export async function mountNext(box,s,source,open,archive=null){
  const historyKey='next-paper:offered:'+source.subject+':';
  const [index,keys,offers,current]=await Promise.all([resourcesFor(s),
    transaction(['files'],'readonly',({files},read,done)=>read(files.getAllKeys(),done)),entries(historyKey),archive||state()]);
  if(!box.isConnected)return;
  const papers=[...s.documents,...index.virtual],files=new Set(keys),groups=materialIndex(papers);
  const offered=new Map(offers.map(row=>[row.id,row.at]));
  const preference='yu-next-paper-expanded',rotated=new Set(),rankings=new Map();
  let prefs=current.nextPaperPreferences||[],expanded=localStorage.getItem(preference)==='1',more=false,managing=false,busy=false,lastShown;

  async function draw(){
    if(!box.isConnected)return;
    if(!rankings.has(expanded))rankings.set(expanded,nextPapers({...s,nextPaperPreferences:prefs},source,papers,files,index,{expanded,offered}));
    const rows=rankings.get(expanded);
    const ranked=[...rows.filter(r=>!rotated.has(r.id)),...rows.filter(r=>rotated.has(r.id))];
    const excluded=prefs.filter(r=>r.mode!=='available'&&r.subject===source.subject);
    const cards=ranked.slice(0,more?3:1).map((item,i)=>{
      const {d,status,notes}=item,group=groups.groupFor(d.id),p=index.paperFor(d);
      const details=[bookletLabel(d.form),d.round&&'제'+d.round+'회',d.date,d.count+'문항',
        p?.answerHash||group?.answers.length?'정답 자료 보유':'정답 보유 미확인',
        notes?'텍스트 해설 '+notes+'문항':group?.solutions.length?'해설 PDF 보유':'텍스트 해설 미등록'].filter(Boolean);
      return '<article class="reading-note"><small>'+(i?'대안':'주추천')+' · '+esc(status)+'</small><h3>'+esc(paperDisplayTitle(d))+'</h3><p>'+esc(details.join(' · '))+'</p><p>'+esc(reason(item))+'</p>'+
        '<div class="row"><button data-open="'+i+'">시험지 열기</button><button data-pdf="'+i+'">인쇄용 원본 PDF 저장</button></div>'+
        '<details><summary>추천 조정</summary><div class="row"><button data-solved="'+i+'">이 시험은 이미 풀었어요</button><button data-skip="'+i+'">이번 추천에서 제외</button></div></details></article>';
    }).join('');
    const manager='<details data-manager '+(managing?'open':'')+'><summary>제외한 시험 관리 · '+excluded.length+'개</summary>'+
      (excluded.length?excluded.map((r,i)=>'<div class="row"><span>'+esc(r.title)+' · '+(r.mode==='solved'?'이미 푼 시험':'추천 제외')+'</span><button data-restore="'+i+'">제외 해제</button></div>').join(''):'<p class="sub">제외한 시험이 없습니다.</p>')+'</details>';
    const emptyHint=excluded.length?'아래에서 제외한 시험을 확인할 수 있어요.':expanded?'자료실에 미풀이 문제지 원본을 추가해 주세요.':'‘그 외 시험도 포함’을 선택해 추천 범위를 넓혀 보세요.';
    box.innerHTML='<div class="toolbar"><div><h3>'+esc(source.subject)+' · 다음 시험지</h3><small class="sub">기본 범위 · 국가직·지방직·서울시 9급</small></div><label><input type="checkbox" data-scope '+(expanded?'checked':'')+'> 그 외 시험도 포함</label></div>'+
      (cards||'<p class="sub">현재 범위에서 추천할 '+esc(source.subject)+' 미풀이 원본이 없습니다. '+emptyHint+'</p>')+
      (ranked.length>1?'<div class="row"><button data-swap>다른 시험 추천</button><button data-more aria-expanded="'+more+'">'+(more?'대안 접기':'대안 보기')+'</button></div>':'')+manager;
    box.querySelector('[data-manager]').ontoggle=e=>{if(e.target.isConnected)managing=e.target.open};
    box.onchange=guard(async e=>{
      if(!e.target.matches('[data-scope]'))return;
      expanded=e.target.checked;localStorage.setItem(preference,expanded?'1':'0');more=false;rotated.clear();await draw();
    });
    box.onclick=guard(async e=>{
      const b=e.target.closest('button');if(!b||busy)return;
      if(b.hasAttribute('data-more')){more=!more;await draw();return}
      if(b.hasAttribute('data-swap')){
        rotated.add(ranked[0].id);
        if(rows.every(r=>rotated.has(r.id))){rotated.clear();rotated.add(ranked[0].id)}
        await draw();box.querySelector('[data-swap]')?.focus({preventScroll:true});return;
      }
      if(b.hasAttribute('data-restore')||b.hasAttribute('data-solved')||b.hasAttribute('data-skip')){
        const restoring=b.hasAttribute('data-restore'),item=ranked[Number(b.dataset.solved??b.dataset.skip)];
        const entry=restoring?excluded[Number(b.dataset.restore)]:{id:item.id,keys:item.keys,subject:source.subject,title:paperDisplayTitle(item.d)};
        const mode=restoring?'available':b.hasAttribute('data-solved')?'solved':'skip';
        busy=true;box.inert=true;
        try{
          let next;
          await change(v=>{setNextPreference(v,entry,mode);next=v.nextPaperPreferences});
          prefs=next;rankings.clear();rotated.clear();if(restoring)managing=true;
          await draw();
        }finally{busy=false;box.inert=false}
        return;
      }
      const item=ranked[Number(b.dataset.open??b.dataset.pdf)];
      if(!item)return;
      if(b.hasAttribute('data-open'))return open(item.d.bankOnly?await registerBankPaper(index.paperFor(item.d)):item.d.id);
      const blob=await get('files',item.d.hash);if(!blob)throw Error('원본 PDF를 찾을 수 없습니다.');
      download(blob,item.d.filename||item.d.title+'.pdf');
    });
    if(ranked.length&&lastShown!==ranked[0].id){
      lastShown=ranked[0].id;
      await putMeta(historyKey+lastShown,{id:lastShown,at:new Date().toISOString()});
    }
  }
  await draw();
}
