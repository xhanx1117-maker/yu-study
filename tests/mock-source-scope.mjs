import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../src/model.js';
import {inMockExamRange} from '../src/mock-source-scope.js';
import {collectionFilters,filterCollection,sampleCollection} from '../src/collection-model.js';
import {selectMock} from '../src/mock-model.js';
import {localPractice} from '../src/local-practice.js';

const allowed=['국가직 9급','국가직 7급','지방직 9급','제1회 지방직공무원 시험','서울시','인사혁신처','소방간부','제32기 소방간부후보생','소방공무원 공채','군무원','국회직','국회 8급'];
const rejected=['법원행정고등고시','입법고시','국회직 입법고시','법원직','5급 일반승진(국가직)','군무원 5급','경찰간부','해양경찰','변호사시험','행정사','전직시험(직종개편)','사회복지직 9급 지방직공무원 시험','제1회 지방직공무원 시험(시도교육청)','연구사','기타','7급 PSAT'];
test('모의고사 출처는 허용 시험군으로 한정하고 고시와 5급은 이름이 섞여도 제외한다',()=>{
  for(const exam of allowed)assert.equal(inMockExamRange({exam}),true,exam);
  for(const exam of rejected)assert.equal(inMockExamRange({exam}),false,exam);
  assert.equal(inMockExamRange({exam:'생활안전분야 9급 공개경쟁채용시험',year:'2017'}),true);
  assert.equal(inMockExamRange({exam:'국가직 9급',title:'2006_법원행정고등고시_제24회_행정법_문제_변환'}),false);
  assert.equal(inMockExamRange({exam:'군무원',grade:'5급'}),false);
  assert.equal(inMockExamRange({exam:'군무원',filename:'2025_군무원5급_행정법_문제.pdf'}),false);
  assert.equal(inMockExamRange({exam:'국가직 9급'},{exam:'법원직'}),false);
});
test('모의고사 후보 목록·자동 선별·공식/등록 PDF 선별이 동일한 범위를 사용한다',async()=>{
  const s=initial();
  const papers=['국가직 9급','소방간부','소방','군무원','국회직','법원행정고등고시','경찰','국가직 5급'].map((exam,i)=>({
    id:'p'+i,title:exam,subject:'행정법',type:'기출문제지',exam,year:'2025',hash:'h'+i,pdfHash:'h'+i,count:1
  }));
  s.documents=s.officialPapers=papers;
  const resources={paperFor:d=>d,originalFor:p=>p,trashedPapers:new Set(),aliases:new Map()};
  const rows=papers.map(p=>({id:p.id,exam:p.exam,subject:p.subject,bank:true,library:true,years:{},themeIds:[],ready:'ready'}));
  const f={...collectionFilters('행정법'),mockExamOnly:true};
  const expected=papers.slice(0,5).map(p=>p.id);
  const collected=filterCollection({rows},f,[]);
  assert.deepEqual(collected.matches.map(r=>r.id),expected);
  assert.deepEqual(collected.unclassified.map(r=>r.id),expected);
  assert.deepEqual(sampleCollection(collected.matches,9,'balanced',[],()=>.5).map(r=>r.id).sort(),expected);
  const opts={mockExamOnly:true,resources,subjects:['행정법'],per:20,from:'2020',to:'2026'};
  const bank=await selectMock(s,opts,async p=>[{id:p.id+'-Q1',number:1,status:'공개 정답',parts:['',p.title,'','가','나']}],()=>{},()=>.5);
  assert.deepEqual(bank.selected.map(r=>r.p.id),expected);
  assert.equal(bank.trend[0].total,5);
  const local=await localPractice(s,opts,async()=>({1:{regions:[{page:1,x:0,y:0,w:.4,h:.2}]}}),()=>{},()=>.5);
  assert.deepEqual(local.selected.map(r=>r.docId),expected);
  assert.equal(s.documents.length,8);
});
