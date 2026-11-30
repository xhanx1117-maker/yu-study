import {classifyExam} from './exam-catalog.js';
import {booklet,compact,gradeOf,subjectName} from './exam-identity.js';
import {materialKind} from './materials.js';

const standard=/^(국가직|지방직) [1-9]급$/u;
const validYear=/^(?:19|20)\d{2}$/u;
const identityReasons=/^(시험|연도|시행연도|과목|급수|책형|시행일|자료 유형) 불일치$|^문제지·정답지 불일치$/u;
export function canReviewClassification(d){
  return !d.deleted&&!d.bankOnly&&!d.classificationLocked&&materialKind(d)==='문제지'&&
    (!d.exam||!validYear.test(d.year)||!d.subject||d.subject==='미분류'||
      d.reviewReasons?.some(r=>identityReasons.test(r))||legacyCivilExam(d.exam)&&!standard.test(d.exam));
}
function legacyCivilExam(text){
  const x=compact(text);
  if(/^(?:제\d{1,2}회)?(?:국가직|국가공무원)(?:[1-9]급)?(?:공개경쟁채용|채용)?(?:시험)?$/u.test(x))return '국가직';
  if(/^(?:제\d{1,2}회)?(?:지방직공무원|지방공무원|지방직)(?:[1-9]급)?(?:공개경쟁임용|임용)?(?:시험)?(?:시도교육청)?$/u.test(x))return '지방직';
  return '';
}
export const classificationStamp=d=>JSON.stringify([d.id,d.hash,d.title,d.filename,d.exam,d.year,d.subject,d.grade,d.form,d.type,d.deleted,d.classificationLocked,d.reviewReasons]);
export function officialClassificationCandidates(d,papers){
  if(!d.hash)return [];
  const form=booklet(d.form);
  return papers.filter(p=>p.pdfHash===d.hash&&(!d.officialPaperId||p.id===d.officialPaperId)&&
    (!form||booklet(p.form)===form)&&(!d.countKnown||d.count===p.count));
}
export function classifyReviewCandidate(d,heading,official=[]){
  const hold=reason=>({status:'hold',reason});
  const header=classifyExam('검토.pdf',{heading});
  const complete=h=>standard.test(h.exam)&&validYear.test(h.year)&&h.subject!=='미분류'&&Boolean(h.subject);
  if(header.reviewReasons.some(r=>identityReasons.test(r))||materialKind(header)!=='문제지')return hold('첫 페이지에 서로 다른 분류가 있어 원본 검토가 필요합니다.');
  let seen=header,source='cover';
  if(!complete(header)&&official.length===1){
    const [match]=official;
    const exam=String(match.exam||'').trim(),grade=gradeOf(match.grade)||gradeOf(exam);
    const stem=legacyCivilExam(exam);
    if(stem&&grade){
      const verified={exam:stem+' '+grade,grade,year:String(match.year||''),subject:subjectName(match.subject),form:match.form||''};
      if(header.year&&header.year!==verified.year||header.subject!=='미분류'&&header.subject!==verified.subject||
        header.exam&&header.exam.split(' ')[0]!==stem||header.grade&&header.grade!==grade||
        booklet(header.form)&&booklet(verified.form)&&booklet(header.form)!==booklet(verified.form))
        return hold('PDF 첫 페이지와 공식 원본 분류가 일치하지 않습니다.');
      seen=verified;source='official';
    }
  }
  if(!complete(seen))return hold(heading.trim()?'PDF에서 연도·시험·급수·과목을 모두 확정할 수 없습니다.':'첫 페이지에서 시험 제목을 읽을 수 없습니다.');
  const fromTitle=classifyExam(d.filename||d.title||'검토.pdf');
  const expected=seen.exam.split(' ')[0], family=legacyCivilExam(d.exam);
  const otherForm=booklet(d.form),foundForm=booklet(seen.form);
  const knownGrade=gradeOf(d.grade)||gradeOf(d.exam),knownSrc=fromTitle.exam.split(' ')[0];
  if(d.exam&&family!==expected||knownGrade&&seen.grade!==knownGrade||
    d.year&&String(d.year)!==seen.year||d.subject&&d.subject!=='미분류'&&subjectName(d.subject)!==seen.subject||
    otherForm&&foundForm&&otherForm!==foundForm||
    fromTitle.year&&fromTitle.year!==seen.year||knownSrc&&knownSrc!==expected||
    fromTitle.grade&&fromTitle.grade!==seen.grade||fromTitle.subject!=='미분류'&&fromTitle.subject!==seen.subject||
    d.reviewReasons?.some(r=>identityReasons.test(r)))return hold('기존 분류와 PDF의 정보가 다릅니다. 책형과 시행 회차를 먼저 확인하세요.');
  const fields={year:seen.year,exam:seen.exam,subject:seen.subject,grade:seen.grade};
  if(Object.entries(fields).every(([key,val])=>String(d[key]||'')===val))return {status:'unchanged'};
  return {status:'ready',fields,title:[fields.year,fields.exam,fields.subject].join(' '),source};
}
