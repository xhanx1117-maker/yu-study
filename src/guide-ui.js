import {change,get,digestBytes} from './db.js';
import {guideSubject} from './b5-types.js';
import {esc,pick,bookThemeAttr} from './ui.js';
import {icon} from './interface.js';
import {guideBooks,guideSubjects,revisedGuideHash,numberedLawHash,editionSubjects,combinedHash,guidePage,topicName,pageLabel,reviewTopics} from './guide-catalog.js';
import {paperLayer,displayPaper} from './paper-layer.js';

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
export async function openGuide(s,t,opener){
  const book=guideBooks[t.subject],name=t.subject+' '+book.title;
  const layer=paperLayer(t.number?t.subject+' · '+topicName(t):name,opener);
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
      return displayPaper(layer,file,{start:t.start,offset,total:book.size,guide:true});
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
  for(const b of host.querySelectorAll('[data-guide]')){
    const t=pages.get(b.dataset.guide);
    if(t)b.onclick=e=>{e.preventDefault();e.stopPropagation();openGuide(s,t,b)};
  }
}
export function addReviewList(host,s,lists,{prepend=false}={}){
  const pages=reviewTopics(lists);
  if(!pages.length||host.querySelector('[data-review-guides]'))return;
  const button=document.createElement('button');
  button.type='button';button.dataset.reviewGuides='';
  button.innerHTML=icon('book',15)+' 복습 범위';
  button.onclick=()=>{
    const {panel,main}=paperLayer('복습 범위',button);
    panel.classList.add('paper-list');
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
