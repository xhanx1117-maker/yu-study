import {isPsatVerbal} from './psat-scope.js';
import {compact,subjectName,sitting,publishedExtraSitting} from './exam-identity.js';


// Use saved names for import recognition even after their last study card is gone.
// Suggestions and inventory controls only need the active entries for these groups.
const cleanupLabels=[
  ['해양경찰승진',/(?:해경|해양경찰)(?:청|공무원)?승진/u],
  ['해양경찰간부',/(?:해경|해양경찰)(?:청)?(?:간부|경위공채)/u],
  ['경찰간부',/경찰(?:청)?간부|경위(?:공개경쟁|공채)/u],
  ['경찰승진',/경찰(?:청|공무원)?승진/u],
  ['교육청',/교육청|교육행정직?/u],
  ['전직시험',/전직시험|직종개편전직/u],
  ['고시',/고등고시|입법고시|행정고시|외무고시|고시문제|^고시$|5급공채/u],
  ['기타 유효 시험지',/기타유효시험지/u]
];
export function cleanupCategory(exam,extra=''){
  return cleanupLabels.find(([,match])=>match.test(exam)||match.test(extra))?.[0];
}
export function examSuggestions(s,extra=[]){
  const blocked=new Set((s.libraryCards||[]).filter(c=>c.deleted||c.excluded||c.libraryHidden).map(c=>c.id));
  const active=new Set();
  for(const d of s.documents){
    if(d.deleted||d.libraryHidden){if(d.officialPaperId)blocked.add(d.officialPaperId);continue}
    if(!/정답|해설/.test(d.type||'')&&!libraryPsatLabel(d))active.add(d.exam);
  }
  for(const p of s.officialPapers||[])if(!blocked.has(p.id)&&!libraryPsatLabel(p))active.add(p.exam);
  return [...new Set([...extra,...s.examTypes])].filter(exam=>{
    if(active.has(exam))return true;
    const name=compact(exam);
    return !cleanupCategory(name)&&!isCourtExam({exam})&&!/^(경찰|해양경찰|해경)$/.test(name);
  });
}

const unsafeTitle=/^(?:과목|시험|연도|시행연도|시행일|자료 유형) 불일치$|^문제지·정답지 불일치$/u;
const aliases=new Map([
  ['국가','국가직'],['국가직','국가직'],['국가공무원','국가직'],
  ['지방','지방직'],['지방직','지방직'],['지방공무원','지방직'],['지방직공무원','지방직'],
  ['서울시','서울시'],['서울특별시','서울시'],['군무원','군무원'],['국회직','국회직'],['법원직','법원직'],
  ['경찰','경찰'],['소방','소방'],['해경','해양경찰'],['해양경찰','해양경찰']
]);
const examLabels=[
  ['지방직(시도교육청)',/^(?:제?\d{1,2}회)?(?:지방(?:직)?공무원|지방직)시험시도교육청$|^(?:지방직|지방직공무원시험)?시도교육청$/u,['지방직']],
  ['해양경찰간부',/해양경찰간부(?:후보생)?|해경간부(?:후보생)?/u,['경찰','경찰간부','경찰간부후보생','해양경찰']],
  ['해양경찰승진',/해양경찰(?:공무원)?승진|해경승진/u,['경찰','경찰승진','해양경찰']],
  ['경찰간부',/경찰간부(?:후보생)?|경위(?:공개경쟁|공채)/u,['경찰','경찰간부후보생']],
  ['경찰승진',/경찰(?:공무원)?승진/u,['경찰']],
  ['소방간부',/소방간부(?:후보생)?/u,['소방','소방간부후보생']],
  ['소방승진',/소방(?:공무원)?승진/u,['소방']]
];
const gradeParts=value=>String(value??'').normalize('NFKC').match(/(?<!\d)[1-9]\s*급/gu)?.map(v=>compact(v))||[];

// Browsing only: older PDFs may have no track, and their saved title can be
// as generic as "국가직 7급 국어". Never change the subject used to link answers.
export function libraryPsatLabel(d,paper){
  if(d.track==='psat-verbal'||paper?.track==='psat-verbal')return 'PSAT 언어논리';
  const fields=p=>[p.exam,p.grade,p.subject,p.subjectName,p.section,p.title,p.filename,p.originalFilename];
  const source=[...fields(d),...(paper?fields(paper):[])].filter(Boolean).join(' ');
  const name=compact(source);
  if(/자료해석|상황판단/.test(name))return '';
  const psat=/PSAT|피셋/.test(name),seven=gradeParts(source).includes('7급');
  if(name.includes('언어논리')&&(psat||seven||/민경채|민간경력/.test(name)||d.subject==='언어논리'))return 'PSAT 언어논리';
  if(psat&&seven)return '7급 PSAT';
  return isPsatVerbal(d)||isPsatVerbal(paper)?'PSAT 언어논리':'';
}

// A browsing category only. Never use it as evidence that two documents belong together.
export function libraryExamCategory(d,paper){
  const exam=compact(publishedExtraSitting(paper||d)||displayExam(d,String(d.exam||'')));
  if(/해양경찰|해경/u.test(exam))return '해양경찰';
  if(/경찰|경위공채/u.test(exam))return '경찰';
  if(/소방/u.test(exam))return '소방';
  if(/군무원/u.test(exam))return '군무원';
  if(/국회|입법고시/u.test(exam))return '국회';
  if(isCourtExam(d,paper))return '법원';
  if(/교육청|교육행정/u.test(exam))return '교육청';
  if(/서울시|서울특별시/u.test(exam))return '서울시';
  if(/국가직|국가공무원/u.test(exam))return '국가직';
  if(/지방직|지방공무원/u.test(exam))return '지방직';
  return '기타 시험';
}

// Trust exam classification, not a reference to a court in a generic title.
const courtExam=/^(?:(?:19|20)\d{2}(?:년|년도)?)?(?:법원행정(?:고등)?고시|법원사무(?:직렬|직)?|등기사무(?:직렬|직)|법원직|법원공무원|법원행정처|법원(?=$|[1-9]급))/u;
export function isCourtExam(d,paper){
  const match=x=>courtExam.test(compact(x));
  if(d.classificationLocked&&d.exam)return match(d.exam);
  return [d.exam,paper?.exam,paper?.sourceExam].some(match);
}

function displayExam(d,exam){
  const key=compact(exam.replace(/(?<!\d)[1-9]\s*급/gu,''));
  const base=aliases.get(key)||key;
  const source=compact(d.filename||d.title);
  for(const [label,match,compatible] of examLabels){
    const isExact=key===compact(label);
    // A generic legacy classification can be made more legible from the original name only
    // within its own family; never let it override a manually locked classification.
    if(isExact||match.test(key)||!d.classificationLocked&&compatible.includes(base)&&match.test(source)){
      // Avoid matching the 경찰 substring in 해양경찰 when the stored classification is different.
      if(label.startsWith('경찰')&&(/해양경찰|해경/.test(key)||(!match.test(key)&&/해양경찰|해경/.test(source))))continue;
      return label;
    }
  }
  return aliases.get(key)||exam.replace(/(?<!\d)[1-9]\s*급/gu,'').trim();
}
export function paperDisplayTitle(d,paper){
  const original=String(d.title||d.filename||'');
  if(isPsatVerbal(d))return original;
  const year=String(d.year||'');
  const exam=String(d.exam||'').trim(),subject=String(d.subject||'').trim();
  // Display only: the original filename and any saved title remain in management and search.
  if(d.resourceOwner||!['기출문제지','기출문제','시험지','문제지'].includes(d.type||'기출문제지')||
    !/^(?:19|20)\d{2}$/u.test(year)||!exam||exam==='미분류'||exam==='기타'||!subject||['미분류','통합'].includes(subject)||
    d.reviewReasons?.some(value=>unsafeTitle.test(value)))return original;
  const catalogExtra=publishedExtraSitting(d)||(paper&&publishedExtraSitting(paper));
  const label=catalogExtra||displayExam(d,exam);
  if(!label)return original;
  const grades=[...new Set([...gradeParts(exam),...gradeParts(d.grade)])];
  const grade=grades.length===1&&!d.reviewReasons?.includes('급수 불일치')?grades[0]:'';
  const filename=String(d.filename||d.title||'').normalize('NFKC');
  const forDisplay=(field,inName,conflict)=>{
    if(d.reviewReasons?.includes(conflict)||field&&inName&&field!==inName)return '';
    return field||(!d.classificationLocked&&inName)||'';
  };
  let detail='';
  if(!grade&&label.endsWith('간부')){
    const field=String(d.cohort||'').match(/^(?:제\s*)?(\d{1,3})(?:\s*기)?$/u)?.[1];
    const inName=filename.match(/(?:^|[\s_(\-])(?:제\s*)?(\d{1,3})\s*기(?=$|[\s_).\-])/u)?.[1];
    const cohort=forDisplay(field,inName,'기수 불일치');
    if(cohort)detail='제'+cohort+'기';
  }else if(!grade&&label.endsWith('승진')){
    const ranks=/^(?:총경|경정|경감|경위|경사|경장|순경|소방경|소방위|소방장|소방교|소방사)$/u;
    const field=String(d.rank||'').trim();
    const inName=filename.split(/[\s_().\-]+/u).find(v=>ranks.test(v));
    detail=forDisplay(ranks.test(field)?field:'',inName,'계급 불일치');
  }
  const normalized=subjectName(subject);
  const when=catalogExtra?'하반기':forDisplay(d.schedule,sitting(filename).schedule,'채용 구분 불일치');
  const recruitment=forDisplay(d.recruitmentYear,sitting(filename).recruitmentYear,'선발연도 불일치');
  const format=/혼합문제/.test(filename)?'혼합문제':null;
  const converted=/(?:^|[\s_.()-])변환(?:본)?(?:$|[\s_.()-])/.test(filename)?'변환':null;
  return [year,label,grade||detail,when==='정규'?'':when,recruitment&&recruitment+'년도 선발',['행정학','행정법'].includes(normalized)?normalized:subject,format,converted].filter(Boolean).join(' ');
}
