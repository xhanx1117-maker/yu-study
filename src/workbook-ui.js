import {guard,esc,notice,modal} from './ui.js';
import {icon} from './interface.js';
import {paperBoard} from './ipad-host.js';
import {sheetCode} from './paper-code.js';
import {recentAnswerScope,recentAnswerCount} from './recent-response.js';
import {analysisArchive} from './analysis-policy.js';
import {worksheetOmissions} from './grade-drafts.js';

const mismatched=()=>Error('시험지의 원본이 바뀌었어요. 목록에서 다시 열어 주세요.');
export const boardEnabled=sheet=>paperBoard&&sheet?.refs.length>0&&sheet.refs.length<=300;
export function paperResult(sheet,a){
  const missed=worksheetOmissions(sheet,a).length;
  return {missed,wrong:a.wrong.length-missed,flags:a.uncertain?.length||0};
}
export function statusLine(sheet,a){
  const {missed,wrong,flags}=paperResult(sheet,a);
  return ['오답 '+wrong,missed?'미응답 '+missed:'',flags?'△ '+flags:''].filter(Boolean).join(' · ');
}

// Both short drills and themed practice finish on the exact submitted attempt.
export function addResultReview(host,sheet,attempt,signal){
  if(!attempt.confirmed)return;
  if(attempt.wrong.length||attempt.uncertain?.length){
    const button=document.createElement('button');
    button.dataset.summaryMissed='';
    button.textContent='오답·△ 모아보기';
    host.querySelector('.tp-finish .tp-actions').prepend(button);
  }
  let loading=false;
  const open=guard(async({currentTarget:button})=>{
    const active=()=>!signal?.aborted&&button.isConnected&&!button.closest('[hidden]')&&!document.querySelector('dialog[open]');
    if(loading||!active())return;
    loading=true;
    try{
      const start=Number(button.dataset.paceRead||0);
      const [reader,{state},{currentSheet}]=await Promise.all([
        start?import('./mock-reading.js'):import('./practice-review-ui.js'),import('./db.js'),import('./workbook-pdf.js')
      ]);
      if(!active())return;
      const current=await state();
      if(!active())return;
      const paper=currentSheet(current,sheet),saved=paper.attempts.find(a=>a.id===attempt.id);
      if(!saved?.confirmed||saved.revision!==attempt.revision)return notice('채점 기록이 바뀌었어요. 결과를 다시 열어 주세요.');
      if(start)return reader.openMockReading(current,paper,{opener:button,attempt:saved,start});
      return reader.reviewSheet(current,paper,saved);
    }finally{loading=false}
  });
  for(const button of host.querySelectorAll('[data-summary-missed],[data-pace-read]'))button.onclick=open;
}

// Reuse a small status label while a PDF is being prepared. The owning
// view can disappear when a user switches sections during a long export.
export async function withStatus(button,work){
  if(!button?.isConnected||button.disabled)return;
  const controller=new AbortController(),signal=controller.signal;
  const monitor=new MutationObserver(()=>{if(!button.isConnected)controller.abort()});
  monitor.observe(document.body,{childList:true,subtree:true});
  const old=button.innerHTML;
  button.disabled=true;button.setAttribute('aria-busy','true');
  const status={set textContent(text){
    const progress=text.match(/(\d+) \/ (\d+)$/u);
    if(!signal.aborted)button.textContent=progress?'준비 '+progress[1]+' / '+progress[2]:'준비 중…';
  }};
  status.textContent='';
  try{await work({signal,status,valid:()=>button.isConnected&&!signal.aborted})}
  catch(e){if(!signal.aborted)throw e}
  finally{
    monitor.disconnect();
    button.disabled=false;button.removeAttribute('aria-busy');button.innerHTML=old;
  }
}

export async function launchSheet(button,options){
  return withStatus(button,async life=>{
    const {openWorkbook}=await import('./workbook-board.js');
    if(life.valid())await openWorkbook({...life,...options});
  });
}
async function savedActions(button,sheet,attempt,refresh,mode){
  const {openSheet}=await import('./worksheet-ui.js');
  if(!button.isConnected)return;
  if(mode==='more')return openSheet(sheet.id,refresh,attempt.id);
  return launchSheet(button,{id:sheet.id,attemptId:mode==='new'?'new':attempt.id,
    subject:attempt.gradedSubject,undo:mode==='undo',leave:async result=>{
      await refresh?.();
      if(result.action==='paper')await openSheet(sheet.id,refresh,result.attempt?.id);
    }});
}
export function recentPapers(s,subject,origin){
  if(!paperBoard)return [];
  const docs=new Map(s.documents.map(d=>[d.id,d]));
  const rows=[];
  for(const sheet of s.worksheets||[]){
    if(!boardEnabled(sheet)||(origin&&origin!==(sheet.practiceOrigin||(sheet.topicPractice?'theme':''))))continue;
    if(subject&&!sheet.refs.some(r=>docs.get(r.doc)?.subject===subject))continue;
    for(const attempt of sheet.attempts){
      if(!attempt.board&&sheet.topicPicks?.attempt!==attempt.id)continue;
      if(subject&&attempt.gradedSubject&&attempt.gradedSubject!==subject)continue;
      rows.push({sheet,attempt});
    }
  }
  return rows.sort((a,b)=>b.attempt.updated.localeCompare(a.attempt.updated));
}
const recentClock=new Intl.DateTimeFormat('sv-SE',{
  timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
});
function recentCaption({sheet,attempt:a}){
  // Match the board's subject-specific rounds, including earlier paper attempts.
  const rounds=sheet.attempts.filter(v=>v.gradedSubject===a.gradedSubject);
  const round=rounds.length>1?'풀이 '+(rounds.indexOf(a)+1)+'회차':'';
  const title=[sheet.title,a.gradedSubject,round].filter(Boolean).join(' · ');
  const {missed}=paperResult(sheet,a),n=a.gradedSubject?sheet.refs.length/2:sheet.refs.length;
  // Live choices and their timestamps are stored separately from the attempt.
  const start=!a.confirmed&&a.board&&/T\d\d:\d\d.*(Z|[+-]\d\d:\d\d)$/.test(a.created)?Date.parse(a.created):NaN;
  const stamp=Number.isFinite(start)?recentClock.format(start)+' 시작':'';
  const status=a.confirmed?(n-a.wrong.length)+' / '+n+' 정답'+(missed?' · 미응답 '+missed:''):n+'문항 · 풀이 중';
  const note=stamp?status+' · '+stamp:status;
  return {sheet,title,note,missed,status,stamp,scope:recentAnswerScope({sheet,attempt:a})};
}
function recentLabels(picks,s){
  const labels=picks.map(recentCaption);
  let docs;
  return labels.map(row=>{
    const same=labels.filter(v=>v.title===row.title&&v.note===row.note);
    if(same.length===1)return row;
    docs??=new Map(s.documents.map(d=>[d.id,d]));
    const code=sheetCode(row.sheet,docs);
    // Reprints can share a lookup code. Keep local letters in sheet order
    // even when an edit changes the recency order of the visible rows.
    const tied=same.filter(v=>sheetCode(v.sheet,docs)===code);
    if(tied.length===1)return {...row,title:row.title+' · '+code};
    const copies=s.worksheets.filter(w=>tied.some(v=>v.sheet===w));
    return {...row,title:row.title+' · 시험지 '+'ABC'[copies.indexOf(row.sheet)]};
  });
}
async function showRecentCount(host,row,{scope,title,stamp}){
  // The recommendation host is inserted immediately after renderRecent.
  // A new render replaces its row elements, even for the same attempt.
  const current=()=>row.isConnected&&row.parentElement===host&&!row.closest('[hidden]');
  try{
    const {pencilPage}=await import('./ink-store.js');
    if(!current())return;
    const record=await pencilPage(scope.id,scope.hash,0,0);
    const count=recentAnswerCount(scope,record);
    if(count===undefined||!current())return;
    const status=count+'/'+record.count+' 응답 · 풀이 중';
    row.querySelector('small').firstChild.data=status;
    row.querySelector('[data-paper-do="resume"]').setAttribute('aria-label',
      '이어 풀기, '+title+', '+status+(stamp?' · '+stamp:''));
  }catch{
    // A failed read leaves the original caption and action available.
  }
}
export function renderRecent(host,s,{subject,origin,refresh,history=false,includeFocus=false}={}){
  if(!host)return;
  const rows=recentPapers(s,subject,origin);
  // Keep a saved study session reachable without replacing the current
  // recommendation. Never make it an auto-resume match for a new review.
  if(includeFocus&&origin==='next'&&subject&&!history&&!rows.some(r=>!r.attempt.confirmed)){
    const focus=recentPapers(s,subject,'diagnosis').find(({sheet,attempt})=>
      !attempt.confirmed&&attempt.board&&sheet.title===subject+' · 오늘 집중훈련'&&
      sheet.attempts.at(-1)?.id===attempt.id);
    if(focus)rows.push(focus);
  }
  host.hidden=!rows.length;
  if(!rows.length){host.replaceChildren();return}
  const picks=history?rows.slice(0,3):[rows[0]];
  const pending=rows.find(r=>!r.attempt.confirmed);
  if(!history&&pending&&pending!==picks[0])picks.unshift(pending);
  const labels=recentLabels(picks,s);
  host.innerHTML=picks.map(({attempt:a},i)=>{
    const {title,note,missed,status,stamp,scope}=labels[i],done=a.confirmed;
    const caption=scope&&stamp?esc(status)+'<span class="recent-start"> '+esc(stamp)+'</span>':esc(note);
    const button=(mode,action,arrow='')=>'<button data-paper-do="'+mode+'" aria-label="'+
      esc([action,title,note].join(', '))+'">'+action+arrow+'</button>';
    return '<div class="drill-resume paper-recent" data-paper-at="'+i+'">'+
      '<div><b>'+esc(title)+'</b><small>'+caption+'</small></div>'+
      (done?button(missed?'undo':'new',missed?'채점 취소하고 이어 풀기':'다시 풀기'):'')+
      button(done?'more':'resume',done?'결과 보기':'이어 풀기',icon('chevron',13))+'</div>';
  }).join('');
  labels.forEach((label,i)=>{
    const scope=label.scope,row=host.children?.[i];
    if(!scope||!row)return;
    if(picks.some((p,j)=>j!==i&&p.attempt.id===scope.id&&p.sheet.inkPaper?.hash===scope.hash))return;
    void showRecentCount(host,row,label);
  });
  host.onclick=guard(async e=>{
    const b=e.target.closest('[data-paper-do]');
    if(!b)return;
    e.stopPropagation();
    const {sheet,attempt}=picks[+b.closest('[data-paper-at]').dataset.paperAt];
    return savedActions(b,sheet,attempt,refresh,b.dataset.paperDo);
  });
}
function setBack(host,title,leave){
  host.innerHTML='<div class="tp-run-bar"><button data-return>'+icon('back',17)+'돌아가기</button><h2>'+esc(title)+'</h2></div>';
  host.querySelector('[data-return]').onclick=guard(()=>leave());
}
async function preview(host,{sheet,attempt,picked},signal,open,back){
  setBack(host,sheet.title,back);
  const bar=host.querySelector('.tp-run-bar');
  bar.insertAdjacentHTML('beforeend','<span>'+picked+' / '+sheet.refs.length+' 응답</span><button class="primary" data-paper-resume>이어 풀기</button>');
  bar.querySelector('[data-paper-resume]').onclick=guard(e=>open(e.currentTarget));
  const holder=document.createElement('div');holder.className='paper-preview';
  holder.innerHTML='<div class="paper-proof"></div><div class="tp-pages" hidden><button data-prev>이전 쪽</button><span></span><button data-next>다음 쪽</button></div>';
  host.append(holder);
  const [{get},{openPdf},{renderArea}]=await Promise.all([import('./db.js'),import('./pdf.js'),import('./workbook-source.js')]);
  const active=()=>holder.isConnected&&!signal.aborted;
  const file=await get('files',sheet.inkPaper?.hash||sheet.hash);
  if(!file||!active())return;
  const proof=holder.firstElementChild,before=holder.querySelector('[data-prev]'),next=holder.querySelector('[data-next]');
  let page=1,busy=false;
  async function paint(n){
    if(busy||!active())return;
    busy=true;
    let pdf;
    try{
      pdf=await openPdf(file,undefined,signal);
      const p=await pdf.getPage(n);
      const canvas=await renderArea(p,{x:0,y:0,w:1,h:1},1.85,signal,1800000,pdf);
      if(!active()){canvas.width=canvas.height=1;return}
      page=n;
      const old=proof.firstElementChild;
      canvas.setAttribute('aria-label',sheet.title+' '+n+'쪽 원본');
      proof.replaceChildren(canvas);if(old)old.width=old.height=1;
      before.parentElement.hidden=pdf.numPages<=1;before.disabled=n===1;next.disabled=n===pdf.numPages;
      holder.querySelector('.tp-pages span').textContent=n+' / '+pdf.numPages;
    }finally{await pdf?.destroy();busy=false}
  }
  before.onclick=guard(()=>paint(page-1));next.onclick=guard(()=>paint(page+1));
  await paint(1);
}

// A new recommendation and a themed set share the same real-paper path.
// Older per-question drafts keep their original ink coordinate system.
export function paperRun(host,items,draft,{leave,commit,resumePaper},fallback){
  const life=new AbortController(),signal=life.signal;
  const alive=()=>host.isConnected&&!signal.aborted;
  const title=draft.title||draft.subject+' · 테마별 기출';
  let sheet=resumePaper?.sheet,attempt,legacy;
  const teardown=()=>{life.abort();legacy?.teardown()};
  const back=async()=>{teardown();await leave(!sheet&&draft.revision?draft:undefined,!!sheet)};
  function prompt(){
    setBack(host,title,back);
    host.insertAdjacentHTML('beforeend','<div class="tp-message paper-making" role="status">시험지를 준비하고 있어요.</div>');
    return host.querySelector('.paper-making');
  }
  function open(button,mode){
    if(!alive())return;
    return launchSheet(button,{id:sheet.id,attemptId:mode==='new'?'new':attempt?.id,undo:mode==='undo',leave:finished});
  }
  async function finished(result){
    if(!alive())return;
    ({sheet,attempt}=result);
    if(result.action==='library'||result.action==='close'||!attempt)return back();
    if(!attempt.confirmed){
      void preview(host,result,signal,open,back).catch(e=>{if(alive())notice(e.message,'error')});
      return;
    }
    commit(result);
    const actions=host.querySelector('.tp-finish');
    if(!actions)return;
    const more=document.createElement('div');
    more.className='paper-again';
    const missed=paperResult(sheet,attempt).missed;
    more.innerHTML='<button data-paper-view>필기 보기</button><button data-paper-new>다시 풀기</button>'+
      (missed?'<button data-paper-omit>미응답 '+missed+'문항 풀기</button>':'')+
      '<button data-paper-undo>채점 취소</button>';
    more.onclick=guard(e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.hasAttribute('data-paper-omit'))return openSubset(b,sheet,attempt,result.omitted,leave);
      return open(b,b.hasAttribute('data-paper-undo')?'undo':b.hasAttribute('data-paper-new')?'new':'review');
    });
    actions.append(more);
  }
  async function prepare(current){
    const status=prompt();
    try{
      const {createPaper,hasDraftInk,currentSheet}=await import('./workbook-pdf.js');
      if(!resumePaper){
        const keepInk=draft.revision&&await hasDraftInk(draft);
        if(!alive())return;
        if(keepInk){legacy=fallback();return}
        sheet=await createPaper({title,token:draft.token,items:current,origin:draft.origin,status,signal,
          draft:draft.revision?draft:undefined});
      }
      if(!alive())return;
      const {openWorkbook}=await import('./workbook-board.js');
      // Check the recommendation against each live snapshot, keeping the full sheet for manual use.
      const checkResume=resumePaper&&(archive=>{
        const current=currentSheet(analysisArchive(archive),resumePaper.sheet);
        const saved=current.attempts.find(a=>a.id===resumePaper.attempt.id);
        if(current.practiceOrigin!=='next'||current.practiceRunId!==resumePaper.sheet.practiceRunId||
           !saved?.id||saved.id==='new'||saved.revision!==resumePaper.attempt.revision||saved.confirmed!==false||!saved.board||
           saved.gradedSubject||saved.wrong.length||saved.uncertain?.length)
          throw Error('이어서 풀 회차가 바뀌었어요. 목록에서 다시 열어 주세요.');
      });
      if(alive())await openWorkbook({id:sheet.id,attemptId:resumePaper?.attempt.id,checkResume,leave:finished,signal,status,valid:alive});
    }catch(e){
      if(!alive())return;
      status.textContent=e.message||'원본을 확인할 수 없어요.';
      const again=document.createElement('div');again.className='tp-actions';
      again.innerHTML='<button data-retry>다시 시도</button>'+(sheet?'':'<button data-single>문항별로 열기</button>');
      again.querySelector('[data-retry]').onclick=()=>prepare(current);
      if(!sheet)again.querySelector('[data-single]').onclick=()=>{legacy=fallback()};
      host.append(again);
    }
  }
  if(items.length>300){
    setBack(host,title,back);
    const list=document.createElement('div');list.className='bank-list';
    for(let i=0;i<items.length;i+=100){
      const b=document.createElement('button');b.textContent=(i+1)+'–'+Math.min(i+100,items.length)+'번 풀기';
      b.onclick=()=>{draft.token=crypto.randomUUID();void prepare(items.slice(i,i+100))};list.append(b);
    }
    host.append(list);
  }else void prepare(items);
  return {teardown,flushed:()=>legacy?.flushed()||Promise.resolve()};
}

export async function openSubset(button,sheet,attempt,rows,refresh){
  if(!rows?.length)throw mismatched();
  return openQuestionGroup(button,rows,sheet.title.replace(/ · 미응답$/u,'')+' · 미응답',refresh,'omissions',sheet.id);
}
export async function openQuestionGroup(button,refs,title,refresh,origin='notebook',parent){
  if(refs.length>300){
    const section=modal('<h2>'+esc(title)+'</h2><div class="bank-list"></div>');
    for(let i=0;i<refs.length;i+=100){
      const b=document.createElement('button');b.textContent=(i+1)+'–'+Math.min(i+100,refs.length)+'번 풀기';
      b.onclick=guard(()=>openQuestionGroup(b,refs.slice(i,i+100),title+' · '+(i/100+1)+'회',refresh,origin,parent));
      section.lastElementChild.append(b);
    }
    return;
  }
  return withStatus(button,async life=>{
    const [{createPaper},{openWorkbook}]=await Promise.all([import('./workbook-pdf.js'),import('./workbook-board.js')]);
    const sheet=await createPaper({...life,refs,title,origin,parent});
    if(!life.valid())return;
    return openWorkbook({...life,id:sheet.id,leave:async result=>{
      const {openSheet}=await import('./worksheet-ui.js');
      if(result.action==='paper')return openSheet(sheet.id,refresh,result.attempt?.id);
      await refresh?.();
    }});
  });
}
