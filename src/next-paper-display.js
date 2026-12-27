import {paperDrafts} from './grade-drafts.js';
import {validRecord} from './ink-records.js';
import {pencilPage} from './ink-store.js';

// The ranking describes previous grades, not the open reader's answers.
// Consult only page zero of an exact, visible original. No stroke reads.
export async function originalAction(archive,d){
  if(!d?.session||d.bankOnly)return {};
  const doc=archive.documents.find(x=>x.id===d.id&&!x.deleted);
  if(!doc||doc.session!==d.session||doc.hash!==d.hash||doc.count!==d.count||doc.subject!==d.subject)return {};
  const attempts=archive.sessions.filter(a=>a.id===d.session);
  const a=attempts[0];
  if(attempts.length!==1||a.doc!==d.id||a.kind==='worksheet')return {};
  if(a.grading?a.grading.confirmed:a.solvedAt)return {retry:true};
  if(a.grading?.wrong?.length||Object.keys(a.grading?.details||{}).length||
    archive.events.some(e=>e.session===a.id)||paperDrafts.read(doc,a)||
    archive.worksheets?.some(w=>w.inkPaper?.hash===doc.hash&&w.attempts.some(r=>r.id===a.id)))return {};
  try{
    const row=await pencilPage(a.id,d.hash,0,0);
    if(row?.attempt!==a.id||row.hash!==d.hash||row.number!==0||row.page!==0||
       row.count!==d.count||row.grade!==undefined||!validRecord(row))return {};
    if(row.firstPicks!==undefined&&(row.firstPicks?.owner!==d.id||row.firstPicks.subject!==d.subject))return {};
    const marks=Object.values(row.marks);
    if(!marks.some(m=>m.choice||m.doubt)||marks.some(m=>m.omitted))return {};
    return {progress:marks.filter(m=>m.choice).length+'/'+d.count};
  }catch{return {}}
}

// Keep the expanded sections with their own paper, even if another paper
// takes the same comparison slot on return.
export function cardState(box,keys){
  const open=[];
  for(const [i,card] of [...box.querySelectorAll('article.next-card')].entries()){
    const panels=[...card.querySelectorAll('details')];
    const focus=card.querySelector(':is([data-open],[data-start-revisit]):focus-visible');
    if(focus||panels.some(p=>p.open))open.push([keys[i],{panels:panels.map(p=>p.open),focus:!!focus}]);
  }
  return open;
}

export function restoreCards(box,keys,open){
  if(!open?.length)return;
  const saved=new Map(open);
  box.querySelectorAll('article.next-card').forEach((card,i)=>{
    const state=saved.get(keys[i]);
    if(!state)return;
    card.querySelectorAll('details').forEach((p,n)=>{p.open=!!state.panels[n]});
    if(state.focus)requestAnimationFrame(()=>{
      if(card.isConnected&&document.activeElement===document.body)
        card.querySelector('[data-open],[data-start-revisit]')?.focus({preventScroll:true});
    });
  });
}

export function emphasizeAction(box,slot){
  const main=box.querySelector('[data-continue-original]')||box.querySelector('article .primary, #next-bring')||box.querySelector('[data-unfocus]');
  function update(){
    const next=slot.querySelector('[data-paper-do="resume"],[data-resume-drill]')||main;
    for(const b of box.querySelectorAll('button.primary'))if(b!==next)b.classList.remove('primary');
    next?.classList.add('primary');
  }
  update();
  // Discarding a saved drill removes its row without redrawing the list.
  if(slot.querySelector('[data-forget-drill]'))new MutationObserver(update).observe(slot,{childList:true});
}
