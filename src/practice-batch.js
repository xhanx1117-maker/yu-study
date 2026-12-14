import {get,hash,change,digestBytes} from './db.js';
import {loadLibrary} from './export.js';
import {roundPrintCopy} from './round-header.js';
import {selectedFormat,checkSessionOrder} from './session-format.js';
import {practiceDocuments,practiceSection} from './practice-paper.js';
import {matchPracticeSheet} from './practice-learning.js';
import {versionOf} from './practice-versions.js';
import {keepWorksheet} from './worksheet-model.js';
import {setQueueHidden} from './grading-queue.js';

const tick=()=>new Promise(r=>setTimeout(r,0));
const saveOptions={objectsPerTick:32};
const pdfFile=(bytes,title)=>new File([bytes],title.replace(/[\\/:*?"<>|]/g,'_')+'.pdf',{type:'application/pdf'});

function describe({entry,papers}){
  const subjects=papers.map(d=>d.subject),numbering=selectedFormat(subjects)?.numbering;
  if(!numbering||papers.some(d=>entry.papers.get(d.subject)?.id!==d.id))throw Error('인쇄할 회차와 과목을 확인하세요.');
  const refs=papers.flatMap(d=>practiceSection(d).items.map(q=>({doc:d.id,number:q.number})));
  checkSessionOrder(numbering,papers.flatMap(d=>Array(25).fill(d.subject)));
  const names=papers.map(d=>d.subject+(versionOf(d.practicePaper)>1?' '+versionOf(d.practicePaper)+'판':''));
  const title=entry.title+' · '+names.join('·');
  return {title,subjects,numbering,refs,papers};
}

async function append(output,source){
  for(const page of await output.copyPages(source,source.getPageIndices()))output.addPage(page);
}

async function original(doc,PDFDocument,read,signal){
  const file=await read(doc.hash);
  signal.throwIfAborted();
  if(!file)throw Error(doc.title+' 원본 PDF를 찾지 못했어요.');
  const bytes=await file.arrayBuffer();
  if(await digestBytes(bytes)!==doc.hash)
    throw Error(doc.title+' 원본이 달라요. 파일을 다시 가져오세요.');
  signal.throwIfAborted();
  const pdf=await PDFDocument.load(bytes,{updateMetadata:false});
  if(pdf.getPageCount()!==doc.practicePaper.pages)throw Error('문제지 쪽수를 확인하세요.');
  return {pdf,file};
}

// No rasterization. At most one new round is assembled at a time. Single
// subjects reuse the original blob, and the combined export is never archived.
export async function preparePracticeBatch(groups,signal,progress=()=>{},read=k=>get('files',k)){
  if(!groups.length)throw Error('인쇄할 회차와 과목을 선택하세요.');
  const rounds=groups.map(describe),seen=new Set(),refs=[],labels=[];
  const {PDFDocument}=await loadLibrary(),bundle=rounds.length>1?await PDFDocument.create():null;
  for(const [i,round] of rounds.entries()){
    signal.throwIfAborted();
    progress(i+1,rounds.length);
    // Same content should get the same PDF hash and grading ID on two devices.
    // Avoid inserting timestamp metadata into archived round PDFs.
    const multiple=round.papers.length>1,combined=multiple?await PDFDocument.create({updateMetadata:false}):null;
    const names=[];
    for(const doc of round.papers){
      if(seen.has(doc.id))throw Error('같은 과목과 회차가 중복됐어요.');
      seen.add(doc.id);
      const {pdf,file}=await original(doc,PDFDocument,read,signal);
      signal.throwIfAborted();
      if(combined)await append(combined,pdf);
      else{
        round.file=file;round.hash=doc.hash;
        if(bundle)await append(bundle,pdf);
      }
      names.push(...doc.practicePaper.questions.map(q=>doc.subject+' '+q.number+'번 = '+doc.title+' · 원문 '+q.number+'번'));
      await tick();
    }
    if(combined){
      combined.setTitle(round.title);combined.setCreator('Yu: study');combined.setSubject(names.join('\n'));
      round.file=pdfFile(await combined.save(saveOptions),round.title);
      round.hash=await hash(round.file);
      if(bundle)await append(bundle,combined);
    }
    round.id=await hash(new Blob([JSON.stringify([round.hash,round.refs,round.numbering])]));
    refs.push(...round.refs);labels.push(...names);
  }
  signal.throwIfAborted();
  const title=bundle?'창작 모의고사 · '+rounds.length+'회분 · '+refs.length+'문항':rounds[0].title;
  if(bundle){
    bundle.setCreator('Yu: study');bundle.setTitle(title);bundle.setSubject(labels.join('\n'));
  }
  const originalFile=pdfFile(bundle?await bundle.save(saveOptions):rounds[0].file,title);
  const file=await roundPrintCopy(originalFile,rounds.flatMap(r=>r.papers),signal);
  signal.throwIfAborted();
  return {title,file,refs,rounds,subjects:[...new Set(rounds.flatMap(r=>r.subjects))]};
}

export async function storePracticeBatch(batch,signal){
  const writes=[],ids=[],created=new Date().toISOString();
  await change(s=>{
    signal.throwIfAborted();
    const active=new Map(practiceDocuments(s.documents).map(d=>[d.id,d]));
    for(const {title,papers,file,hash,id,numbering,refs} of batch.rounds){
      if(papers.some(d=>active.get(d.id)?.practiceHash!==d.practiceHash))
        throw Error('원본 또는 판본이 변경됐어요. 서재에서 다시 선택하세요.');
      const prior=matchPracticeSheet(s.worksheets,papers);
      if(prior){
        if(!prior.attempts.at(-1)?.confirmed)setQueueHidden(prior,false);
        ids.push(prior.id);continue;
      }
      keepWorksheet(s,{id,title,refs,hash,numbering,created,attempts:[]});
      // A one-subject round shares its stored PDF with the immutable document.
      if(papers.length>1)writes.push([hash,file]);
      ids.push(id);
    }
  },writes);
  return ids;
}

export async function batchKey(batch,signal){
  const {sessionKey}=await import('./session-key.js');
  const {PDFDocument}=await loadLibrary(),out=await PDFDocument.create(),labels=[];
  const title=batch.title+' · 정답표';
  for(const round of batch.rounds){
    signal.throwIfAborted();
    const entries=round.papers.flatMap(d=>d.practicePaper.questions.map(q=>({digit:q.answer})));
    const file=await sessionKey(round,round.title+' · 정답표',entries);
    const source=await PDFDocument.load(await file.arrayBuffer());
    await append(out,source);
    labels.push(...source.getSubject().split('\n').map(line=>round.title+' · '+line));
    await tick();
  }
  out.setTitle(title);out.setCreator('Yu: study');out.setSubject(labels.join('\n'));
  signal.throwIfAborted();
  return pdfFile(await out.save(saveOptions),title);
}
