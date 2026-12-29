import {materialKind} from './materials.js';

// A correct answer need not exist in the notebook. Use only the original
// identity here. The print preflight re-reads current crops from storage.
export function dailyPrintHits(items){
  const hits=[],seen=new Set();
  for(const {doc,number,question} of items){
    if(!doc?.id||!doc.hash||doc.deleted||doc.bankOnly||materialKind(doc)!=='문제지'||
      !Number.isInteger(number)||number<1||number>doc.count||
      question&&(question.doc!==doc.id||question.number!==number))
      throw Error('복습 문항의 원본 시험지와 번호를 다시 확인하세요.');
    const key=doc.id+'#'+number;
    if(seen.has(key))continue;
    seen.add(key);
    hits.push({doc,titleDoc:doc,number,key});
  }
  if(!hits.length)throw Error('복습할 문항을 먼저 선택하세요.');
  return hits;
}

export async function openDailyPrint(items,{title='오늘의 복습',signal=new AbortController().signal,
  progress=()=>{},open,refresh,onStored,batchSize,includeHeld}={}){
  if(signal.aborted)return;
  const hits=dailyPrintHits(items);
  try{
    const {printSearchQuestions}=await import('./library-search-print.js');
    if(signal.aborted)return;
    return await printSearchQuestions(hits,'',signal,progress,open,{title,daily:{signal,refresh,onStored,batchSize,includeHeld}});
  }catch(error){if(!signal.aborted)throw error}
}

export async function openDailyResult({sheet,attempt},{signal,refresh,onStored},valid){
  const [{openSheet},{guard}]=await Promise.all([import('./worksheet-ui.js'),import('./ui.js')]);
  const active=()=>!signal.aborted&&valid();
  if(!active())return;
  await openSheet(sheet.id,refresh,attempt?.id,active);
  if(!attempt?.confirmed||!refresh)return;
  const dialog=document.querySelector('#modal'),picker=dialog.querySelector('#sheet-attempt');
  if(!dialog.open||picker?.value!==attempt.id)return;
  // A round switch replaces the panel without closing the dialog. Only a
  // dismissal of the original result may remount Home.
  dialog.addEventListener('close',guard(async()=>{
    if(document.querySelector('dialog[open]'))return;
    const current=dialog.querySelector('#sheet-attempt');
    if(!current||![...current.options].some(o=>o.value===attempt.id))return;
    const same=current===picker&&current.value===attempt.id;
    const y=window.scrollY,focus=document.activeElement;
    const restore=focus===document.body||dialog.contains(focus)||focus?.closest('#home-daily');
    const updated=same?await refresh():await onStored?.(sheet.id,()=>current.isConnected&&!document.querySelector('dialog[open]'));
    if(!updated||document.querySelector('dialog[open]'))return;
    if(same&&window.scrollY!==y)window.scrollTo({top:y,behavior:'instant'});
    if(restore&&(document.activeElement===document.body||dialog.contains(document.activeElement)))
      document.querySelector('#home-daily .daily-main')?.focus({preventScroll:true});
  }),{once:true,signal});
}

export async function writeDaily(items,{signal,status,valid,title,hooks,includeHeld}){
  const hits=dailyPrintHits(items);
  const [{printSearchQuestions},{makeDailyPaper},{storeReviews},{openWorkbook}]=await Promise.all([
    import('./library-search-print.js'),import('./workbook-pdf.js'),import('./review-print.js'),import('./workbook-board.js')
  ]);
  const alive=()=>valid()&&!hooks.signal.aborted;
  if(!alive())return;
  await printSearchQuestions(hits,'',signal,t=>{status.textContent=t},hooks.open,{title,daily:{},forPencil:async(archive,rows)=>{
    const paper=await makeDailyPaper(archive,rows,title,signal,status);
    if(!alive())return;
    const [id]=await storeReviews([paper],includeHeld,undefined,signal);
    hooks.onStored?.(id);
    if(!alive())return;
    await openWorkbook({id,signal,status,valid:alive,leave:async result=>{
      if(result.action!=='paper'||!result.attempt?.confirmed)hooks.onStored?.(id);
      if(result.action==='omissions')return;
      if(result.action==='paper'){
        await openDailyResult(result,hooks,alive);
      }else{
        document.querySelector('#modal')?.close();
        await hooks.refresh?.();
      }
    }});
  }});
}
