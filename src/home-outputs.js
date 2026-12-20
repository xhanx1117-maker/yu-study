import {state} from './db.js';
import {esc,guard,notice} from './ui.js';
import {icon} from './interface.js';
import {printMarks,outputPrintLabel} from './printed-state.js';
import {studyDay} from './study-events.js';
import {paperDisplayTitle} from './library-labels.js';
import {homeSources} from './home-recent.js';
import {outputTarget} from './output-log.js';

function titleFor(entry,target,s,docs){
  if(typeof entry.title==='string'&&entry.title.trim())return entry.title;
  const subject=[...(entry.subjects||[]),entry.type].filter(Boolean).join(' · ');
  if(target?.kind==='sheet')return s.worksheets.find(w=>w.id===target.id)?.title||subject;
  if(target?.kind==='original'){
    const d=docs.find(d=>d.id===target.doc);
    if(d)return paperDisplayTitle(d)||d.title||subject;
  }
  return subject;
}

// Keep titles for display only. Even two papers with the same title and date
// must resolve independently. Re-read before navigation in case of another tab.
export function mountOutputs(host,s,docs,entries,{open,refresh,active}){
  if(!host)return;
  const printed=printMarks();
  const rows=entries.map(entry=>({entry,target:outputTarget(s,entry,docs)}));
  host.innerHTML=rows.map(({entry:e,target},i)=>{
    const title=titleFor(e,target,s,docs);
    const request=e.method==='print-request',day=studyDay(e.at),confirmed=outputPrintLabel(e,printed);
    const what=confirmed||(e.method==='pdf-share'?'PDF 공유':e.method==='pdf-export'?'PDF 저장':request?'인쇄 요청':'PDF 생성');
    const multi=target?.kind==='batch'||target?.kind==='sources';
    const label=target?.kind==='batch'?(confirmed?'':target.ids.length+'권'):target?.kind==='sources'?'원문 보기':!target?'연결 정보 없음':'';
    const content=icon(confirmed||request?'print':'file',17)+'<span><strong>'+esc(title)+'</strong><small>'+
      what+' · '+esc(day)+(label?' · '+label:'')+'</small></span>';
    if(!target)return '<li><div class="output-unlinked">'+content+'</div></li>';
    return '<li><button type="button" data-output-open="'+i+'"'+(multi?' aria-expanded="false"':'')+'>'+
      content+icon('chevron',15)+'</button></li>';
  }).join('');
  let busy=false;
  function closeChoices(){
    const previous=host.querySelector('[aria-expanded=true]');
    if(previous){
      previous.setAttribute('aria-expanded','false');
      previous.nextElementSibling?.remove();
    }
  }
  function choices(button,target,archive,visible){
    const box=document.createElement('div');
    box.className='output-choices';
    if(target.kind==='batch'){
      const sheets=new Map(archive.worksheets.map(w=>[w.id,w]));
      box.innerHTML=target.ids.map((id,i)=>{
        const w=sheets.get(id);
        return '<button type="button" data-output-sheet="'+i+'"><span>'+esc(w.title)+'</span><small>'+w.refs.length+'문항</small>'+icon('chevron',14)+'</button>';
      }).join('');
    }else{
      const grouped=new Map(),byId=new Map(visible.map(d=>[d.id,d]));
      target.refs.forEach(({doc,number},i)=>{
        if(!grouped.has(doc))grouped.set(doc,[]);
        grouped.get(doc).push('<button type="button" data-output-ref="'+i+'">'+number+'번</button>');
      });
      box.innerHTML='<p>인쇄에 사용한 원문 번호를 선택하세요.</p>'+
        [...grouped].map(([doc,buttons])=>'<div><strong>'+esc(paperDisplayTitle(byId.get(doc)))+'</strong>'+
          '<div class="row">'+buttons.join('')+'</div></div>').join('');
    }
    closeChoices();button.after(box);button.setAttribute('aria-expanded','true');
  }
  host.onclick=guard(async e=>{
    const button=e.target.closest('button');
    if(!button||busy||!active())return;
    if(button.getAttribute('aria-expanded')==='true'){closeChoices();return}
    const link=button.closest('li').querySelector('[data-output-open]');
    const {entry,target}=rows[+link.dataset.outputOpen];
    busy=true;
    const live=()=>active()&&button.isConnected;
    try{
      const current=await state();
      if(!live())return;
      const visible=homeSources(current).docs,latest=current.outputLog?.find(v=>v.id===entry.id);
      const next=latest&&outputTarget(current,latest,visible);
      if(!next||JSON.stringify(next)!==JSON.stringify(target)){
        notice('연결된 자료가 변경됐어요. 목록을 다시 확인해 주세요.');
        return refresh();
      }
      if(next.kind==='original')return open(next.doc,next.doc,next.number,undefined,next.attempt);
      if(button.hasAttribute('data-output-ref')){
        const ref=next.refs[+button.dataset.outputRef];
        return open(ref.doc,ref.doc,ref.number);
      }
      if(next.kind==='sheet'||button.hasAttribute('data-output-sheet')){
        const id=next.kind==='sheet'?next.id:next.ids[+button.dataset.outputSheet];
        const {openSheet}=await import('./worksheet-ui.js');
        if(live())await openSheet(id,refresh,undefined,live);
        return;
      }
      choices(button,next,current,visible);
    }finally{busy=false}
  });
}
