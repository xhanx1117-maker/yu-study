import {bookmark,reviewStorage,resumeReview,finishReview} from './review-place.js';
import {homeSources} from './home-recent.js';
import {state} from './db.js';
import {guard,esc} from './ui.js';
import {icon} from './interface.js';

// Leave Home quiet unless there is genuinely a saved page to return to.
// Re-resolve the IDs after a grade change instead of reusing a stale archive.
export function mountResume(host,s,docs){
  const dialog=document.querySelector('#modal');
  const controller=new AbortController(),{signal}=controller;
  let shown,version=0;
  function render(saved,result){
    shown=JSON.stringify(saved);
    host.replaceChildren();
    host.hidden=!result;
    if(!result)return;
    const {sheet,label,index,count}=result;
    const range=saved.mode==='both'?'오답·△':saved.mark==='wrong'?'오답':'△';
    host.innerHTML='<button data-resume-review>'+icon('bookmark',16)+'<b>이어서 복습</b>'+
      '<span>'+esc(sheet.title)+'</span><strong>'+esc(label)+'</strong><small>'+range+'　'+index+' / '+count+'</small>'+
      icon('chevron',15)+'</button><button data-finish-review>복습 마침</button>';
    host.querySelector('[data-finish-review]').onclick=()=>{
      if(shown!==JSON.stringify(bookmark()))return void reload();
      finishReview(saved);render(null,null);
    };
    const opener=host.querySelector('[data-resume-review]');
    opener.onclick=guard(async()=>{
      if(opener.disabled||dialog.open)return;
      opener.disabled=true;
      const stillHere=()=>opener.isConnected&&!signal.aborted&&!dialog.open;
      try{
        const archive=await state(),now=bookmark();
        const current=resumeReview(archive,homeSources(archive).docs,now);
        if(!stillHere())return;
        if(!current||shown!==JSON.stringify(now)){render(now,current);return}
        const {sheet,attempt,scope}=current;
        if(scope==='filter'){
          const {openMockReading}=await import('./mock-reading.js');
          if(stillHere())openMockReading(archive,sheet,{attempt,opener,resume:true});
        }else{
          const {reviewSheet}=await import('./practice-review-ui.js');
          if(stillHere())await reviewSheet(archive,sheet,attempt);
        }
      }finally{opener.disabled=false}
    });
  }
  async function reload(){
    const saved=bookmark(),seq=++version;
    if(shown===JSON.stringify(saved))return;
    if(!saved){render(saved,null);return}
    const archive=await state();
    if(seq===version&&!signal.aborted)render(saved,resumeReview(archive,homeSources(archive).docs,saved));
  }
  const initial=bookmark();
  render(initial,resumeReview(s,docs,initial));
  dialog.addEventListener('close',guard(reload),{signal});
  window.addEventListener('storage',guard(e=>{if(!e.key||e.key===reviewStorage)return reload()}),{signal});
  return ()=>controller.abort();
}
