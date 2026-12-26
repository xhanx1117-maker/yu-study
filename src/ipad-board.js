import {encoded,sendPad} from './ipad-host.js';
import {openInk} from './ink-store.js';
import {validPicks} from './ink-records.js';
import {usableStroke} from './ink-model.js';
import {insideFrame,safeFrame,writingFrame,targetIndex,knownTargets,locateTargets} from './ink-targets.js';
import {paperDrafts} from './grade-drafts.js';
import {gradePencil} from './ink-scoring.js';
import {resultMarks} from './ink-grade.js';
import {get} from './db.js';

let session;
const stale=()=>Error('풀이 회차가 달라졌어요. 서재에서 다시 열어 주세요.');
const issue=()=>Error('답안과 문항 번호가 맞지 않아 저장을 멈췄어요.');
const pageData=store=>store.rows().filter(r=>r.page&&r.strokes?.length).map(r=>
  ({page:r.page,strokes:r.strokes,...(typeof r.pencilKit==='string'?{pencilKit:r.pencilKit}:{})}));
function plainMark(value,size){
  if(!validPicks({1:value},1)||value.choice>size)throw issue();
  return {choice:value.choice||0,doubt:!!value.doubt,...(value.blue&&value.choice?{blue:true}:{})};
}
function update(marks,n,mark){
  const next={...marks};
  if(mark.choice||mark.doubt)next[n]=mark;else delete next[n];
  return next;
}
const replyMarks=marks=>Object.fromEntries(Object.entries(marks).map(([n,m])=>[n,{
  choice:m.choice||0,doubt:!!m.doubt,blue:!!m.blue,wrong:!!m.wrong,keys:m.keys||[]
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
  try{
    const s=session;
    if(ticket!==s?.ticket||!check(s))throw stale();
    if(op==='leave'){
      s.closed=true;session=undefined;
      await s.leave(data.action);
      return 'ok';
    }
    if(op==='open'||op==='fresh'||op==='page'){
      await s.move(op,data);
      if(!check(s))throw stale();
      const info=s.packet();
      if(!s.file||s.file.size<=0)throw Error('원본 PDF를 다시 가져와 주세요.');
      return JSON.stringify({...info,scope:s.scope,bytes:s.file.size,pages:pageData(s.store)});
    }
    if(!s.store||s.scope!==data.scope)throw stale();
    if(op==='part'){
      const {start}=data;
      if(!Number.isSafeInteger(start)||start<0||start>=s.file.size)throw stale();
      return encoded(s.file.slice(start,start+768*1024));
    }
    if(!['ink','mark','grade','flush'].includes(op))throw stale();
    if(s.store.error)await s.store.retry();
    if(s.retryDraft)await s.retryDraft();
    if(op==='ink'){
      const {page,strokes,pencilKit}=data;
      if(!s.writablePage(page)||!Number.isInteger(page)||page<=0||!Array.isArray(strokes)||!strokes.every(usableStroke)||
         typeof pencilKit!=='string'||pencilKit.length>48*1024*1024||!/^[A-Za-z0-9+/]*={0,2}$/.test(pencilKit))
        throw Error('필기 범위를 확인하지 못했어요. 이 화면에서 저장을 다시 시도해 주세요.');
      s.store.set(page,{strokes,...(pencilKit?{pencilKit}:{})});
      s.inkChanged();
    }else if(op==='mark'){
      await s.mark(data);
    }else if(op==='grade'){
      return JSON.stringify(await s.grade(data));
    }
    await s.flush();
    return 'ok';
  }catch(error){return '!:'+(error?.message||'학습 기록을 저장하지 못했어요.')}
}
if(typeof window!=='undefined')window.yuStudyPadDispatch=dispatch;

export async function nativePaper({doc,file,pdf,attempt,positions,getMinutes,baseDoc,newRound,isLocked,
  leave,valid,signal,title,page,roundName,manual,initial}) {
  let marks={},locked=false,graded=false,sizes={},pending,targets,original,complete,record,minutes;
  const ctx={file,valid,
    async move(op){
      if(op==='page')throw stale();
      if(op==='fresh'||!attempt){
        if(op==='fresh'&&!locked)throw stale();
        await this.flush();
        attempt=await newRound();
      }
      if(!attempt||!valid())throw stale();
      this.scope=attempt.id;
      [this.store,targets]=await Promise.all([openInk(attempt.id,doc.hash),positions()]);
      if(!valid())throw stale();
      sizes={};
      for(let n=1;n<=doc.count;n++)sizes[n]=targets.size(n)||(doc.practicePaper||doc.generatedItem?.drill?4:5);
      record=this.store.get(0);
      original=attempt.grading;complete=original;
      locked=isLocked(attempt);
      graded=!!original?.confirmed;
      marks=resultMarks(record,original);minutes=getMinutes()||0;pending=[];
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
        focus:initial||0,startPage:page(),sizes:Object.values(sizes),targets:geometry,marks:replyMarks(marks),
        locked,graded,minutes,manual:record.manual||[],frames:[],sourceCount:pdf.numPages,
        single:!!doc.generatedItem?.drill,recordedWrong:complete?.wrong?.length||0};
    },
    writablePage:n=>n<=pdf.numPages,
    inkChanged(){
      if(!locked&&!this.store.get(0).count)this.store.set(0,{marks,count:doc.count});
    },
    mark({n,mark}){
      if(locked||!Number.isInteger(n)||!sizes[n])throw issue();
      const pick=plainMark(mark,sizes[n]);
      marks=update(marks,n,pick);
      this.store.set(0,{marks,count:doc.count});
    },
    flush(){return this.store?.flush()},
    async grade({answers,confirmations,minutes:duration}){
      if(locked||manual(attempt)||!valid()||!Array.isArray(answers)||answers.length!==doc.count)throw stale();
      for(let n=1;n<=doc.count;n++){
        const m=marks[n]||{};
        if(answers[n-1]!==m.choice||!m.choice)throw issue();
      }
      const result=await gradePencil({doc,attempt,store:this.store,marks,sizes,signal,baseDoc,
        minutes:Number.isInteger(duration)?duration||undefined:getMinutes(),
        confirmations:pending.length&&Object.keys(confirmations||{}).length?confirmations:undefined});
      if(!result.ready){
        pending=result.pending;
        return {missing:result.missing,pending};
      }
      paperDrafts.forget(doc,attempt);
      locked=true;graded=true;
      record=this.store.get(0);
      complete={...result,revision:record.grade,confirmed:true,total:doc.count,details:result.edits};
      marks=resultMarks(record,complete);
      return {marks:replyMarks(marks),manual:record.manual||[],wrong:result.wrong};
    },
    async leave(action){
      try{await this.flush()}finally{if(valid())await leave(action)}
    }
  };
  return openNative(ctx);
}

export async function nativeTopics({title,items,read,draft,save,flushed,retryDraft,valid,leave,signal}){
  let current,fileDoc,view,targets,index,token,source;
  const ctx={valid,retryDraft,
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
      if(i!==draft.position){draft.position=i;save();await flushed()}
    },
    writablePage:n=>view.some(f=>f.page===n),
    packet(){
      return {hash:fileDoc.hash,title,subtitle:[items[index].title,source+'번'].filter(Boolean).join(' · '),
        topic:true,position:index,focus:0,startPage:view[0].page,
        sizes:items.map(r=>r.size),targets,frames:view,locked:false,graded:false,manual:[],minutes:0,sourceCount:0,
        single:false,recordedWrong:0,marks:replyMarks(Object.fromEntries(Object.entries(draft.marks).map(([k,v])=>[+k+1,v])))};
    },
    mark({n,mark}){
      const item=items[n-1];
      if(!Number.isInteger(n)||!item||token!==this.scope)throw issue();
      const pick=plainMark(mark,item.size);
      draft.marks=update(draft.marks,n-1,{...pick,pencil:true});
      save();
    },
    inkChanged(){if(!draft.revision)save()},
    async flush(){await Promise.all([this.store?.flush(),flushed()])},
    async grade(){throw issue()},
    async leave(action){try{await this.flush()}finally{if(valid())await leave(action)}}
  };
  return openNative(ctx);
}
