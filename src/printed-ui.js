import {guard,esc} from './ui.js';
import {icon} from './interface.js';
import {printedStorage,printMarks,stampPrints,recentPrint,setPrinted} from './printed-state.js';

// Bind to a *single prepared PDF*. Its paper IDs may be assigned only on
// export. Do not start storage work before the user-activated native share.
export function printMarker(host,{parts,edition='',signal,output,keep,compact=false,onChange}){
  const group=document.createElement('div');
  group.className='paper-receipt'+(compact?' compact':'');
  group.innerHTML='<small></small><button type="button" data-mark-printed></button>';
  host.append(group);
  const note=group.firstElementChild,button=group.lastElementChild;
  let ids=[],entry,pending;
  function sync(){
    const list=printMarks();
    ids=ids.filter(id=>list.some(record=>record.id===id));
    const selected=ids.length>0;
    const history=recentPrint(list.filter(v=>!ids.includes(v.id)),parts(entry).map(x=>x.key));
    note.textContent=[edition,history].filter(Boolean).join('　·　');
    note.hidden=!note.textContent;
    button.setAttribute('aria-pressed',String(selected));
    button.title=selected?'이번 출력 표시 취소':'실제로 인쇄한 뒤 눌러 주세요';
    const text=selected?'출력함':keep&&!parts(entry).some(t=>t.sheet)?'출력 완료 · 보관':'출력 완료 표시';
    button.innerHTML='<i aria-hidden="true">'+(selected?icon('check',13):'')+'</i>'+esc(text);
  }
  sync();
  window.addEventListener('storage',e=>{if(!e.key||e.key===printedStorage)sync()},{signal});
  async function record(method){
    const request=pending=Promise.resolve(output?.(method));
    try{
      const result=await request;
      if(pending===request){entry=result;ids=[];sync()}
      return result;
    }finally{if(pending===request)pending=null}
  }
  button.onclick=guard(async()=>{
    if(button.disabled||signal?.aborted)return;
    button.disabled=true;
    try{
      if(ids.length)ids=setPrinted([],ids);
      else{
        if(pending)await pending;
        if(keep&&!parts(entry).some(t=>t.sheet))await keep();
        if(!entry&&output)await record('print-request');
        const targets=parts(entry);
        if(!targets.length||targets.some(item=>!item.key))throw Error('출력한 시험지 정보를 확인할 수 없어요.');
        const tagged=targets.some(t=>t.sheet)?stampPrints(await (await import('./db.js')).state(),targets):targets;
        ids=setPrinted(tagged.map(t=>({...t,output:entry?.id})));
      }
      sync();
      onChange?.();
    }finally{button.disabled=false}
  });
  return record;
}

export function priorPrint(button,key,edition='',signal){
  const label=document.createElement('small');
  label.className='print-history';
  function refresh(){
    const text=[edition,recentPrint(printMarks(),[key])].filter(Boolean).join(' · ');
    if(!text){label.remove();return}
    label.textContent=text;
    if(!button.contains(label))button.append(label);
  }
  refresh();
  if(signal)window.addEventListener('yu-print-mark',refresh,{signal});
}
