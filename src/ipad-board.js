import {paceWindow,mergeClock} from './pace-model.js';
import {encoded,sendPad,paperBoard} from './ipad-host.js';
import {receiveBatch,decodeBatch} from './ink-batch.js';
import {beginHandoff,finishHandoff,carryInk} from './ink-handoff.js';
import {openInk,singleInk} from './ink-store.js';
import {captureAnswers,answerReview} from './answer-review.js';
import {validPicks,validInkStack,verifyBrush,needsBrushCheck,requireBrush,isResidue} from './ink-records.js';
import {usableStroke} from './ink-model.js';
import {insideFrame,safeFrame,writingFrame,targetIndex,knownTargets,locateTargets} from './ink-targets.js';
import {paperDrafts} from './grade-drafts.js';
import {gradePencil} from './ink-scoring.js';
import {resultMarks} from './ink-grade.js';
import {get,state} from './db.js';
import {sheetReadings} from './sheet-readings.js';
import {createPadReview} from './ipad-review.js';
import {markAnswers,confirmedKeys} from './ink-grade.js';

let session;
const stale=()=>Error('풀이 회차가 달라졌어요. 서재에서 다시 열어 주세요.');
const issue=()=>Error('답안과 문항 번호가 맞지 않아 저장을 멈췄어요.');
const pageData=store=>store.rows().filter(r=>{
  if(isResidue(r)){requireBrush(r);return true}
  return r.page&&r.strokes?.length;
}).map(r=>
  ({page:r.page,strokes:r.strokes,projection:r.projection===2?2:1,...(typeof r.pencilKit==='string'?{pencilKit:r.pencilKit}:{}),
    ...(r.inkBrush?{inkBrush:r.inkBrush}:{}),
    ...(r.inkMask!==undefined?{inkMask:r.inkMask}:{}),
    ...(r.inkStack&&validInkStack(r.inkStack,r.pencilKit)?{inkStack:r.inkStack}:{})}));
export function plainMark(value,size){
  if(!validPicks({1:value},1)||value.choice>size)throw issue();
  return {choice:value.choice||0,doubt:!!value.doubt,...(value.blue&&value.choice?{blue:true}:{})};
}
export function update(marks,n,mark){
  const next={...marks};
  if(mark.choice||mark.doubt)next[n]=mark;else delete next[n];
  return next;
}
export const replyMarks=marks=>Object.fromEntries(Object.entries(marks).map(([n,m])=>[n,{
  choice:m.choice||0,doubt:!!m.doubt,blue:!!m.blue,wrong:!!m.wrong,keys:m.keys||[],omitted:!!m.omitted
}]));
const check=target=>target&&target.valid()&&!target.closed;
export async function openNative(context){
  if(!check(context)||check(session))throw stale();
  context.ticket=crypto.randomUUID();
  session=context;
  try{await sendPad('open',{ticket:context.ticket})}
  catch(error){session=undefined;throw error}
}

// A single board owns a particular attempt. An old callback can never write
// into the next paper, even if the same page number is visible there.
export async function dispatch(ticket,op,data={}){
  let checking;
  try{
    const s=session;
    if(ticket!==s?.ticket||!check(s)||s.moving)throw stale();
    if((data?.inkBrush!==undefined||data?.inkMask!==undefined)&&op!=='ink'&&op!=='inkTail')throw issue();
    // A lost move reply must never trigger a second newRound().
    if(op==='readRetake'){
      const h=s.inkHandoff;
      if(!h||s.writingBatch||h.plan||h.verified||h.declined||data.scope!==h.scope||data.retakeID!==h.request||
         s.store!==h.destination||s.scope!==h.target)throw stale();
      return JSON.stringify({...s.packet(),scope:s.scope,bytes:s.file.size,pages:pageData(s.store),inkPermit:h.permit});
    }
    if(op==='inkTail'||op==='flushTail'||op==='releaseTail'||op==='declineTail'){
      if(s.writingBatch||s.lastBatch&&!s.lastBatch.done)throw stale();
      s.writingBatch=true;
      try{return await carryInk(s,op,data,()=>session===s&&check(s)&&!s.moving)}
      finally{s.writingBatch=false}
    }
    if(s.inkHandoff){
      if(op==='leave'&&(!s.inkHandoff.declined||data.action!=='close'||data.discard))throw stale();
      if(!['part','leave','review','review-close','review-back'].includes(op))throw stale();
    }
    // The reader has its own cancellation serial. Closing invalidates even an
    // in-flight open, without waiting behind unrelated ink writes.
    if(op==='review'||op==='review-close'||op==='review-back'){
      if(data.scope!==undefined&&s.scope!==data.scope)throw stale();
      if(op==='review-close'){s.reader?.hide();return 'ok'}
      if(op==='review-back')return s.reader?.back()?'guide':'review';
      if(!s.store||s.scope!==data.scope)throw stale();
      if(op==='review'){
        if(!Number.isSafeInteger(data.n)||!s.reviewSource)throw issue();
        s.reader??=createPadReview(s.ticket);
        const capture=s.answers;
        const loaded=await s.reader.open(data.n,n=>s.reviewSource(n),s.scope);
        if(loaded===true&&check(s)&&s.scope===data.scope&&capture===s.answers)capture?.expose(data.n);
        return loaded?'ok':'cancelled';
      }
    }
    if(s.writingBatch)throw stale();
    if(s.lastBatch&&!s.lastBatch.done&&op!=='inkBatch'&&op!=='leave')throw stale();
    if(op==='leave'){
      if(data.scope!==undefined&&data.scope!==s.scope)throw stale();
      const discard=data.discard===true&&data.action==='close'&&!!s.scope&&data.scope===s.scope;
      if(!discard&&(s.lastBatch&&!s.lastBatch.done||s.store?.error||data.discard))throw stale();
      s.reader?.hide();
      s.closed=true;session=undefined;
      if(!discard&&s.blindSource&&/^blind:\d{1,3}$/.test(data.action)){
        let next='close';
        try{
          await s.flush();
          const {runBlind}=await import('./blind-ui.js');
          if(await runBlind(s,Number(data.action.slice(6))))next='paper';
        }finally{await s.leave(next,false)}
        return 'ok';
      }
      await s.leave(data.action,discard);
      return 'ok';
    }
    if(op==='ungrade'&&(!s.canUndoGrade?.()||!data.scope||s.scope!==data.scope))throw stale();
    if(op==='open'||op==='fresh'||op==='page'||op==='ungrade'){
      if(op==='fresh'&&data.scope!==undefined&&data.scope!==s.scope)throw stale();
      const prior=op==='fresh'&&data.protectInk===true?beginHandoff(s,data):undefined;
      s.releasedInk=undefined;
      s.reader?.hide();
      s.moving=true;
      try{await s.move(op,data)}finally{s.moving=false}
      if(!check(s))throw stale();
      // Keep the ticket sequence but release the previous round's drawings.
      if(s.lastBatch&&s.lastBatch.store!==s.store)s.lastBatch={sequence:s.lastBatch.sequence,done:true};
      const info=s.packet();
      if(!s.file||s.file.size<=0)throw Error('원본 PDF를 다시 가져와 주세요.');
      const inkPermit=prior?finishHandoff(s,prior):undefined;
      return JSON.stringify({...info,scope:s.scope,bytes:s.file.size,pages:pageData(s.store),inkPermit});
    }
    const wire=op==='inkBatch'&&typeof data==='string';
    if(wire)data=decodeBatch(data);
    if(!s.store||s.scope!==data.scope)throw stale();
    if(op==='part'){
      const {start}=data;
      if(!Number.isSafeInteger(start)||start<0||start>=s.file.size)throw stale();
      return encoded(s.file.slice(start,start+768*1024));
    }
    if(op==='inkBatch'){
      s.writingBatch=true;
      try{
        await receiveBatch(s,data,wire);
        return 'ok';
      }finally{s.writingBatch=false}
    }
    if(!['ink','mark','pace','grade','flush'].includes(op))throw stale();
    // A legacy native-only row would disappear from pageData. Only a
    // validated v3 single save can carry ink without visible segments.
    if(op==='ink'&&data.pencilKit&&data.strokes?.length===0&&!isResidue(data))
      throw Error('필기 원본과 표시할 선이 일치하지 않아 저장을 멈췄어요.');
    if(op==='ink'){
      if(typeof data.pencilKit!=='string'||isResidue(data)&&
         (!Number.isSafeInteger(data.page)||data.page<1||!s.writablePage(data.page)))throw issue();
      if(needsBrushCheck(data)){
        // Keep FIFO ownership while validating the exact request snapshot.
        checking=s;s.writingBatch=true;
        data=structuredClone(data);
        if(isResidue(data)&&data.inkStack===undefined)data.inkStack=[];
        await verifyBrush({projection:2,...data});
        if(session!==s||!check(s)||s.scope!==data.scope)throw stale();
      }
      s.store.assertWritable(data.page,{projection:2,...data},singleInk);
    }
    if(s.store.error)await s.store.retry();
    if(s.retryDraft)await s.retryDraft();
    if(op==='ink'){
      const {page,strokes,pencilKit,inkStack,inkBrush,inkMask}=data;
      if(!s.writablePage(page)||!Number.isInteger(page)||page<=0||!Array.isArray(strokes)||!strokes.every(usableStroke)||
         !validInkStack(inkStack,pencilKit)||typeof pencilKit!=='string'||pencilKit.length>48*1024*1024||!/^[A-Za-z0-9+/]*={0,2}$/.test(pencilKit))
        throw Error('필기 범위를 확인하지 못했어요. 이 화면에서 저장을 다시 시도해 주세요.');
      if(session!==s||!check(s)||s.scope!==data.scope)throw stale();
      s.store.set(page,{strokes,projection:2,...(pencilKit?{pencilKit}:{}),...(inkStack?{inkStack}:{}),
        ...(inkBrush?{inkBrush}:{}),...(inkMask!==undefined?{inkMask}:{})},singleInk);
      s.inkChanged();
    }else if(op==='pace'){
      await s.clock(data.pace);
    }else if(op==='mark'){
      await s.mark(data);
    }else if(op==='grade'){
      if(paperBoard&&(!Array.isArray(data.answers)||!data.answers.some(Boolean)))throw Error('아직 표시한 답이 없어요.');
      // A native packet may never supply the internal transaction callbacks.
      return JSON.stringify(await s.grade({...data,blind:undefined}));
    }
    await s.flush();
    return 'ok';
  }catch(error){return '!:'+(error?.message||'학습 기록을 저장하지 못했어요.')}
  finally{if(checking)checking.writingBatch=false}
}
if(typeof window!=='undefined')window.yuStudyPadDispatch=dispatch;

export async function nativePaper({doc,file,pdf,attempt,positions,getMinutes,baseDoc,newRound,isLocked,
  leave,valid,signal,title,page,roundName,manual,initial}) {
  let marks={},locked=false,graded=false,sizes={},pending,targets,zones,original,complete,record,minutes;
  let released;
  const ctx={file,valid,
    canUndoGrade:()=>graded&&!!record?.grade&&record.grade===complete?.revision,
    async move(op){
      if(op==='ungrade'){
        const {undoGrade}=await import('./undo-grade.js');
        attempt=await undoGrade({store:this.store,doc,attempt,signal});
        released=attempt.id;initial=0;
        paperDrafts.forget(doc,attempt);
      }
      if(op==='page')throw stale();
      if(op==='fresh'||!attempt){
        if(op==='fresh'&&!locked)throw stale();
        await this.flush();
        attempt=await newRound();initial=0;released=undefined;
      }
      if(!attempt||!valid())throw stale();
      this.scope=attempt.id;
      [this.store,targets]=await Promise.all([openInk(attempt.id,doc.hash),positions()]);
      if(!valid())throw stale();
      const {paceRegions}=await import('./ink-original.js');
      zones=await paceRegions(doc,targets).catch(()=>[]);
      if(!valid())throw stale();
      sizes={};
      for(let n=1;n<=doc.count;n++)sizes[n]=targets.size(n)||(doc.practicePaper||doc.generatedItem?.drill?4:5);
      record=this.store.get(0);
      this.answers=captureAnswers(this.store,{doc,attempt});
      original=attempt.grading;complete=original;
      locked=released===attempt.id?!!(original?.confirmed||manual(attempt)):isLocked(attempt);
      graded=!!original?.confirmed;
      marks=resultMarks(record,original);minutes=original?.minutes||getMinutes()||0;pending=[];
      if(!locked){
        for(const [n,m] of Object.entries(marks)){
          if(!sizes[n]||m.choice>sizes[n])throw issue();
        }
      }
      if(graded&&original.total!==doc.count)throw Error('이 회차의 문항 수가 달라졌어요. 서재에서 새 회차를 열어 주세요.');
    },
    packet(){
      const geometry=[...targets.pages.values()].flat().filter(t=>t.page>=1&&t.page<=pdf.numPages);
      return {hash:doc.hash,title,subtitle:roundName(),topic:false,position:Math.max(0,(initial||1)-1),
        focus:initial||0,startPage:page(),sizes:Object.values(sizes),targets:geometry,zones,pace:record.pace,marks:replyMarks(marks),
        locked,graded,canUngrade:this.canUndoGrade(),minutes,manual:record.manual||[],frames:[],sourceCount:pdf.numPages,
        single:!!doc.generatedItem?.drill,recordedWrong:complete?.wrong?.length||0};
    },
    writablePage:n=>n<=pdf.numPages,
    async reviewSource(n){
      if(n<1||n>doc.count)throw issue();
      const archive=await state();
      const active=archive.documents.find(d=>d.id===doc.id&&!d.deleted);
      if(active?.hash!==doc.hash||active.subject!==doc.subject||active.count!==doc.count)throw stale();
      const [row]=await sheetReadings(archive,{refs:[{doc:doc.id,number:n}]},{signal});
      if(!valid()||row.number!==n||row.doc.hash!==doc.hash)throw stale();
      const answerChange=graded&&!manual(attempt)?answerReview({doc,attempt,archive,record}).rows.find(r=>r.local===n):undefined;
      return {row,archive,mark:marks[n]||{},manual:record.manual?.includes(n),answerChange};
    },
    initialAnswer(){return locked?undefined:this.answers({marks,count:doc.count})},
    inkChanged(){
      if(!locked&&!this.store.get(0).count)this.store.set(0,this.initialAnswer());
    },
    clock(data){
      if(locked)throw issue();
      const pace=mergeClock(this.store.get(0).pace,data,doc.count,marks);
      this.store.set(0,this.answers({marks,count:doc.count,pace}));
    },
    mark({n,mark,pace}){
      if(locked||!Number.isInteger(n)||!sizes[n])throw issue();
      const pick=plainMark(mark,sizes[n]);
      const next=update(marks,n,pick),old=this.store.get(0).pace;
      const time=pace?mergeClock(old,pace,doc.count,next):old;
      this.store.set(0,this.answers({marks:next,count:doc.count,...(time?{pace:time}:{})},n));
      marks=next;
    },
    flush(){return this.store?.flush()},
    blindSource(){
      if(locked||manual(attempt)||pending.length||!valid())throw stale();
      const refs=Array.from({length:doc.count},(_,i)=>({doc:doc.id,number:i+1}));
      return {doc,attempt,refs,marks,sizes,signal};
    },
    async grade({answers,confirmations,minutes:duration,blind}){
      if(locked||manual(attempt)||!valid()||!Array.isArray(answers)||answers.length!==doc.count)throw stale();
      for(let n=1;n<=doc.count;n++){
        const m=marks[n]||{};
        if(answers[n-1] !== (m.choice??0))throw issue();
      }
      const result=await gradePencil({doc,attempt,store:this.store,capture:this.answers,marks,sizes,signal,baseDoc,scoreBlanks:true,blind,
        minutes:Number.isInteger(duration)?duration||undefined:getMinutes(),
        confirmations:pending.length&&Object.keys(confirmations||{}).length?confirmations:undefined});
      if(!result.ready){
        pending=result.pending;
        return {missing:result.missing,pending};
      }
      paperDrafts.forget(doc,attempt);
      locked=true;graded=true;released=undefined;
      record=this.store.get(0);
      complete={...result,revision:record.grade,confirmed:true,total:doc.count,details:result.edits};
      // A retry of "open" on this same ticket must not revive the pre-grade
      // attempt. Keep the closure in sync without mutating the library object.
      attempt={...attempt,grading:complete};
      marks=resultMarks(record,complete);
      return {marks:replyMarks(marks),manual:record.manual||[],wrong:result.wrong};
    },
    async leave(action,discard=false){
      try{if(!discard)await this.flush()}finally{if(valid())await leave(action,Object.keys(marks).filter(n=>marks[n].omitted).map(n=>({doc:doc.id,number:+n}))) }
    }
  };
  return openNative(ctx);
}

export async function nativeTopics({title,items,read,draft,save,flushed,retryDraft,valid,leave,signal,commit,archive}){
  let current,fileDoc,view,targets,index,token,source,outcome,waiting;
  const picks=()=>Object.fromEntries(Object.entries(draft.marks).map(([k,v])=>[+k+1,v]));
  const ctx={valid,retryDraft,batchDraft:draft,
    async prepareBatch(){if(!outcome&&!draft.revision){save();await flushed()}},
    async move(op,{index:i}){
      if(op==='fresh')throw stale();
      if(op==='open')i=draft.position;
      if(!Number.isInteger(i)||!items[i])throw issue();
      if(retryDraft)await retryDraft();
      await this.flush();
      const row=await read(i);
      const {doc,number}=row;
      if(!doc.hash||doc.deleted)throw Error('원본 PDF가 없어요.');
      const [{findFrames},file,store]=await Promise.all([import('./ink-original.js'),get('files',doc.hash),openInk(draft.token,doc.hash,number)]);
      if(!valid()||!file)throw stale();
      let geometry=await knownTargets(doc);
      if(!geometry){
        const {originalPaint}=await import('./reading-origin.js');
        const source=await originalPaint(doc.hash,signal);
        geometry=await locateTargets(source.pdf,doc,doc.detected,signal).catch(()=>targetIndex([],doc.count));
      }
      const frames=await findFrames(row,geometry,signal);
      if(!frames.length||!frames.every(safeFrame))throw Error('이 문항은 원문 위치가 없어요. 일반 풀이에서 열어 주세요.');
      if(!valid())throw stale();
      const size=geometry.size(number);
      const visible=geometry.numbers.get(number)||[];
      const match=size===items[i].size&&visible.every(t=>frames.some(f=>f.page===t.page&&insideFrame(t,f)));
      targets=match?visible.map(t=>({...t,n:i+1})):[];
      view=frames.map(f=>({page:f.page,frame:writingFrame(f,frames),crop:f}));
      index=i;current=row;source=number;fileDoc=doc;
      this.file=file;this.store=store;
      token=this.scope=[draft.token,doc.hash,number].join(':');
      if(!outcome&&i!==draft.position){draft.position=i;save();await flushed()}
    },
    writablePage:n=>view.some(f=>f.page===n),
    packet(){
      return {hash:fileDoc.hash,title,subtitle:[items[index].title,source+'번'].filter(Boolean).join(' · '),
        topic:true,position:index,timerScope:draft.token,pace:paceWindow(draft.pace,index+1),focus:0,startPage:view[0].page,
        sizes:items.map(r=>r.size),targets,frames:view,locked:!!outcome,graded:!!outcome,manual:outcome?.manual||[],minutes:0,sourceCount:0,
        single:false,recordedWrong:outcome?.wrong.length||0,marks:outcome?.marks||replyMarks(picks())};
    },
    clock(data){
      if(outcome||token!==this.scope)throw issue();
      draft.pace=mergeClock(draft.pace,data,items.length,picks(),index+1);
      save();
    },
    mark({n,mark,pace}){
      const item=items[n-1];
      if(outcome||!Number.isInteger(n)||!item||token!==this.scope)throw issue();
      const pick=plainMark(mark,item.size);
      if(pace)draft.pace=mergeClock(draft.pace,pace,items.length,{...picks(),[n]:pick},index+1);
      draft.marks=update(draft.marks,n-1,{...pick,pencil:true});
      if(draft.pace?.items[n])draft.pace={...draft.pace,items:{...draft.pace.items,[n]:{...draft.pace.items[n],choice:pick.choice,doubt:pick.doubt}}};
      save();
    },
    inkChanged(){if(!outcome&&!draft.revision)save()},
    async flush(){await Promise.all([this.store?.flush(),flushed()])},
    async reviewSource(n){
      if(n!==index+1||current.doc.hash!==fileDoc.hash||current.number!==source||!archive)throw issue();
      return {archive,row:{...current},mark:outcome?.marks[n]||draft.marks[index]||{},manual:outcome?.manual.includes(n)};
    },
    async grade({answers,confirmations}){
      if(outcome||!commit||!valid()||!Array.isArray(answers)||answers.length!==items.length)throw stale();
      const marks=picks(),sizes={},savedKeys={};
      items.forEach((r,i)=>{
        const n=i+1;
        if(answers[i] !== (marks[n]?.choice??0))throw issue();
        if(r.textOnly)throw Error('원본이 없는 문항은 일반 풀이에서 확인해 주세요.');
        sizes[n]=r.size;
        if(!r.conflict&&r.answers.length)savedKeys[n]=r.answers;
      });
      const manual=markAnswers(items.length,sizes,marks,savedKeys,{scoreBlanks:true}).pending;
      if(manual.length&&(!waiting||!Object.keys(confirmations||{}).length)){
        waiting=manual;return {pending:manual};
      }
      const keys=manual.length?confirmedKeys(savedKeys,manual,confirmations,sizes):savedKeys;
      if(!keys||manual.length&&manual.join(',')!==waiting.join(','))throw issue();
      const result=markAnswers(items.length,sizes,marks,keys,{scoreBlanks:true});
      if(!result.ready)throw issue();
      await this.flush();
      const saved=await commit(keys,manual);
      const snap=saved.sheet.topicPicks?.rows;
      if(snap?.length!==items.length||snap.some((m,i)=>m.choice!==answers[i]||m.keys.join(',')!==keys[i+1].join(',')))throw stale();
      const final={};
      for(const [i,m]of snap.entries())final[i+1]={...m,wrong:!m.keys.includes(m.choice)};
      outcome={marks:replyMarks(final),wrong:result.wrong,manual};
      return outcome;
    },
    async leave(action,discard=false){
      try{
        // Only the failed ink write was abandoned. The draft has its own queue.
        if(discard&&this.store?.error)await flushed();
        else await this.flush();
      }finally{if(valid())await leave(action)}
    }
  };
  return openNative(ctx);
}
