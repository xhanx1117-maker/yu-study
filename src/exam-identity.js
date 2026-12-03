// Exam catalogues repeat the same labels in file names, local PDFs and
// official papers. Keys depend only on the exact text, never on saved state.
const labels=new Map();
const normalize=raw=>raw.normalize('NFKC').replace(/[\s\p{P}\p{S}]+/gu,'').toUpperCase();
export function compact(value){
  const raw=String(value??'');
  if(!raw||raw.length>128)return normalize(raw);
  const known=labels.get(raw);
  if(known!==undefined)return known;
  const normalized=normalize(raw);
  if(labels.size>=1024)labels.delete(labels.keys().next().value);
  labels.set(raw,normalized);
  return normalized;
}
export function subjectName(value){
  const key=compact(value);
  return {행정법총론:'행정법',행정학개론:'행정학'}[key]||key;
}
export const specificExams=[['경찰간부',/경찰간부|경위(?:공개경쟁|공채)/],['소방간부',/소방간부/],['법원행정고등고시',/법원행정(?:고등)?고시/],['입법고시',/입법고시/],['행정사',/행정사(?:제?[12]차|시험|자격시험)|^행정사$/],['변호사시험',/변호사시험/],['사회복지직',/사회복지직/]];
export function family(value){
  const text=compact(value);
  return specificExams.find(([,re])=>re.test(text))?.[0]||text.replace(/[1-9]급/g,'').replace(/^국가$/,'국가직').replace(/^지방$/,'지방직');
}
export const gradeOf=value=>compact(value).match(/[1-9]급/)?.[0]||'';
export function publishedExtraSitting(paper){
  if(paper.year!=='2017')return '';
  if(paper.examId==='EXM-2017-98'&&paper.exam==='생활안전분야 9급 공개경쟁채용시험')return '국가직';
  if(paper.examId==='EXM-2017-96'&&paper.exam==='근로감독 및 산업안전 분야 국가공무원 7급 공개경쟁채용시험')return '국가직';
  // This local catalog exam ID includes two sittings. Identify the later
  // sitting by the actual 2017 추가선발 final table, not the booklet letter alone.
  if(paper.examId==='EXM-2017-33'&&paper.exam==='지방직 9급'&&paper.answerHash==='410cc0d38324122b9410902760199599ba6f370d7233f709efcbcdf594b2fa0c')return '지방직';
  return '';
}
export function bookletLabel(form){
  const value=String(form||'').trim();
  return !value||/^(?:책형|책자형별)\s*\S|(?:책형|형|책)$/.test(value)?value:value+'책형';
}
export function booklet(value){
  const s=compact(value).replace(/^(?:책형|책자형별|형별)/,'').replace(/(?:책형|형|책)$/,'');
  return /^[가나다라마바사아자차카타파하A-Z0-9]{1,2}$/.test(s)?s:'';
}
export function labeledExamYears(text){
  const value=String(text||'').normalize('NFKC').replace(/\s+/g,'');
  return [...new Set([...value.matchAll(/(?:시행|시험)연도[:_-]*((?:19|20)\d{2})(?!\d)/g)].map(m=>m[1]))];
}
export function filenameDate(text){
  const prefix=text.match(/^(\d{8}|\d{6})(?=[\s_.-])/u)?.[1];
  if(!prefix)return '';
  const y=prefix.slice(0,-4),year=y.length===4?Number(y):Number(y)+(Number(y)>=70?1900:2000);
  if(year<1900||year>2099)return '';
  const month=Number(prefix.slice(-4,-2)),day=Number(prefix.slice(-2)),date=new Date(Date.UTC(year,month-1,day));
  if(date.getUTCMonth()+1!==month||date.getUTCDate()!==day)return '';
  return date.toISOString().slice(0,10);
}
export function sitting(text){
  const raw=String(text??'').normalize('NFKC'),s=compact(raw);
  const slot=raw.match(/(?:^|[\s_(/-])(추가|(?:제\s*)?\d{1,2}차|(?:1[0-2]|[1-9])월)(?=$|[\s_)./-])/);
  return {cohort:s.match(/(?:제)?(\d{1,3})기(?:[^출]|$)/)?.[1]||'',
    schedule:s.match(/추가(?:채용|시험|모집)|추가공채|재시험|상반기|하반기|(?:1[0-2]|[1-9])월(?:시행|시험|공채)/)?.[0]?.replace(/^추가.*/,'추가')||s.match(/행정사(?:제)?([12]차)/)?.[1]||compact(slot?.[1]).replace(/^제/,'')||(/정규/.test(s)?'정규':''),
    recruitmentYear:s.match(/((?:19|20)\d{2})년(?:도)?(?:선발|채용)/)?.[1]||''};
}
export function identity(d){
  const name=[d.filename,d.title,d.sitting].filter(Boolean).join(' '),info=sitting(name);
  let exam=family(d.exam);
  const key=compact(name);
  const specific=specificExams.find(([,re])=>re.test(key))?.[0];
  if(!d.classificationLocked&&specific&&(!exam||specific.startsWith(exam)||exam==='법원직'&&specific.startsWith('법원')))exam=specific;
  return {exam,subject:subjectName(d.subject),year:String(d.year||''),grade:gradeOf(d.grade||d.exam),cohort:String(d.cohort||info.cohort),
    schedule:d.schedule||info.schedule||'',round:compact(d.round).replace(/^(?:제)?(\d+)회(?:차)?$/,'$1'),
    recruitmentYear:String(d.recruitmentYear||info.recruitmentYear),date:String(d.date||''),agency:compact(d.agency),rank:exam==='경찰간부'&&compact(d.rank)==='경위'?'':compact(d.rank),
    forms:[...new Set([d.form,...(Array.isArray(d.forms)?d.forms:[])].map(booklet).filter(Boolean))]};
}
export const timeKeys=i=>[...new Set([i.year&&'y'+i.year,i.cohort&&'c'+i.cohort,i.recruitmentYear&&'y'+i.recruitmentYear].filter(Boolean))];
// Only collapse local copies whose bytes and identified sitting/booklet all agree.
export function exactLocalPaperKey(doc){
  if(!doc.hash||!doc.year||!doc.exam||!doc.subject||!doc.count||doc.reviewReasons?.length)return '';
  const d=identity(doc);
  if(d.forms.length!==1||['미분류','기타','통합'].includes(d.subject)||['미분류','기타'].includes(d.exam))return '';
  return JSON.stringify([doc.hash,d.subject,d.year,d.exam,d.grade,d.cohort,d.schedule,d.round,d.date,d.recruitmentYear,d.agency,d.rank,d.forms[0],doc.count]);
}

export function conflict(a,b){
  for(const [field,label] of [['exam','시험'],['grade','급수'],['cohort','기수'],['round','회차'],['date','시행일'],['rank','계급'],['agency','기관'],['recruitmentYear','선발연도'],['schedule','채용 구분']]){
    if(a[field]&&b[field]&&a[field]!==b[field])return label+' 불일치';
  }
  if(a.year&&b.year&&a.year!==b.year&&!(a.cohort&&a.cohort===b.cohort&&Math.abs(+a.year-+b.year)<=1))return '연도 불일치';
  if(a.forms.length&&b.forms.length&&!a.forms.some(v=>b.forms.includes(v)))return '책형 불일치';
  return '';
}
