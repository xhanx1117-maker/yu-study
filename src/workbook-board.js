import {state,change} from './db.js';
import {stampPractice} from './practice-trace.js';
import {covers} from './subject-grading.js';
import {markWorksheet} from './worksheet-model.js';
import {worksheetOmissions} from './grade-drafts.js';
import {practiceAnswer} from './topic-practice.js';
import {mergeClock} from './pace-model.js';
import {openInk} from './ink-store.js';
import {captureAnswers,answerReview} from './answer-review.js';
import {markAnswers,confirmedKeys} from './ink-grade.js';
import {sheetReadings} from './sheet-readings.js';
import {beforeGrade,undoGrade} from './undo-grade.js';
import {openNative,plainMark,update,replyMarks} from './ipad-board.js';
import {preparePaper,paperKey,currentSheet,paperOf,createPaper,workbookRound} from './workbook-pdf.js';
import {sourceStamp} from './ink-scoring.js';

const stale=()=>Error('이 풀이 회차가 바뀌었어요. 시험지를 다시 열어 주세요.');
const missing=()=>Error('표시한 답과 출력 번호를 다시 확인해 주세요.');
const entry=(w,id)=>w.attempts.find(a=>a.id===id);
const ok=(a,b)=>a&&a.id===b.id&&a.revision===b.revision;
export const sheetOmissions=worksheetOmissions;
function paperSlice(sheet,subject){
  const layout=sheet.inkPaper.layout;
  const serials=sheet.refs.flatMap((_,i)=>covers(sheet,{gradedSubject:subject},i+1)?[i+1]:[]);
  if(!serials.length)throw missing();
  const refs=serials.map(n=>sheet.refs[n-1]);
  const local=new Map(serials.map((v,i)=>[v,i+1]));
  const select=list=>list.flatMap(t=>local.has(t.n)?[{...t,n:local.get(t.n)}]:[]);
  const targets=select(layout.targets),zones=select(layout.zones);
  const pages=[...new Set([...zones,...targets].map(t=>t.page))].sort((a,b)=>a-b);
  const sizes=Object.fromEntries(serials.map((v,i)=>[i+1,layout.sizes[v-1]]));
  return {serials,refs,targets,zones,sizes,pages:subject&&pages.length?pages:undefined};
}
function revision(s,rows){
  const subjects=new Map(rows.map(r=>[r.doc.subject,r.doc]));
  return JSON.stringify([...subjects.values()].map(doc=>sourceStamp(s,doc)));
}
function results(sheet,attempt,record,serials){
  if(!attempt.confirmed)return {marks:{...record.marks},manual:[]};
  const rows=!attempt.board&&sheet.topicPicks?.attempt===attempt.id?sheet.topicPicks.rows:null;
  const current=!rows&&record.attempt===attempt.id&&record.hash===paperKey(sheet)&&
    !!record.grade&&record.grade===attempt.revision;
  const revised=!current&&!!attempt.parents?.length;
  const marks={},manual=[];
  for(const [i,n] of serials.entries()){
    // Topic rows follow print order. Board picks use printed numbers, page zero uses subject-local numbers.
    const local=i+1,topic=rows?.[n-1],pick=attempt.boardPicks?.[n]??topic;
    const saved=pick??(current?record.marks?.[local]:undefined);
    const keys=pick?.keys??(current?record.keys?.[local]:undefined);
    const original=saved?.choice??0,edited=attempt.details?.[n]?.choice;
    const wrong=attempt.wrong.includes(n),flagged=attempt.uncertain?.includes(n);
    if(edited===undefined&&original>sheet.inkPaper.layout.sizes[n-1])throw missing();
    // A cleared choice with no reason loses its detail row on save. Only answered
    // mistakes and flagged answers had a choice there, unlike plain hits and blanks.
    const cleared=revised&&edited===undefined&&original>0&&(wrong||flagged||saved?.doubt);
    const same=!cleared&&!!keys?.length&&(edited===undefined||edited===original)&&wrong===!keys.includes(original);
    const choice=edited??(same?original:0);
    const confirmedHere=current&&record.manual?.includes(local)&&
      (record.marks?.[local]?.choice??0)===choice&&record.keys?.[local]?.join()===keys?.join();
    if(same&&(topic?.manual===true||confirmedHere))manual.push(local);
    marks[local]={choice,wrong,keys:same?keys:[],blue:!!(same&&choice&&saved?.blue),
      doubt:!!(flagged||same&&wrong&&saved?.doubt),
      omitted:!!(same&&wrong&&!choice&&(saved?.omitted||current))};
  }
  return {marks,manual};
}
async function begin(sheet,subject,signal,after){
  const round=workbookRound(subject);
  let current;
  await change(s=>{
    signal.throwIfAborted();
    current=currentSheet(s,sheet);
    if(after&&!ok(entry(current,after.id),after))throw stale();
    const baseline=sheet.attempts.at(-1);
    if(current.attempts.at(-1)?.id!==baseline?.id)throw stale();
    current.attempts.push(round);
  });
  return {sheet:current,attempt:round};
}

export async function openWorkbook({id,attemptId,subject,signal=new AbortController().signal,status={},valid=()=>!signal.aborted,
  leave=()=>{},startFresh=false,undo=false,checkResume}){
  const source=await state(),found=paperOf(source,id);
  if(!found||!valid())throw stale();
  checkResume?.(source);
  const prepared=await preparePaper(found,signal,status);
  let sheet=prepared.sheet;
  if(checkResume){
    // Preparation can outlive a change of analysis mode or a partial paper grade.
    const live=await state();
    if(!valid())throw stale();
    checkResume(live);
    sheet=currentSheet(live,sheet);
  }
  const file=prepared.file,hash=paperKey(sheet);
  const latest=()=>sheet.attempts.findLast(a=>a.gradedSubject===subject);
  let attempt=attemptId&&attemptId!=='new'?entry(sheet,attemptId):startFresh||attemptId==='new'?undefined:latest();
  if(attemptId&&attemptId!=='new'&&!attempt)throw stale();
  if(attempt)subject=attempt.gradedSubject;
  // A partially marked paper grid is a separate manual grading workflow.
  if(attempt&&!attempt.confirmed&&(!attempt.board||attempt.wrong.length||attempt.uncertain?.length)){
    if(checkResume)throw stale();
    attempt=undefined;
  }
  const {refs,serials,sizes,zones,targets,pages}=paperSlice(sheet,subject),count=refs.length;
  let record,marks,manualNumbers,pending,locked=false;
  const ctx={valid,file,
    canUndoGrade:()=>locked&&!!attempt?.confirmed&&
      (record?.grade===attempt.revision||(!attempt.board&&sheet.topicPicks?.attempt===attempt.id)),
    async move(op){
      if(op==='page'||!valid())throw stale();
      if(checkResume&&(op!=='open'||!attempt||undo))throw stale();
      await this.flush();
      if(op==='fresh'||!attempt){
        if(op==='fresh'&&!locked)throw stale();
        ({sheet,attempt}=await begin(sheet,subject,signal,attempt));
      }
      if(op==='ungrade'||undo){
        undo=false;
        if(!attempt?.confirmed)throw stale();
        this.store??=await openInk(attempt.id,hash);
        attempt=await undoGrade({store:this.store,sheet,attempt,signal});
      }
      // For an automatic resume, keep drawings private until the last read before the first packet.
      const initialInk=checkResume?await openInk(attempt.id,hash):undefined;
      const archive=await state();
      checkResume?.(archive);
      sheet=currentSheet(archive,sheet);
      const current=entry(sheet,attempt.id);
      if(!ok(current,attempt)||!valid())throw stale();
      attempt=current;
      this.scope=attempt.id;
      this.store=initialInk??await openInk(this.scope,hash);
      this.answers=captureAnswers(this.store,{sheet,attempt});
      record=this.store.get(0);
      if(record.count&&record.count!==count)throw stale();
      locked=attempt.confirmed;pending=[];
      ({marks,manual:manualNumbers}=results(sheet,attempt,record,serials));
      if(Object.entries(marks).some(([n,v])=>!sizes[n]||v.choice>sizes[n]))throw missing();
      checkResume=undefined;
    },
    packet(){
      const index=sheet.attempts.filter(a=>a.gradedSubject===subject).findIndex(a=>a.id===this.scope);
      const first=pages?.[0]||1;
      return {hash,title:sheet.title,subtitle:[subject,(index+1)+'회',count+'문항'].filter(Boolean).join(' · '),
        topic:false,workbook:true,canUngrade:this.canUndoGrade(),position:0,focus:0,startPage:first,visiblePages:pages,
        sizes:Object.values(sizes),zones,targets,pace:record.pace,marks:replyMarks(marks),
        locked,graded:locked,minutes:attempt.boardMinutes||0,manual:manualNumbers,frames:[],sourceCount:sheet.inkPaper.layout.pages,
        single:false,recordedWrong:attempt.wrong.length};
    },
    writablePage:n=>n<=sheet.inkPaper.layout.pages&&(!pages||pages.includes(n)),
    async reviewSource(n){
      if(!refs[n-1])throw missing();
      const archive=await state(),w=currentSheet(archive,sheet);
      if(!ok(entry(w,this.scope),attempt))throw stale();
      const [row]=await sheetReadings(archive,{refs:[refs[n-1]]},{signal});
      if(!valid()||row.doc.id!==refs[n-1].doc||row.number!==refs[n-1].number)throw stale();
      const answerChange=locked?answerReview({sheet,attempt,archive,record}).rows.find(r=>r.local===n):undefined;
      return {archive,row,mark:marks[n]||{},manual:manualNumbers.includes(n),answerChange};
    },
    initialAnswer(){return locked?undefined:this.answers({marks,count})},
    inkChanged(){if(!locked&&!this.store.get(0).count)this.store.set(0,this.initialAnswer())},
    clock(data){
      if(locked)throw stale();
      this.store.set(0,this.answers({marks,count,pace:mergeClock(this.store.get(0).pace,data,count,marks)}));
    },
    mark({n,mark,pace}){
      if(locked||!Number.isInteger(n)||!sizes[n])throw missing();
      const next=update(marks,n,plainMark(mark,sizes[n])),old=this.store.get(0).pace;
      const time=pace?mergeClock(old,pace,count,next):old;
      this.store.set(0,this.answers({marks:next,count,...(time?{pace:time}:{})},n));
      marks=next;
    },
    flush(){return this.store?.flush()},
    blindSource(){
      if(locked||pending.length||!valid())throw stale();
      return {sheet,attempt,refs,serials,marks,sizes,signal};
    },
    async grade({answers,confirmations,minutes,blind}){
      if(locked||!valid()||!Array.isArray(answers)||answers.length!==count||
         answers.some((c,i)=>c!==(marks[i+1]?.choice||0)))throw missing();
      if(!answers.some(Boolean))throw Error('아직 표시한 답이 없어요.');
      await this.flush();
      const archive=await state(),w=currentSheet(archive,sheet);
      if(!ok(entry(w,this.scope),attempt))throw stale();
      const rows=await sheetReadings(archive,{refs},{signal,bulkCards:true});
      const stamp=revision(archive,rows);
      let keys={};
      for(const [i,row] of rows.entries()){
        if(row.doc.id!==refs[i].doc||row.number!==refs[i].number||row.doc.deleted)throw stale();
        const options=[...new Set(practiceAnswer(row))].sort((a,b)=>a-b);
        if(options.length&&options.every(c=>Number.isInteger(c)&&c>=1&&c<=sizes[i+1]))keys[i+1]=options;
      }
      let result=markAnswers(count,sizes,marks,keys,{scoreBlanks:true});
      const manual=result.pending;
      if(Object.keys(confirmations||{}).length){
        if(!manual.length||manual.join()!==pending.join())throw stale();
        keys=confirmedKeys(keys,manual,confirmations,sizes);
        if(!keys)throw missing();
        result=markAnswers(count,sizes,marks,keys,{scoreBlanks:true});
      }
      if(!result.ready){
        if(!manual.length)throw missing();
        pending=manual;return {pending};
      }
      const {wrong,uncertain}=result,serial=n=>serials[n-1];
      const details=Object.fromEntries([...wrong,...uncertain].map(n=>[serial(n),{choice:answers[n-1],reason:''}]));
      const pace=this.store.get(0).pace;
      const picks=Object.fromEntries(serials.map((raw,i)=>{
        const n=i+1,choice=answers[i],m=marks[n];
        return [raw,{choice,doubt:!!m?.doubt,keys:keys[n],...(!choice?{omitted:true}:{}),...(m?.blue?{blue:true}:{})}];
      }));
      let update,committed,saved;
      await change(s=>{
        signal.throwIfAborted();
        committed=currentSheet(s,sheet);
        if(!valid()||!ok(entry(committed,this.scope),attempt)||stamp!==revision(s,rows))throw stale();
        const remember=beforeGrade(s);
        const duration=Number.isInteger(minutes)&&minutes>0&&minutes<=999?minutes:undefined;
        const timed=subject||sheet.training;
        markWorksheet(s,id,attempt.id,attempt.revision,wrong.map(serial),true,uncertain.map(serial),
          duration&&timed?{[timed]:duration}:undefined,details,subject,picks);
        saved=entry(committed,this.scope);
        saved.board=true;saved.boardPicks=picks;
        if(duration)saved.boardMinutes=duration;else delete saved.boardMinutes;
        if(pace)saved.pace={...pace,items:Object.fromEntries(Object.entries(pace.items).map(([n,m])=>[serial(+n),m]))};
        blind?.attach(s,saved,keys);
        remember(saved);
        const page=this.answers({count,marks,keys,grade:saved.revision,...(pace?{pace}:{}),...(manual.length?{manual}:{})});
        if(page.answerExposure)saved.answerExposure=Object.fromEntries(Object.entries(page.answerExposure).map(([n,v])=>[serial(+n),v]));
        stampPractice(page,rows);
        update=this.store.confirm(page);
      },[],false,(meta,read)=>{
        update.save(meta,read);
        blind?.consume(meta,read);
      });
      update.accept();
      sheet=committed;attempt=saved;record=this.store.get(0);
      ({marks,manual:manualNumbers}=results(sheet,attempt,record,serials));locked=true;
      return {marks:replyMarks(marks),manual,wrong};
    },
    async leave(action,discard=false){
      if(!discard)await this.flush();
      if(!valid())return;
      const archive=await state(),w=currentSheet(archive,sheet);
      const saved=entry(w,this.scope);
      if(!saved)return leave({archive,sheet:w,action});
      const omitted=sheetOmissions(w,saved).map(n=>w.refs[n-1]);
      await leave({archive,sheet:w,attempt:saved,action,omitted,picked:Object.values(marks).filter(m=>m.choice).length});
      if(action==='omissions'&&omitted.length)retryOmissions(w.title,omitted,w.id);
    }
  };
  return openNative(ctx);
}

export function retryOmissions(title,refs,parent){
  if(!refs?.length)return;
  // Wait until the previous controller has relinquished its ticket.
  const task=async()=>{
    const {guard,notice}=await import('./ui.js');
    return guard(async()=>{
      const signal=new AbortController().signal;
      const status={};
      notice('미응답 '+refs.length+'문항을 준비하고 있어요.');
      const sheet=await createPaper({refs,title:title.replace(/ · 미응답$/u,'')+' · 미응답',origin:'omissions',parent,signal,status});
      await openWorkbook({id:sheet.id,signal,status,leave:async result=>{
        const {openSheet}=await import('./worksheet-ui.js');
        if(result.action!=='omissions')await openSheet(sheet.id,undefined,result.attempt?.id);
      }});
    })();
  };
  if(globalThis.yuDevice?.releaseEvent)window.addEventListener('yu-board-closed',task,{once:true});
  else setTimeout(task,150);
}
