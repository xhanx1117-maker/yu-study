import {openZip} from './archive-zip.js';
import {change, exclusive, get, digestBytes, state} from './db.js';
import {bankHashes, bankSource, checkCatalog, checkQuestions, mergeCatalog} from './official-model.js';
import {materialKind} from './materials.js';
import {resourceIndex} from './study-resources.js';

export async function importBank(file, progress = () => {}) {
  return exclusive(async () => {
    const entries = await openZip(file), byPath = new Map(entries.map(e => [e.path,e]));
    const index = byPath.get('catalog.json');
    if (!index || index.size > 6 * 1024 * 1024 || byPath.size !== entries.length) throw Error('공식 문제은행 ZIP을 선택하세요.');
    const catalog = JSON.parse(await (await index.blob('application/json')).text());
    if (catalog.format !== 'yu-study-mpm' || catalog.version !== 1 || catalog.source !== bankSource) throw Error('지원하지 않는 문제은행 형식입니다.');
    const papers = checkCatalog(catalog.papers);
    const initial = (await state()).officialPapers || [];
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
          const isQuestions = key === p.contentHash;
          if (!isQuestions && (verified.has(key) || files.has(key))) continue;
          const existing = await get('files',key);
          const blob = existing || await byPath.get('assets/' + key).blob(isQuestions?'application/json':'application/pdf');
          const bytes=await blob.arrayBuffer(),decoder=new TextDecoder();
          if (await digestBytes(bytes) !== key) throw Error('문제은행 원본 해시 불일치 · ' + p.title);
          if (isQuestions) checkQuestions(p,JSON.parse(decoder.decode(bytes)));
          else if (!decoder.decode(new Uint8Array(bytes,0,Math.min(1024,bytes.byteLength))).includes('%PDF-')) throw Error('문제은행 PDF 형식 오류');
          // Files providers can release a picked ZIP after its input is reset.
          if (!existing) files.set(key,new Blob([bytes],{type:isQuestions?'application/json':'application/pdf'}));
          verified.add(key);
        }
      }
      await change(s => { s.officialPapers = mergeCatalog(s.officialPapers || [],batch); }, [...files]);
      progress(Math.min(start+batch.length,pending.length),pending.length);
    }
    return {added:pending.length,existing:papers.length-pending.length};
  });
}

const questionCache=new Map();
export async function bankQuestions(paper){
  const key=paper.id+'|'+paper.contentHash;
  let entry=questionCache.get(key);
  if(entry)questionCache.delete(key);
  else entry=(async()=>{
    const blob=await get('files',paper.contentHash);
    if(!blob)throw Error('저장된 문항 자료가 없습니다. 전체 백업을 확인하세요.');
    return checkQuestions(paper,JSON.parse(await blob.text()));
  })();
  questionCache.set(key,entry);
  if(questionCache.size>24)questionCache.delete(questionCache.keys().next().value);
  try{return await entry}catch(e){if(questionCache.get(key)===entry)questionCache.delete(key);throw e}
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

export async function registerBankPaper(paper) {
  if (!paper.pdfHash) throw Error('이 책형의 원본 문제지 PDF가 없습니다.');
  const {proofKeys}=await import('./resource-store.js');
  const proofs=await proofKeys();
  let opened;
  await change(s => {
    const live = s.officialPapers?.find(p => p.id === paper.id);
    if (!live || live.contentHash !== paper.contentHash) throw Error('문제은행이 변경되었습니다. 다시 열어 주세요.');
    const resources=resourceIndex(s,proofs);
    const existing=resources.originalFor(paper);
    if(existing){
      existing.officialPaperId=paper.id;
      if(!existing.countLocked&&!existing.countKnown)existing.count=Math.max(existing.count,paper.count);
      linkOfficialAnswer(s,existing,paper);
      opened=existing.id;
      return;
    }
    const same=s.documents.filter(d=>d.hash===paper.pdfHash);
    if(same.some(d=>d.deleted&&(!d.officialPaperId||d.officialPaperId===paper.id)))throw Error('같은 원본이 자료실 휴지통에 있습니다. 복구한 뒤 열어 주세요.');
    if(same.some(d=>!d.deleted&&!d.officialPaperId))throw Error('같은 PDF에 다른 시험·책형이 등록되어 있습니다. 자료 관리에서 시험 정보를 확인하세요.');
    const id = crypto.randomUUID(), session = crypto.randomUUID(), created = new Date().toISOString();
    s.documents.push({id,session,created,hash:paper.pdfHash,officialPaperId:paper.id,title:paper.title,
      subject:paper.subject,exam:paper.exam,year:paper.year,form:paper.form,count:paper.count,
      filename:paper.title+' '+paper.form+'.pdf',type:'기출문제지',classificationLocked:true,countLocked:true,favorite:false});
    s.sessions.push({id:session,doc:id,date:created});
    linkOfficialAnswer(s,s.documents.find(d=>d.id===id),paper);
    if (!s.examTypes.includes(paper.exam)) s.examTypes.push(paper.exam);
    opened = id;
  });
  return opened;
}
