import {compact,gradeOf,subjectName} from './exam-identity.js';

const titleFieldsConflict=/^(?:과목|시험|급수|연도|시행연도|시행일|자료 유형) 불일치$|^문제지·정답지 불일치$/u;
const simpleExams=new Map([
  ['국가','국가직'],['국가직','국가직'],['국가공무원','국가직'],
  ['지방','지방직'],['지방직','지방직'],['지방공무원','지방직'],['지방직공무원','지방직'],
  ['서울시','서울시'],['서울특별시','서울시'],['군무원','군무원'],['국회직','국회직'],['법원직','법원직']
]);
export function paperDisplayTitle(d){
  const original=String(d.title||d.filename||'');
  const year=String(d.year||'');
  const exam=String(d.exam||'').trim(),subject=String(d.subject||'').trim();
  const examGrade=gradeOf(exam),fieldGrade=gradeOf(d.grade);
  // Display only: the original filename and any saved title remain available in management and search.
  if(d.resourceOwner||!['기출문제지','기출문제','시험지','문제지'].includes(d.type||'기출문제지')||
    !/^(?:19|20)\d{2}$/u.test(year)||!exam||!subject||['미분류','통합'].includes(subject)||
    (!examGrade&&!fieldGrade)||(examGrade&&fieldGrade&&examGrade!==fieldGrade)||
    d.reviewReasons?.some(value=>titleFieldsConflict.test(value)))return original;
  const alias=simpleExams.get(compact(exam).replace(/[1-9]급/g,''));
  const ranked=alias?alias+' '+(examGrade||fieldGrade):examGrade?exam:exam+' '+fieldGrade;
  const normalized=subjectName(subject);
  return [year,ranked,['행정학','행정법'].includes(normalized)?normalized:subject].join(' ');
}
