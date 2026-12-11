import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyExam} from '../src/exam-catalog.js';
import {libraryExamCategory,paperDisplayTitle,isCourtExam} from '../src/library-labels.js';

test('browse categories keep police, maritime police and education listings separate',()=>{
  const maritime={exam:'경찰',filename:'해양경찰승진 행정학.pdf'};
  assert.equal(libraryExamCategory(maritime),'해양경찰');
  assert.equal(libraryExamCategory({...maritime,classificationLocked:true}),'경찰');
  assert.equal(libraryExamCategory({exam:'지방직(시도교육청)'}),'교육청');
  assert.equal(libraryExamCategory({exam:'지방직 9급'}),'지방직');
  assert.equal(libraryExamCategory({exam:'사회복지직 9급 지방직공무원 시험'}),'지방직');
  assert.equal(libraryExamCategory({exam:'국가직 7급'}),'국가직');
  assert.equal(libraryExamCategory({exam:'서울특별시 지방공무원 임용시험'}),'서울시');
  assert.equal(libraryExamCategory({exam:'군무원 7급'}),'군무원');
  assert.equal(libraryExamCategory({exam:'별도 등록'}),'기타 시험');
});
test('court exclusion trusts exam identity, never a title mentioning a court',()=>{
  assert.equal(isCourtExam({exam:'법원행정고등고시'}),true);
  assert.equal(isCourtExam({exam:'법원직 9급'}),true);
  assert.equal(isCourtExam({exam:'지방직 7급',title:'법원 판례를 다루는 행정법 시험'}),false);
  assert.equal(isCourtExam({exam:'변호사시험'}),false);
  assert.equal(isCourtExam({exam:'서울시',classificationLocked:true},{exam:'법원직'}),false);
  assert.equal(isCourtExam({exam:''},{sourceExam:'법원공무원'}),true);
});

test('compact PDF dates classify without trusting a conflicting parent folder',()=>{
  const filename='260620 지방 9급 행정학개론(가상자료장식)-C.pdf';
  const paper=classifyExam(filename);
  assert.deepEqual([paper.year,paper.date,paper.exam,paper.subject,paper.form],['2026','2026-06-20','지방직 9급','행정학','C']);
  assert.equal(paperDisplayTitle(paper),'2026 지방직 9급 행정학');
  assert.equal(paper.filename,filename);
  assert.equal(paper.title,filename.slice(0,-4));
  const conflict=classifyExam('2025 지방직/20260620 지방직 9급 행정학-C.pdf');
  assert.ok(conflict.reviewReasons.includes('연도 불일치'));
  assert.equal(paperDisplayTitle(conflict),conflict.title);
  assert.equal(classifyExam('260230 지방 9급 행정학.pdf').date,'');
  assert.equal(classifyExam('260620 스캔.pdf').date,'');
});

test('normal views use verified metadata and leave original titles untouched; unknown grades and conflicts are not guessed',()=>{
  const paper=classifyExam('2026 국가직 7급 행정법_가.pdf');
  const custom={...paper,title:'내가 고른 제목'};
  assert.equal(paperDisplayTitle(custom),'2026 국가직 7급 행정법');
  assert.equal(custom.title,'내가 고른 제목');
  assert.equal(paperDisplayTitle({...paper,title:'공식 판본',bankOnly:true}),'2026 국가직 7급 행정법');
  assert.equal(paperDisplayTitle({...paper,filename:undefined,exam:'국가7급'}),'2026 국가직 7급 행정법');
  for(const f of [{year:''},{subject:'미분류'},{type:'정답지'},{reviewReasons:['시행일 불일치']}]){
    assert.equal(paperDisplayTitle({...paper,...f}),paper.title);
  }
});


test('legacy labels show known facts without inventing a numeric grade',()=>{
  const base={year:'2026',subject:'행정학개론',type:'기출문제지'};
  const cases=[
    ['제1회 지방직공무원 시험(시도교육청)','2026 제1회 지방직공무원 시험(시도교육청) 행정학개론(지방행정포함)','2026 지방직(시도교육청) 행정학'],
    ['경찰','2026_경찰간부후보생_제75기_행정학_책형미상_가상보관소_발췌','2026 경찰간부 제75기 행정학'],
    ['소방','2026_소방간부후보생_정규_행정학_책형미상_가상문제지','2026 소방간부 행정학'],
    ['경찰','2026_해양경찰간부후보생_정규_행정학_책형미상_가상문제지','2026 해양경찰간부 행정학'],
    ['경찰간부','2026_해양경찰간부후보생_정규_행정학_책형미상_가상문제지','2026 해양경찰간부 행정학'],
    ['경찰','2026_해양경찰승진_경감_행정학_책형미상_가상문제지','2026 해양경찰승진 경감 행정학'],
    ['지방직','보관 파일','2026 지방직 행정학']
  ];
  for(const [exam,title,want] of cases){
    const paper=Object.freeze({...base,exam,title,filename:title+'.pdf'});
    assert.equal(paperDisplayTitle(paper),want);
    assert.equal(paper.filename,title+'.pdf');
  }
  assert.equal(paperDisplayTitle({...base,title:'원본',exam:'국가직 7급',grade:'9급'}),'2026 국가직 행정학');
  assert.equal(paperDisplayTitle({...base,title:'원본',exam:'국가직 7급',reviewReasons:['급수 불일치']}),'2026 국가직 행정학');
  const legacy={...base,exam:'경찰',title:'경찰간부후보생 제75기',cohort:'76'};
  assert.equal(paperDisplayTitle(legacy),'2026 경찰간부 행정학');
  assert.equal(paperDisplayTitle({...legacy,classificationLocked:true}),'2026 경찰 행정학');
  assert.equal(paperDisplayTitle({...legacy,reviewReasons:['시험 불일치']}),legacy.title);
  assert.equal(paperDisplayTitle({...base,exam:'국가직',title:'경찰간부후보생 제75기'}),'2026 국가직 행정학');
});

test('same-year recruitment and mixed/converted papers keep distinguishing labels and original filenames',()=>{
  const classify=name=>classifyExam(name+'.pdf');
  assert.equal(paperDisplayTitle(classify('2017_국가직9급_하반기_행정법총론_나형_문제')),'2017 국가직 9급 하반기 행정법');
  assert.equal(paperDisplayTitle(classify('2017_국가직9급_행정법총론_나형_문제')),'2017 국가직 9급 행정법');
  const original=classify('2017_국가직9급_행정법총론_나형_문제');
  const late={year:'2017',examId:'EXM-2017-98',exam:'생활안전분야 9급 공개경쟁채용시험'};
  assert.equal(paperDisplayTitle(original,late),'2017 국가직 9급 하반기 행정법');
  const local=classify('2017_지방직9급_행정법총론_A형_문제');
  const localBank={year:'2017',examId:'EXM-2017-33',exam:'지방직 9급'};
  assert.equal(paperDisplayTitle(local,localBank),'2017 지방직 9급 행정법');
  assert.equal(paperDisplayTitle(local,{...localBank,answerHash:'410cc0d38324122b9410902760199599ba6f370d7233f709efcbcdf594b2fa0c'}),'2017 지방직 9급 하반기 행정법');
  const base='2026_경찰간부후보생_제76기_2027년도선발_행정법_';
  const converted=classify(base+'혼합문제_변환');
  assert.equal(paperDisplayTitle(classify(base+'문제')),'2026 경찰간부 제76기 2027년도 선발 행정법');
  assert.equal(paperDisplayTitle(converted),'2026 경찰간부 제76기 2027년도 선발 행정법 혼합문제 변환');
  assert.equal(converted.filename,base+'혼합문제_변환.pdf');
});
