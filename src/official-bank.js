import {openZip} from './archive-zip.js';
import {change, exclusive, get, digestBytes, state} from './db.js';
import {bankHashes, bankSource, checkCatalog, checkQuestions, mergeCatalog} from './official-model.js';
import {materialKind} from './materials.js';
import {resourceIndex} from './study-resources.js';
import {withPublishedAnswers} from './official-corrections.js';
import {partitionEdition,restorePartition} from './official-law-partition.js';
import {ratingTableEdition,ratingTableRows} from './official-rating-table.js';
import {remediesEdition,restoreRemedies} from './official-law-remedies.js';
import {publishedEdition,bindReadingEvidence,compareReadingOriginals} from './published-reading.js';
import {isNoticeEntry,matchesNoticeOriginal,validNoticeCatalog} from './official-notice.js';

export async function importBank(file, progress = () => {}) {
  return exclusive(async () => {
    const entries = await openZip(file), byPath = new Map(entries.map(e => [e.path,e]));
    const index = byPath.get('catalog.json');
    if (!index || index.size > 6 * 1024 * 1024 || byPath.size !== entries.length) throw Error('공식 문제은행 ZIP을 선택하세요.');
    const manifest=await index.blob('application/json'),catalog=JSON.parse(await manifest.text());
    const notice=catalog.format==='yu-study-mpm-notice';
    if (notice ? !validNoticeCatalog(catalog,await digestBytes(await manifest.arrayBuffer())) :
      catalog.format !== 'yu-study-mpm' || catalog.version !== 1 || catalog.source !== bankSource) throw Error('지원하지 않는 문제은행 형식입니다.');
    const papers = checkCatalog(catalog.papers);
    if(!notice&&papers.some(isNoticeEntry))throw Error('별도 시험 공고의 검증된 패키지를 선택하세요.');
    function requireNoticeOriginal(s){
      if(notice&&!s.documents.some(d=>!d.deleted&&materialKind(d)==='문제지'&&matchesNoticeOriginal(d,papers[0])))
        throw Error('별도 시험 공고와 일치하는 원본 문제지를 자료실에서 먼저 확인하세요.');
    }
    const current=await state(),initial=current.officialPapers||[];
    requireNoticeOriginal(current);
    mergeCatalog(initial,papers);
    const known = new Set(initial.map(p => p.id));
    const pending = papers.filter(p => !known.has(p.id));
    for (const p of pending) {
      for (const key of bankHashes(p)) {
        const entry = byPath.get('assets/' + key);
        if (!entry || entry.error || entry.size > 64 * 1024 * 1024) throw Error('문제은행에 필요한 원본이 누락되었거나 너무 큽니다.');
      }
    }
    const verified = new Set();
    for (let start = 0; start < pending.length; start += 6) {
      const batch = pending.slice(start, start + 6), files = new Map();
      for (const p of batch) {
        for (const key of bankHashes(p)) {
          const isQuestions = key === p.contentHash,isEvidence=key===p.officialEvidenceHash;
          if (!isQuestions && (verified.has(key) || files.has(key))) continue;
          const existing = await get('files',key);
          const blob = existing || await byPath.get('assets/' + key).blob(isQuestions?'application/json':isEvidence?'application/octet-stream':'application/pdf');
          const bytes=await blob.arrayBuffer(),decoder=new TextDecoder();
          if (await digestBytes(bytes) !== key) throw Error('문제은행 원본 해시 불일치 · ' + p.title);
          if (isQuestions) checkQuestions(p,JSON.parse(decoder.decode(bytes)));
          else if (!isEvidence&&!decoder.decode(new Uint8Array(bytes,0,Math.min(1024,bytes.byteLength))).includes('%PDF-')) throw Error('문제은행 PDF 형식 오류');
          // Files providers can release a picked ZIP after its input is reset.
          if (!existing) files.set(key,new Blob([bytes],{type:isQuestions?'application/json':isEvidence?'application/octet-stream':'application/pdf'}));
          verified.add(key);
        }
      }
      await change(s => {
        requireNoticeOriginal(s);
        s.officialPapers = mergeCatalog(s.officialPapers || [],batch);
        if(notice){
          for(const d of s.documents){
            if(!d.deleted&&materialKind(d)==='문제지'&&matchesNoticeOriginal(d,batch[0])&&!d.countKnown&&!d.countLocked)
              d.count=batch[0].count;
          }
        }
      }, [...files]);
      progress(Math.min(start+batch.length,pending.length),pending.length);
    }
    return {added:pending.length,existing:papers.length-pending.length};
  });
}

const questionCache=new Map();
export async function bankQuestions(paper,{verifyReading=false,notes}={}){
  const repair=partitionEdition(paper),rating=ratingTableEdition(paper),remedies=remediesEdition(paper);
  const reading=publishedEdition(paper);
  const key=paper.id+'|'+paper.contentHash+(repair||rating||remedies?'|printed':'')+(reading?'|reading':'');
  let entry=questionCache.get(key);
  if(entry)questionCache.delete(key);
  else entry=(async()=>{
    const blob=await get('files',paper.contentHash);
    if(!blob)throw Error('저장된 문항 자료가 없습니다. 전체 백업을 확인하세요.');
    const rows=checkQuestions(paper,JSON.parse(await blob.text()));
    if(repair||rating||remedies){
      const keys=[paper.contentHash,paper.pdfHash,...(repair||remedies?[paper.answerHash]:[])];
      const assets=[blob,...await Promise.all(keys.slice(1).map(k=>get('files',k)))];
      const verified=await Promise.all(assets.map(async (v,i)=>!!v&&await digestBytes(await v.arrayBuffer())===keys[i]));
      if(verified.every(Boolean)){
        if(remedies)return restoreRemedies(paper,rows);
        return repair?restorePartition(rows):ratingTableRows(rating,rows);
      }
      if(questionCache.get(key)===entry)questionCache.delete(key);
    }
    const visible=withPublishedAnswers(paper,rows);
    if(reading){
      const keys=[paper.contentHash,paper.pdfHash,paper.answerHash];
      const assets=[blob,...await Promise.all(keys.slice(1).map(k=>get('files',k)))];
      const verified=await Promise.all(assets.map(async (asset,i)=>asset&&await digestBytes(await asset.arrayBuffer())===keys[i]));
      if(verified.every(Boolean))bindReadingEvidence(reading,visible);
      else if(questionCache.get(key)===entry)questionCache.delete(key);
    }
    return visible;
  })();
  questionCache.set(key,entry);
  if(questionCache.size>24)questionCache.delete(questionCache.keys().next().value);
  let rows;
  try{rows=await entry}catch(e){if(questionCache.get(key)===entry)questionCache.delete(key);throw e}
  if(!verifyReading)return rows;
  const verifyFiles=async()=>{
    const keys=[paper.contentHash,paper.pdfHash,paper.answerHash];
    const matches=await Promise.all(keys.map(async key=>{
      const blob=await get('files',key);
      return Boolean(blob&&await digestBytes(await blob.arrayBuffer())===key);
    }));
    return matches.every(Boolean);
  };
  return compareReadingOriginals(paper,rows,notes??(async()=>(await state()).studyNotes),verifyFiles,digestBytes);
}

function linkOfficialAnswer(s,doc,paper){
  if(!paper.answerHash||doc.answerId||doc.answerIds!==undefined||doc.autoLink===false)return;
  let answer=s.documents.find(d=>d.hash===paper.answerHash);
  if(answer&&(answer.deleted||materialKind(answer)!=='정답지'||answer.autoLink===false||answer.authority==='비공식'))return;
  if(!answer){
    const peers=s.officialPapers.filter(p=>p.answerHash===paper.answerHash);
    const subs=[...new Set(peers.map(p=>p.subject))],forms=[...new Set(peers.map(p=>p.form))];
    answer={id:crypto.randomUUID(),hash:paper.answerHash,created:new Date().toISOString(),title:paper.year+' '+paper.exam+' 공식 최종 정답',
      subject:paper.subject,year:paper.year,exam:paper.exam,count:paper.count,type:'정답지',combined:subs.length>1,answerSubjects:subs,
      forms,answerEdition:'최종',authority:'공식',classificationLocked:true,officialAnswer:true};
    s.documents.push(answer);
  }
  doc.answerIds=[answer.id];
}

export async function registerBankPapers(papers,signal) {
  if (!papers.length) return new Map();
  let ids;
  const {proofKeys} = await import('./resource-store.js');
  const proofs = await proofKeys();
  await change(s=>{
    signal?.throwIfAborted();
    ids=registerCatalogDocuments(s,papers,proofs);
  });
  return ids;
}

export function registerCatalogDocuments(s,papers,proofs,questionRows){
  const ids=new Map();
  const resources = resourceIndex(s,proofs);
  const claimed = new Map(s.documents.filter(d => d.officialPaperId).map(d => [d.officialPaperId,d]));
  for (const snapshot of papers) {
    const paper = resources.byPaper.get(snapshot.id);
    if (!paper || paper.contentHash !== snapshot.contentHash || paper.pdfHash !== snapshot.pdfHash)
      throw Error('문제은행이 변경되었습니다. 문항을 다시 확인하세요.');
    if (!paper.pdfHash) throw Error(paper.title+' · 이 책형의 원본 문제지 PDF가 없습니다.');
    if (ids.has(paper.id)) continue;

    let doc = resources.originalFor(paper);
    if (doc) {
      doc.officialPaperId = paper.id;
      if (!doc.countLocked && !doc.countKnown) doc.count = Math.max(doc.count,paper.count);
    } else {
      if(isNoticeEntry(paper))throw Error('별도 시험 공고와 일치하는 원본 문제지가 자료실에 없습니다.');
      const caption = [paper.title,paper.form && paper.form+'책형'].filter(Boolean).join(' · ');
      if (resources.trashedPapers.has(paper.id) || claimed.get(paper.id)?.deleted)
        throw Error(caption+' · 자료실 휴지통에서 이 시험지를 복구한 뒤 다시 여세요.');
      if (claimed.has(paper.id))
        throw Error(caption+' · 자료실에서 ‘'+claimed.get(paper.id).title+'’의 과목·시험 정보와 문항 수를 확인하세요.');

      // The catalog names the PDF for this exam, subject and booklet. Share its
      // immutable bytes, but never take the study ID or crops of an unrelated card.
      const id = crypto.randomUUID(), session = crypto.randomUUID(), created = new Date().toISOString();
      doc = {id,session,created,hash:paper.pdfHash,officialPaperId:paper.id,title:paper.title,
        subject:paper.subject,exam:paper.exam,year:paper.year,form:paper.form,count:paper.count,
        filename:paper.title+' '+paper.form+'.pdf',type:'기출문제지',classificationLocked:true,countLocked:true,favorite:false};
      const card=s.libraryCards?.find(c=>c.id===paper.id);
      if(card){doc.favorite=!!card.favorite;doc.libraryHidden=!!card.libraryHidden}
      s.documents.push(doc);
      s.sessions.push({id:session,doc:id,date:created});
      if (!s.examTypes.includes(paper.exam)) s.examTypes.push(paper.exam);
    }
    if(paper.track==='psat-verbal'){
      Object.assign(doc,{track:paper.track,section:paper.section});
      if(paper.date&&!doc.date)doc.date=paper.date;
      if(paper.agency&&!doc.agency)doc.agency=paper.agency;
      const rows=questionRows?.get(paper.id);
      if(rows){
        const regionMap=doc.detected??={};
        for(const q of rows){
          const current=regionMap[q.number],regions=q.reviewedRegions||q.originalRegions;
          if(regions?.length&&(!current||current.psatAuto&&q.reviewedRegions))regionMap[q.number]={regions,text:q.parts.filter(Boolean).join('\n'),psatAuto:!q.reviewedRegions};
        }
        if(rows.every(q=>regionMap[q.number]?.regions?.length))doc.scanned=true;
      }
    }
    linkOfficialAnswer(s,doc,paper);
    ids.set(paper.id,doc.id);
  }
  return ids;
}

export async function registerBankPaper(paper) {
  return (await registerBankPapers([paper])).get(paper.id);
}
