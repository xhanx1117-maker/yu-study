import {validRecord} from './ink-records.js';
import {covers,validScope} from './subject-grading.js';
import {readingPosition} from './session-format.js';
import {reflectionId} from './answer-reflection.js';

const empty=()=>({rows:[],gained:0,lost:0});
const choice=(x,size=5)=>Number.isInteger(x)&&x>=1&&x<=size;
const hashOf=(doc,sheet)=>sheet?sheet.inkPaper?.hash:doc?.hash;
const subjectOf=(doc,attempt)=>doc?doc.subject:attempt.gradedSubject||'';

function validFirst(meta,owner,subject,count){
  return meta?.v===1&&meta.owner===owner&&meta.subject===subject&&
    meta.first&&typeof meta.first==='object'&&!Array.isArray(meta.first)&&
    Object.entries(meta.first).every(([n,k])=>String(+n)===n&&choice(+n,count)&&(k===null||choice(k)));
}

// Only explicit native mark commands can start an answer trail. Each update
// carries it on the very same page as the picks, including retries and grade.
// An older page (also one reopened after undoing a grade) is never backfilled.
export function captureAnswers(store,{doc,sheet,attempt}){
  const owner=(doc||sheet).id,subject=subjectOf(doc,attempt);
  const eligible=doc?!attempt.grading:attempt.board&&!attempt.confirmed&&!attempt.parents?.length;
  const exposed=new Set();
  const capture=(data,n)=>{
    const old=store.get(0);
    if(old.grade||old.attempt!==attempt.id||old.hash!==hashOf(doc,sheet)||old.count&&old.count!==data.count)return data;
    // Only an acknowledged reader open or a released key is evidence.
    // Keep it independent of first picks (including null) and clock samples.
    if(old.answerExposure||exposed.size){
      const answerExposure={};
      for(let k=1;k<=data.count;k++){
        const seen=exposed.has(k)?'reader':old.answerExposure?.[k];
        if(seen==='reader'||seen==='key')answerExposure[k]=seen;
      }
      if(Object.keys(answerExposure).length)data={...data,answerExposure};
    }
    if(!eligible)return data;
    const meta=old.revision?old.firstPicks:{v:1,owner,subject,first:{},tracked:true};
    if(!validFirst(meta,owner,subject,data.count))return data;
    if(Object.entries(old.marks||{}).some(([k,m])=>m.choice&&!Object.hasOwn(meta.first,k)))return data;
    // The reader and the native clock have separate queues. A null slot
    // permanently blocks this question even if the clock has not arrived.
    const first=exposed.size?{...meta.first}:meta.first;
    for(const k of exposed)first[k]=null;
    const value=data.marks[n]?.choice;
    if(choice(n,data.count)&&choice(value)&&!Object.hasOwn(first,n)&&!old.marks?.[n]?.choice)
      return {...data,firstPicks:{...meta,first:{...first,[n]:value}}};
    return {...data,firstPicks:{...meta,first}};
  };
  capture.expose=n=>exposed.add(n);
  return capture;
}

function confirmed({doc,sheet,attempt,archive},grade){
  if(!grade?.confirmed||!grade.revision||!Array.isArray(grade.wrong))return false;
  if(doc){
    if(attempt.doc!==doc.id||attempt.kind==='worksheet'||doc.deleted||grade.total!==doc.count)return false;
    if(!archive)return true;
    const active=archive.documents.find(d=>d.id===doc.id&&!d.deleted);
    const round=archive.sessions.find(a=>a.id===attempt.id&&a.doc===doc.id&&a.kind!=='worksheet');
    return active?.hash===doc.hash&&active.count===doc.count&&active.subject===doc.subject&&
      round?.grading?.confirmed&&round.grading.revision===grade.revision;
  }
  if(!attempt.board||!attempt.boardPicks||!validScope(sheet,attempt))return false;
  const active=archive?archive.worksheets.find(w=>w.id===sheet.id):sheet;
  const round=active?.attempts.find(a=>a.id===attempt.id);
  return round?.confirmed&&round.board&&round.revision===grade.revision&&round.gradedSubject===grade.gradedSubject&&
    active.inkPaper?.hash===sheet.inkPaper?.hash&&active.numbering===sheet.numbering&&active.batchSize===sheet.batchSize&&
    active.refs.length===sheet.refs.length&&active.refs.every((r,i)=>{
      const ref=sheet.refs[i];
      return r.doc===ref.doc&&r.number===ref.number&&r.occurrence===ref.occurrence;
    });
}

// Grade serials are global. The answer page is local to the selected subject.
// Compare the two committed views, never today's (potentially changed) key.
function summarize(input){
  const {doc,sheet,attempt,archive,subject,record}=input;
  const grade=doc?attempt.grading:attempt;
  if(!!doc===!!sheet||!record?.firstPicks||!confirmed(input,grade)||!validRecord(record)||
     record.page!==0||record.number!==0||record.attempt!==attempt.id||record.hash!==hashOf(doc,sheet)||
     record.grade!==grade.revision||!validFirst(record.firstPicks,(doc||sheet).id,subjectOf(doc,attempt),record.count))return empty();
  const serials=sheet?sheet.refs.flatMap((_,i)=>covers(sheet,attempt,i+1)?[i+1]:[]):
    Array.from({length:doc.count},(_,i)=>i+1);
  if(record.count!==serials.length)return empty();
  const documents=sheet&&new Map(archive?.documents?.map(d=>[d.id,d]));
  const result=empty();
  for(const [i,serial] of serials.entries()){
    const local=i+1,first=record.firstPicks.first[local],mark=record.marks[local],final=mark?.choice;
    const keys=record.keys[local],detail=grade.details?.[serial],wrong=grade.wrong.includes(serial);
    const size=sheet?sheet.inkPaper.layout.sizes[serial-1]:5;
    if(![4,5].includes(size)||!choice(first,size)||!choice(final,size)||first===final||
       !keys?.length||!keys.every(k=>choice(k,size))||new Set(keys).size!==keys.length||
       record.manual?.includes(local)||mark.doubt||mark.omitted||detail?.uncertain||grade.uncertain?.includes(serial)||
       record.pace?.items[local]?.assisted||grade.pace?.items[serial]?.assisted)continue;
    const firstCorrect=keys.includes(first),finalCorrect=keys.includes(final);
    if(firstCorrect===finalCorrect||finalCorrect===wrong)continue;
    if(doc){
      if(detail?.choice!==final||detail.state!==(wrong?'오답':'정답'))continue;
    }else{
      const pick=grade.boardPicks[serial];
      if(pick?.choice!==final||pick.omitted||pick.doubt||!Array.isArray(pick.keys)||
         pick.keys.length!==keys.length||!pick.keys.every((k,j)=>k===keys[j])||
         (wrong||detail)&&detail?.choice!==final)continue;
    }
    const ref=doc?{doc:doc.id,number:serial}:sheet.refs[serial-1];
    const source=doc||documents.get(ref.doc);
    const position=sheet?readingPosition(sheet,serial):{number:serial,label:serial+'번'};
    const name=(sheet?.numbering&&position.subject)||source?.subject||sheet?.training||'';
    if(!ref.doc||!choice(ref.number,source?.count??300)||source?.deleted||archive&&!source||
       source&&source.subject!==name||subject&&subject!=='전체'&&subject!==name)continue;
    const outcome=wrong?'lost':'gained';
    result.rows.push({serial,local,subject:name,number:position.number,label:position.label,
      doc:ref.doc,sourceNumber:ref.number,first,final,outcome});
    result[outcome]++;
  }
  return result;
}

export function answerReview(input){
  try{return summarize(input)}catch{return empty()}
}

// Use the saved end-of-exam mark, not firstPicks or the correctness of the
// answer, to decide whether the learner actually flagged uncertainty.
export function confidenceRows(input){
  try{
    const {archive,attempt,record,subject,doc,sheet}=input;
    const result=doc?attempt.grading:attempt,paper=hashOf(doc,sheet);
    if(!confirmed(input,result)||!validRecord(record)||record.attempt!==attempt.id||
      record.grade!==result.revision||record.page!==0||record.number!==0||record.hash!==paper)return [];
    const serials=sheet?sheet.refs.flatMap((_,i)=>covers(sheet,attempt,i+1)?[i+1]:[]):Array.from({length:doc.count},(_,i)=>i+1);
    if(!serials.length||serials.length!==record.count)return [];
    const documents=new Map((archive?.documents||[]).map(d=>[d.id,d]));
    const rows=new Map(),rejected=new Set();
    for(const [i,serial] of serials.entries()){
      const n=i+1,mark=record.marks[n],pick=mark?.choice||0,keys=record.keys[n];
      const ref=sheet?sheet.refs[serial-1]:{doc:doc.id,number:serial};
      const source=doc||documents.get(ref.doc),size=sheet?sheet.inkPaper.layout.sizes[serial-1]:5;
      if(!source?.hash||source.deleted||!choice(ref.number,source.count)||subject&&subject!=='전체'&&subject!==source.subject)continue;
      const key=JSON.stringify([source.hash,source.subject,ref.number]);
      const position=sheet?readingPosition(sheet,serial):{number:serial,label:serial+'번'};
      const wrong=result.wrong.includes(serial),detail=result.details?.[serial],saved=sheet?result.boardPicks[serial]:detail;
      const doubt=!!mark?.doubt;
      if(![4,5].includes(size)||!choice(pick,size)||mark.omitted||!keys?.length||keys.some(k=>!choice(k,size))||
        new Set(keys).size!==keys.length||keys.includes(pick)===wrong||saved?.choice!==pick||record.manual?.includes(n)||
        record.answerExposure?.[n]||result.answerExposure?.[serial]||record.pace?.items[n]?.assisted||result.pace?.items[serial]?.assisted||
        sheet&&(!!saved.doubt!==doubt||saved.omitted||!Array.isArray(saved.keys)||saved.keys.length!==keys.length||
          !keys.every(k=>saved.keys.includes(k))||sheet.numbering&&position.subject&&position.subject!==source.subject)||
        doc&&detail.state!==(wrong?'오답':'정답')||!wrong&&!!(sheet?result.uncertain?.includes(serial):detail.uncertain)!==doubt){
        rejected.add(key);continue;
      }
      const id=reflectionId(attempt.id,result.revision,paper,source,serial,ref.number,pick);
      if(!id)continue;
      const history=result.blindReview;
      const priorReviews=history?.v===1&&history.grade===record.grade&&Array.isArray(history.rows)&&history.rows.length<=record.count?
        history.rows.filter(r=>r?.serial===serial):[];
      const retry=priorReviews.length===1?priorReviews[0]:undefined;
      const compared=doubt&&retry?.doubt===true&&retry.original===pick&&retry.correct===!wrong&&
        choice(retry.retry,size)&&retry.retryCorrect===keys.includes(retry.retry);
      const prior=rows.get(key),signature=JSON.stringify([pick,doubt,wrong,[...keys].sort()]);
      if(prior&&signature!==prior.signature)rejected.add(key);
      else if(!prior)rows.set(key,{id,serial,doc:source.id,subject:source.subject,number:ref.number,label:position.label,
        ...(record.pace?.items?.[n]?.choice===pick&&result.pace?.items?.[serial]?.choice===pick&&
          record.pace.items[n].seconds===result.pace.items[serial].seconds&&record.pace.items[n].quality==='focus'&&
          result.pace.items[serial].quality==='focus'?{timing:record.pace.items[n]}:{}),
        wrong,doubt,keys:[...keys],signature,...(compared?{retryCorrect:retry.retryCorrect}:{})});
    }
    return [...rows].filter(([key])=>!rejected.has(key)).map(([,row])=>row);
  }catch{return []}
}

export async function loadReviewRecord(input){
  try{
    const {doc,sheet,attempt}=input,hash=hashOf(doc,sheet);
    if(!hash||!(doc?attempt?.grading?.confirmed:attempt?.confirmed&&attempt.board))return;
    const {pencilPage}=await import('./ink-store.js');
    return await pencilPage(attempt.id,hash,0,0);
  }catch{}
}
export async function loadAnswerReview(input){
  return answerReview({...input,record:await loadReviewRecord(input)});
}
