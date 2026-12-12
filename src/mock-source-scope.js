import {compact,gradeOf,publishedExtraSitting} from './exam-identity.js';
import {isPsatVerbal} from './psat-scope.js';

export const mockSourceCaption='인사혁신처 계열(국가직·지방직·서울시), 소방간부, 소방, 군무원, 국회직';

// A selection policy, not a document classification or deletion rule.
const excludedExam=/고등고시|법원|등기사무|입법고시|행정고시|외무고시|5급|경찰|해경|변호사시험|행정사시험|사회복지직|교육행정|시도교육청|전직시험|비상대비|연구사|지도사/u;
const general=/^(?:(?:제\d{1,2}회)?(?:국가(?:직공무원|직|공무원)?|지방(?:직공무원|직|공무원)?|서울(?:특별)?시(?:지방공무원|공무원)?|인사혁신처)(?=$|[79]급|시험|공채|공개경쟁|경채|경력경쟁|상반기|하반기|추가)|(?:국가직|지방직|서울시)추가)/u;
const other=/^(?:(?:제\d{1,3}기)?(?:소방(?:간부|공무원|직|청)?|(?:국방부|육군|해군|공군)?군무원|국회(?:직|사무처|공무원)?(?=$|[89]급|시험|공채|공개경쟁|경채|경력경쟁)))/u;
const special2017=/^(?:근로감독및산업안전분야국가공무원7급공개경쟁채용시험|생활안전분야9급공개경쟁채용시험)$/u;
const labels=s=>[s.exam,s.sourceExam].map(compact);
const notAllowed=s=>{
  if(isPsatVerbal(s)||[s.exam,s.sourceExam,s.title,s.filename].some(v=>/PSAT|피셋/iu.test(compact(v))))return true;
  // A legacy PDF name can expose a gosi even when the stored family is generic.
  const names=[s.filename,s.title].map(v=>compact(v).replace(/^(?:19|20)\d{2}(?:년|년도)?/u,''));
  return [s.exam,s.sourceExam,s.grade].map(compact).some(v=>excludedExam.test(v))||
    names.some(v=>/^(?:법원|등기사무|입법고시|행정고시|고등고시|외무고시)/u.test(v)||/(?<!\d)5급/u.test(v));
};
export function inMockExamRange(...sources){
  const known=sources.filter(Boolean);
  if(known.some(notAllowed))return false;
  return known.some(s=>publishedExtraSitting(s)||labels(s).some(v=>general.test(v)||other.test(v)||s.year==='2017'&&special2017.test(v)));
}

export const isLanguage=subject=>subject==='국어'||subject==='영어';

// For this session only. An expanded administration pool must never expand
// Korean or English. Reject contradictory linked originals as well.
export function modernLanguageSource({years,doc,paper},category){
  const year=Number(years.examYear);
  if(years.conflict||!Number.isInteger(year)||year<2025||!['국가직','지방직'].includes(category))return false;
  let ninth=false;
  for(const source of [doc,paper].filter(Boolean)){
    if(source.year&&Number(source.year)!==year)return false;
    const names=[source.grade,source.exam,source.sourceExam,source.title,source.filename].map(compact);
    for(const name of names){
      if(/[1-8]급|서울(?:특별)?시|군무원|국회직|소방|교육청|경력경쟁|경채/u.test(name))return false;
      if((category==='국가직'?/지방직|지방공무원/u:/국가직|국가공무원/u).test(name))return false;
      if(gradeOf(name)==='9급')ninth=true;
    }
    for(const value of [source.title,source.filename]){
      const listed=String(value||'').normalize('NFKC').match(/^\s*((?:19|20)\d{2})(?=\D|$)/u);
      if(listed&&Number(listed[1])!==year)return false;
    }
  }
  return ninth;
}
