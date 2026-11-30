import test from 'node:test';
import assert from 'node:assert/strict';
import {canReviewClassification,classifyReviewCandidate,classificationStamp,officialClassificationCandidates} from '../src/classification-review.js';

const legacy={
  id:'legacy',hash:'pdf',filename:'2026 제1회 지방직공무원 시험(시도교육청) 행정학개론-C.pdf',
  title:'2026 제1회 지방직공무원 시험(시도교육청) 행정학개론-C',year:'2026',
  exam:'제1회 지방직공무원 시험(시도교육청)',subject:'행정학',form:'C',type:'기출문제지',
};
const header='2026년 지방공무원 9급 공개경쟁임용시험 행정학개론 C형';
test('a verified PDF heading simplifies a legacy label without mutating originals',()=>{
  const before=classificationStamp(legacy);
  assert.equal(canReviewClassification(legacy),true);
  const p=classifyReviewCandidate(legacy,header);
  assert.deepEqual(p,{status:'ready',title:'2026 지방직 9급 행정학',fields:{year:'2026',exam:'지방직 9급',subject:'행정학',grade:'9급'},source:'cover'});
  assert.equal(classificationStamp(legacy),before);
  assert.notEqual(classificationStamp({...legacy,year:'2025'}),before);
  assert.equal(canReviewClassification({...legacy,classificationLocked:true}),false);
  assert.equal(canReviewClassification({...legacy,type:'정답지'}),false);
});
test('known contradictions, ambiguous grade, scans, and special exams are held for manual review',()=>{
  for(const ambiguous of ['',header.replace('9급 ',''),header.replace('C형','A형'),header.replace('2026','2025'),header.replace('행정학개론','행정법총론')]){
    assert.equal(classifyReviewCandidate(legacy,ambiguous).status,'hold');
  }
  assert.equal(classifyReviewCandidate({...legacy,exam:'지방직 9급 추가채용'},header).status,'hold');
  assert.equal(classifyReviewCandidate({...legacy,reviewReasons:['회차 불일치','시험 불일치']},header).status,'hold');
});

test('a unique byte-identical official PDF can fill a missing heading grade, but not mixed booklets',()=>{
  const three={id:'official-3',pdfHash:legacy.hash,year:'2026',exam:'지방직 9급',subject:'행정학',grade:'9급',form:'C'};
  const wrong={...three,id:'official-a',form:'A'};
  assert.deepEqual(officialClassificationCandidates(legacy,[three,wrong,{...three,pdfHash:'different'}]),[three]);
  const noGrade=header.replace('9급 ','');
  assert.equal(classifyReviewCandidate(legacy,noGrade,[three]).source,'official');
  assert.equal(classifyReviewCandidate({...legacy,form:''},noGrade,[three,wrong]).status,'hold');
  assert.equal(classifyReviewCandidate(legacy,noGrade.replace('2026','2025'),[three]).status,'hold');
});
