import {state,transaction,exclusive,get,hash,digestBytes} from './db.js';
import {openZip} from './archive-zip.js';
import {bankQuestions} from './official-bank.js';
import {isNoticeEntry} from './official-notice.js';
import {detachedFinalKey,sharedOriginal} from './official-corrections.js';
import {resourcesFor,proofKeys} from './resource-store.js';
import {resourceIndex} from './study-resources.js';
import {materialIndex} from './materials.js';
import {localAnswers} from './reading-answers.js';
import {heldFinalRow} from './held-final-keys.js';
import {inlineEnglishHtmlKey} from './official-html-key.js';
import {olderEnglishHtmlKey} from './older-english-html-key.js';
import {ratingTableEdition,ratingTableHtmlKey} from './official-rating-table.js';
import {regionRecord} from './region-records.js';
import {captureEdits,markEdits} from './replica.js';
import {packageItems,boundExplanation,replacementKeys,retiredNotes,sharedDirectionFrom} from './personal-model.js';
import {cleanDocuments,dedicatedSolution,persistJournal} from './personal-recovery.js';

const maxBytes=12*1024*1024;
async function batchFiles(file){
  if(/\.zip$/i.test(file.name)){
    const zip=await openZip(file),batches=zip.filter(e=>/^batches\/[^/]+\.json$/i.test(e.path));
    if(!batches.length||batches.length>2000||new Set(batches.map(e=>e.path)).size!==batches.length||batches.some(e=>e.size>maxBytes||e.error))throw Error('ZIP 안의 batches/*.json 해설 배치를 확인하세요.');
    const proofs=new Map();
    for(const entry of zip){
      const match=/^proofs\/([a-f0-9]{64}\.(?:pdf|html))$/.exec(entry.path);
      if(!match)continue;
      if(entry.error||entry.size>maxBytes||proofs.has(match[1]))throw Error('동봉한 최종정답 자료의 크기 또는 중복을 확인하세요.');
      proofs.set(match[1],entry);
    }
    return {batches:batches.map(e=>({name:e.path,load:async()=>packageItems(JSON.parse(await (await e.blob('application/json')).text()))})),proofs};
  }
  if(file.size>maxBytes)throw Error('JSON은 배치당 12 MB까지 지원합니다. 여러 배치는 ZIP으로 묶어 주세요.');
  return {batches:[{name:file.name,load:async()=>packageItems(JSON.parse(await file.text()))}],proofs:new Map()};
}
const later=()=>new Promise(resolve=>setTimeout(resolve,0));
const label=id=>typeof id==='string'?id.slice(0,240):'ID 미확인';
const regionKey=d=>'auto-regions:'+d.id+':'+d.hash;
function localRecord(doc,question,external){
  return regionRecord(external?{...doc,detected:{...external,...doc.detected}}:doc,question);
}
function sourceLookup(s,index,proofs){
  const docs=new Map(s.documents.filter(d=>!d.deleted).map(d=>[d.id,d])),qs=new Map(s.questions.map(q=>[q.id,q]));
  let lastPaper,rows,answerDoc,answers,groups,externalRegions;
  const matchedFiles=new Map();
  const matchedProofs=new Map();
  async function matchesFile(key){
    if(!key)return false;
    if(!matchedFiles.has(key)){
      const blob=await get('files',key);matchedFiles.set(key,Boolean(blob&&await hash(blob)===key));
    }
    return matchedFiles.get(key);
  }
  async function matchesPackagedProof(key,extension){
    const filename=key+'.'+extension;
    if(!proofs.has(filename))return false;
    if(!matchedProofs.has(filename))matchedProofs.set(filename,await hash(await proofs.get(filename).blob('application/octet-stream'))===key);
    return matchedProofs.get(filename);
  }
  async function matchesFinalKey(key,detached){
    return await matchesFile(key)||Boolean(detached&&await matchesPackagedProof(key,'pdf'));
  }
  return async (id,item)=>{
    const question=qs.get(id)||index.localSlotFor(id),doc=question&&docs.get(question.doc);
    const m=typeof id==='string'&&/^(PRB-[A-F0-9]{16})-Q([1-9]\d*)$/.exec(id);
    const paper=m?index.byPaper.get(m[1]):doc&&index.paperFor(doc);
    if(paper&&!index.trashedPapers.has(paper.id)){
      if(isNoticeEntry(paper)&&!index.originalFor(paper))return;
      if(lastPaper!==paper.id){rows=new Map((await bankQuestions(paper)).map(r=>[r.number,r]));lastPaper=paper.id}
      const row=rows.get(m?Number(m[2]):question.number);
      if(!row)return;
      const peer=paper.pdfHash?null:sharedOriginal(paper,row.number,index);
      const sourceFileHash=paper.pdfHash||(peer&&item.sourceFileHash===peer.pdfHash&&await matchesFile(peer.pdfHash)?peer.pdfHash:'');
      const detached=item.onlyIfMissing===true&&detachedFinalKey(paper,row);
      const answerPdfHash=paper.answerHash||detached||'';
      const publishedNoAnswer=Boolean(detached&&id===row.id&&row.answer==='정답없음'&&await matchesFile(paper.contentHash));
      const rating=ratingTableEdition(paper);
      const ratingQuestion=rating&&row.number===rating.number;
      const olderProof=item.officialHtmlEvidence&&id===row.id&&await olderEnglishHtmlKey(paper,row,item);
      const htmlKey=item.officialHtmlEvidence&&id===row.id&&(ratingQuestion?
        ratingTableHtmlKey(rating,row,item):(inlineEnglishHtmlKey(paper,row,item)||olderProof?.html));
      const verifiedHtml=htmlKey&&await matchesFile(paper.contentHash)&&await matchesFile(paper.pdfHash)&&await matchesPackagedProof(htmlKey,'html');
      if(ratingQuestion&&!verifiedHtml)return;
      return {id,paperId:paper.id,officialId:row.id,number:row.number,form:paper.form,subject:paper.subject,parts:row.parts,
          ...(verifiedHtml&&olderProof?.printedNumbers?{printedChoiceNumbers:olderProof.printedNumbers}:{}),
        sharedDirection:row.warnings?.includes('NO_STEM')&&Number.isSafeInteger(item.sharedDirection?.first)?
          sharedDirectionFrom(rows.get(item.sharedDirection.first-1),row.number):null,
        originalRequired:!!(row.visual||row.warnings?.length),answer:row.answer,answerStatus:verifiedHtml?'공식 최종 정답':row.status,sourceFileHash,publishedNoAnswer,
        warnings:row.warnings,crosscheck:row.crosscheck,answerConflict:row.answerConflict,answerSource:row.source,answerPdfHash,hasMatchedOriginals:row.status==='검토 필요'&&item.answerReviewed===true&&
          item.answerPdfHash===answerPdfHash&&item.sourceFileHash===sourceFileHash&&await matchesFile(sourceFileHash)&&await matchesFinalKey(answerPdfHash,detached),
        guard:{bank:paper.id,contentHash:paper.contentHash,answerHash:paper.answerHash||'',pdfHash:paper.pdfHash||'',form:paper.form,subject:paper.subject,
          ...(detached||verifiedHtml?{detachedEdition:{examId:paper.examId,sourceExam:paper.sourceExam,year:paper.year,count:paper.count,available:paper.available,
            ...(ratingQuestion||olderProof?{subjectCode:paper.subjectCode}:{})}}:{}),
          ...(peer&&sourceFileHash?{sharedPdf:sourceFileHash,number:row.number}:{}),...(doc?{doc:doc.id,localHash:doc.hash}:{})}};
    }
    if(!doc||!question||index.holds.has(doc.id))return;
    if(answerDoc!==doc.id){
      groups??=materialIndex(s.documents);
      answers=await localAnswers(doc,groups.groups.get(doc.id));
      externalRegions=doc.externalRegions?await get('meta',regionKey(doc)):null;
      answerDoc=doc.id;
    }
    const group=groups.groups.get(doc.id),keyFile=group?.answers[0];
    const key=answers.get(question.number);
    const record=localRecord(doc,question,externalRegions);
    const final=item.onlyIfMissing===true&&heldFinalRow(doc,group);
    if(final&&item.answerPdfHash===final.hash&&record.text&&await matchesFile(doc.hash)&&await matchesFinalKey(final.hash,true)){
      return {id,paperId:doc.id,number:question.number,form:doc.form||'',subject:doc.subject,text:record.text,sourceFileHash:doc.hash,
        answer:final.answers[question.number-1],answerStatus:'공식 최종 정답',guard:{doc:doc.id,localHash:doc.hash,form:doc.form||'',
          subject:doc.subject,text:record.text,externalRegions:doc.externalRegions?regionKey(doc):null,heldFinal:final.hash,key:keyFile?.hash||''}};
    }
    if(!key||!record.text||!keyFile||item.answerPdfHash&&item.answerPdfHash!==keyFile.hash||
      !await matchesFile(doc.hash)||!await matchesFile(keyFile.hash))return;
    return {id,paperId:doc.id,number:question.number,form:doc.form||'',subject:doc.subject,text:record.text,sourceFileHash:doc.hash,
      answer:key.answer,answerStatus:key.status,guard:{doc:doc.id,localHash:doc.hash,form:doc.form||'',subject:doc.subject,text:record.text,
        externalRegions:doc.externalRegions?regionKey(doc):null,key:keyFile.hash}};
  };
}
function legacyFingerprint(s,ids,canonical){
  const result=new Map();
  for(const n of s.studyNotes||[])if(n.kind==='explanation'){
    for(const key of new Set([...(n.questionIds||[]),...(n.officialIds||[])].map(canonical)))if(ids.has(key)){
      if(!result.has(key))result.set(key,[]);
      result.get(key).push([n.id,n.revision||n.updated||n.body]);
    }
  }
  for(const q of s.questions)if(q.solution){
    const key=canonical(q.id);if(ids.has(key)){
      if(!result.has(key))result.set(key,[]);result.get(key).push([q.id,q.solution]);
    }
  }
  return new Map([...result].map(([k,v])=>[k,JSON.stringify(v.sort((a,b)=>a[0].localeCompare(b[0])))]));
}
export async function inspectPersonalPackage(file,{signal,retryIds,progress=()=>{}}={}){
  const {batches:files,proofs}=await batchFiles(file),s=await state(),index=await resourcesFor(s),sourceFor=sourceLookup(s,index,proofs);
  const seen=new Set(),duplicates=new Set(),issues=[],retryable=new Set(),batches=[];
  const canonical=replacementKeys(s,index),allKeys=new Set(),present=new Map((s.studyNotes||[]).map(n=>[n.id,n]));
  const encoder=new TextEncoder();
  const issue=(id,error)=>{issues.push(label(id)+' · '+error.message);if(typeof id==='string')retryable.add(id)};
  for(const [i,batch] of files.entries()){
    signal?.throwIfAborted();progress(i,files.length,batch.name);
    const rows=await batch.load(),prepared=[],pending=[];
    // Keep source checks in booklet order. Only independent SHA-256 operations
    // run together, so the browser need not deliver one crypto callback per turn.
    async function finishIds(){
      if(!pending.length)return;
      const ids=await Promise.allSettled(pending.map(async ({note,guard})=>{
        const input=JSON.stringify([note,guard.bank||'',guard.contentHash||guard.localHash]);
        return digestBytes(encoder.encode(input));
      }));
      signal?.throwIfAborted();
      for(const [j,result] of ids.entries()){
        const row=pending[j];
        if(result.status==='rejected'){issue(row.id,result.reason);continue}
        row.note.id=result.value;
        if(!row.guard.bank)row.note.localPaperHash=row.guard.localHash;
        prepared.push(row);allKeys.add(row.key);
      }
      pending.length=0;
    }
    for(const item of rows){
      signal?.throwIfAborted();const id=item?.questionIds?.[0],key=canonical(id);
      if(seen.has(key)){duplicates.add(key);if(!retryIds||retryIds.has(id))issues.push(label(id)+' · 같은 패키지에 문항 중복');continue}
      seen.add(key);
      if(retryIds&&!retryIds.has(id))continue;
      try{
        const source=await sourceFor(id,item),note=boundExplanation(item,source);
        pending.push({key,id,onlyIfMissing:item.onlyIfMissing===true,note,guard:source.guard});
      }catch(e){issue(id,e)}
      if(pending.length===8)await finishIds();
    }
    await finishIds();
    batches.push(prepared);await later();
  }
  let added=0,duplicate=0,changed=0;
  const signatures=legacyFingerprint(s,allKeys,canonical);
  const storedExplanations=(s.studyNotes||[]).filter(n=>n.kind==='explanation');
  const existingTexts=new Set(storedExplanations.flatMap(n=>[...(n.questionIds||[]),...(n.officialIds||[])].map(canonical)));
  for(const q of s.questions)if(q.solution?.text?.trim())existingTexts.add(canonical(q.id));
  const editedKeys=new Set(storedExplanations.filter(n=>n.editedByUser||n.origin==='사용자')
    .flatMap(n=>[...(n.questionIds||[]),...(n.officialIds||[])].map(canonical)));
  for(const rows of batches)for(const row of rows){
    row.held=duplicates.has(row.key);if(row.held){issues.push(label(row.id)+' · 같은 패키지에 문항 중복');continue}
    if(editedKeys.has(row.key)&&!present.has(row.note.id)){
      row.held=true;issues.push(label(row.id)+' · 직접 수정한 해설을 유지합니다.');continue;
    }
    row.expected=signatures.get(row.key)||'';
    if(present.has(row.note.id))duplicate++;
    else if(row.onlyIfMissing&&existingTexts.has(row.key)){
      row.held=true;issues.push(label(row.id)+' · 이미 등록된 문항 해설을 유지합니다.');
    }
    else if(row.expected&&!row.onlyIfMissing)changed++;
    else added++;
  }
  progress(files.length,files.length,'확인 완료');
  return {batches,issues,added,duplicate,changed,retryable};
}
function assertCurrent(s,index,row,regions){
  const g=row.guard,doc=g.doc&&s.documents.find(d=>d.id===g.doc&&!d.deleted);
  const q=doc&&(s.questions.find(q=>q.id===row.id)||index.localSlotFor(row.id));
  if(g.doc&&(!doc||doc.hash!==g.localHash||!q||q.doc!==g.doc))throw Error('원본 시험지 연결이 변경되었습니다.');
  if(g.bank){
    const p=index.byPaper.get(g.bank);
    if(p&&isNoticeEntry(p)&&!index.originalFor(p))throw Error('대조한 별도 시험 공고의 원본 연결이 변경되었습니다.');
    if(g.detachedEdition&&Object.entries(g.detachedEdition).some(([key,value])=>p?.[key]!==value))throw Error('대조한 최종정답표의 시행 회차가 변경되었습니다.');
    if(g.sharedPdf&&(!p||sharedOriginal(p,g.number,index)?.pdfHash!==g.sharedPdf))throw Error('검증된 공통 시험지 연결이 변경되었습니다.');
    if(!p||index.trashedPapers.has(p.id)||p.contentHash!==g.contentHash||(p.pdfHash||'')!==g.pdfHash||
      (p.answerHash||'')!==g.answerHash||p.form!==g.form||p.subject!==g.subject||doc&&index.paperFor(doc)?.id!==p.id)throw Error('공식 원문·책형 또는 정답 판본이 변경되었습니다.');
  }else{
    const group=materialIndex(s.documents).groups.get(doc.id),key=group?.answers[0];
    const sameKey=g.heldFinal?heldFinalRow(doc,group)?.hash===g.heldFinal&&(key?.hash||'')===g.key:
       !group?.status.answers.needsReview&&group?.answers.length===1&&key.hash===g.key&&key.authority==='공식'&&key.answerEdition==='최종';
    if(index.paperFor(doc)||index.holds.has(doc.id)||doc.subject!==g.subject||(doc.form||'')!==g.form||
       Boolean(doc.externalRegions)!==Boolean(g.externalRegions)||localRecord(doc,q,regions.get(g.externalRegions)).text!==g.text||
       !sameKey)throw Error('로컬 원문·선지 또는 정답 연결이 변경되었습니다.');
  }
}
export async function applyPersonalPackage(plan,{signal,progress=()=>{}}={}){
  return exclusive(async()=>{
    const proofs=await proofKeys(),answerProofs=new Map(),heldPdfs=new Set(),result={added:0,duplicate:0,removedNotes:0,removedTexts:0,removedDocuments:0,preservedDocuments:0,held:plan.issues.length};
    const hasCompanions=(await state()).documents.some(d=>d.type==='해설지');
    for(const [i,batch] of plan.batches.entries()){
      signal?.throwIfAborted();const rows=batch.filter(row=>!row.held);
      if(!rows.length)continue;
      if(hasCompanions)for(const key of new Set(rows.map(r=>r.guard.answerHash).filter(Boolean)))if(!answerProofs.has(key)){
        const bytes=await get('files',key);answerProofs.set(key,Boolean(bytes&&await hash(bytes)===key));
      }
      const changes=await transaction(['meta','files'],'readwrite',(stores,read,done)=>{
        const regions=new Map();
        for(const key of new Set(rows.map(r=>r.guard.externalRegions).filter(Boolean)))read(stores.meta.get(key),data=>regions.set(key,data));
        read(stores.meta.get('bulk:active'),bulk=>read(stores.meta.get('archive'),s=>{
        if(!s)throw Error('이 기기에 대상 시험을 먼저 등록하세요.');
        const index=resourceIndex(s,proofs),canonical=replacementKeys(s,index),notes=s.studyNotes??=[],existing=new Map(notes.map(n=>[n.id,n]));
        const signatures=legacyFingerprint(s,new Set(rows.map(r=>r.key)),canonical),incoming=[],held=[];
        for(const row of rows){
          if(existing.has(row.note.id))continue;
          try{
            assertCurrent(s,index,row,regions);
            if((signatures.get(row.key)||'')!==row.expected)throw Error('확인 후 기존 해설이 변경되었습니다.');
            incoming.push(row);
          }catch(e){held.push(row.id+' · '+e.message);plan.retryable.add(row.id)}
        }
        const stats={added:incoming.length,duplicate:rows.length-incoming.length-held.length,removedNotes:0,removedTexts:0,removedDocuments:0,preservedDocuments:0,held:held.length};
        if(!incoming.length){done({stats,held});return}
        const at=new Date().toISOString();
        if(incoming.every(row=>row.onlyIfMissing)){
          for(const {note} of incoming)notes.push({...note,revision:note.id,parents:[],created:at,updated:at});
          stores.meta.put(s,'archive');done({stats,held});return;
        }
        const before=captureEdits(s),journal={id:crypto.randomUUID(),at,notes:[],questions:[],links:[],documents:[],emptySessions:[],added:[]};
        // Supplemental items may add a note, but never retire an existing note or its source PDF.
        const newKeys=new Set(incoming.filter(r=>!r.onlyIfMissing).map(r=>r.key)),covered=new Set(notes.filter(n=>n.personalExplanation&&!n.hiddenAt).flatMap(n=>[...n.questionIds,...(n.officialIds||[])].map(canonical)));
        for(const k of newKeys)covered.add(k);
        const obsolete=new Set(retiredNotes(notes,covered,canonical).filter(n=>[...n.questionIds,...(n.officialIds||[])].some(id=>newKeys.has(canonical(id)))));
        for(const n of notes)if(n.personalExplanation&&!n.editedByUser&&[...n.questionIds,...(n.officialIds||[])].some(id=>newKeys.has(canonical(id))))obsolete.add(n);
        journal.notes=[...obsolete];s.studyNotes=notes.filter(n=>!obsolete.has(n));
        for(const {note} of incoming){
          const n={...note,revision:note.id,parents:[],created:at,updated:at};
          s.studyNotes.push(n);journal.added.push({id:n.id,revision:n.revision});
        }
        const docs=new Map(s.documents.map(d=>[d.id,d]));
        for(const q of s.questions)if(q.solution&&newKeys.has(canonical(q.id))){
          const old=q.solution,after={...old},linked=docs.get(old.doc);
          const detach=dedicatedSolution(linked)&&answerProofs.get(index.local.get(q.doc)?.p.answerHash);
          if(!detach)continue;
          delete after.doc;delete after.page;
          journal.questions.push({id:q.id,before:old,after,...(detach?{detachedHash:linked.hash}:{})});q.solution=after;
        }
        const heldDocuments=cleanDocuments(s,index,covered,newKeys,canonical,journal,answerProofs,Boolean(bulk));
        stats.removedDocuments=journal.documents.length;stats.removedNotes=journal.notes.length;
        markEdits(s,before);persistJournal(stores,read,s,journal);stores.meta.put(s,'archive');done({stats,held,heldDocuments:[...heldDocuments],removedPdfs:journal.documents.map(d=>d.id)});
        }));
      });
      if(changes.held.length)plan.issues.push(...changes.held);
      for(const key of Object.keys(result))result[key]+=changes.stats[key]||0;
      for(const id of changes.heldDocuments||[])heldPdfs.add(id);
      for(const id of changes.removedPdfs||[])heldPdfs.delete(id);
      result.preservedDocuments=heldPdfs.size;
      progress(i+1,plan.batches.length,result);await later();
    }
    return result;
  });
}
