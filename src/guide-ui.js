import {change,get,digestBytes} from './db.js';
import {guideSubject} from './b5-types.js';
import {esc,pick,bookThemeAttr} from './ui.js';
import {icon} from './interface.js';
import {guideBooks,guideSubjects,revisedGuideHash,numberedLawHash,editionSubjects,combinedHash,guidePage,topicName,pageLabel,reviewTopics} from './guide-catalog.js';
import {paperLayer,displayPaper} from './paper-layer.js';
import {guideFocus} from './guide-focus.js';
import {paperBoard} from './ipad-host.js';

export async function connectBooks(files,required,signal){
  const inputs=[],links={},pdfs=new Map();
  for(const file of files){
    if(/\.zip$/i.test(file.name)){
      const {openZip,ignoredPath}=await import('./archive-zip.js');
      for(const entry of await openZip(file)){
        if(/\.pdf$/i.test(entry.path)&&!ignoredPath(entry.path))inputs.push(entry);
      }
    }else inputs.push({size:file.size,blob:()=>file});
  }
  if(!inputs.length||inputs.length>4||inputs.some(f=>f.size>16*1024*1024))
    throw Error('이 판본의 PDF 네 권까지 또는 연결용 ZIP 한 개를 선택해 주세요.');
  for(const input of inputs){
    signal?.throwIfAborted();
    const bytes=await (await input.blob('application/pdf')).arrayBuffer();
    const hash=await digestBytes(bytes),subjects=editionSubjects(hash);
    if(!subjects.length)throw Error('쪽수가 맞는 판본인지 확인할 수 없어요. 연결용 ZIP이나 원본 PDF를 선택해 주세요.');
    for(const subject of subjects){
      if(links[subject]&&links[subject]!==hash)throw Error(subject+' 교재가 두 권이에요. 한 판본만 선택해 주세요.');
      links[subject]=hash;
    }
    pdfs.set(hash,new Blob([bytes],{type:'application/pdf'}));
  }
  if(required&&!links[required])throw Error(required+' 교재가 들어 있는 파일을 선택해 주세요.');
  signal?.throwIfAborted();
  await change(s=>{s.studyGuides={...s.studyGuides,...links}},[...pdfs]);
  return links;
}

function connectButton(host,s,required,onDone,signal){
  const button=host.querySelector('[data-link-books]'),line=host.querySelector('[data-link-status]');
  button.onclick=async()=>{
    try{
      const files=await pick('.zip,.pdf',true);
      if(!files.length||signal?.aborted)return;
      button.disabled=true;line.textContent='판본을 확인하고 있어요…';
      const links=await connectBooks(files,required,signal);
      s.studyGuides={...s.studyGuides,...links};
      if(!signal?.aborted)await onDone(links);
    }catch(error){
      if(!signal?.aborted)line.textContent=error.name==='QuotaExceededError'?'저장 공간이 부족해요. 기기 용량을 확인해 주세요.':error.message;
    }finally{button.disabled=false}
  };
}
const volumeTitle=t=>t.subject+' · '+topicName({...t,crossSubject:false});
const label=t=>guideBooks[t.subject].title+' '+pageLabel(t);
export function mountGuides(host,s){
  const opened=host.querySelector('details')?.open;
  const count=guideSubjects.filter(subject=>s.studyGuides?.[subject]).length;
  host.innerHTML='<details class="box guide-setting" data-settings-panel="guides"><summary>필기노트 연결'+
    '<span class="guide-count">'+count+' / 4</span></summary><p>해설에서 필요한 쪽을 바로 열 수 있어요. PDF는 이 기기와 백업에만 저장돼요.</p>'+
    guideSubjects.map(subject=>'<div class="guide-volume"><span>'+subject+' '+guideBooks[subject].title+
      (s.studyGuides?.[subject]===numberedLawHash?' · A4 쪽번호판':
        s.studyGuides?.[subject]===revisedGuideHash[subject]?' · A4 개정판':'')+'</span>'+
      (s.studyGuides?.[subject]?'<button type="button" data-browse="'+subject+'">열기 '+icon('chevron',13)+'</button>':'<small>미연결</small>')+'</div>').join('')+
    '<button type="button" data-link-books>'+icon('book',16)+' PDF 또는 ZIP 연결</button><p data-link-status role="status"></p></details>';
  const details=host.querySelector('details');details.open=!!opened;
  for(const b of host.querySelectorAll('[data-browse]'))b.onclick=()=>openGuide(s,{subject:b.dataset.browse,start:1,end:1},b);
  connectButton(host,s,null,()=>{
    mountGuides(host,s);
    host.querySelector('[data-link-status]').textContent='연결했어요. 해설에서 쪽 번호를 눌러 보세요.';
    host.querySelector('[data-link-books]').focus({preventScroll:true});
  });
}
// The three reviewed law editions share the same line on p.11. Keep
// the original document intact. Never apply an erratum by file name.
function correctLawLine(canvas,page){
  if(page!==11)return;
  let sheet=canvas.parentElement;
  if(!sheet.classList.contains('paper-sheet')){
    sheet=document.createElement('div');sheet.className='paper-sheet';
    canvas.replaceWith(sheet);sheet.append(canvas);
  }
  const label='구 사법시험령의 과락제는 집행명령의 범위 안에 있다. 대법원 2007. 1. 11. 선고 2004두10432';
  const correction=document.createElement('div');
  correction.className='guide-correction';
  correction.setAttribute('role','note');correction.setAttribute('aria-label',label);
  correction.title=label;
  correction.innerHTML='<svg aria-hidden="true" viewBox="0 0 360 18" preserveAspectRatio="none">'+
    '<text x="2" y="13.6" font-size="12.5" fill="#161616"><tspan fill="#8e4a14" font-weight="700">정정</tspan>　구 사법시험령의 과락제는 집행명령으로 허용</text></svg>';
  sheet.prepend(correction);
}
export async function openGuide(s,t,opener,nearby=[],selection){
  const book=guideBooks[t.subject],name=t.subject+' '+book.title;
  const layer=paperLayer(t.number?volumeTitle(t):name,opener);
  if(opener?.matches?.('.rc-guide'))layer.panel.classList.add('rc-guide-viewer');
  const {main,signal}=layer;
  async function load(){
    main.textContent='필기노트를 확인하고 있어요…';
    let file,key;
    try{
      const ids=[s.studyGuides?.[t.subject],t.subject==='행정법'&&numberedLawHash,
        revisedGuideHash[t.subject],book.hash,...(guideSubject(t.subject)?[combinedHash]:[])];
      for(const hash of new Set(ids)){
        if(!hash||!editionSubjects(hash).includes(t.subject))continue;
        signal.throwIfAborted();
        const found=await get('files',hash);
        if(found){file=found;key=hash;break}
      }
    }catch(error){if(!signal.aborted)main.textContent=error.message;return}
    if(signal.aborted)return;
    if(file){
      const offset=key===combinedHash&&t.subject==='영어'?24:0;
      // Stay inside this edition. In a mixed review the same printed
      // number can refer to four unrelated books.
      const stops=nearby.filter(p=>p.subject===t.subject).map(p=>({page:p.start,
        title:volumeTitle(p.start===t.start?t:p)}));
      // The link still works if a line was absent from this edition or its
      // optional offline index could not be read.
      const focus=await guideFocus(key,t,nearby,selection).catch(()=>undefined);
      if(signal.aborted)return;
      const onRecall=!guideSubject(t.subject)&&!document.querySelector('.recall-layer[open]')?
        async (page,button)=>{
          const {openRecall}=await import('./recall-ui.js');
          if(!signal.aborted)await openRecall(button,{subject:t.subject,page,topic:t.start===page?t.id:null});
        }:null;
      const onPage=t.subject==='행정법'&&[book.hash,numberedLawHash,revisedGuideHash.행정법].includes(key)?
        correctLawLine:undefined;
      const onPractice=paperBoard&&onRecall&&!document.querySelector('.guide-practice[open]')?
        async(page,button)=>{
          if(button.disabled)return;
          const {openGuidePractice}=await import('./guide-practice.js');
          if(!signal.aborted&&button.isConnected&&!button.disabled&&layer.controls.querySelector('output')?.textContent===page+' / '+book.size)
            return openGuidePractice(t.subject,page,t.id,button);
        }:null;
      return displayPaper(layer,file,{start:t.start,offset,total:book.size,guide:true,stops,focus,onRecall,onPage,onPractice});
    }
    layer.panel.classList.add('paper-connect');
    main.innerHTML='<div><strong>'+name+' · '+pageLabel(t)+'</strong><p>종이 교재에서는 이 쪽을 펼쳐 보세요. 원본 PDF를 한 번 연결하면 여기서 바로 읽을 수 있어요.</p>'+
      '<button type="button" data-link-books>'+icon('book',16)+' PDF 또는 ZIP 연결</button><p data-link-status role="status"></p></div>';
    connectButton(main,s,t.subject,()=>{
      layer.panel.classList.remove('paper-connect');
      return load();
    },signal);
  }
  await load();
}

// Only show page links when the edition, subject and topic ID all match.
export function guideLinks(topics,{includeTitle=true}={}){
  const rows=reviewInOrder(topics);
  if(!rows.length)return '';
  const link=(t,i)=>'<button type="button" class="guide-jump" data-guide="'+esc(t.id)+'" aria-label="'+
    esc((i?'보조 · ':'')+t.subject+' '+topicName(t)+' '+label(t))+'">'+
    (includeTitle||i?'<span'+bookThemeAttr(t.subject)+'>'+esc(topicName(t))+'</span>':'')+
    '<span>'+icon('book',14)+(t.guide?'풀이법 ':'')+pageLabel(t)+'</span></button>';
  return '<div class="guide-links">'+link(rows[0],0)+(rows.length>1?'<details><summary>관련 '+(rows.length-1)+'</summary>'+
    rows.slice(1).map((t,i)=>link(t,i+1)).join('')+'</details>':'')+'</div>';
}
function reviewInOrder(topics){
  return [...new Map((topics||[]).map(guidePage).filter(Boolean).map(t=>[t.id,t])).values()];
}
export function bindGuides(host,s,topics){
  const pages=new Map(reviewInOrder(topics).map(t=>[t.id,t]));
  const chosen=new Map();
  let jump;
  for(const b of host.querySelectorAll('[data-guide]')){
    const t=pages.get(b.dataset.guide);
    if(t)b.onclick=e=>{e.preventDefault();e.stopPropagation();openGuide(s,t,b,[],chosen.get(t.id))};
  }
  // This closure belongs to one reading. Switching questions, clearing the
  // passage or selecting another step must never carry a highlight forward.
  return (step,lines=[])=>{
    jump?.remove();chosen.clear();
    if(!step?.dataset.step)return;
    for(const line of lines){
      const t=pages.get(line[0]);
      if(t?.guide&&t.start===line[1])chosen.set(t.id,line);
    }
    if(!chosen.size)return;
    const [id,line]=chosen.entries().next().value,t=pages.get(id);
    jump=document.createElement('button');
    jump.type='button';jump.dataset.stepGuide=id;
    jump.innerHTML=icon('book',15)+'풀이법 '+pageLabel(t)+icon('chevron',13);
    jump.setAttribute('aria-label',step.dataset.step+'단계 근거 · '+topicName(t)+' · 풀이법 '+pageLabel(t)+' 열기');
    jump.onclick=e=>{e.stopPropagation();void openGuide(s,t,jump,[],line)};
    step.after(jump);
  };
}
const roleText={wrong:'내 답',flag:'△ 내 답',answer:'정답',main:'문항',related:'관련'};
function renderPlan(main,s,{primary,extra,missing,unknown}){
  const entries=[];
  const sections=rows=>guideSubjects.map(subject=>{
    const part=rows.filter(r=>r.page.subject===subject);
    if(!part.length)return '';
    return '<section><h3>'+subject+' '+guideBooks[subject].title+'</h3>'+part.map(e=>{
      const id=entries.push(e)-1;
      const lines=e.topics.map(t=>esc(topicName({...t,crossSubject:false,principleOnly:false}))).join(' · ');
      const selected=e.refs.filter(r=>r.role!=='related');
      const refs=selected.length?selected:e.refs;
      const questions=new Map();
      for(const r of refs){
        if(!questions.has(r.serial))questions.set(r.serial,{label:r.label,marks:[]});
        questions.get(r.serial).marks.push('<em data-ref="'+r.role+'">'+roleText[r.role]+
          (r.choice?' '+('①②③④⑤'[r.choice-1]||r.choice):'')+(r.principleOnly?' 원칙':'')+'</em>');
      }
      const sub=[...questions.values()].map(({label,marks})=>
        esc(label.replace(subject+' ',''))+' '+marks.join(' · ')).join('　');
      return '<button class="range-line" data-focus-page="'+id+'" data-page="'+e.page.start+'">'+
        '<b>'+pageLabel(e.page)+'</b><span>'+lines+'<small>'+sub+'</small></span>'+icon('chevron',14)+'</button>';
    }).join('')+'</section>';
  }).join('');
  main.innerHTML=sections(primary)+(extra.length?'<details class="range-rest"><summary>다른 관련 쪽 <span>'+extra.length+
    '</span></summary>'+sections(extra)+'</details>':'')+
    (unknown?'<p class="sub">내가 고른 선지의 쪽수를 확인하지 못한 '+unknown+'문항은 해설에서 확인해 주세요.</p>':'')+
    (missing?'<p class="sub">필기노트가 연결되지 않은 문항이 '+missing+'개 있어요.</p>':'');
  for(const b of main.querySelectorAll('[data-focus-page]'))
    b.onclick=()=>{
      const item=entries[+b.dataset.focusPage];
      const siblings=primary.includes(item)?primary:extra;
      return openGuide(s,item.page,b,siblings.map(row=>row.page));
    };
}

export function addReviewList(host,s,lists,{attempt,sheet,rows,prepend=false}={}){
  const pages=reviewTopics(lists);
  if(!pages.length||host.querySelector('[data-review-guides]'))return;
  const button=document.createElement('button');
  button.type='button';button.dataset.reviewGuides='';
  button.innerHTML=icon('book',15)+' 복습 범위';
  button.onclick=async()=>{
    const {panel,main,signal}=paperLayer('복습 범위',button);
    panel.classList.add('paper-list');
    if(attempt&&(sheet||rows)&&pages.some(p=>!p.guide)&&
       (s.officialPapers?.length||s.studyNotes?.some(n=>n.localPaperHash))){
      main.innerHTML='<p class="sub" role="status">선지별 쪽수를 확인하고 있어요…</p>';
      try{
        const {focusPlan,markedRows}=await import('./choice-index.js');
        const selected=rows||await markedRows(s,sheet,attempt,signal);
        const plan=await focusPlan(s,selected,attempt,signal);
        if(signal.aborted)return;
        if(plan.exact){renderPlan(main,s,plan);return}
      }catch{if(signal.aborted)return}
    }
    const missed=lists.filter(rows=>!rows?.some(guidePage)).length;
    main.innerHTML=(missed?'<p class="sub">테마가 연결된 '+(lists.length-missed)+'문항의 복습 범위예요. 나머지 '+missed+'문항은 해설에서 확인해 주세요.</p>':'')+
      guideSubjects.map(subject=>{
      const rows=pages.filter(t=>t.subject===subject);
      if(!rows.length)return '';
      return '<section><h3>'+subject+' '+guideBooks[subject].title+'</h3>'+
        rows.map(t=>guideLinks([t])).join('')+'</section>';
    }).join('');
    bindGuides(main,s,pages);
  };
  if(prepend)host.prepend(button);else host.append(button);
}
