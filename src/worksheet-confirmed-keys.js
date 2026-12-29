import {keyOf,validRecord} from './ink-records.js';
import {covers,gradeCount,validScope} from './subject-grading.js';
import {readingPosition} from './session-format.js';
import {keyDisplay} from './reading-navigation.js';

const sameRef=(a,b)=>b&&a.doc===b.doc&&a.number===b.number&&a.occurrence===b.occurrence;

// A printed serial, a source question number and a subject-local answer slot
// can all be different. Only the last one addresses page zero of a split round.
export function confirmedWorksheetKeys(sheet,attempt,item,row,live,record){
  const {serial}=item,ref=sheet.refs[serial-1],hash=sheet.inkPaper?.hash;
  if(!Number.isInteger(serial)||!ref||!hash||!sheet.id||!sheet.hash||sheet.batchSize||
     attempt?.confirmed!==true||!attempt.revision||
     !validRecord(record)||!record.manual||row.keyHint||keyDisplay(row).symbol!=='–'||
     record.attempt!==attempt.id||record.hash!==hash||record.number!==0||record.page!==0||
     record.grade!==attempt.revision||record.count!==gradeCount(sheet,attempt))return;
  const active=live.worksheets.find(w=>w.id===sheet.id);
  const saved=active?.attempts.find(a=>a.id===attempt.id);
  if(saved?.confirmed!==true||!saved.board||saved.revision!==attempt.revision||!validScope(active,saved)||
     saved.gradedSubject!==attempt.gradedSubject||!covers(active,saved,serial)||
     active.hash!==sheet.hash||active.inkPaper?.hash!==hash||active.numbering!==sheet.numbering||active.batchSize||
     active.refs.length!==sheet.refs.length||!active.refs.every((r,i)=>sameRef(r,sheet.refs[i])))return;
  const pos=readingPosition(active,serial),source=live.documents.find(d=>d.id===ref.doc);
  if(!source||source.deleted||!row.doc||row.doc.deleted||row.doc.id!==ref.doc||!source.hash||source.hash!==row.doc.hash||
     !source.subject||source.subject!==row.doc.subject||!Number.isInteger(source.count)||
     !Number.isInteger(ref.number)||ref.number<1||ref.number>source.count||row.number!==ref.number)return;
  if(row.question&&(row.question.doc!==ref.doc||row.question.number!==ref.number))return;
  if((pos.subject&&item.subject!==pos.subject)||(item.subject&&item.subject!==source.subject)||
     item.number!==pos.number||row.serial!==serial||!sameRef(ref,item.ref))return;
  const local=saved.gradedSubject?pos.number:serial;
  const meta=record.firstPicks;
  if(!record.manual.includes(local)||meta&&(meta.owner!==active.id||meta.subject!==(saved.gradedSubject||'')))return;
  // Older pages can lack owner metadata. A reused attempt and PDF then give
  // no way to choose between two different worksheets.
  if(!meta&&live.worksheets.some(w=>w!==active&&w.inkPaper?.hash===hash&&w.attempts.some(a=>a.id===attempt.id)))return;
  const keys=record.keys[local],mark=record.marks[local],size=active.inkPaper.layout.sizes[serial-1];
  if(![4,5].includes(size)||sheet.inkPaper.layout.sizes[serial-1]!==size||!mark?.choice||mark.omitted||
     mark.choice>size||keys.some(n=>n>size)||new Set(keys).size!==keys.length)return;
  const wrong=!keys.includes(mark.choice),flag=!wrong&&!!mark.doubt;
  for(const a of [attempt,saved]){
    const pick=a.boardPicks?.[serial],detail=a.details?.[serial];
    if(!pick||pick.omitted||pick.choice!==mark.choice||pick.doubt!==!!mark.doubt||
       !Array.isArray(pick.keys)||pick.keys.length!==keys.length||!keys.every((n,i)=>n===pick.keys[i])||
       ((wrong||flag||detail)&&detail?.choice!==mark.choice)||
       !Array.isArray(a.wrong)||a.wrong.includes(serial)!==wrong||!!a.uncertain?.includes(serial)!==flag)return;
  }
  if(item.mark===(wrong?'오답':flag?'△':''))return keys;
}

// Keep the printed key, guide evidence and PDF rows untouched. Only a missing
// answer in an already opened explanation can show the round's separate label.
export async function showConfirmedKey(solution,archive,sheet,attempt,item,row,signal){
  if(!attempt?.confirmed||!attempt.boardPicks||!sheet.inkPaper||sheet.batchSize||signal.aborted)return;
  const badge=solution.querySelector('.reading-answer > .answer-badge');
  const current=()=>!signal.aborted&&badge?.isConnected&&solution.contains(badge)&&badge.textContent==='정답 미확보';
  if(!current()||row.keyHint||row.warning)return;
  try{
    const [{transaction},{sourceStamp}]=await Promise.all([import('./db.js'),import('./ink-scoring.js')]);
    if(!current())return;
    const key=keyOf({attempt:attempt.id,hash:sheet.inkPaper.hash,number:0,page:0});
    const keys=await transaction(['meta'],'readonly',({meta},read,done)=>{
      read(meta.get(key),record=>{
        if(!record?.manual?.length||!current())return;
        read(meta.get('archive'),live=>{
          const result=confirmedWorksheetKeys(sheet,attempt,item,row,live,record);
          if(result&&sourceStamp(archive,row.doc)===sourceStamp(live,row.doc))done(result);
        });
      });
    });
    if(keys&&current())badge.textContent='이번 회차 확인 답 '+keys.join('·')+'번';
  }catch{
    // Missing, stale or unreadable local evidence must not hide the lesson.
  }
}
