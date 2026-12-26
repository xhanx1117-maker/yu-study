export const bankSource = 'https://www.mpm.go.kr/mpm/info/infoJobs/jobsBoard/?cntId=94&mode=view';
const hash = /^[a-f0-9]{64}$/;
const paperId = /^PRB-[A-F0-9]{16}$/;
const subjects = new Set(['국어','영어','행정법','행정학']);
const text = (value, max) => typeof value === 'string' && value.length <= max;
const fail = () => { throw Error('공식 문제은행 파일의 문항·책형 또는 원본 식별 정보를 확인하세요.'); };

export function checkCatalog(papers) {
  if (!Array.isArray(papers) || papers.length > 10000) fail();
  const ids = new Set();
  for (const p of papers) {
    if (!p || !paperId.test(p.id) || ids.has(p.id) || !subjects.has(p.subject) ||
      !/^EXM-\d{4}-[A-Za-z0-9-]+$/.test(p.examId) || !/^\d{4}$/.test(p.year) ||
      !Number.isInteger(p.count) || p.count < 1 || p.count > 300 ||
      !Number.isInteger(p.available) || p.available < 1 || p.available > p.count ||
      !['subjectCode','subjectName','title','exam','sourceExam','form'].every(k => text(p[k], 200)) ||
      !hash.test(p.contentHash) || (p.officialEvidenceHash!=null && (p.track!=='psat-verbal'||!hash.test(p.officialEvidenceHash))) || ![p.pdfHash,p.answerHash].every(h => h === '' || hash.test(h))) fail();
    ids.add(p.id);
  }
  return papers;
}

export function checkQuestions(paper, rows) {
  if (!Array.isArray(rows) || rows.length !== paper.available) fail();
  const numbers = new Set();
  for (const q of rows) {
    if (!q || !Number.isInteger(q.number) || q.number < 1 || q.number > paper.count ||
      q.id !== paper.id + '-Q' + q.number || numbers.has(q.number) ||
      !Array.isArray(q.parts) || q.parts.length !== 8 || !q.parts.every(v => text(v, 100000)) ||
      !(['공개 정답','검토 필요','가답안','미확보'].includes(q.status)||paper.track==='psat-verbal'&&q.status==='사이트 수록 정답') ||
      !text(q.answer, 100) || !text(q.source, 100) || !text(q.group, 100) ||
      !Array.isArray(q.warnings) || !q.warnings.every(v => text(v, 100))) fail();
    numbers.add(q.number);
  }
  return rows;
}

export const bankHashes = paper => [paper.contentHash, paper.pdfHash, paper.answerHash,paper.officialEvidenceHash].filter(Boolean);
import {paperStudyHashes} from './paper-study-model.js';
export function archiveHashes(archive) {
  return [...new Set([...archive.documents.map(d => d.hash), ...(archive.officialPapers || []).flatMap(bankHashes), ...(archive.worksheets||[]).flatMap(w=>[w.hash,w.inkPaper?.hash].filter(Boolean)), ...paperStudyHashes(archive)])];
}

export function mergeCatalog(existing, incoming) {
  const byId = new Map(existing.map(p => [p.id,p]));
  for (const paper of incoming) {
    const old = byId.get(paper.id);
    if (old && ['contentHash','pdfHash','answerHash','officialEvidenceHash','examId','subject','form','year','count']
      .some(k => old[k] !== paper[k])) throw Error('같은 과목·책형 ID에 다른 판본이 있습니다. ' + paper.id);
    if (!old) byId.set(paper.id,paper);
  }
  return [...byId.values()];
}
