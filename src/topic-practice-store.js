import {remapPace} from './pace-model.js';
import {state,get,transaction,change,hash} from './db.js';
import {prunePencil} from './ink-store.js';
import {resetPrefix,practicePrefix,draftStorageKey} from './ink-records.js';
import {revisionKey} from './study-store.js';
import {resourcesFor,proofKeys} from './resource-store.js';
import {sheetReadings} from './sheet-readings.js';
import {registerCatalogDocuments} from './official-bank.js';
import {keepWorksheet,markWorksheet} from './worksheet-model.js';
import {practiceSources,practiceEntry,practiceIndex,practiceHistory,practiceRef,practiceGrade,practiceAnswer} from './topic-practice.js';

const draftKey=subject=>practicePrefix+subject;
export const readPractice=subject=>get('meta',draftKey(subject));

// The draft is scoped to this IndexedDB project, outside the synced archive.
// Check the revision under the same write transaction in case two tabs study.
export function savePractice(draft,prior,remove=false){
  const key=draftStorageKey(draft);
  const copy={...draft,marks:{...draft.marks},revision:crypto.randomUUID()};
  return transaction(['meta'],'readwrite',({meta},read)=>{
    read(meta.get(key),old=>{
      if(old?.revision!==prior)throw Error('다른 창에서 풀이가 바뀌었어요. 테마별 기출을 다시 열어 주세요.');
      if(remove)meta.delete(key);
      else meta.put(copy,key);
      if(remove==='discard')prunePencil(meta,draft.token);
      meta.put(crypto.randomUUID(),revisionKey);
    });
  }).then(()=>copy.revision);
}

// Store the previous boundary as a single undo step. A subsequent grade
// always wins over a boundary, including after a backup round trip.
export function resetPractice(subject,prior,subset,undo=false){
  const key=resetPrefix+subject,at=Date.now();
  const previous={at:prior?.at||0,rows:prior?.rows||{}};
  const next=undo?prior?.previous:subset?
    {at:previous.at,rows:{...previous.rows,...Object.fromEntries(subset.map(r=>[r.stable,at]))}}:
    {at,rows:{}};
  if(!next||!['행정법','행정학'].includes(subject))throw Error('초기화할 과목을 다시 선택해 주세요.');
  const value={subject,...next,...(undo?{}:{previous}),updated:new Date(at).toISOString(),revision:crypto.randomUUID()};
  return transaction(['meta'],'readwrite',({meta},read)=>{
    read(meta.get(key),old=>{
      if(old?.revision!==prior?.revision)throw Error('다른 창에서 풀이 표시를 바꿨어요. 목록을 다시 열어 주세요.');
      meta.put(value,key);meta.put(crypto.randomUUID(),revisionKey);
    });
  }).then(()=>value);
}

export async function indexPractice(s,subject,{signal,progress,includeBlankRuns}={}){
  const resources=await resourcesFor(s);
  const sources=practiceSources(s,resources,subject);
  const docs=new Map(sources.map(src=>[src.doc.id,src]));
  const refs=sources.flatMap(({doc})=>Array.from({length:doc.count},(_,i)=>({doc:doc.id,number:i+1})));
  const items=[];
  let last=performance.now();
  await sheetReadings(s,{refs},{bulkCards:true,signal,async consume(batch){
    for(const row of batch)items.push(practiceEntry(row,docs.get(row.doc.id)));
    if(performance.now()-last>48){
      last=performance.now();
      progress?.(items.length,refs.length);
      await new Promise(resolve=>setTimeout(resolve,0));
    }
  }});
  signal?.throwIfAborted();
  return practiceIndex(items,practiceHistory(s,{includeBlankRuns,subject}),await get('meta',resetPrefix+subject));
}

// Keep a light A4 answer sheet for an on-screen attempt so it can be revisited
// with the normal saved-worksheet tools. Full question papers use printable().
async function answerSheet(title,rows,signal){
  const {loadLibrary,labelImage}=await import('./export.js');
  const {PDFDocument}=await loadLibrary(),pdf=await PDFDocument.create();
  pdf.setTitle(title+' · 답안지');
  const canvas=document.createElement('canvas'),width=595,height=842;
  for(let start=0;start<rows.length;start+=30){
    signal?.throwIfAborted();
    const page=pdf.addPage([width,height]);
    const label=(text,x,y,size,limit,bold)=>labelImage(pdf,page,text,x,y,size,limit,height,bold,canvas);
    await label(title+' · 답안지',36,31,15,471,true);
    await label((start/30+1)+' / '+Math.ceil(rows.length/30),515,35,10,50);
    await label('번호          출처                                                                                  내 답                                     확인',36,72,10,524,true);
    for(const [i,r] of rows.slice(start,start+30).entries()){
      const y=96+i*23;
      page.drawLine({start:{x:35,y:height-y+5},end:{x:560,y:height-y+5},thickness:.24,opacity:.28});
      page.drawText(String(start+i+1),{x:37,y:height-y-10,size:10});
      const tag=[r.title,r.form,r.number+'번'].filter(Boolean).join(' · ');
      await label(tag,77,y,9.5,252);
      const circles='①     ②     ③     ④'+(r.size===5?'     ⑤':'');
      await label(circles,337,y,10,155);
      page.drawRectangle({x:522,y:height-y-10,width:10,height:10,borderWidth:.6,borderOpacity:.6});
    }
  }
  return new Blob([await pdf.save()],{type:'application/pdf'});
}
export async function finishPractice(title,draft,items,signal,submission){
  const explicit=!!submission;
  const manual=new Set(submission?.manual);
  const grading=explicit?items.map((r,i)=>{
    const answers=submission.keys[i+1];
    if(!Array.isArray(answers)||!answers.length||answers.some(k=>!Number.isInteger(k)||k<1||k>r.size)||
       (manual.has(i+1)?!r.conflict&&r.answers.length:r.conflict||answers.join(',')!==r.answers.join(',')))
      throw Error('확인한 정답과 문항이 일치하지 않아요.');
    return {...r,answers,conflict:false};
  }):items;
  const result=practiceGrade(grading,draft.marks,{scoreBlanks:explicit});
  if(explicit&&result.rows.length!==items.length)throw Error('채점할 수 없는 문항이 있어요. 원본을 확인해 주세요.');
  const {rows,wrong,uncertain,details}=result;
  if(!rows.length)throw Error('채점할 답을 먼저 선택해 주세요.');
  const id=await hash(new Blob(['topic practice 1',draft.token]));
  const now=await state(),old=now.worksheets?.find(w=>w.id===id);
  if(old)return {sheet:old,archive:now};
  // Re-read the answers before committing. Never turn a stale key into an
  // incorrect notebook entry, or a deleted original into a replacement paper.
  const resources=await resourcesFor(now);
  const live=new Map([...now.documents,...resources.virtual].map(d=>[d.id,d]));
  const matched=rows.map(r=>{
    const doc=live.get(r.doc.id)||(r.paper&&resources.originalFor(r.paper));
    if(!doc||doc.deleted||doc.subject!==r.subject||r.number>doc.count||
       (r.paper?resources.paperFor(doc)?.contentHash:doc.hash)!==r.content)throw Error('원본이 바뀌었어요. 테마별 기출을 다시 열어 주세요.');
    return {...r,doc};
  });
  const checked=await sheetReadings(now,{refs:matched.map(practiceRef)},{signal,bulkCards:true});
  if(checked.some((row,i)=>practiceAnswer(row).join(',')!==(manual.has(i+1)?items[i]:rows[i]).answers.join(',')))throw Error('정답표가 바뀌었어요. 테마별 기출을 다시 열어 주세요.');
  const file=await answerSheet(title,rows,signal),digest=await hash(file),proofs=await proofKeys();
  const papers=[...new Set(matched.filter(r=>r.doc.bankOnly).map(r=>r.paper))];
  const attemptId=crypto.randomUUID(),created=new Date().toISOString(),writes=[];
  await change(s=>{
    signal?.throwIfAborted();
    if(s.worksheets?.some(w=>w.id===id))return;
    const registered=papers.length?registerCatalogDocuments(s,papers,proofs):null;
    const docs=new Map(s.documents.map(d=>[d.id,d]));
    const refs=matched.map(({doc,paper,number})=>{
      const actual=docs.get(doc.bankOnly?registered.get(paper.id):doc.id);
      if(!actual||actual.deleted||actual.subject!==doc.subject||(!doc.bankOnly&&actual.hash!==doc.hash)||number>actual.count)throw Error('원본 문항을 다시 확인해 주세요.');
      return {doc:actual.id,number};
    });
    // The normal worksheet keeps only wrong and flagged annotations.
    // Preserve every actual choice against the committed serial, even if
    // pending or unanswered questions were skipped in the original run.
    const blanks=[];
    const topicPicks={attempt:attemptId,rows:result.positions.map((i,k)=>{
      const {choice=0,doubt,pencil,blue}=draft.marks[i]||{};
      // Only an explicit theme submission can distinguish confirming the key
      // from manually marking a mistake. Bind it to the committed print order.
      const n=k+1,ref=refs[k];
      if(explicit&&(!draft.origin||draft.origin==='theme')&&manual.has(i+1)&&choice===0&&
         details[n]?.choice===0&&docs.get(ref.doc).subject===draft.subject){
        blanks.push({n,doc:ref.doc,number:ref.number,size:rows[k].size,keys:[...rows[k].answers]});
      }
      return {choice,doubt:!!doubt,keys:rows[k].answers,...(!choice?{omitted:true}:{}),...(manual.has(i+1)?{manual:true}:{}),...(pencil?{pencil:true}:{}),...(blue?{blue:true}:{})};
    })};
    // Keep the number of choices actually printed, in output order. Skipped
    // items need not have the same size as their successor.
    const sizes=result.positions.map((i,k)=>rows[k].size===items[i].size?rows[k].size:undefined);
    if(sizes.every(size=>size===4||size===5))topicPicks.sizes=sizes;
    keepWorksheet(s,{id,title,hash:digest,refs,created,topicPractice:true,practiceRunId:draft.token,topicPicks,
      ...(draft.origin?{practiceOrigin:draft.origin}:{}),attempts:[]});
    const keyOnlyBlanks=blanks.length?{sheet:id,run:draft.token,attempt:attemptId,rows:blanks}:undefined;
    const saved=markWorksheet(s,id,attemptId,'',wrong,true,uncertain,undefined,details,undefined,undefined,keyOnlyBlanks);
    if(draft.pace)saved.pace=remapPace(draft.pace,result.positions);
    writes.push([digest,file]);
  },writes);
  const archive=await state(),sheet=archive.worksheets?.find(w=>w.id===id);
  if(!sheet)throw Error('채점 기록을 확인할 수 없어요. 다시 열어 주세요.');
  return {sheet,archive};
}

export async function printPractice(title,items,signal,status,onGraded){
  const {printable}=await import('./mock-ui.js');
  const questions=items.map(r=>({docId:r.doc.bankOnly?undefined:r.doc.id,p:r.paper||r.doc,number:r.number,themeIds:r.ids.filter(id=>!id.startsWith('category-'))}));
  return printable(questions,()=>!signal.aborted&&status.isConnected,status,title,
    {signal,preserveSources:true,reconstructed:true,topicPaper:true,keepOnOutput:true,onGraded});
}
