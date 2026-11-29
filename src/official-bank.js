import {openZip} from './archive-zip.js';
import {change, exclusive, get, hash, state} from './db.js';
import {bankHashes, bankSource, checkCatalog, checkQuestions, mergeCatalog} from './official-model.js';
import {materialKind} from './materials.js';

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
          if (await hash(blob) !== key) throw Error('문제은행 원본 해시 불일치 · ' + p.title);
          if (isQuestions) checkQuestions(p,JSON.parse(await blob.text()));
          else if (!(await blob.slice(0,1024).text()).includes('%PDF-')) throw Error('문제은행 PDF 형식 오류');
          if (!existing) files.set(key,blob);
          verified.add(key);
        }
      }
      await change(s => { s.officialPapers = mergeCatalog(s.officialPapers || [],batch); }, [...files]);
      progress(Math.min(start+batch.length,pending.length),pending.length);
    }
    return {added:pending.length,existing:papers.length-pending.length};
  });
}

export async function bankQuestions(paper) {
  const blob = await get('files',paper.contentHash);
  if (!blob) throw Error('저장된 문항 자료가 없습니다. 전체 백업을 확인하세요.');
  return checkQuestions(paper,JSON.parse(await blob.text()));
}

export async function registerBankPaper(paper) {
  if (!paper.pdfHash) throw Error('이 책형의 원본 문제지 PDF가 없습니다.');
  let opened;
  await change(s => {
    const live = s.officialPapers?.find(p => p.id === paper.id);
    if (!live || live.contentHash !== paper.contentHash) throw Error('문제은행이 변경되었습니다. 다시 열어 주세요.');
    const existing = s.documents.find(d => d.hash === paper.pdfHash);
    if (existing) {
      if (existing.deleted) throw Error('같은 원본이 자료실 휴지통에 있습니다. 복구한 뒤 열어 주세요.');
      if (materialKind(existing) !== '문제지' || (existing.officialPaperId && existing.officialPaperId !== paper.id) ||
        existing.subject !== paper.subject || (existing.exam && existing.exam !== paper.exam && existing.exam !== paper.sourceExam) ||
        (existing.form && existing.form !== paper.form) ||
        (existing.year && String(existing.year) !== paper.year) || existing.count !== paper.count) {
        throw Error('같은 PDF에 다른 시험·책형 또는 문항 수가 등록되어 있습니다. 자료실에서 기존 정보를 확인하세요.');
      }
      if (!existing.officialPaperId && s.officialPapers.some(p => p.id !== paper.id && p.pdfHash === paper.pdfHash)) {
        throw Error('여러 시험이 이 PDF를 공유합니다. 기존 풀이 기록은 자료실에서 여세요.');
      }
      existing.officialPaperId = paper.id;
      opened = existing.id;
      return;
    }
    const id = crypto.randomUUID(), session = crypto.randomUUID(), created = new Date().toISOString();
    s.documents.push({id,session,created,hash:paper.pdfHash,officialPaperId:paper.id,title:paper.title,
      subject:paper.subject,exam:paper.exam,year:paper.year,form:paper.form,count:paper.count,
      filename:paper.title+' '+paper.form+'.pdf',type:'기출문제지',classificationLocked:true,countLocked:true,favorite:false});
    s.sessions.push({id:session,doc:id,date:created});
    if (!s.examTypes.includes(paper.exam)) s.examTypes.push(paper.exam);
    opened = id;
  });
  return opened;
}
